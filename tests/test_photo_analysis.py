"""Detection results link to stored photos and drive each photo's analysis status."""
import json
from io import BytesIO
from pathlib import Path
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator, FormatChecker
from PIL import Image

from apps.api.main import create_app
from apps.edge.analyze import analyze_pending, event_id_for
from packages.inference.yolo import normalized_xywh

SCHEMAS = Path(__file__).resolve().parents[1] / "packages" / "contracts" / "schemas"


def schema(name):
    return Draft202012Validator(json.loads((SCHEMAS / name).read_text(encoding="utf-8-sig")),
                                format_checker=FormatChecker())


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app(tmp_path / "analysis.db")) as client:
        yield client


def jpeg(color=(80, 100, 120)):
    output = BytesIO()
    Image.new("RGB", (32, 24), color).save(output, format="JPEG")
    return output.getvalue()


def live_inspection(client):
    return client.post("/inspections", json={"name": "AI link", "source_mode": "live"}).json()["id"]


def upload(client, inspection_id, frame_id=0):
    params = {"photo_id": str(uuid4()), "device_id": "jetson-dev",
              "captured_at": "2026-10-26T09:00:00+09:00", "frame_id": frame_id}
    response = client.post(f"/inspections/{inspection_id}/photos", params=params, content=jpeg(),
                           headers={"Content-Type": "image/jpeg"})
    assert response.status_code == 201
    return response.json()


def result_event(photo, photo_id=None, inspection_id=None):
    return {"schema_version": "1.0", "event_id": str(uuid4()),
            "inspection_id": inspection_id or photo["inspection_id"], "frame_id": photo["frame_id"],
            "captured_at": photo["captured_at"], "source_mode": "live", "model_version": "yolo:test.pt",
            "detections": [{"class_id": "CR", "score": 0.81, "bbox": [0.1, 0.2, 0.3, 0.4]}],
            "observed_position_m": None, "photo_id": photo_id or photo["id"]}


def statuses(client, inspection_id):
    return {p["id"]: p["inference_status"]
            for p in client.get("/photos", params={"inspection_id": inspection_id}).json()}


def test_linked_event_marks_photo_done_and_keeps_upload_receipt(client):
    inspection_id = live_inspection(client)
    photo = upload(client, inspection_id)
    assert statuses(client, inspection_id) == {photo["id"]: "not_run"}
    payload = result_event(photo)
    schema("detection-event.schema.json").validate(payload)
    saved = client.post("/events", json=payload)
    assert saved.status_code == 200 and saved.json()["photo_id"] == photo["id"]
    schema("stored-event.schema.json").validate(saved.json())
    assert statuses(client, inspection_id) == {photo["id"]: "done"}
    done = client.get("/photos", params={"inference_status": "done"}).json()
    assert [p["id"] for p in done] == [photo["id"]]
    schema("stored-photo.schema.json").validate(done[0])
    assert client.get("/photos", params={"inference_status": "not_run"}).json() == []


def test_event_without_photo_keeps_schema_1_0_shape(client):
    inspection_id = client.post("/inspections", json={"name": "mock", "source_mode": "mock"}).json()["id"]
    payload = {"schema_version": "1.0", "event_id": str(uuid4()), "inspection_id": inspection_id,
               "frame_id": 0, "captured_at": "2026-10-26T09:00:00+09:00", "source_mode": "mock",
               "model_version": "mock-v0", "detections": [], "observed_position_m": None}
    saved = client.post("/events", json=payload).json()
    assert "photo_id" not in saved
    assert client.post("/events", json=payload).json() == saved


def test_photo_link_must_match_a_stored_photo_of_the_same_inspection(client):
    first, second = live_inspection(client), live_inspection(client)
    photo = upload(client, first)
    assert client.post("/events", json=result_event(photo, photo_id=str(uuid4()))).status_code == 422
    assert client.post("/events", json=result_event(photo, inspection_id=second)).status_code == 422
    assert statuses(client, first) == {photo["id"]: "not_run"}


def test_failure_is_recorded_but_never_overwrites_a_result(client):
    inspection_id = live_inspection(client)
    failing, analyzed = upload(client, inspection_id, 0), upload(client, inspection_id, 1)
    failure = {"status": "failed", "model_version": "yolo:test.pt", "error": "RuntimeError: boom"}
    response = client.put(f'/photos/{failing["id"]}/analysis', json=failure)
    assert response.status_code == 200 and response.json()["status"] == "failed"
    assert client.post("/events", json=result_event(analyzed)).status_code == 200
    assert client.put(f'/photos/{analyzed["id"]}/analysis', json=failure).status_code == 409
    assert client.put(f"/photos/{uuid4()}/analysis", json=failure).status_code == 404
    assert client.put(f'/photos/{failing["id"]}/analysis', json=failure | {"status": "done"}).status_code == 422
    assert statuses(client, inspection_id) == {failing["id"]: "failed", analyzed["id"]: "done"}


class FakePredictor:
    def __init__(self, fail_on=None):
        self.fail_on = fail_on
        self.calls = 0

    def predict_jpeg(self, data):
        self.calls += 1
        Image.open(BytesIO(data)).verify()
        if self.calls == self.fail_on:
            raise RuntimeError("model crashed")
        return [{"class_id": "BK", "score": 0.66, "bbox": [0.0, 0.5, 0.25, 0.5]}]


def test_worker_analyzes_pending_photos_once_and_records_failures(client):
    inspection_id = live_inspection(client)
    photos = [upload(client, inspection_id, frame) for frame in range(3)]
    predictor = FakePredictor(fail_on=2)
    summary = analyze_pending(client, predictor, "yolo:test.pt")
    assert (summary.analyzed, summary.failed) == (2, 1)
    assert statuses(client, inspection_id) == {
        photos[0]["id"]: "done", photos[1]["id"]: "failed", photos[2]["id"]: "done"}
    events = client.get("/events", params={"inspection_id": inspection_id}).json()
    assert {e["photo_id"] for e in events} == {photos[0]["id"], photos[2]["id"]}
    assert all(e["event_id"] == str(event_id_for(e["photo_id"], "yolo:test.pt")) for e in events)
    again = analyze_pending(client, FakePredictor(), "yolo:test.pt")
    assert (again.analyzed, again.failed) == (0, 0)


def test_worker_records_invalid_model_output_as_failure(client):
    inspection_id = live_inspection(client)
    photo = upload(client, inspection_id)

    class BadBox:
        def predict_jpeg(self, data):
            return [{"class_id": "CR", "score": 0.5, "bbox": [0.9, 0.0, 0.5, 0.5]}]

    summary = analyze_pending(client, BadBox(), "yolo:test.pt")
    assert (summary.analyzed, summary.failed) == (0, 1)
    assert statuses(client, inspection_id) == {photo["id"]: "failed"}


@pytest.mark.parametrize("box,expected", [
    ((0, 0, 32, 24), [0.0, 0.0, 1.0, 1.0]),
    ((8, 6, 24, 18), [0.25, 0.25, 0.5, 0.5]),
    ((-3, -1, 40, 30), [0.0, 0.0, 1.0, 1.0]),
    ((31.9999999, 0, 32.0000001, 24), [1.0, 0.0, 0.0, 1.0]),
])
def test_pixel_boxes_become_contract_boxes(box, expected):
    x, y, w, h = normalized_xywh(*box, 32, 24)
    assert [x, y, w, h] == pytest.approx(expected, abs=1e-6)
    assert x + w <= 1 and y + h <= 1 and w >= 0 and h >= 0
