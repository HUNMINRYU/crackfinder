"""Stable source identity and duplicate-free photo persistence."""
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from io import BytesIO
from threading import Barrier
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from apps.api.main import create_app
from apps.api.models import StoredPhoto
from apps.edge.capture import main


@pytest.fixture
def jpeg():
    output = BytesIO()
    Image.new("RGB", (24, 16), (25, 80, 140)).save(output, format="JPEG")
    return output.getvalue()


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app(tmp_path / "identity.db")) as client:
        yield client


def inspection(client):
    return client.post("/inspections", json={"name": "Identity test", "source_mode": "live"}).json()["id"]


def metadata():
    return {"photo_id": str(uuid4()), "device_id": "jetson-test", "frame_id": 0,
            "captured_at": "2026-10-04T12:00:00+09:00", "camera_name": "SC-100"}


def send(client, inspection_id, params, jpeg):
    return client.post(f"/inspections/{inspection_id}/photos", params=params,
                       content=jpeg, headers={"Content-Type": "image/jpeg"})


def test_three_identical_uploads_return_one_unchanged_receipt(client, jpeg):
    inspection_id, params = inspection(client), metadata()
    responses = [send(client, inspection_id, params, jpeg) for _ in range(3)]
    assert [response.status_code for response in responses] == [201, 200, 200]
    saved = responses[0].json()
    assert saved["id"] == params["photo_id"]
    assert [response.json() for response in responses] == [saved] * 3
    assert client.get("/photos").json() == [saved]
    assert client.get(saved["image_url"]).content == jpeg


def test_new_photo_id_preserves_separate_capture_even_for_identical_bytes(client, jpeg):
    inspection_id, params = inspection(client), metadata()
    first = send(client, inspection_id, params, jpeg)
    second = send(client, inspection_id, params | {"photo_id": str(uuid4())}, jpeg)
    assert first.status_code == second.status_code == 201
    assert first.json()["id"] != second.json()["id"]
    assert len(client.get("/photos").json()) == 2


@pytest.mark.parametrize("changed", [
    {"device_id": "pi-test"}, {"device_id": "JETSON-TEST"}, {"frame_id": 1},
    {"captured_at": "2026-10-04T12:00:01+09:00"}, {"camera_name": "other-camera"},
])
def test_changed_metadata_conflicts_without_mutating_original(client, jpeg, changed):
    inspection_id, params = inspection(client), metadata()
    original = send(client, inspection_id, params, jpeg).json()
    assert send(client, inspection_id, params | changed, jpeg).status_code == 409
    assert client.get("/photos").json() == [original]
    assert client.get(original["image_url"]).content == jpeg


def test_different_jpeg_with_same_id_conflicts(client, jpeg):
    inspection_id, params = inspection(client), metadata()
    original = send(client, inspection_id, params, jpeg).json()
    output = BytesIO()
    Image.new("RGB", (24, 16), (200, 10, 20)).save(output, format="JPEG")
    assert send(client, inspection_id, params, output.getvalue()).status_code == 409
    assert client.get(original["image_url"]).content == jpeg


def test_same_photo_id_cannot_be_moved_to_another_inspection(client, jpeg):
    first, second, params = inspection(client), inspection(client), metadata()
    original = send(client, first, params, jpeg).json()
    assert send(client, second, params, jpeg).status_code == 409
    assert client.get("/photos", params={"inspection_id": second}).json() == []
    assert client.get("/photos", params={"inspection_id": first}).json() == [original]


def test_equivalent_timezones_return_original_receipt(client, jpeg):
    inspection_id, params = inspection(client), metadata()
    original = send(client, inspection_id, params, jpeg).json()
    retry = send(client, inspection_id, params | {"captured_at": "2026-10-04T03:00:00Z"}, jpeg)
    assert retry.status_code == 200 and retry.json() == original


def test_duplicate_remains_duplicate_after_restart(tmp_path, jpeg):
    db = tmp_path / "restart.db"
    params = metadata()
    with TestClient(create_app(db)) as first:
        inspection_id = inspection(first)
        original = send(first, inspection_id, params, jpeg).json()
    with TestClient(create_app(db)) as second:
        retry = send(second, inspection_id, params, jpeg)
        assert retry.status_code == 200 and retry.json() == original
        assert second.get("/photos").json() == [original]


def test_concurrent_duplicates_across_app_instances_store_once(tmp_path, jpeg):
    db = tmp_path / "concurrent.db"
    params, barrier = metadata(), Barrier(3)
    with TestClient(create_app(db)) as first, TestClient(create_app(db)) as second:
        inspection_id = inspection(first)
        clients = [first, second, first]

        def submit(index):
            barrier.wait(timeout=5)
            return send(clients[index], inspection_id, params, jpeg)

        with ThreadPoolExecutor(max_workers=3) as pool:
            responses = list(pool.map(submit, range(3)))
        assert sorted(response.status_code for response in responses) == [200, 200, 201]
        assert len({json.dumps(response.json(), sort_keys=True) for response in responses}) == 1
        assert len(first.get("/photos").json()) == 1


def test_legacy_photo_keeps_unknown_device_and_original_image(client, jpeg):
    inspection_id, photo_id = inspection(client), uuid4()
    legacy = StoredPhoto(id=photo_id, inspection_id=inspection_id,
                         captured_at=datetime(2026, 10, 4, tzinfo=timezone.utc),
                         received_at=datetime(2026, 10, 4, tzinfo=timezone.utc),
                         width=24, height=16, size_bytes=len(jpeg), image_url=f"/photos/{photo_id}/image")
    with client.app.state.store.connect() as db:
        db.execute("INSERT INTO photos(photo_id, inspection_id, body, image) VALUES (?, ?, ?, ?)",
                   (str(photo_id), inspection_id, legacy.model_dump_json(exclude={"device_id"}), jpeg))
    saved = client.get("/photos").json()[0]
    assert saved["device_id"] is None and saved["id"] == str(photo_id)
    assert client.get(saved["image_url"]).content == jpeg


@pytest.mark.parametrize("field,value", [
    ("device_id", ""), ("device_id", " "), ("device_id", "-jetson"), ("device_id", "장치"),
    ("device_id", "jetson/test"), ("device_id", "a" * 65), ("device_id", "jetson\n"),
    ("photo_id", "not-a-uuid"),
])
def test_invalid_identity_is_rejected(client, jpeg, field, value):
    assert send(client, inspection(client), metadata() | {field: value}, jpeg).status_code == 422
    assert client.get("/photos").json() == []


@pytest.mark.parametrize("missing", ["device_id", "photo_id"])
def test_identity_fields_are_required(client, jpeg, missing):
    params = metadata()
    del params[missing]
    assert send(client, inspection(client), params, jpeg).status_code == 422


@pytest.mark.parametrize("value", ["", "-device", "장치", "a" * 65])
def test_cli_rejects_bad_device_before_capture(value, monkeypatch):
    def unexpected_capture(*args):
        pytest.fail("invalid identity must not access camera")

    monkeypatch.setattr("apps.edge.capture.capture", unexpected_capture)
    with pytest.raises(SystemExit) as exc:
        main(["--ssh-target", "tester@jetson", "--device-id", value])
    assert exc.value.code == 2
