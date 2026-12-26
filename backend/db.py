"""SQLite and file storage. The only module that knows table names and paths."""

import json
import os
import secrets
import sqlite3
from contextlib import contextmanager
from pathlib import Path

from backend import ROOT

SCHEMA = """
CREATE TABLE IF NOT EXISTS trips (
  id TEXT PRIMARY KEY,
  token TEXT NOT NULL,
  mode TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'uploading',
  track TEXT NOT NULL DEFAULT '[]'
);
CREATE TABLE IF NOT EXISTS photos (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id),
  file TEXT NOT NULL,
  taken_at INTEGER NOT NULL,
  lat REAL, lon REAL, accuracy_m REAL
);
CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id),
  authority TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  text TEXT NOT NULL,
  guide TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  ticket TEXT
);
CREATE TABLE IF NOT EXISTS spots (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id),
  photo_id TEXT NOT NULL REFERENCES photos(id),
  report_id TEXT REFERENCES reports(id) ON DELETE SET NULL,
  source TEXT NOT NULL,
  boxes TEXT NOT NULL,
  lat REAL, lon REAL, accuracy_m REAL,
  road_name TEXT,
  severity_ai TEXT,
  severity_final TEXT,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  answers TEXT NOT NULL DEFAULT '{}',
  authority TEXT
);
CREATE INDEX IF NOT EXISTS photos_trip ON photos(trip_id);
CREATE INDEX IF NOT EXISTS spots_trip ON spots(trip_id);
CREATE INDEX IF NOT EXISTS reports_trip ON reports(trip_id);
"""

JSON_COLUMNS = {"track", "boxes", "answers", "authority", "guide"}


def data_dir() -> Path:
    return ROOT / os.environ.get("DATA_DIR", "data")


def photo_path(file: str) -> Path:
    return data_dir() / "photos" / file


def crop_path(spot_id: str) -> Path:
    return data_dir() / "crops" / f"{spot_id}.jpg"


def new_id(prefix: str) -> str:
    return f"{prefix}_{secrets.token_hex(8)}"


@contextmanager
def connect():
    """One transaction: commit on success, roll back on error."""
    conn = sqlite3.connect(data_dir() / "app.db", timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        with conn:
            yield conn
    finally:
        conn.close()


def init() -> None:
    (data_dir() / "photos").mkdir(parents=True, exist_ok=True)
    (data_dir() / "crops").mkdir(parents=True, exist_ok=True)
    with connect() as conn:
        conn.executescript(SCHEMA)
        # An analysis cannot survive a restart. Mark it failed so it can be retried.
        conn.execute("UPDATE trips SET status = 'failed' WHERE status = 'analyzing'")


def _decode(row: sqlite3.Row) -> dict:
    return {
        key: json.loads(row[key]) if key in JSON_COLUMNS and row[key] is not None else row[key]
        for key in row.keys()
    }


def _encode(values: dict) -> dict:
    return {
        key: json.dumps(value) if key in JSON_COLUMNS and value is not None else value
        for key, value in values.items()
    }


# Table and column names below always come from our own code, never from a request.


def insert(conn, table: str, values: dict) -> None:
    values = _encode(values)
    columns = ", ".join(values)
    marks = ", ".join(f":{key}" for key in values)
    conn.execute(f"INSERT INTO {table} ({columns}) VALUES ({marks})", values)


def update(conn, table: str, row_id: str, values: dict) -> None:
    if values:
        columns = ", ".join(f"{key} = :{key}" for key in values)
        conn.execute(
            f"UPDATE {table} SET {columns} WHERE id = :row_id",
            {**_encode(values), "row_id": row_id},
        )


def delete(conn, table: str, row_id: str) -> None:
    conn.execute(f"DELETE FROM {table} WHERE id = ?", (row_id,))


def get(conn, table: str, row_id: str) -> dict | None:
    row = conn.execute(f"SELECT * FROM {table} WHERE id = ?", (row_id,)).fetchone()
    return _decode(row) if row else None


def for_trip(conn, table: str, trip_id: str) -> list[dict]:
    order = "taken_at, rowid" if table == "photos" else "rowid"
    rows = conn.execute(f"SELECT * FROM {table} WHERE trip_id = ? ORDER BY {order}", (trip_id,))
    return [_decode(row) for row in rows]


def start_analysis(conn, trip_id: str, track: list[dict]) -> bool:
    """Move the trip to 'analyzing'. False if it is already running or done."""
    cursor = conn.execute(
        "UPDATE trips SET status = 'analyzing', track = ? "
        "WHERE id = ? AND status IN ('uploading', 'failed')",
        (json.dumps(track), trip_id),
    )
    return cursor.rowcount == 1


def delete_ai_spots(conn, trip_id: str) -> None:
    conn.execute("DELETE FROM spots WHERE trip_id = ? AND source = 'ai'", (trip_id,))


def delete_drafts(conn, trip_id: str) -> None:
    """Drafts go stale when a spot changes. Sent reports are kept."""
    conn.execute("DELETE FROM reports WHERE trip_id = ? AND status = 'draft'", (trip_id,))


def public_spots(conn, limit: int) -> list[dict]:
    """Confirmed spots for the map: those the AI saw, and those in a sent report."""
    rows = conn.execute(
        "SELECT * FROM spots WHERE status = 'confirmed' AND lat IS NOT NULL "
        "AND (source = 'ai' OR severity_ai IS NOT NULL "
        "OR report_id IN (SELECT id FROM reports WHERE status = 'sent')) "
        "ORDER BY rowid DESC LIMIT ?",
        (limit,),
    )
    return [_decode(row) for row in rows]
