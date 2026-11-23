"""Detection results link to stored photos and drive each photo's analysis status."""
import json
from io import BytesIO
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator, FormatChecker
from PIL import Image

from apps.api.main import create_app
from datetime import timedelta

from apps.api.models import Position
from apps.edge.analyze import analyze_pending, event_id_for, marker_locator
from apps.edge.markers import MarkerTable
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


def upload(client, inspection_id, frame_id=0, captured_at="2026-10-26T09:00:00+09:00", image=None):
    params = {"photo_id": str(uuid4()), "device_id": "jetson-dev",
              "captured_at": captured_at, "frame_id": frame_id}
    response = client.post(f"/inspections/{inspection_id}/photos", params=params, content=image or jpeg(),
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


class FrameLocator:
    def __init__(self, client, fixes):
        self.fixes = fixes

    def __call__(self, data):
        frame = Image.open(BytesIO(data)).getpixel((0, 0))[0] // 10
        return self.fixes.get(frame)


def framed(frame):
    return jpeg((frame * 10 + 5, 0, 0))


def located_events(client, inspection_id):
    events = client.get("/events", params={"inspection_id": inspection_id}).json()
    return {e["frame_id"]: (e["observed_position_m"], e.get("position", {}).get("source")) for e in events}


def test_marker_fixes_locate_photos_and_interpolate_between_them(client):
    inspection_id = live_inspection(client)
    for frame in range(4):
        upload(client, inspection_id, frame, f"2026-10-26T09:00:0{frame}+09:00", framed(frame))
    fixes = {0: Position(s_m=1.0, source="marker", est_error_m=0.1),
             3: Position(s_m=2.5, source="marker", est_error_m=0.1)}
    summary = analyze_pending(client, FakePredictor(), "yolo:test.pt", locator=FrameLocator(client, fixes))
    assert (summary.analyzed, summary.failed) == (4, 0)
    assert located_events(client, inspection_id) == {
        0: (1.0, "marker"), 1: (1.5, "interpolated"), 2: (2.0, "interpolated"), 3: (2.5, "marker")}
    for event in client.get("/events", params={"inspection_id": inspection_id}).json():
        schema("stored-event.schema.json").validate(event)


def test_watch_hold_waits_for_next_marker_then_interpolates_from_anchor(client):
    from datetime import datetime, timezone
    inspection_id = live_inspection(client)
    now = datetime.now(timezone.utc)
    stamp = lambda s: (now + timedelta(seconds=s)).isoformat()
    upload(client, inspection_id, 0, stamp(-3), framed(0))
    upload(client, inspection_id, 1, stamp(-2), framed(1))
    locator = FrameLocator(client, {0: Position(s_m=1.0, source="marker", est_error_m=0.1),
                                    2: Position(s_m=2.0, source="marker", est_error_m=0.1)})
    anchors = {}
    first = analyze_pending(client, FakePredictor(), "yolo:test.pt", locator=locator, anchors=anchors,
                            hold=timedelta(seconds=30))
    assert (first.analyzed, first.deferred) == (1, 1)
    upload(client, inspection_id, 2, stamp(-1), framed(2))
    second = analyze_pending(client, FakePredictor(), "yolo:test.pt", locator=locator, anchors=anchors,
                             hold=timedelta(seconds=30))
    assert (second.analyzed, second.deferred) == (2, 0)
    assert located_events(client, inspection_id) == {
        0: (1.0, "marker"), 1: (1.5, "interpolated"), 2: (2.0, "marker")}


def test_unlocated_photo_is_stored_without_position_once_hold_expires(client):
    inspection_id = live_inspection(client)
    upload(client, inspection_id, 1, "2026-10-26T09:00:01+09:00", framed(1))
    summary = analyze_pending(client, FakePredictor(), "yolo:test.pt", locator=FrameLocator(client, {}),
                              anchors={}, hold=timedelta(seconds=10))
    assert (summary.analyzed, summary.deferred) == (1, 0)
    assert located_events(client, inspection_id) == {1: (None, None)}


def test_printed_aruco_marker_gives_marker_position(tmp_path):
    cv2 = pytest.importorskip("cv2")
    table = MarkerTable(100.0, {3: 1.5})
    table.dump(tmp_path / "table.json")
    marker = cv2.aruco.generateImageMarker(cv2.aruco.getPredefinedDictionary(cv2.aruco.DICT_4X4_50), 3, 200)
    canvas = Image.new("L", (1280, 720), 255)
    canvas.paste(Image.fromarray(marker), (540, 260))
    output = BytesIO()
    canvas.convert("RGB").save(output, format="JPEG", quality=95)
    position = marker_locator(tmp_path / "table.json", 69.0)(output.getvalue())
    assert position is not None and position.source == "marker"
    assert 0 < position.s_m < 1.5
    assert marker_locator(tmp_path / "table.json", 69.0)(jpeg()) is None


def test_anchor_newer_than_held_photos_does_not_fake_interpolation(client):
    inspection_id = live_inspection(client)
    early = upload(client, inspection_id, 0, "2026-10-26T09:00:00+09:00", framed(0))
    upload(client, inspection_id, 6, "2026-10-26T09:00:06+09:00", framed(6))
    anchors = {UUID(early["inspection_id"]): (datetime_from("2026-10-26T09:00:05+09:00"),
                                              Position(s_m=0.5, source="marker", est_error_m=0.1))}
    locator = FrameLocator(client, {6: Position(s_m=1.0, source="marker", est_error_m=0.1)})
    summary = analyze_pending(client, FakePredictor(), "yolo:test.pt", locator=locator, anchors=anchors)
    assert summary.analyzed == 2
    assert located_events(client, inspection_id) == {0: (None, None), 6: (1.0, "marker")}


def datetime_from(text):
    from datetime import datetime
    return datetime.fromisoformat(text)
