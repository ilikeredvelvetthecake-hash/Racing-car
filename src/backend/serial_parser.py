# Parses JSON lines printed by the ESP32 MAIN board into validated race models.
# Non-JSON debug lines (e.g. "ESP32 MAIN READY", "LANE A FINISHED: ...") return None.
import json
import math
from typing import Literal, Optional, Union

from pydantic import BaseModel, Field, ValidationError, field_validator

RaceState = Literal["IDLE", "RED", "YELLOW", "RUNNING", "FINISHED", "STOPPED"]
LaneState = Literal["WAITING", "RUNNING", "FINISHED", "FALSE_START"]
Winner = Literal["NONE", "A", "B", "TIE"]


class StatusMessage(BaseModel):
    type: Literal["status"] = "status"
    state: RaceState = "IDLE"
    elapsedSeconds: float = 0.0
    startDetected: bool = False
    sequence: int = Field(default=0, ge=0)
    laneAState: LaneState = "WAITING"
    laneBState: LaneState = "WAITING"
    startDetectedA: bool = False
    startDetectedB: bool = False
    timeA: Optional[float] = None
    timeB: Optional[float] = None
    winner: Winner = "NONE"

    @field_validator("elapsedSeconds")
    @classmethod
    def validate_elapsed(cls, value: float) -> float:
        if not math.isfinite(value) or value < 0:
            raise ValueError("elapsedSeconds must be a finite non-negative number")
        return round(value, 3)

    @field_validator("timeA", "timeB")
    @classmethod
    def validate_lane_time(cls, value: Optional[float]) -> Optional[float]:
        if value is None:
            return None
        if not math.isfinite(value) or value < 0:
            return None
        return round(value, 3)


class AckMessage(BaseModel):
    type: Literal["ack"] = "ack"
    command: str
    accepted: bool
    message: str = ""


class ErrorMessage(BaseModel):
    type: Literal["error"] = "error"
    message: str


BoardMessage = Union[StatusMessage, AckMessage, ErrorMessage]


def parse_line(raw: str) -> Optional[BoardMessage]:
    """Parse one serial line from ESP32 MAIN; return None for non-JSON debug lines."""
    text = raw.strip()
    if not text.startswith("{"):
        return None

    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        return None

    if not isinstance(data, dict):
        return None

    msg_type = data.get("type")
    try:
        if msg_type == "status":
            return StatusMessage.model_validate(data)
        if msg_type == "ack":
            return AckMessage.model_validate(data)
        if msg_type == "error":
            return ErrorMessage.model_validate(data)
    except ValidationError:
        return None

    return None
