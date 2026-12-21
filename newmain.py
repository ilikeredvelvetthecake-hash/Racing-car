# Backend: ESP32 --(Serial/USB)--> this program --(WebSocket)--> the web page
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
from serial_parser import parse_line, parse_websocket_packet

SERIAL_PORT = "COM3"
BAUD_RATE = 115200  # must match Serial.begin(115200) in the ESP32 code
SIMULATE_FOUL_CAR = 0  # 0: normal finish, 1: Car1 foul, 2: Car2 foul

# 1. Connect to the ESP32. If it is not plugged in, we run in SIMULATION mode.
try:
    ser = serial.Serial(SERIAL_PORT, BAUD_RATE, timeout=0.2)
    print(f"Successfully connected to hardware via {SERIAL_PORT}!")
except Exception as e:
    ser = None
    print(f"Hardware not connected ({e}). Running in SIMULATION mode.")

# 2. Browsers currently connected to the dashboard & background simulation task
connected_clients: list[WebSocket] = []
sim_task: Optional[asyncio.Task] = None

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


def _map_lane_status(lane_state: Any, time_val: Any) -> Optional[str]:
    """Convert ESP32 laneAState/laneBState into 'Completed' or 'Foul' when finalized."""
    if not isinstance(lane_state, str):
        return None
    st = lane_state.strip().upper()
    if st == "FALSE_START":
        return "Foul"
    if st == "FINISHED":
        if isinstance(time_val, (int, float)) and not isinstance(time_val, bool) and time_val >= 0:
            return "Completed"
        return "Completed"
    return None


async def broadcast(payload: dict) -> None:
    """Send one message to every connected browser."""
    message = json.dumps(payload)
    for client in list(connected_clients):
        try:
            await client.send_text(message)
        except Exception:
            if client in connected_clients:
                connected_clients.remove(client)


async def _process_status_packet(payload: dict[str, Any]) -> bool:
    """
    Persist finalized Car1/Car2 results and winner from an ESP32 JSON status packet.
    Returns True if any database record changed.
    """
    seq_raw = payload.get("sequence")
    seq = int(seq_raw) if isinstance(seq_raw, (int, float)) and not isinstance(seq_raw, bool) else 0
    if seq <= 0:
        return False

    recorded_lanes = recorded_lanes_by_seq.setdefault(seq, set())
    db_changed = False

    lanes_spec = [
        (1, payload.get("laneAState"), payload.get("timeA")),
        (2, payload.get("laneBState"), payload.get("timeB")),
    ]

    for car_id, lane_state, time_val in lanes_spec:
        if car_id in recorded_lanes:
            continue
        outcome = _map_lane_status(lane_state, time_val)
        if outcome is None:
            continue

        clean_time: Optional[float] = None
        if outcome == "Completed" and isinstance(time_val, (int, float)) and not isinstance(time_val, bool) and time_val >= 0:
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

    race_state = str(payload.get("state") or "").upper()
    if race_state == "FINISHED" and seq not in recorded_winner_by_seq:
        mapped_winner = _map_winner(payload.get("winner"))
        if mapped_winner is not None:
            run_num = seq_to_run_number.get(seq)
            if run_num is not None:
                set_run_winner(run_num, mapped_winner)
                recorded_winner_by_seq.add(seq)
                db_changed = True

    return db_changed


async def publish_event(event: Optional[dict], raw_text: Optional[str] = None) -> None:
    """Save race results to SQLite, broadcast events, and push updated runs to UI."""
    if not isinstance(event, dict):
        return

    payload = dict(event)
    if raw_text is not None:
        payload["text"] = raw_text

    event_type = payload.get("type")

    if event_type == "status" and ("laneAState" in payload or "laneBState" in payload):
        changed = await _process_status_packet(payload)
        await broadcast(payload)
        if changed:
            await broadcast({
                "type": "runs_update",
                "runs": get_runs(),
            })
        return

    if event_type == "result":
        car_id = payload.get("car_id")
        raw_status = payload.get("status", "Completed")
        time_val = payload.get("time_s", payload.get("lap_time_s"))
        clean_time = (
            float(time_val)
            if isinstance(time_val, (int, float)) and not isinstance(time_val, bool) and time_val >= 0
            else None
        )
        winner_val = _map_winner(payload.get("winner"))

        try:
            record_car_result(
                car_id=car_id if car_id is not None else 1,
                status=str(raw_status),
                time_s=clean_time,
                winner=winner_val,
            )
            await broadcast(payload)
            await broadcast({
                "type": "runs_update",
                "runs": get_runs(),
            })
        except ValueError as exc:
            print(f"[DB Warning] {exc}")
        return

    await broadcast(payload)


