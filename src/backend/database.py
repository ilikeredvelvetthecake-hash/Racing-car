from datetime import datetime
from pathlib import Path
import sqlite3
from typing import Any, Optional

DB_PATH = Path(__file__).resolve().parent / "race_laps.db"
MAX_RUNS = 10

CAR_MAP: dict[int, str] = {
    1: "Car1",
    2: "Car2",
}


def get_conn() -> sqlite3.Connection:
    """Create a SQLite connection and enable foreign key constraints."""
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def _normalize_car_id(car_id: int | str) -> int:
    """Normalize car identifier strictly to 1 (Car1) or 2 (Car2)."""
    if isinstance(car_id, int):
        cid = car_id
    else:
        cleaned = str(car_id).strip().lower().replace(" ", "")
        mapping = {
            "1": 1,
            "car1": 1,
            "2": 2,
            "car2": 2,
        }
        if cleaned not in mapping:
            raise ValueError(f"Only Car1 (id=1) or Car2 (id=2) is supported; got {car_id!r}")
        cid = mapping[cleaned]

    if cid not in (1, 2):
        raise ValueError(f"car_id must be 1 or 2; got {cid}")
    return cid


def _normalize_status(status: str) -> str:
    """Normalize run outcome status to 'Completed' or 'Foul'."""
    if not isinstance(status, str):
        raise ValueError("Status must be a string")
    cleaned = status.strip().lower()

    if cleaned in (
        "completed",
        "complete",
        "finish",
        "finished",
        "ok",
        "hoàn thành",
        "hoan thanh",
    ):
        return "Completed"

    if cleaned in (
        "foul",
        "false_start",
        "false start",
        "dsq",
        "disqualified",
        "phạm quy",
        "pham quy",
    ):
        return "Foul"

    raise ValueError(f"Status must be 'Completed' or 'Foul'; got {status!r}")


def _normalize_winner(winner: Optional[str]) -> Optional[str]:
    """Normalize winner decision emitted by ESP32 while preserving custom strings."""
    if winner is None:
        return None
    cleaned = str(winner).strip()
    if not cleaned:
        return None

    lower = cleaned.lower().replace(" ", "")
    if lower in ("1", "car1"):
        return "Car1"
    if lower in ("2", "car2"):
        return "Car2"
    if lower in ("draw", "tie", "hòa", "hoa"):
        return "Draw"
    if lower in ("none", "null", "no_winner", "nowinner", "không có", "khong co"):
        return "None"

    return cleaned


