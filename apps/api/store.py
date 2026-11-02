"""SQLite persistence; original event payload remains immutable for retries."""
import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from threading import Lock
from uuid import uuid4
from apps.api.models import SCENE_CLASSES, AnalysisFailure, InferenceStatus, StoredPhoto


def now():
    return datetime.now(timezone.utc).isoformat()


def presented(body):
    """Derived on read so older stored events get it too; scene classes need no defect review."""
    defects = sum(d["class_id"] not in SCENE_CLASSES for d in body["detections"])
    return {**body, "defect_count": defects}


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
                CREATE TABLE IF NOT EXISTS photos (
                    seq INTEGER PRIMARY KEY AUTOINCREMENT,
                    photo_id TEXT UNIQUE NOT NULL,
                    inspection_id TEXT NOT NULL REFERENCES inspections(id),
                    body TEXT NOT NULL,
                    image BLOB NOT NULL
                );
                CREATE INDEX IF NOT EXISTS photos_inspection ON photos(inspection_id, seq);
                CREATE TABLE IF NOT EXISTS photo_analysis (
                    photo_id TEXT PRIMARY KEY REFERENCES photos(photo_id),
                    status TEXT NOT NULL,
                    model_version TEXT NOT NULL,
                    error TEXT,
                    updated_at TEXT NOT NULL
                );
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

    def update_inspection(self, inspection_id, changes):
        with self.lock, self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT body FROM inspections WHERE id=?", (inspection_id,)).fetchone()
            if row is None:
                raise KeyError(inspection_id)
            body = {**json.loads(row[0]), **changes}
            db.execute("UPDATE inspections SET body=? WHERE id=?", (canonical(body), inspection_id))
            return body

    def delete_inspection(self, inspection_id):
        with self.lock, self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            if db.execute("SELECT 1 FROM inspections WHERE id=?", (inspection_id,)).fetchone() is None:
                raise KeyError(inspection_id)
            db.execute("DELETE FROM photo_analysis WHERE photo_id IN (SELECT photo_id FROM photos WHERE inspection_id=?)",
                       (inspection_id,))
            db.execute("DELETE FROM photos WHERE inspection_id=?", (inspection_id,))
            db.execute("DELETE FROM events WHERE inspection_id=?", (inspection_id,))
            db.execute("DELETE FROM inspections WHERE id=?", (inspection_id,))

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
            return [presented(json.loads(row[0])) for row in rows]

    def insert_event(self, payload):
        original = canonical(payload)
        with self.lock, self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            existing = db.execute("SELECT original, body FROM events WHERE event_id=?", (payload["event_id"],)).fetchone()
            if existing:
                if existing[0] != original:
                    raise FileExistsError("event_id already exists with a different payload")
                return presented(json.loads(existing[1])), False
            row = db.execute("SELECT body FROM inspections WHERE id=?", (payload["inspection_id"],)).fetchone()
            if not row:
                raise ValueError("inspection_id does not exist")
            if json.loads(row[0])["source_mode"] != payload["source_mode"]:
                raise ValueError("source_mode must match inspection")
            photo_id = payload.get("photo_id")
            if photo_id is not None:
                photo = db.execute("SELECT inspection_id FROM photos WHERE photo_id=?", (photo_id,)).fetchone()
                if photo is None or photo[0] != payload["inspection_id"]:
                    raise ValueError("photo_id must name a stored photo of the same inspection")
            body = {**payload, "review": {"decision": "pending", "note": ""}, "received_at": now()}
            db.execute("INSERT INTO events(event_id, inspection_id, original, body) VALUES (?, ?, ?, ?)",
                       (payload["event_id"], payload["inspection_id"], original, canonical(body)))
            if photo_id is not None:
                db.execute("INSERT OR REPLACE INTO photo_analysis VALUES (?, 'done', ?, NULL, ?)",
                           (photo_id, payload["model_version"], body["received_at"]))
            return presented(body), True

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
            return presented(body), changed

    def insert_photo(self, photo: StoredPhoto, image: bytes) -> tuple[StoredPhoto, bool]:
        """Atomically retain one immutable receipt for each client photo ID."""
        with self.lock, self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            existing = db.execute("SELECT body, image FROM photos WHERE photo_id=?",
                                  (str(photo.id),)).fetchone()
            if existing is not None:
                stored = StoredPhoto.model_validate_json(existing[0])
                if (stored.model_dump(exclude={"received_at"}) != photo.model_dump(exclude={"received_at"})
                        or existing[1] != image):
                    raise FileExistsError("photo_id already exists with a different payload")
                return stored, False
            row = db.execute("SELECT body FROM inspections WHERE id=?",
                             (str(photo.inspection_id),)).fetchone()
            if row is None:
                raise KeyError(str(photo.inspection_id))
            if json.loads(row[0])["source_mode"] != photo.source_mode:
                raise ValueError("photos require a live inspection")
            db.execute("INSERT INTO photos(photo_id, inspection_id, body, image) VALUES (?, ?, ?, ?)",
                       (str(photo.id), str(photo.inspection_id), photo.model_dump_json(), image))
        return photo, True

    def photos(self, inspection_id: str | None, limit: int,
               status: InferenceStatus | None = None) -> list[StoredPhoto]:
        """Upload receipts stay immutable; the current analysis status is joined on read."""
        with self.connect() as db:
            rows = db.execute(
                """SELECT p.body, COALESCE(a.status, 'not_run') FROM photos p
                   LEFT JOIN photo_analysis a ON a.photo_id = p.photo_id
                   WHERE (?1 IS NULL OR p.inspection_id = ?1)
                     AND (?2 IS NULL OR COALESCE(a.status, 'not_run') = ?2)
                   ORDER BY p.seq DESC LIMIT ?3""",
                (inspection_id, status, limit))
            return [StoredPhoto.model_validate_json(body).model_copy(update={"inference_status": current})
                    for body, current in rows]

    def mark_analysis_failed(self, photo_id: str, failure: AnalysisFailure) -> dict[str, str]:
        """Record a failed analysis; a photo that already has a stored result keeps it."""
        with self.lock, self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            if db.execute("SELECT 1 FROM photos WHERE photo_id=?", (photo_id,)).fetchone() is None:
                raise KeyError(photo_id)
            current = db.execute("SELECT status FROM photo_analysis WHERE photo_id=?", (photo_id,)).fetchone()
            if current is not None and current[0] == "done":
                raise FileExistsError("photo already has an analysis result")
            updated_at = now()
            db.execute("INSERT OR REPLACE INTO photo_analysis VALUES (?, 'failed', ?, ?, ?)",
                       (photo_id, failure.model_version, failure.error, updated_at))
        return {"photo_id": photo_id, "status": "failed", "model_version": failure.model_version,
                "error": failure.error, "updated_at": updated_at}

    def photo_image(self, photo_id: str) -> bytes:
        with self.connect() as db:
            row = db.execute("SELECT image FROM photos WHERE photo_id=?", (photo_id,)).fetchone()
            if row is None:
                raise KeyError(photo_id)
            return bytes(row[0])
