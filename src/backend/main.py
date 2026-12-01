# Backend: ESP32 --(Serial/USB)--> this program --(WebSocket)--> the web page
# Start it with:  python main.py
import asyncio
import json
import random
from contextlib import asynccontextmanager

import serial
import uvicorn
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from serial_parser import parse_line, parse_websocket_packet

SERIAL_PORT = "COM3" 
BAUD_RATE = 115200  # must match Serial.begin(115200) in the ESP32 code
SIMULATE_FOUL_CAR = 1  # simulation mode only: set to 0 for a normal finish

# 1. Connect to the ESP32. If it is not plugged in, we run in SIMULATION mode.
try:
    ser = serial.Serial(SERIAL_PORT, BAUD_RATE, timeout=0.2)
    print(f"Successfully connected to hardware via {SERIAL_PORT}!")
except Exception as e: 
    ser = None
    print(f"Hardware not connected ({e}). Running in SIMULATION mode.")

# 2. The browsers currently connected to the dashboard
connected_clients: list[WebSocket] = []
sim_task = None  # the running fake lap (simulation mode only)


async def broadcast(payload: dict):
    """Send one message to every connected browser."""
    message = json.dumps(payload)
    for client in list(connected_clients):
        try:
            await client.send_text(message)
        except Exception: 
            if client in connected_clients:
                connected_clients.remove(client)


async def handle_line(raw: str):
    """One line from the ESP32 -> a clean message for the browsers."""
    event = parse_line(raw)
    if event:
        event["text"] = raw  # keep the original text too, handy for debugging
        await broadcast(event)


async def read_serial_forever():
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


async def simulate_lap():
    """SIMULATION mode: pretend to be the ESP32 and 'print' the same lines."""
    for line, wait in (("DEN DO", 2), ("DEN VANG", 2), ("DEN XANH - XUAT PHAT!", 3)):
        await handle_line(line)
        if line == "DEN VANG" and SIMULATE_FOUL_CAR:
            await handle_line(f"FOUL,{SIMULATE_FOUL_CAR}")
        await asyncio.sleep(wait)
    for car_id in (1,):
        if car_id != SIMULATE_FOUL_CAR:
            lap = random.uniform(11, 14)
            speed = random.uniform(3, 8)
            await handle_line(f"RESULT,{car_id},{lap:.2f},{speed:.1f}")


async def handle_command(cmd: str):
    """A button was pressed on the web page."""
    global sim_task
    if cmd == "start":
        await broadcast({"type": "status", "state": "waiting"})
        if ser and ser.is_open:
            ser.write(b"START\n")
            print("[Backend -> ESP32] Sent START")
        else:
            sim_task = asyncio.create_task(simulate_lap())
    elif cmd == "reset":
        await broadcast({"type": "status", "state": "idle"})
        if ser and ser.is_open:
            ser.write(b"RESET\n")
            print("[Backend -> ESP32] Sent RESET")
        elif sim_task:
            sim_task.cancel()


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
    print("A WebSocket client has connected.")
    try:
        while True:
            data = await websocket.receive_text()  # waits for a command from the page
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

            # Telemetry clients send data to the backend; they are not dashboard clients.
            if websocket in connected_clients:
                connected_clients.remove(websocket)
            events = parse_websocket_packet(packet)
            if not events:
                print(f"Ignoring unrecognized WebSocket message: {data}")
                continue
            for event in events:
                await broadcast(event)
    except WebSocketDisconnect:
        pass
    finally:
        if websocket in connected_clients:
            connected_clients.remove(websocket)
        print("User disconnected.")


if __name__ == "__main__":
  uvicorn.run(app, host="127.0.0.1", port=8000, reload=False)