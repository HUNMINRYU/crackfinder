from datetime import datetime
from io import BytesIO
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from apps.api.main import create_app

DETAILS = {"name": "A구역 정기검사", "source_mode": "live", "inspection_status": "scheduled",
           "location": "A구역 하수관로", "scheduled_at": "2026-11-02T14:30:00+09:00",
           "start_position_m": 0, "end_position_m": 12.5, "assignee": "현장 점검팀", "robot_id": "CF-RB-01",
           "inspection_type": "정기", "diameter_mm": 800, "material": "콘크리트", "memo": "시험"}


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app(tmp_path / "inspections.db")) as client:
        yield client


def test_inspection_details_round_trip(client):
    created = client.post("/inspections", json=DETAILS)
    assert created.status_code == 201
    body = created.json()
    assert {k: body[k] for k in DETAILS if k != "scheduled_at"} == {k: v for k, v in DETAILS.items() if k != "scheduled_at"}
    assert datetime.fromisoformat(body["scheduled_at"]) == datetime.fromisoformat(DETAILS["scheduled_at"])
    assert client.get("/inspections").json() == [body]


def test_minimal_inspection_defaults_to_in_progress(client):
    body = client.post("/inspections", json={"name": "mock", "source_mode": "mock"}).json()
    assert body["inspection_status"] == "in_progress" and body["location"] is None


@pytest.mark.parametrize("change", [
    {"end_position_m": 0}, {"start_position_m": -1}, {"inspection_status": "done"},
    {"inspection_type": "기타"}, {"robot_id": "로봇"}, {"diameter_mm": 0}, {"scheduled_at": "2026-11-02T14:30:00"},
])
def test_invalid_inspection_details_are_rejected(client, change):
    assert client.post("/inspections", json=DETAILS | change).status_code == 422


def test_status_update(client):
    inspection_id = client.post("/inspections", json=DETAILS).json()["id"]
    updated = client.patch(f"/inspections/{inspection_id}", json={"inspection_status": "complete"})
    assert updated.status_code == 200 and updated.json()["inspection_status"] == "complete"
    assert client.get("/inspections").json()[0]["inspection_status"] == "complete"
    assert client.patch(f"/inspections/{inspection_id}", json={"inspection_status": "x"}).status_code == 422
    assert client.patch("/inspections/missing", json={"inspection_status": "complete"}).status_code == 404


def test_delete_removes_inspection_with_its_records(client):
    keep = client.post("/inspections", json=DETAILS).json()["id"]
    gone = client.post("/inspections", json=DETAILS).json()["id"]
    image = BytesIO()
    Image.new("RGB", (16, 12)).save(image, format="JPEG")
    photo = client.post(f"/inspections/{gone}/photos", content=image.getvalue(), headers={"Content-Type": "image/jpeg"},
                        params={"photo_id": str(uuid4()), "device_id": "jetson-dev",
                                "captured_at": "2026-11-02T09:00:00+09:00"}).json()
    event = {"schema_version": "1.0", "event_id": str(uuid4()), "inspection_id": gone, "frame_id": 0,
             "captured_at": "2026-11-02T09:00:00+09:00", "source_mode": "live", "model_version": "m",
             "detections": [], "observed_position_m": None, "photo_id": photo["id"]}
    assert client.post("/events", json=event).status_code == 200
    assert client.delete(f"/inspections/{gone}").status_code == 204
    assert [i["id"] for i in client.get("/inspections").json()] == [keep]
    assert client.get("/events", params={"inspection_id": gone}).json() == []
    assert client.get("/photos", params={"inspection_id": gone}).json() == []
    assert client.get(photo["image_url"]).status_code == 404
    assert client.delete(f"/inspections/{gone}").status_code == 404


@pytest.mark.parametrize("decision", ["repair_needed", "repair_done"])
def test_repair_review_decisions(client, decision):
    inspection_id = client.post("/inspections", json={"name": "m", "source_mode": "mock"}).json()["id"]
    event = {"schema_version": "1.0", "event_id": str(uuid4()), "inspection_id": inspection_id, "frame_id": 0,
             "captured_at": "2026-11-02T09:00:00+09:00", "source_mode": "mock", "model_version": "m",
             "detections": [{"class_id": "BK", "score": 0.9, "bbox": None}], "observed_position_m": None}
    client.post("/events", json=event)
    reviewed = client.patch(f'/events/{event["event_id"]}/review', json={"decision": decision, "note": "보수"})
    assert reviewed.status_code == 200 and reviewed.json()["review"]["decision"] == decision