def init_db() -> None:
    """Initialize cars (ids 1..2), straight_runs, and run_results tables."""
    with get_conn() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS cars (
                id INTEGER PRIMARY KEY CHECK (id IN (1, 2)),
                car_name TEXT NOT NULL UNIQUE
            )
            """
        )
        conn.executemany(
            """
            INSERT OR IGNORE INTO cars (id, car_name)
            VALUES (?, ?)
            """,
            [(1, "Car1"), (2, "Car2")],
        )

        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS straight_runs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                run_number INTEGER NOT NULL UNIQUE,
                status TEXT NOT NULL DEFAULT 'in_progress'
                    CHECK (status IN ('in_progress', 'completed')),
                created_at TEXT NOT NULL,
                completed_at TEXT,
                car1_status TEXT CHECK (car1_status IN ('Completed', 'Foul')),
                car1_time_s REAL,
                car2_status TEXT CHECK (car2_status IN ('Completed', 'Foul')),
                car2_time_s REAL,
                winner TEXT
            )
            """
        )

        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS run_results (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                run_id INTEGER NOT NULL,
                car_id INTEGER NOT NULL CHECK (car_id IN (1, 2)),
                car_name TEXT NOT NULL,
                outcome_status TEXT NOT NULL CHECK (outcome_status IN ('Completed', 'Foul')),
                time_s REAL,
                created_at TEXT NOT NULL,
                UNIQUE (run_id, car_id),
                FOREIGN KEY (run_id) REFERENCES straight_runs(id) ON DELETE CASCADE,
                FOREIGN KEY (car_id) REFERENCES cars(id)
            )
            """
        )
        conn.commit()


def _get_or_create_active_run(conn: sqlite3.Connection, created_at: str) -> sqlite3.Row:
    """Return the active ('in_progress') run, or open the next run number."""
    row = conn.execute(
        """
        SELECT *
        FROM straight_runs
        WHERE status = 'in_progress'
        ORDER BY run_number ASC
        LIMIT 1
        """
    ).fetchone()

    if row is not None:
        return row

    last_row = conn.execute(
        "SELECT COALESCE(MAX(run_number), 0) AS max_run FROM straight_runs"
    ).fetchone()
    next_run_number = int(last_row["max_run"]) + 1

    conn.execute(
        """
        INSERT INTO straight_runs (run_number, status, created_at)
        VALUES (?, 'in_progress', ?)
        """,
        (next_run_number, created_at),
    )
    return conn.execute(
        "SELECT * FROM straight_runs WHERE run_number = ?",
        (next_run_number,),
    ).fetchone()


def _trim_old_runs(conn: sqlite3.Connection, max_runs: int = MAX_RUNS) -> None:
    """Keep at most max_runs most recent runs."""
    conn.execute(
        """
        DELETE FROM straight_runs
        WHERE id NOT IN (
            SELECT id
            FROM straight_runs
            ORDER BY run_number DESC
            LIMIT ?
        )
        """,
        (max_runs,),
    )


def record_car_result(
    car_id: int | str,
    status: str,
    time_s: Optional[float] = None,
    created_at: Optional[str] = None,
    winner: Optional[str] = None,
) -> dict[str, Any]:
    """
    Record a result for Car1 (id=1) or Car2 (id=2) on the current straight run.
    Regardless of 'Completed' or 'Foul', once both cars have results,
    the run is marked 'completed' and closed so subsequent results start a new run.
    """
    cid = _normalize_car_id(car_id)
    car_name = CAR_MAP[cid]
    normalized_status = _normalize_status(status)
    time_val = float(time_s) if time_s is not None else None
    ts = created_at or datetime.now().isoformat(timespec="seconds")
    normalized_winner = _normalize_winner(winner)

    with get_conn() as conn:
        active_run = _get_or_create_active_run(conn, ts)
        run_id = int(active_run["id"])
        run_number = int(active_run["run_number"])

        dup = conn.execute(
            "SELECT id FROM run_results WHERE run_id = ? AND car_id = ?",
            (run_id, cid),
        ).fetchone()
        if dup is not None:
            raise ValueError(
                f"Run {run_number} already recorded {car_name}; wait for the other car to finish the run."
            )

        conn.execute(
            """
            INSERT INTO run_results (run_id, car_id, car_name, outcome_status, time_s, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (run_id, cid, car_name, normalized_status, time_val, ts),
        )

        if cid == 1:
            conn.execute(
                """
                UPDATE straight_runs
                SET car1_status = ?, car1_time_s = ?, winner = COALESCE(?, winner)
                WHERE id = ?
                """,
                (normalized_status, time_val, normalized_winner, run_id),
            )
        else:
            conn.execute(
                """
                UPDATE straight_runs
                SET car2_status = ?, car2_time_s = ?, winner = COALESCE(?, winner)
                WHERE id = ?
                """,
                (normalized_status, time_val, normalized_winner, run_id),
            )

        current = conn.execute(
            "SELECT * FROM straight_runs WHERE id = ?",
            (run_id,),
        ).fetchone()

        run_completed = False
        if current["car1_status"] is not None and current["car2_status"] is not None:
            conn.execute(
                """
                UPDATE straight_runs
                SET status = 'completed', completed_at = ?
                WHERE id = ?
                """,
                (ts, run_id),
            )
            run_completed = True
            _trim_old_runs(conn, MAX_RUNS)

        conn.commit()

        final_run = conn.execute(
            "SELECT * FROM straight_runs WHERE id = ?",
            (run_id,),
        ).fetchone()

        return {
            "run_completed": run_completed,
            "run": dict(final_run),
        }


def set_run_winner(run_number: int, winner: Optional[str]) -> Optional[dict[str, Any]]:
    """Update winner decision for a specific run_number."""
    normalized_winner = _normalize_winner(winner)
    with get_conn() as conn:
        conn.execute(
            """
            UPDATE straight_runs
            SET winner = ?
            WHERE run_number = ?
            """,
            (normalized_winner, int(run_number)),
        )
        conn.commit()
        row = conn.execute(
            "SELECT * FROM straight_runs WHERE run_number = ?",
            (int(run_number),),
        ).fetchone()
    return dict(row) if row is not None else None


def get_runs(limit: int = MAX_RUNS) -> list[dict[str, Any]]:
    """Return straight runs ordered from oldest to newest."""
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT *
            FROM (
                SELECT *
                FROM straight_runs
                ORDER BY run_number DESC
                LIMIT ?
            )
            ORDER BY run_number ASC
            """,
            (limit,),
        ).fetchall()
    return [dict(r) for r in rows]


# Compatibility wrappers if an older caller uses add_lap / get_laps
def add_lap(
    car_name: str,
    lap_time_s: Optional[float] = None,
    speed_kmh: Optional[float] = None,
    status: str = "Completed",
    winner: Optional[str] = None,
) -> list[dict[str, Any]]:
    record_car_result(
        car_id=car_name,
        status=status,
        time_s=lap_time_s,
        winner=winner,
    )
    return get_runs()


def get_laps() -> list[dict[str, Any]]:
    return get_runs()
