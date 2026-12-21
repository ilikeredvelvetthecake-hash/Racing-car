from pathlib import Path
import sqlite3

DB_PATH = Path(__file__).resolve().parent / "race_laps.db"

conn = sqlite3.connect(DB_PATH)
cur = conn.cursor()

tables = [
    r[0]
    for r in cur.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name != 'sqlite_sequence'"
    ).fetchall()
]
print("Tables:", tables)

for t in tables:
    cur.execute(f"DELETE FROM {t}")

conn.commit()
conn.close()
print("Done clearing old rows.")
