"""Public JSON schemas must match examples and actual API responses."""
import copy
import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator, FormatChecker, ValidationError

from apps.api.main import create_app

CONTRACTS = Path(__file__).resolve().parents[1] / "packages" / "contracts"
INPUT = json.loads((CONTRACTS / "schemas" / "detection-event.schema.json").read_text(encoding="utf-8-sig"))
STORED = json.loads((CONTRACTS / "schemas" / "stored-event.schema.json").read_text(encoding="utf-8-sig"))
EXAMPLE = json.loads((CONTRACTS / "examples" / "detection-event.json").read_text(encoding="utf-8-sig"))


def validator(schema):
    Draft202012Validator.check_schema(schema)
    return Draft202012Validator(schema, format_checker=FormatChecker())


def test_existing_example_matches_input_schema():
    validator(INPUT).validate(EXAMPLE)


def test_stored_schema_extends_input_without_field_drift():
    assert "Input" in INPUT["title"]
    assert set(STORED["required"]) == set(INPUT["required"]) | {"review", "received_at", "defect_count"}
    assert STORED["additionalProperties"] is False
    for key, value in INPUT["properties"].items():
        assert STORED["properties"][key] == value


def test_example_round_trip_matches_stored_schema(tmp_path):
    payload = copy.deepcopy(EXAMPLE)
    with TestClient(create_app(tmp_path / "contracts.db")) as client:
        response = client.post("/inspections", json={"name": "Contract example", "source_mode": payload["source_mode"]})
        assert response.status_code == 201
        payload["inspection_id"] = response.json()["id"]
        validator(INPUT).validate(payload)
        response = client.post("/events", json=payload)
        assert response.status_code == 200
        saved = response.json()
        validator(STORED).validate(saved)
        assert saved["review"] == {"decision": "pending", "note": ""}
        with pytest.raises(ValidationError):
            validator(INPUT).validate(saved)
        listed = client.get("/events", params={"inspection_id": payload["inspection_id"]}).json()
        assert listed == [saved]
        validator(STORED).validate(listed[0])
        response = client.patch(f'/events/{saved["event_id"]}/review', json={"decision": "confirmed", "note": "Synthetic example only"})
        assert response.status_code == 200
        validator(STORED).validate(response.json())


@pytest.mark.parametrize("field,maximum", [("class_id", 100), ("model_version", 200)])
def test_input_string_limits_match_api(tmp_path, field, maximum):
    payload = copy.deepcopy(EXAMPLE)
    with TestClient(create_app(tmp_path / "limits.db")) as client:
        payload["inspection_id"] = client.post("/inspections", json={"name": "Limits", "source_mode": "mock"}).json()["id"]
        target = payload["detections"][0] if field == "class_id" else payload
        target[field] = "x" * maximum
        validator(INPUT).validate(payload)
        assert client.post("/events", json=payload).status_code == 200
        target[field] += "x"
        with pytest.raises(ValidationError):
            validator(INPUT).validate(payload)
        assert client.post("/events", json=payload).status_code == 422


@pytest.mark.parametrize("extra_location", ["root", "review"])
def test_stored_schema_forbids_extra_fields(extra_location):
    payload = {**copy.deepcopy(EXAMPLE), "review": {"decision": "pending", "note": ""}, "received_at": "2026-09-21T12:00:01Z", "defect_count": 1}
    validator(STORED).validate(payload)
    target = payload if extra_location == "root" else payload["review"]
    target["unexpected"] = True
    with pytest.raises(ValidationError):
        validator(STORED).validate(payload)


@pytest.mark.parametrize("field", ["review", "received_at", "defect_count"])
def test_stored_schema_requires_response_fields(field):
    payload = {**copy.deepcopy(EXAMPLE), "review": {"decision": "pending", "note": ""}, "received_at": "2026-09-21T12:00:01Z", "defect_count": 1}
    del payload[field]
    with pytest.raises(ValidationError):
        validator(STORED).validate(payload)