async def handle_line(raw: str) -> None:
    """One line from the ESP32 -> a clean message for the browsers."""
    event = parse_line(raw)
    if event:
        await publish_event(event, raw_text=raw)


async def read_serial_forever() -> None:
    """ONE background job that reads the ESP32, no matter how many browsers are open."""
    while True:
        if ser and ser.is_open:
            data = await asyncio.to_thread(ser.readline)  # waits up to 0.2 s
            line = data.decode("utf-8", errors="ignore").strip()
            if line:
                print(f"[ESP32 -> Backend] {line}")
                await handle_line(line)
        else:
            await asyncio.sleep(0.5)


async def simulate_lap() -> None:
    """SIMULATION mode: pretend to be ESP32 emitting Car1 & Car2 JSON status packets."""
    global sim_task
    seq = len(recorded_lanes_by_seq) + 1
    try:
        for state in ("RED", "YELLOW"):
            await publish_event({
                "type": "status",
                "state": state,
                "elapsedSeconds": 0.0,
                "startDetected": False,
                "sequence": seq,
                "laneAState": "WAITING",
                "laneBState": "WAITING",
                "startDetectedA": False,
                "startDetectedB": False,
                "timeA": None,
                "timeB": None,
                "winner": "NONE",
            })
            await asyncio.sleep(1.0)

        t_a = round(random.uniform(3.5, 5.5), 3)
        t_b = round(random.uniform(3.5, 5.5), 3)
        state_a = "FALSE_START" if SIMULATE_FOUL_CAR == 1 else "FINISHED"
        state_b = "FALSE_START" if SIMULATE_FOUL_CAR == 2 else "FINISHED"

        if state_a == "FALSE_START" and state_b == "FALSE_START":
            winner = "NONE"
        elif state_a == "FALSE_START":
            winner = "B"
        elif state_b == "FALSE_START":
            winner = "A"
        elif t_a < t_b:
            winner = "A"
        elif t_b < t_a:
            winner = "B"
        else:
            winner = "TIE"

        await publish_event({
            "type": "status",
            "state": "FINISHED",
            "elapsedSeconds": max(t_a, t_b),
            "startDetected": True,
            "sequence": seq,
            "laneAState": state_a,
            "laneBState": state_b,
            "startDetectedA": state_a != "FALSE_START",
            "startDetectedB": state_b != "FALSE_START",
            "timeA": None if state_a == "FALSE_START" else t_a,
            "timeB": None if state_b == "FALSE_START" else t_b,
            "winner": winner,
        })
    except asyncio.CancelledError:
        pass
    finally:
        sim_task = None


async def handle_command(cmd: str) -> None:
    """A button was pressed on the web page."""
    global sim_task
    if cmd == "start":
        await broadcast({"type": "status", "state": "waiting"})
        if ser and ser.is_open:
            ser.write(b"START\n")
            print("[Backend -> ESP32] Sent START")
        else:
            if sim_task and not sim_task.done():
                sim_task.cancel()
            sim_task = asyncio.create_task(simulate_lap())
    elif cmd in ("stop", "reset"):
        await broadcast({"type": "status", "state": "idle"})
        if ser and ser.is_open:
            ser.write(b"STOP\n")
            print("[Backend -> ESP32] Sent STOP")
        elif sim_task and not sim_task.done():
            sim_task.cancel()


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Initialize database tables and start the background serial reader task."""
    init_db()
    task = asyncio.create_task(read_serial_forever())
    yield
    task.cancel()
    if ser and ser.is_open:
        ser.close()


app = FastAPI(lifespan=lifespan)


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket) -> None:
    """Handle WebSocket connections, commands, and telemetry packets."""
    await websocket.accept()
    connected_clients.append(websocket)
    print("A WebSocket client has connected.")

    await websocket.send_text(json.dumps({
        "type": "runs_update",
        "runs": get_runs(),
    }))

    try:
        while True:
            data = await websocket.receive_text()
            try:
                packet = json.loads(data)
            except json.JSONDecodeError:
                print(f"Invalid JSON from web: {data}")
                continue
            if not isinstance(packet, dict):
                print(f"Ignoring non-object WebSocket message: {data}")
                continue

            if "command" in packet:
                await handle_command(str(packet["command"]).strip().lower())
                continue

            if websocket in connected_clients:
                connected_clients.remove(websocket)
            events = parse_websocket_packet(packet)
            if not events:
                print(f"Ignoring unrecognized WebSocket message: {data}")
                continue
            for event in events:
                await publish_event(event)
    except WebSocketDisconnect:
        pass
    finally:
        if websocket in connected_clients:
            connected_clients.remove(websocket)
        print("User disconnected.")


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8000, reload=False)