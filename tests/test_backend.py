import json
from uuid import uuid4
import pytest
from fastapi.testclient import TestClient
from apps.api.main import create_app
from apps.edge.mock import main, produce
from packages.inference import MockPredictor

@pytest.fixture
def client(tmp_path):
    with TestClient(create_app(tmp_path / "test.db")) as client:
        yield client

def inspection(client, mode="mock"):
    response = client.post("/inspections", json={"name": "시험 검사", "source_mode": mode})
    assert response.status_code == 201
    return response.json()

def event(client):
    return {"schema_version": "1.0", "event_id": str(uuid4()), "inspection_id": inspection(client)["id"],
            "frame_id": 0, "captured_at": "2026-09-17T10:00:00+09:00", "source_mode": "mock",
            "model_version": "mock-v0", "detections": MockPredictor().predict(0), "observed_position_m": None}

def test_health_and_inspections(client):
    health = client.get("/health").json()
    assert health["status"] == "ok" and health["mode"] == "development"
    item = inspection(client)
    assert item["status"] == "active" and item["created_at"]
    assert client.get("/inspections").json() == [item]
    assert client.post("/inspections", json={"name": " ", "source_mode": "mock"}).status_code == 422
    assert client.post("/inspections", json={"name": "x", "source_mode": "unknown"}).status_code == 422

@pytest.mark.parametrize("field,value", [
    ("schema_version", "2.0"), ("event_id", "bad"), ("frame_id", -1), ("frame_id", True),
    ("captured_at", "2026-09-17T10:00:00"), ("captured_at", 1234567),
    ("observed_position_m", -1), ("source_mode", "other"), ("model_version", "")])
def test_validation(client, field, value):
    payload = event(client)
    payload[field] = value
    assert client.post("/events", json=payload).status_code == 422

@pytest.mark.parametrize("score", [-0.01, 1.01, "0.5", True])
def test_score_bounds(client, score):
    payload = event(client)
    payload["detections"][0]["score"] = score
    assert client.post("/events", json=payload).status_code == 422

@pytest.mark.parametrize("box", [[-0.1, 0, 0.2, 0.2], [0.9, 0, 0.2, 0.2], [0, 0.9, 0.2, 0.2], [0, 0, 1.1, 0], [0, 0, 1]])
def test_bbox_geometry(client, box):
    payload = event(client)
    payload["detections"][0]["bbox"] = box
    assert client.post("/events", json=payload).status_code == 422

@pytest.mark.parametrize("field", ["score", "bbox", "observed_position_m"])
@pytest.mark.parametrize("number", [float("nan"), float("inf"), -float("inf")])
def test_nonfinite_rejected(client, field, number):
    payload = event(client)
    if field == "observed_position_m":
        payload[field] = number
    else:
        payload["detections"][0][field] = [0, 0, number, 0.1] if field == "bbox" else number
    assert client.post("/events", content=json.dumps(payload), headers={"Content-Type": "application/json"}).status_code == 422

def test_null_bbox_and_boundary_score(client):
    payload = event(client)
    payload["detections"] = [{"class_id": "test_candidate", "score": 0, "bbox": None},
                             {"class_id": "test_candidate", "score": 1, "bbox": [0, 0, 1, 1]}]
    assert client.post("/events", json=payload).status_code == 200

def test_unknown_inspection_and_mode(client):
    payload = event(client)
    payload["source_mode"] = "live"
    assert client.post("/events", json=payload).status_code == 422
    payload["inspection_id"] = "unknown"
    assert client.post("/events", json=payload).status_code == 422

def test_idempotency_review_and_filter(client):
    payload = event(client)
    first = client.post("/events", json=payload).json()
    assert first["review"] == {"decision": "pending", "note": ""}
    assert client.post("/events", json=payload).json() == first
    url = f'/events/{payload["event_id"]}/review'
    review = {"decision": "confirmed", "note": "수동 검토: 합성 테스트"}
    updated = client.patch(url, json=review).json()
    assert updated["review"] == review
    assert client.post("/events", json=payload).json() == updated
    assert client.get("/events", params={"inspection_id": payload["inspection_id"]}).json() == [updated]
    assert client.get("/events", params={"inspection_id": "missing"}).json() == []
    payload["frame_id"] += 1
    assert client.post("/events", json=payload).status_code == 409
    assert client.patch(url, json={"decision": "bad", "note": ""}).status_code == 422
    assert client.patch(url, json={"decision": "rejected", "note": "x" * 1001}).status_code == 422
    assert client.patch(f"/events/{uuid4()}/review", json=review).status_code == 404

def test_persistence(tmp_path):
    db = tmp_path / "persistent.db"
    with TestClient(create_app(db)) as first:
        payload = event(first)
        saved = first.post("/events", json=payload).json()
    with TestClient(create_app(db)) as second:
        assert second.get("/events").json() == [saved]
        assert second.get("/inspections").json()[0]["id"] == payload["inspection_id"]
        assert second.post("/events", json=payload).json() == saved

def test_websocket(client):
    payload = event(client)
    with client.websocket_connect("/ws/events") as ws:
        saved = client.post("/events", json=payload).json()
        assert ws.receive_json() == {"type": "detection", "event": saved}
        client.post("/events", json=payload)
        updated = client.patch(f'/events/{payload["event_id"]}/review', json={"decision": "rejected", "note": "mock"}).json()
        assert ws.receive_json() == {"type": "review", "event": updated}
    assert not client.app.state.hub.clients

def test_query_bounds(client):
    payload = event(client)
    for i in range(205):
        payload.update(event_id=str(uuid4()), frame_id=i)
        assert client.post("/events", json=payload).status_code == 200
    recent = client.get("/events").json()
    assert len(recent) == 200 and recent[0]["frame_id"] == 204
    assert len(client.get("/events?limit=2").json()) == 2
    assert client.get("/events?limit=201").status_code == 422
    assert client.get("/inspections?limit=0").status_code == 422

def test_cors(client):
    allowed = client.get("/health", headers={"Origin": "http://localhost:5173"})
    assert allowed.headers["access-control-allow-origin"] == "http://localhost:5173"
    denied = client.get("/health", headers={"Origin": "https://evil.example"})
    assert "access-control-allow-origin" not in denied.headers

def test_producer(client):
    inspection_id = produce(client, 5, 0)
    events = client.get("/events", params={"inspection_id": inspection_id}).json()
    assert len(events) == 5
    assert all(e["observed_position_m"] is None and e["source_mode"] == "mock" and e["model_version"] == "mock-v0" for e in events)
    assert MockPredictor().predict(3) == MockPredictor().predict(3)

@pytest.mark.parametrize("args", [["--count", "0"], ["--count", "-1"], ["--interval", "-1"],
                                   ["--interval", "nan"], ["--interval", "inf"], ["--base-url", "http://example.com"]])
def test_cli_validation(args):
    with pytest.raises(SystemExit) as exc:
        main(args)
    assert exc.value.code == 2

@pytest.mark.parametrize("value", ["1234567", "1.5"])
def test_numeric_string_is_not_iso(client, value):
    payload = event(client)
    payload["captured_at"] = value
    assert client.post("/events", json=payload).status_code == 422

def test_bbox_requires_numbers(client):
    payload = event(client)
    payload["detections"][0]["bbox"] = ["0.1", 0.2, 0.3, 0.4]
    assert client.post("/events", json=payload).status_code == 422
