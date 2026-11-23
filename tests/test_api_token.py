import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from apps.api.main import create_app

TOKEN = "s3cret-token"
LAN_CLIENT = ("100.90.3.73", 50000)


@pytest.fixture
def lan(tmp_path):
    with TestClient(create_app(tmp_path / "lan.db", api_token=TOKEN), client=LAN_CLIENT) as client:
        yield client


@pytest.mark.parametrize("headers", [{}, {"Authorization": "Bearer wrong"}, {"Authorization": TOKEN}])
def test_lan_client_without_valid_token_is_rejected(lan, headers):
    response = lan.post("/inspections", json={"name": "x", "source_mode": "live"}, headers=headers)
    assert response.status_code == 401
    assert lan.get("/inspections", headers={"Authorization": f"Bearer {TOKEN}"}).json() == []


def test_lan_client_with_token_reaches_api(lan):
    headers = {"Authorization": f"Bearer {TOKEN}"}
    created = lan.post("/inspections", json={"name": "LAN", "source_mode": "live"}, headers=headers)
    assert created.status_code == 201
    assert [row["name"] for row in lan.get("/inspections", headers=headers).json()] == ["LAN"]


def test_loopback_client_needs_no_token(tmp_path):
    app = create_app(tmp_path / "local.db", api_token=TOKEN)
    with TestClient(app, client=("127.0.0.1", 50000)) as local:
        assert local.get("/health").status_code == 200


def test_lan_websocket_without_token_is_closed(lan):
    with pytest.raises(WebSocketDisconnect) as closed:
        with lan.websocket_connect("/ws/events"):
            pass
    assert closed.value.code == 1008
