"""Scene classes skip defect review; marker-based positions are validated and stored."""
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from apps.api.main import create_app


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app(tmp_path / "scope.db")) as client:
        yield client


def event(client, classes=("CR",), **extra):
    inspection_id = client.post("/inspections", json={"name": "scope", "source_mode": "mock"}).json()["id"]
    return {"schema_version": "1.0", "event_id": str(uuid4()), "inspection_id": inspection_id,
            "frame_id": 0, "captured_at": "2026-11-02T09:00:00+09:00", "source_mode": "mock",
            "model_version": "yolo:test.pt", "observed_position_m": None,
            "detections": [{"class_id": c, "score": 0.9, "bbox": [0.1, 0.1, 0.2, 0.2]} for c in classes],
            **extra}


@pytest.mark.parametrize("classes,expected", [
    (("IN",), 0), (("PJ", "OUT"), 0), ((), 0), (("CR",), 1), (("IN", "BK", "JD"), 2),
])
def test_scene_classes_are_not_counted_as_defects(client, classes, expected):
    payload = event(client, classes)
    saved = client.post("/events", json=payload).json()
    assert saved["defect_count"] == expected
    assert client.get("/events", params={"inspection_id": payload["inspection_id"]}).json() == [saved]
    reviewed = client.patch(f'/events/{payload["event_id"]}/review', json={"decision": "rejected", "note": ""}).json()
    assert reviewed["defect_count"] == expected
    assert client.post("/events", json=payload).json() == reviewed


def test_marker_position_is_stored_and_retry_is_identical(client):
    position = {"s_m": 1.5, "source": "marker", "est_error_m": 0.02}
    payload = event(client, observed_position_m=1.5, position=position)
    saved = client.post("/events", json=payload).json()
    assert saved["position"] == position and saved["observed_position_m"] == 1.5
    assert client.post("/events", json=payload).json() == saved


def test_event_without_position_has_no_position_key(client):
    assert "position" not in client.post("/events", json=event(client)).json()


@pytest.mark.parametrize("observed,position", [
    (None, {"s_m": 1.5, "source": "marker", "est_error_m": 0.02}),
    (1.4, {"s_m": 1.5, "source": "marker", "est_error_m": 0.02}),
    (1.5, {"s_m": 1.5, "source": "gps", "est_error_m": 0.02}),
    (1.5, {"s_m": 1.5, "source": "marker", "est_error_m": -0.1}),
    (-1.0, {"s_m": -1.0, "source": "marker", "est_error_m": None}),
    (1.5, {"s_m": 1.5, "source": "marker"}),
])
def test_inconsistent_or_invalid_position_is_rejected(client, observed, position):
    payload = event(client, observed_position_m=observed, position=position)
    assert client.post("/events", json=payload).status_code == 422
