from datetime import datetime, timezone
from io import BytesIO
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from apps.api.main import create_app
from apps.api.models import PhotoInput
from apps.api.photos import MAX_PHOTO_BYTES
from apps.edge.capture import main, upload


@pytest.fixture
def jpeg():
    output = BytesIO()
    Image.new("RGB", (32, 24), (30, 140, 80)).save(output, format="JPEG")
    return output.getvalue()


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app(tmp_path / "photos.db")) as client:
        yield client


def live_inspection(client):
    return client.post("/inspections", json={"name": "Camera test", "source_mode": "live"}).json()["id"]


def post_photo(client, inspection_id, jpeg, **params):
    metadata = {"photo_id": str(uuid4()), "device_id": "jetson-test",
                "captured_at": "2026-10-04T12:00:00+09:00", "frame_id": 0, "camera_name": "SC-100"}
    return client.post(f"/inspections/{inspection_id}/photos", params=metadata | params,
                       content=jpeg, headers={"Content-Type": "image/jpeg"})


def test_photo_is_stored_without_fabricated_detection(client, jpeg):
    inspection_id = live_inspection(client)
    response = post_photo(client, inspection_id, jpeg)
    assert response.status_code == 201
    saved = response.json()
    assert (saved["width"], saved["height"], saved["size_bytes"]) == (32, 24, len(jpeg))
    assert saved["source_mode"] == "live" and saved["inference_status"] == "not_run"
    assert saved["camera_name"] == "SC-100" and saved["inspection_id"] == inspection_id
    assert saved["device_id"] == "jetson-test"
    image = client.get(saved["image_url"])
    assert image.status_code == 200 and image.content == jpeg
    assert image.headers["content-type"] == "image/jpeg"
    assert image.headers["x-content-type-options"] == "nosniff"
    assert client.get("/events").json() == []


def test_photo_persists_with_image_after_restart(tmp_path, jpeg):
    db = tmp_path / "persistent.db"
    with TestClient(create_app(db)) as first:
        inspection_id = live_inspection(first)
        saved = post_photo(first, inspection_id, jpeg).json()
    with TestClient(create_app(db)) as second:
        assert second.get("/photos", params={"inspection_id": inspection_id}).json() == [saved]
        assert second.get(saved["image_url"]).content == jpeg


def test_photo_filter_and_order(client, jpeg):
    first = live_inspection(client)
    other = live_inspection(client)
    older = post_photo(client, first, jpeg, frame_id=1).json()
    newer = post_photo(client, first, jpeg, frame_id=2).json()
    post_photo(client, other, jpeg)
    assert client.get("/photos", params={"inspection_id": first}).json() == [newer, older]
    assert client.get("/photos", params={"inspection_id": first, "limit": 1}).json() == [newer]


@pytest.mark.parametrize("value", [b"", b"<html>not a photo</html>", b"\xff\xd8\xff", b"not jpeg"])
def test_invalid_image_is_not_stored(client, value):
    inspection_id = live_inspection(client)
    assert post_photo(client, inspection_id, value).status_code == 422
    assert client.get("/photos").json() == []


def test_truncated_jpeg_is_rejected(client, jpeg):
    assert post_photo(client, live_inspection(client), jpeg[:-20]).status_code == 422


def test_png_cannot_masquerade_as_jpeg(client):
    output = BytesIO()
    Image.new("RGB", (2, 2)).save(output, format="PNG")
    assert post_photo(client, live_inspection(client), output.getvalue()).status_code == 422


def test_large_upload_is_rejected(client):
    assert post_photo(client, live_inspection(client), b"x" * (MAX_PHOTO_BYTES + 1)).status_code == 413
    assert client.get("/photos").json() == []


def test_excessive_pixel_count_is_rejected(client):
    output = BytesIO()
    Image.new("L", (4001, 4000)).save(output, format="JPEG")
    assert post_photo(client, live_inspection(client), output.getvalue()).status_code == 422


def test_photo_requires_live_existing_inspection(client, jpeg):
    mock_id = client.post("/inspections", json={"name": "Mock", "source_mode": "mock"}).json()["id"]
    assert post_photo(client, mock_id, jpeg).status_code == 422
    assert post_photo(client, str(uuid4()), jpeg).status_code == 404
    assert client.get("/photos").json() == []


@pytest.mark.parametrize("params", [
    {"captured_at": "2026-10-04T12:00:00"}, {"captured_at": "1234567"},
    {"captured_at": "invalid"}, {"frame_id": -1}, {"frame_id": "1.2"}, {"camera_name": " "},
])
def test_photo_metadata_is_validated(client, jpeg, params):
    assert post_photo(client, live_inspection(client), jpeg, **params).status_code == 422


def test_photo_media_type_and_lookup_validation(client, jpeg):
    inspection_id = live_inspection(client)
    response = client.post(f"/inspections/{inspection_id}/photos",
                           params={"photo_id": str(uuid4()), "device_id": "jetson-test",
                                   "captured_at": "2026-10-04T12:00:00Z"},
                           content=jpeg, headers={"Content-Type": "text/plain"})
    assert response.status_code == 415
    assert client.get(f"/photos/{uuid4()}/image").status_code == 404
    assert client.get("/photos/not-a-uuid/image").status_code == 422
    assert client.get("/photos?limit=201").status_code == 422


def test_edge_upload_uses_real_api_contract(client, jpeg):
    inspection_id = UUID(live_inspection(client))
    metadata = PhotoInput(photo_id=uuid4(), device_id="jetson-test",
                          captured_at=datetime(2026, 10, 4, tzinfo=timezone.utc),
                          camera_name="SC-100", frame_id=4)
    saved = upload(client, inspection_id, (metadata, jpeg))
    assert saved.frame_id == 4 and client.get(saved.image_url).content == jpeg
    assert saved.id == metadata.photo_id and saved.device_id == metadata.device_id


def test_openapi_describes_binary_photo_upload(client):
    operation = client.get("/openapi.json").json()["paths"]["/inspections/{inspection_id}/photos"]["post"]
    assert operation["requestBody"]["required"] is True
    assert operation["requestBody"]["content"]["image/jpeg"]["schema"] == {"type": "string", "format": "binary"}


@pytest.mark.parametrize("args", [
    ["--ssh-target", "-oProxyCommand=bad"],
    ["--ssh-target", "user@host;touch"],
    ["--ssh-target", "user@host", "--device", "/dev/video0;touch"],
    ["--ssh-target", "user@host", "--base-url", "http://example.com"],
])
def test_capture_cli_rejects_invalid_targets(args):
    with pytest.raises(SystemExit) as exc:
        main([*args, "--device-id", "jetson-test"])
    assert exc.value.code == 2
