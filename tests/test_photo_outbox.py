"""Durable pending photos, verified receipts, and retry-safe real uploads."""
import json
import sqlite3
import subprocess
import sys
from dataclasses import replace
from datetime import datetime, timedelta, timezone
from io import BytesIO
from pathlib import Path
from uuid import UUID, uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from apps.api.main import create_app
from apps.api.models import PhotoInput, StoredPhoto
from apps.edge.capture import upload
from apps.edge.outbox import (
    OutboxFull, OutboxLimits, OutboxStatus, PendingPhoto, PhotoOutbox, ReceiptMismatch,
)


@pytest.fixture
def photos() -> tuple[PendingPhoto, PendingPhoto]:
    result = []
    for index, color in enumerate([(200, 20, 30), (20, 200, 30)]):
        output = BytesIO()
        Image.new("RGB", (16 + index, 12), color).save(output, format="JPEG")
        result.append(PendingPhoto(
            inspection_id=uuid4(),
            metadata=PhotoInput(
                photo_id=uuid4(), device_id=f"origin-{index}",
                captured_at=datetime(2026, 10, 4, 12 - index, tzinfo=timezone(timedelta(hours=9))),
                frame_id=20 - index, camera_name=f"camera-{index}",
            ),
            jpeg=output.getvalue(),
        ))
    return tuple(result)


def receipt(photo: PendingPhoto) -> StoredPhoto:
    return StoredPhoto(
        id=photo.metadata.photo_id, inspection_id=photo.inspection_id,
        device_id=photo.metadata.device_id, captured_at=photo.metadata.captured_at,
        frame_id=photo.metadata.frame_id, camera_name=photo.metadata.camera_name,
        received_at=datetime(2026, 10, 5, tzinfo=timezone.utc),
        width=16, height=12, size_bytes=len(photo.jpeg),
        image_url=f"/photos/{photo.metadata.photo_id}/image",
    )


def test_new_outbox_is_empty(tmp_path):
    queue = PhotoOutbox(tmp_path / "queue.db")
    assert queue.first() is None
    assert queue.status() == OutboxStatus(count=0, bytes=0)


def test_fifo_and_origin_survive_new_instances(tmp_path, photos):
    path = tmp_path / "queue.db"
    first, second = photos
    queue = PhotoOutbox(path)
    queue.put(first)
    queue.put(second)
    reopened = PhotoOutbox(path)
    assert reopened.first() == first
    assert reopened.first() == first
    assert reopened.status() == OutboxStatus(count=2, bytes=len(first.jpeg) + len(second.jpeg))
    reopened.acknowledge(receipt(first))
    assert PhotoOutbox(path).first() == second
    assert PhotoOutbox(path).status() == OutboxStatus(count=1, bytes=len(second.jpeg))


def test_queue_survives_writer_and_reader_process_exits(tmp_path, photos):
    photo = photos[0]
    path = tmp_path / "queue.db"
    payload = json.dumps({
        "inspection_id": str(photo.inspection_id),
        "metadata": photo.metadata.model_dump(mode="json"), "jpeg": photo.jpeg.hex(),
    })
    writer = """
import json, sys
from pathlib import Path
from uuid import UUID
from apps.api.models import PhotoInput
from apps.edge.outbox import PendingPhoto, PhotoOutbox
data = json.loads(sys.stdin.read())
PhotoOutbox(Path(sys.argv[1])).put(PendingPhoto(
    inspection_id=UUID(data["inspection_id"]),
    metadata=PhotoInput.model_validate(data["metadata"]), jpeg=bytes.fromhex(data["jpeg"])))
"""
    reader = """
import json, sys
from pathlib import Path
from apps.edge.outbox import PhotoOutbox
photo = PhotoOutbox(Path(sys.argv[1])).first()
print(json.dumps({"inspection_id": str(photo.inspection_id),
    "metadata": photo.metadata.model_dump(mode="json"), "jpeg": photo.jpeg.hex()}))
"""
    for code in [writer, reader]:
        completed = subprocess.run(
            [sys.executable, "-c", code, str(path)], input=payload,
            text=True, capture_output=True, check=True, timeout=15,
            cwd=Path(__file__).resolve().parents[1],
        )
    assert json.loads(completed.stdout) == json.loads(payload)
    assert PhotoOutbox(path).first() == photo


@pytest.mark.parametrize("replacement", ["identical", "jpeg", "metadata"])
def test_duplicate_id_never_replaces_original(tmp_path, photos, replacement):
    first, second = photos
    queue = PhotoOutbox(tmp_path / "queue.db")
    queue.put(first)
    duplicates = {
        "identical": first,
        "jpeg": replace(first, jpeg=second.jpeg),
        "metadata": replace(first, inspection_id=second.inspection_id,
                            metadata=second.metadata.model_copy(update={"photo_id": first.metadata.photo_id})),
    }
    with pytest.raises(sqlite3.IntegrityError):
        queue.put(duplicates[replacement])
    assert queue.first() == first
    assert queue.status() == OutboxStatus(count=1, bytes=len(first.jpeg))


