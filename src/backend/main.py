# Backend: ESP32 MAIN --(Serial/USB)--> FastAPI --(WebSocket)--> React Dashboard
# Parses 2-lane JSON lines from the board, ignores non-JSON debug lines, and forwards
# validated status / ack / error payloads over WebSocket. Commands: START and STOP.
# Start it with:  python main.py
import asyncio
import json
import random
from contextlib import asynccontextmanager
from typing import Any, Optional

import serial
import uvicorn
from fastapi import FastAPI, WebSocket, WebSocketDisconnect

from database import get_runs, init_db, record_car_result, set_run_winner
from serial_parser import AckMessage, ErrorMessage, StatusMessage, parse_line

SERIAL_PORT = "COM3"  # change this to the ESP32's port (see Arduino IDE > Tools > Port)
BAUD_RATE = 115200  # must match Serial.begin(115200) in the ESP32 code
SIMULATE_FALSE_START: bool | str = "False"  # False | "A" | "B" | "BOTH" (True = "A")

# 1. Connect to the ESP32. If it is not plugged in, we run in SIMULATION mode.
try:
    ser = serial.Serial(SERIAL_PORT, BAUD_RATE, timeout=0.2)
    print(f"Successfully connected to hardware via {SERIAL_PORT}!")
except (serial.SerialException, ValueError, OSError) as e:
    ser = None
    print(f"Hardware not connected ({e}). Running in SIMULATION mode.")

# 2. Connected browsers and current race state
connected_clients: list[WebSocket] = []
latest_status: Optional[StatusMessage] = None
sim_task: Optional[asyncio.Task] = None
sim_sequence = 0

# Track which lanes have already been recorded per ESP32 sequence number
recorded_lanes_by_seq: dict[int, set[int]] = {}
recorded_winner_by_seq: set[int] = set()
seq_to_run_number: dict[int, int] = {}


def _map_winner(raw_winner: Any) -> Optional[str]:
    """Map ESP32 winner ('A', 'B', 'TIE', 'NONE') to database winner values."""
    if raw_winner is None:
        return None
    val = str(raw_winner).strip().upper()
    if val in ("A", "1", "CAR1"):
        return "Car1"
    if val in ("B", "2", "CAR2"):
        return "Car2"
    if val in ("TIE", "DRAW"):
        return "Draw"
    if val in ("NONE", "NULL", ""):
        return "None"
    return str(raw_winner).strip()


def _map_lane_status(lane_state: Any) -> Optional[str]:
    """Convert ESP32 laneAState/laneBState into 'Completed' or 'Foul' when finalized."""
    if not isinstance(lane_state, str):
        return None
    st = lane_state.strip().upper()
    if st == "FALSE_START":
        return "Foul"
    if st == "FINISHED":
        return "Completed"
    return None


def _persist_status_to_db(status: StatusMessage) -> bool:
    """Persist finalized Car1/Car2 results and winner from a StatusMessage. Returns True if DB changed."""
    seq = status.sequence
    if seq <= 0:
        return False

    recorded_lanes = recorded_lanes_by_seq.setdefault(seq, set())
    db_changed = False

    lanes_spec = [
        (1, status.laneAState, status.timeA),
        (2, status.laneBState, status.timeB),
    ]

    for car_id, lane_state, time_val in lanes_spec:
        if car_id in recorded_lanes:
            continue
        outcome = _map_lane_status(lane_state)
        if outcome is None:
            continue

        clean_time: Optional[float] = None
        if outcome == "Completed" and time_val is not None and time_val >= 0:
            clean_time = float(time_val)

        try:
            res = record_car_result(
                car_id=car_id,
                status=outcome,
                time_s=clean_time,
            )
            recorded_lanes.add(car_id)
            seq_to_run_number[seq] = int(res["run"]["run_number"])
            db_changed = True
        except ValueError as exc:
            print(f"[DB Warning] {exc}")

    if status.state == "FINISHED" and seq not in recorded_winner_by_seq:
        mapped_winner = _map_winner(status.winner)
        if mapped_winner is not None:
            run_num = seq_to_run_number.get(seq)
            if run_num is not None:
                set_run_winner(run_num, mapped_winner)
                recorded_winner_by_seq.add(seq)
                db_changed = True

    return db_changed


