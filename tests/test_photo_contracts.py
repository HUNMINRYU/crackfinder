"""Shared photo schemas validate real request metadata and API responses."""
import json
from io import BytesIO
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator, FormatChecker, ValidationError
from PIL import Image

from apps.api.main import create_app

CONTRACTS = Path(__file__).resolve().parents[1] / "packages" / "contracts"
INPUT = json.loads((CONTRACTS / "schemas/photo-upload.schema.json").read_text())
STORED = json.loads((CONTRACTS / "schemas/stored-photo.schema.json").read_text())
EXAMPLE = json.loads((CONTRACTS / "examples/photo-upload.json").read_text())


def validator(schema):
    Draft202012Validator.check_schema(schema)
    return Draft202012Validator(schema, format_checker=FormatChecker())


def test_photo_example_and_round_trip_match_contracts(tmp_path):
    validator(INPUT).validate(EXAMPLE)
    output = BytesIO()
    Image.new("RGB", (10, 8), (80, 100, 120)).save(output, format="JPEG")
    with TestClient(create_app(tmp_path / "contract.db")) as client:
        inspection = client.post("/inspections", json={"name": "Photo contract", "source_mode": "live"}).json()
        route = f'/inspections/{inspection["id"]}/photos'
        saved = client.post(route, params=EXAMPLE, content=output.getvalue(),
                            headers={"Content-Type": "image/jpeg"})
        assert saved.status_code == 201
        validator(STORED).validate(saved.json())
        assert saved.json()["id"] == EXAMPLE["photo_id"]
        retry = client.post(route, params=EXAMPLE, content=output.getvalue(),
                            headers={"Content-Type": "image/jpeg"})
        assert retry.status_code == 200 and retry.json() == saved.json()
        validator(STORED).validate(client.get("/photos").json()[0])
        assert client.get(saved.json()["image_url"]).content == output.getvalue()


@pytest.mark.parametrize("change", [
    {"device_id": "x" * 65}, {"device_id": "장치"}, {"device_id": "-device"},
    {"photo_id": "bad"}, {"captured_at": "2026-10-04T12:00:00"}, {"frame_id": -1},
])
def test_public_schema_and_api_reject_same_invalid_metadata(tmp_path, change):
    payload = EXAMPLE | change
    with pytest.raises(ValidationError):
        validator(INPUT).validate(payload)
    image = BytesIO()
    Image.new("RGB", (10, 8), (80, 100, 120)).save(image, format="JPEG")
    with TestClient(create_app(tmp_path / "invalid.db")) as client:
        inspection = client.post("/inspections", json={"name": "Invalid metadata", "source_mode": "live"}).json()
        response = client.post(f'/inspections/{inspection["id"]}/photos', params=payload,
                               content=image.getvalue(), headers={"Content-Type": "image/jpeg"})
        assert response.status_code == 422


@pytest.mark.parametrize("field", ["device_id", "photo_id", "captured_at"])
def test_public_photo_contract_requires_identity_and_time(field):
    payload = dict(EXAMPLE)
    del payload[field]
    with pytest.raises(ValidationError):
        validator(INPUT).validate(payload)