@pytest.mark.parametrize("changed", [
    {"id": uuid4()}, {"inspection_id": uuid4()},
    {"device_id": "other-origin"}, {"device_id": None},
    {"captured_at": datetime(2026, 10, 4, tzinfo=timezone.utc)},
    {"frame_id": 999}, {"camera_name": "other-camera"}, {"size_bytes": 1},
])
def test_mismatched_receipt_preserves_original(tmp_path, photos, changed):
    path = tmp_path / "queue.db"
    queue = PhotoOutbox(path)
    queue.put(photos[0])
    queue.put(photos[1])
    invalid = receipt(photos[0]).model_copy(update=changed)
    with pytest.raises(ReceiptMismatch):
        queue.acknowledge(invalid)
    reopened = PhotoOutbox(path)
    assert reopened.first() == photos[0]
    assert reopened.status() == OutboxStatus(count=2, bytes=sum(len(photo.jpeg) for photo in photos))


def test_unknown_receipt_does_not_create_pending_photo(tmp_path, photos):
    queue = PhotoOutbox(tmp_path / "queue.db")
    with pytest.raises(ReceiptMismatch):
        queue.acknowledge(receipt(photos[0]))
    assert queue.first() is None
    assert queue.status() == OutboxStatus(count=0, bytes=0)


def test_equivalent_receipt_timezone_can_acknowledge(tmp_path, photos):
    queue = PhotoOutbox(tmp_path / "queue.db")
    photo = photos[0]
    queue.put(photo)
    equivalent = receipt(photo).model_copy(update={
        "captured_at": photo.metadata.captured_at.astimezone(timezone.utc),
    })
    queue.acknowledge(equivalent)
    assert queue.first() is None
    assert queue.status() == OutboxStatus(count=0, bytes=0)


@pytest.mark.parametrize("limit", ["count", "bytes"])
@pytest.mark.parametrize("preflight", [False, True])
def test_full_queue_rejects_without_discarding_old_photos(tmp_path, photos, limit, preflight):
    first, second = photos
    limits = {
        "count": OutboxLimits(max_photos=1),
        "bytes": OutboxLimits(max_bytes=len(first.jpeg) + len(second.jpeg) - 1),
    }
    path = tmp_path / "queue.db"
    queue = PhotoOutbox(path, limits[limit])
    queue.put(first)
    with pytest.raises(OutboxFull):
        if preflight:
            queue.ensure_capacity(len(second.jpeg))
        else:
            queue.put(second)
    assert PhotoOutbox(path).first() == first
    assert queue.status() == OutboxStatus(count=1, bytes=len(first.jpeg))


def test_capacity_preflight_accepts_exact_boundary_without_reserving(tmp_path, photos):
    photo = photos[0]
    queue = PhotoOutbox(tmp_path / "queue.db", OutboxLimits(max_photos=1, max_bytes=len(photo.jpeg)))
    queue.ensure_capacity(len(photo.jpeg))
    queue.ensure_capacity(len(photo.jpeg))
    assert queue.status() == OutboxStatus(count=0, bytes=0)
    queue.put(photo)
    assert queue.first() == photo
    assert queue.status() == OutboxStatus(count=1, bytes=len(photo.jpeg))


def test_oversized_photo_rejected_even_when_queue_empty(tmp_path, photos):
    photo = photos[0]
    queue = PhotoOutbox(tmp_path / "queue.db", OutboxLimits(max_bytes=len(photo.jpeg) - 1))
    with pytest.raises(OutboxFull):
        queue.put(photo)
    assert queue.first() is None
    assert queue.status() == OutboxStatus(count=0, bytes=0)


def test_real_server_receipt_drains_only_matching_photo(tmp_path, photos):
    queue = PhotoOutbox(tmp_path / "queue.db")
    with TestClient(create_app(tmp_path / "api.db")) as api:
        inspection_id = UUID(api.post("/inspections", json={"name": "Outbox", "source_mode": "live"}).json()["id"])
        first = replace(photos[0], inspection_id=inspection_id)
        queue.put(first)
        queue.put(photos[1])
        saved = upload(api, first.inspection_id, (first.metadata, first.jpeg))
        queue.acknowledge(saved)
        assert queue.first() == photos[1]
        assert queue.status() == OutboxStatus(count=1, bytes=len(photos[1].jpeg))
        assert api.get(saved.image_url).content == first.jpeg


def test_lost_response_retry_keeps_one_server_row_and_original_receipt(tmp_path, photos):
    path = tmp_path / "queue.db"
    queue = PhotoOutbox(path)
    responses = []
    with TestClient(create_app(tmp_path / "api.db")) as api:
        inspection_id = UUID(api.post("/inspections", json={"name": "Retry", "source_mode": "live"}).json()["id"])
        photo = replace(photos[0], inspection_id=inspection_id)
        queue.put(photo)

        def forward(request):
            response = api.request(request.method, str(request.url),
                                   content=request.content, headers=request.headers)
            responses.append(response.json())
            if len(responses) == 1:
                raise httpx.ReadError("response lost after server commit", request=request)
            return httpx.Response(response.status_code, content=response.content, headers=response.headers)

        with httpx.Client(transport=httpx.MockTransport(forward), base_url="http://testserver") as client:
            with pytest.raises(httpx.ReadError):
                upload(client, photo.inspection_id, (photo.metadata, photo.jpeg))
            restarted = PhotoOutbox(path)
            pending = restarted.first()
            assert pending is not None
            assert pending == photo
            saved = upload(client, pending.inspection_id, (pending.metadata, pending.jpeg))
            restarted.acknowledge(saved)
        assert responses == [responses[0], responses[0]]
        assert saved.model_dump(mode="json") == responses[0]
        assert api.get("/photos").json() == [responses[0]]
        assert api.get(saved.image_url).content == photo.jpeg
        assert PhotoOutbox(path).first() is None
        assert PhotoOutbox(path).status() == OutboxStatus(count=0, bytes=0)