async def broadcast(payload: dict):
    """Send one JSON message to every connected browser."""
    message = json.dumps(payload, separators=(",", ":"))
    for client in list(connected_clients):
        try:
            await client.send_text(message)
        except (RuntimeError, OSError):
            if client in connected_clients:
                connected_clients.remove(client)


async def emit_status(status: StatusMessage):
    global latest_status
    latest_status = status
    await broadcast(status.model_dump())
    if _persist_status_to_db(status):
        await broadcast({"type": "runs_update", "runs": get_runs()})


async def read_serial_forever():
    """Read lines from ESP32 MAIN, ignore non-JSON debug lines, and broadcast valid packets."""
    while True:
        if ser and ser.is_open:
            try:
                data = await asyncio.to_thread(ser.readline)  # waits up to 0.2 s
            except serial.SerialException as e:
                print(f"Lost the connection to the board ({e}). Plug it in and restart the backend.")
                return
            line = data.decode("utf-8", errors="ignore").strip()
            if not line:
                continue

            parsed = parse_line(line)
            if parsed is None:
                # Non-JSON debug output from ESP32 (e.g. "ESP32 MAIN READY", "LANE A FINISHED: ...")
                print(f"[ESP32 debug] {line}")
                continue

            if isinstance(parsed, StatusMessage):
                await emit_status(parsed)
            else:
                print(f"[ESP32 -> Backend] {line}")
                await broadcast(parsed.model_dump())
        else:
            await asyncio.sleep(0.5)


async def simulate_race():
    """SIMULATION mode: emit realistic 2-lane ESP32 MAIN JSON status updates."""
    global sim_sequence
    sim_sequence += 1
    seq = sim_sequence

    await broadcast(
        AckMessage(command="START", accepted=True, message="Race started").model_dump()
    )

    await emit_status(StatusMessage(state="RED", sequence=seq))
    await asyncio.sleep(2.0)

    foul_mode = (
        "A"
        if SIMULATE_FALSE_START is True
        else str(SIMULATE_FALSE_START).upper()
        if isinstance(SIMULATE_FALSE_START, str)
        else ""
    )

    if foul_mode in {"A", "B", "BOTH"}:
        if foul_mode == "BOTH":
            await emit_status(
                StatusMessage(
                    state="YELLOW",
                    sequence=seq,
                    laneAState="FALSE_START",
                    laneBState="WAITING",
                )
            )
            await asyncio.sleep(1.0)
            await emit_status(
                StatusMessage(
                    state="FINISHED",
                    sequence=seq,
                    laneAState="FALSE_START",
                    laneBState="FALSE_START",
                    timeA=None,
                    timeB=None,
                    winner="NONE",
                )
            )
            return

        if foul_mode == "A":
            await emit_status(
                StatusMessage(
                    state="YELLOW",
                    sequence=seq,
                    laneAState="FALSE_START",
                    laneBState="WAITING",
                )
            )
            await asyncio.sleep(1.5)
            await emit_status(
                StatusMessage(
                    state="FINISHED",
                    sequence=seq,
                    laneAState="FALSE_START",
                    laneBState="FINISHED",
                    startDetected=True,
                    startDetectedB=True,
                    timeA=None,
                    timeB=round(random.uniform(2.1, 3.8), 3),
                    winner="B",
                )
            )
            return

        await emit_status(
            StatusMessage(
                state="YELLOW",
                sequence=seq,
                laneAState="WAITING",
                laneBState="FALSE_START",
            )
        )
        await asyncio.sleep(1.5)
        await emit_status(
            StatusMessage(
                state="FINISHED",
                sequence=seq,
                laneAState="FINISHED",
                laneBState="FALSE_START",
                startDetected=True,
                startDetectedA=True,
                timeA=round(random.uniform(2.1, 3.8), 3),
                timeB=None,
                winner="A",
            )
        )
        return

    await emit_status(StatusMessage(state="YELLOW", sequence=seq))
    await asyncio.sleep(2.0)

    target_a = round(random.uniform(2.2, 4.2), 3)
    target_b = round(random.uniform(2.2, 4.2), 3)
    elapsed = 0.0
    step = 0.25

    while True:
        done_a = elapsed >= target_a
        done_b = elapsed >= target_b
        lane_a_state = "FINISHED" if done_a else "RUNNING"
        lane_b_state = "FINISHED" if done_b else "RUNNING"
        time_a = target_a if done_a else round(elapsed, 3)
        time_b = target_b if done_b else round(elapsed, 3)

        if done_a and done_b:
            if target_a < target_b:
                winner = "A"
            elif target_b < target_a:
                winner = "B"
            else:
                winner = "TIE"
            await emit_status(
                StatusMessage(
                    state="FINISHED",
                    elapsedSeconds=round(max(target_a, target_b), 3),
                    startDetected=True,
                    sequence=seq,
                    laneAState="FINISHED",
                    laneBState="FINISHED",
                    startDetectedA=True,
                    startDetectedB=True,
                    timeA=target_a,
                    timeB=target_b,
                    winner=winner,
                )
            )
            break

        await emit_status(
            StatusMessage(
                state="RUNNING",
                elapsedSeconds=round(elapsed, 3),
                startDetected=elapsed >= 0.25,
                sequence=seq,
                laneAState=lane_a_state,
                laneBState=lane_b_state,
                startDetectedA=elapsed >= 0.25,
                startDetectedB=elapsed >= 0.25,
                timeA=time_a,
                timeB=time_b,
                winner="NONE",
            )
        )
        await asyncio.sleep(step)
        elapsed += step


