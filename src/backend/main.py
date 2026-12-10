# Backend: ESP32 --(Serial/USB)--> this program --(WebSocket)--> the web page
# It does NOT interpret the board's messages. It forwards every line as {"text": "<line>"}
# and the web page understands them. The only command it sends to the board is START.
# Start it with:  python main.py
import asyncio
import json
import random
from contextlib import asynccontextmanager

import serial
import uvicorn
from fastapi import FastAPI, WebSocket, WebSocketDisconnect

SERIAL_PORT = "COM3"  # change this to the ESP32's port (see Arduino IDE > Tools > Port)
BAUD_RATE = 115200  # must match Serial.begin(115200) in the ESP32 code
SIMULATE_FALSE_START = False  # simulation mode only: True = pretend a car started early

# 1. Connect to the ESP32. If it is not plugged in, we run in SIMULATION mode.
try:
    ser = serial.Serial(SERIAL_PORT, BAUD_RATE, timeout=0.2)
    print(f"Successfully connected to hardware via {SERIAL_PORT}!")
except (serial.SerialException, ValueError, OSError) as e:
    ser = None
    print(f"Hardware not connected ({e}). Running in SIMULATION mode.")

# 2. The browsers currently connected to the page
connected_clients: list[WebSocket] = []
sim_task = None  # the running fake race (simulation mode only)


async def broadcast(payload: dict):
    """Send one message to every connected browser."""
    message = json.dumps(payload)
    for client in list(connected_clients):
        try:
            await client.send_text(message)
        except (RuntimeError, OSError):
            if client in connected_clients:
                connected_clients.remove(client)


async def read_serial_forever():
    """ONE background job: read every line the board prints and forward it to the browsers."""
    while True:
        if ser and ser.is_open:
            try:
                data = await asyncio.to_thread(ser.readline)  # waits up to 0.2 s
            except serial.SerialException as e:
                print(f"Lost the connection to the board ({e}). Plug it in and restart the backend.")
                return
            line = data.decode("utf-8", errors="ignore").strip()
            if line:
                if not line.startswith('{"type":"status"'):  # the board sends these 4x per second
                    print(f"[ESP32 -> Backend] {line}")
                await broadcast({"text": line})
        else:
            await asyncio.sleep(0.5)


async def simulate_race():
    """SIMULATION mode: pretend to be the board and 'print' the same JSON lines it prints."""

    async def say_status(state: str, elapsed: float = 0.0):
        line = json.dumps(
            {"type": "status", "state": state, "elapsedSeconds": elapsed,
             "startDetected": False, "sequence": 1},
            separators=(",", ":"),
        )
        await broadcast({"text": line})

    await broadcast({"text": '{"type":"ack","command":"START","accepted":true,"message":"Race started"}'})
    await say_status("RED")
    await asyncio.sleep(2)
    await say_status("YELLOW")
    await asyncio.sleep(2)
    if SIMULATE_FALSE_START:
        await say_status("FALSE_START")
        return
    await say_status("RUNNING")
    await asyncio.sleep(3)
    await say_status("FINISHED", round(random.uniform(2, 5), 3))


async def handle_command(cmd: str):
    """A button was pressed on the web page."""
    global sim_task
    if cmd == "start":
        if ser and ser.is_open:
            ser.write(b"START\n")
            print("[Backend -> ESP32] Sent START")
        elif sim_task is None or sim_task.done():
            sim_task = asyncio.create_task(simulate_race())
    else:
        print(f"Ignoring command: {cmd!r}")


@asynccontextmanager
async def lifespan(app: FastAPI):
    task = asyncio.create_task(read_serial_forever())  # starts with the server
    yield
    task.cancel()


app = FastAPI(lifespan=lifespan)


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await websocket.accept()
    connected_clients.append(websocket)
    print("A browser has connected to the Dashboard!")
    try:
        while True:
            data = await websocket.receive_text()  # waits for a command from the page
            try:
                packet = json.loads(data)
            except json.JSONDecodeError:
                print(f"Invalid JSON from web: {data}")
                continue
            await handle_command(str(packet.get("command", "")).strip().lower())
    except WebSocketDisconnect:
        pass
    finally:
        if websocket in connected_clients:
            connected_clients.remove(websocket)
        print("User disconnected.")


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8000, reload=False)
