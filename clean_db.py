import sqlite3

conn = sqlite3.connect("race_laps.db")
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