async def handle_command(cmd: str):
    """Handle a command sent by a browser client."""
    global sim_task
    normalized = cmd.strip().upper()

    if normalized == "START":
        if ser and ser.is_open:
            ser.write(b"START\n")
            print("[Backend -> ESP32] Sent START")
        elif sim_task is None or sim_task.done():
            sim_task = asyncio.create_task(simulate_race())
        else:
            await broadcast(
                AckMessage(
                    command="START", accepted=False, message="Race is already active"
                ).model_dump()
            )
    elif normalized == "STOP":
        if ser and ser.is_open:
            ser.write(b"STOP\n")
            print("[Backend -> ESP32] Sent STOP")
        else:
            if sim_task and not sim_task.done():
                sim_task.cancel()
                try:
                    await sim_task
                except asyncio.CancelledError:
                    pass
            await broadcast(
                AckMessage(
                    command="STOP", accepted=True, message="Race stopped"
                ).model_dump()
            )
            await emit_status(
                StatusMessage(
                    state="STOPPED",
                    sequence=sim_sequence,
                    laneAState=latest_status.laneAState if latest_status else "WAITING",
                    laneBState=latest_status.laneBState if latest_status else "WAITING",
                    startDetectedA=latest_status.startDetectedA if latest_status else False,
                    startDetectedB=latest_status.startDetectedB if latest_status else False,
                    timeA=latest_status.timeA if latest_status else None,
                    timeB=latest_status.timeB if latest_status else None,
                    winner="NONE",
                )
            )
    else:
        print(f"Ignoring unknown command: {cmd!r}")
        await broadcast(
            ErrorMessage(message=f"Unknown command: {normalized or cmd}").model_dump()
        )


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    task = asyncio.create_task(read_serial_forever())  # starts with the server
    yield
    task.cancel()
    if sim_task and not sim_task.done():
        sim_task.cancel()


app = FastAPI(lifespan=lifespan)


@app.get("/api/runs")
async def list_runs():
    return {"runs": get_runs()}


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await websocket.accept()
    connected_clients.append(websocket)
    print("A browser has connected to the Dashboard!")
    await websocket.send_text(
        json.dumps({"type": "runs_update", "runs": get_runs()}, separators=(",", ":"))
    )
    if latest_status is not None:
        await websocket.send_text(
            json.dumps(latest_status.model_dump(), separators=(",", ":"))
        )
    try:
        while True:
            data = await websocket.receive_text()  # waits for a command from the page
            try:
                packet = json.loads(data)
            except json.JSONDecodeError:
                print(f"Invalid JSON from web: {data}")
                continue
            await handle_command(str(packet.get("command", "")))
    except WebSocketDisconnect:
        pass
    finally:
        if websocket in connected_clients:
            connected_clients.remove(websocket)
        print("User disconnected.")


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8000, reload=False)
