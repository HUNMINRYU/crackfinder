"""SQLite persistence; original event payload remains immutable for retries."""
import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from threading import Lock
from uuid import uuid4


def now():
    return datetime.now(timezone.utc).isoformat()


def canonical(data):
    return json.dumps(data, sort_keys=True, separators=(",", ":"), allow_nan=False)


class Store:
    def __init__(self, filename):
        self.filename = str(filename)
        self.lock = Lock()
        Path(self.filename).parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS inspections (id TEXT PRIMARY KEY, body TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS events (
                    seq INTEGER PRIMARY KEY AUTOINCREMENT,
                    event_id TEXT UNIQUE NOT NULL,
                    inspection_id TEXT NOT NULL REFERENCES inspections(id),
                    original TEXT NOT NULL, body TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS events_inspection ON events(inspection_id, seq);
            """)

    @contextmanager
    def connect(self):
        db = sqlite3.connect(self.filename, timeout=5)
        db.execute("PRAGMA foreign_keys=ON")
        try:
            with db:
                yield db
        finally:
            db.close()

    def create_inspection(self, data):
        body = {"id": str(uuid4()), **data, "status": "active", "created_at": now()}
        with self.connect() as db:
            db.execute("INSERT INTO inspections VALUES (?, ?)", (body["id"], canonical(body)))
        return body

    def inspections(self, limit):
        with self.connect() as db:
            return [json.loads(row[0]) for row in db.execute(
                "SELECT body FROM inspections ORDER BY rowid DESC LIMIT ?", (limit,))]

    def events(self, inspection_id, limit):
        with self.connect() as db:
            if inspection_id is None:
                rows = db.execute("SELECT body FROM events ORDER BY seq DESC LIMIT ?", (limit,))
            else:
                rows = db.execute("SELECT body FROM events WHERE inspection_id=? ORDER BY seq DESC LIMIT ?", (inspection_id, limit))
            return [json.loads(row[0]) for row in rows]

    def insert_event(self, payload):
        original = canonical(payload)
        with self.lock, self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            existing = db.execute("SELECT original, body FROM events WHERE event_id=?", (payload["event_id"],)).fetchone()
            if existing:
                if existing[0] != original:
                    raise FileExistsError("event_id already exists with a different payload")
                return json.loads(existing[1]), False
            row = db.execute("SELECT body FROM inspections WHERE id=?", (payload["inspection_id"],)).fetchone()
            if not row:
                raise ValueError("inspection_id does not exist")
            if json.loads(row[0])["source_mode"] != payload["source_mode"]:
                raise ValueError("source_mode must match inspection")
            body = {**payload, "review": {"decision": "pending", "note": ""}, "received_at": now()}
            db.execute("INSERT INTO events(event_id, inspection_id, original, body) VALUES (?, ?, ?, ?)",
                       (payload["event_id"], payload["inspection_id"], original, canonical(body)))
            return body, True

    def review(self, event_id, review):
        with self.lock, self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT body FROM events WHERE event_id=?", (event_id,)).fetchone()
            if not row:
                raise KeyError(event_id)
            body = json.loads(row[0])
            changed = body["review"] != review
            body["review"] = review
            db.execute("UPDATE events SET body=? WHERE event_id=?", (canonical(body), event_id))
            return body, changed
