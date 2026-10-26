"""Durable pending JPEGs on the capture controller, separate from the API DB."""
import sqlite3
from collections.abc import Generator
from contextlib import closing, contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Final
from uuid import UUID

from apps.api.models import PhotoInput, StoredPhoto


@dataclass(frozen=True, slots=True)
class PendingPhoto:
    inspection_id: UUID
    metadata: PhotoInput
    jpeg: bytes


@dataclass(frozen=True, slots=True)
class OutboxLimits:
    max_photos: int = 1000
    max_bytes: int = 256 * 1024 * 1024


@dataclass(frozen=True, slots=True)
class OutboxStatus:
    count: int
    bytes: int


_DEFAULT_LIMITS: Final = OutboxLimits()


class OutboxFull(Exception):
    """Capacity failure; exception traceback state remains mutable."""

    def __init__(self, path: Path) -> None:
        self.path: Path = path
        super().__init__(f"outbox capacity reached: {path}; flush pending photos before capturing")


class ReceiptMismatch(Exception):
    """Rejected acknowledgement with normal mutable exception traceback state."""

    def __init__(self, photo_id: UUID) -> None:
        self.photo_id: UUID = photo_id
        super().__init__(f"receipt does not match pending photo: {photo_id}")


def _pending_photo(row: sqlite3.Row) -> PendingPhoto:
    inspection_id: str = row["inspection_id"]
    metadata: str = row["metadata"]
    jpeg: bytes = row["jpeg"]
    return PendingPhoto(
        inspection_id=UUID(inspection_id),
        metadata=PhotoInput.model_validate_json(metadata),
        jpeg=jpeg,
    )


def _status(db: sqlite3.Connection) -> OutboxStatus:
    row: sqlite3.Row = db.execute(
        "SELECT COUNT(*) AS count, COALESCE(SUM(LENGTH(jpeg)), 0) AS bytes FROM pending_photos"
    ).fetchone()
    count: int = row["count"]
    size: int = row["bytes"]
    return OutboxStatus(count=count, bytes=size)


class PhotoOutbox:
    """Commit original bytes and identity before uploading; never replace a row."""

    def __init__(self, path: Path, limits: OutboxLimits = _DEFAULT_LIMITS) -> None:
        self.path: Path = path
        self.limits: OutboxLimits = limits
        path.parent.mkdir(parents=True, exist_ok=True)
        with self._connection() as db:
            _ = db.execute(
                """CREATE TABLE IF NOT EXISTS pending_photos (
                    sequence INTEGER PRIMARY KEY AUTOINCREMENT,
                    photo_id TEXT NOT NULL UNIQUE,
                    inspection_id TEXT NOT NULL,
                    metadata TEXT NOT NULL,
                    jpeg BLOB NOT NULL
                )"""
            )

    @contextmanager
    def _connection(self) -> Generator[sqlite3.Connection, None, None]:
        """Close each SQLite connection, including on transaction failure."""
        with closing(sqlite3.connect(self.path, timeout=5)) as db:
            db.row_factory = sqlite3.Row
            _ = db.execute("PRAGMA synchronous=FULL")
            with db:
                yield db

    def _check_capacity(self, db: sqlite3.Connection, incoming_bytes: int) -> None:
        status = _status(db)
        if status.count >= self.limits.max_photos or status.bytes + incoming_bytes > self.limits.max_bytes:
            raise OutboxFull(self.path)

    def ensure_capacity(self, incoming_bytes: int) -> None:
        """Check worst-case headroom before requesting the next capture."""
        with self._connection() as db:
            self._check_capacity(db, incoming_bytes)

    def put(self, photo: PendingPhoto) -> None:
        with self._connection() as db:
            _ = db.execute("BEGIN IMMEDIATE")
            self._check_capacity(db, len(photo.jpeg))
            _ = db.execute(
                "INSERT INTO pending_photos(photo_id, inspection_id, metadata, jpeg) VALUES (?, ?, ?, ?)",
                (str(photo.metadata.photo_id), str(photo.inspection_id),
                 photo.metadata.model_dump_json(), photo.jpeg),
            )

    def first(self) -> PendingPhoto | None:
        with self._connection() as db:
            row: sqlite3.Row | None = db.execute("SELECT * FROM pending_photos ORDER BY sequence LIMIT 1").fetchone()
        return _pending_photo(row) if row is not None else None

    def status(self) -> OutboxStatus:
        with self._connection() as db:
            return _status(db)

    def acknowledge(self, receipt: StoredPhoto) -> None:
        """Remove only a matching API receipt; a lost response leaves the row."""
        with self._connection() as db:
            _ = db.execute("BEGIN IMMEDIATE")
            row: sqlite3.Row | None = db.execute(
                "SELECT * FROM pending_photos WHERE photo_id = ?", (str(receipt.id),)
            ).fetchone()
            if row is None:
                raise ReceiptMismatch(receipt.id)
            photo = _pending_photo(row)
            expected = (
                photo.metadata.photo_id, photo.inspection_id, photo.metadata.device_id,
                photo.metadata.captured_at, photo.metadata.frame_id,
                photo.metadata.camera_name, len(photo.jpeg),
            )
            actual = (
                receipt.id, receipt.inspection_id, receipt.device_id, receipt.captured_at,
                receipt.frame_id, receipt.camera_name, receipt.size_bytes,
            )
            if actual != expected:
                raise ReceiptMismatch(receipt.id)
            _ = db.execute("DELETE FROM pending_photos WHERE photo_id = ?", (str(receipt.id),))
