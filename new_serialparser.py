# Turns ONE line of text printed by the ESP32 into a clean message for the web page.
# Returns None when the line is not interesting (titles, "=====", etc.).
import json
import math
from typing import Optional


def parse_line(raw: str) -> Optional[dict]:
    stripped = raw.strip()
    if not stripped:
        return None

    # 1. New ESP32 firmware emits JSON lines (status, ack, error)
    if stripped.startswith("{"):
        try:
            payload = json.loads(stripped)
        except json.JSONDecodeError:
            return None
        if isinstance(payload, dict):
            return payload
        return None

    text = stripped.upper()

    # 2. Legacy comma-separated lines:
    #   RESULT,1,12.84,4.8   -> car 1 finished: lap 12.84 s, speed 4.8 km/h
    #   FOUL,2               -> car 2 started early
    try:
        if text.startswith("RESULT,"):
            _, car_id, lap, speed = text.split(",")
            return {
                "type": "result",
                "car_id": int(car_id),
                "lap_time_s": float(lap),
                "speed_kmh": float(speed),
            }
        if text.startswith("FOUL,"):
            return {"type": "foul", "car_id": int(text.split(",")[1])}
    except ValueError:
        return None  # a broken line, ignore it

    if text.startswith("RACE TIME:"):
        try:
            lap_time_s = float(text.split(":", 1)[1].strip().split()[0])
        except (ValueError, IndexError):
            return None
        if math.isfinite(lap_time_s) and lap_time_s >= 0:
            return {
                "type": "result",
                "car_id": 1,
                "lap_time_s": lap_time_s,
                "speed_kmh": None,
            }

    # "XUAT PHAT" also appears in the valid green-light message, so only match
    # the explicit false-start messages printed by the ESP32.
    if (
        "FALSE START" in text
        or "XUAT PHAT KHI DEN DO/VANG" in text
        or "PHAM QUY" in text
        or "XUAT PHAT SOM" in text
    ):
        return {"type": "foul", "car_id": None}
    if "NEW RACE STARTED" in text:
        return {"type": "status", "state": "waiting"}
    if "DEN DO" in text or "RED LIGHT" in text:
        return {"type": "light", "state": "red"}
    if "DEN VANG" in text or "YELLOW LIGHT" in text:
        return {"type": "light", "state": "yellow"}
    if "DEN XANH" in text or "GREEN LIGHT" in text:
        return {"type": "light", "state": "green"}

    return None


def parse_websocket_packet(packet: dict) -> list[dict]:
    """Turn telemetry packets from WebSocket clients/simulators into UI events."""
    events: list[dict] = []

    if packet.get("type") == "status" and ("laneAState" in packet or "laneBState" in packet):
        events.append(packet)
        return events

    countdown = packet.get("countdown")
    if isinstance(countdown, (int, float)) and not isinstance(countdown, bool):
        events.append({"type": "light", "state": "red" if countdown > 0 else "green"})

    if packet.get("status_foul") is True:
        events.append({"type": "foul", "car_id": 1})

    if "lap_time_car1" in packet:
        lap_time_s = _parse_lap_time(packet["lap_time_car1"])
        if lap_time_s is not None:
            events.append({
                "type": "result",
                "car_id": 1,
                "lap_time_s": lap_time_s,
                "speed_kmh": None,
            })

    if "lap_time_car2" in packet:
        lap_time_s = _parse_lap_time(packet["lap_time_car2"])
        if lap_time_s is not None:
            events.append({
                "type": "result",
                "car_id": 2,
                "lap_time_s": lap_time_s,
                "speed_kmh": None,
            })

    return events


def _parse_lap_time(value: object) -> Optional[float]:
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value) if math.isfinite(value) and value >= 0 else None
    if not isinstance(value, str):
        return None

    try:
        parts = value.strip().split(":")
        if len(parts) == 2:
            minutes, seconds = int(parts[0]), float(parts[1])
            if minutes < 0 or seconds < 0 or seconds >= 60:
                return None
            return minutes * 60 + seconds
        seconds = float(value)
        return seconds if math.isfinite(seconds) and seconds >= 0 else None
    except ValueError:
        return None