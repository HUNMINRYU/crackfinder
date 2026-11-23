"""Recovery CLI against the real API/store, with only hardware and wire faults faked."""
import json
import subprocess
from datetime import datetime, timezone
from io import BytesIO
from types import SimpleNamespace
from uuid import UUID, uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from PIL import Image

import apps.edge.recovery as recovery
from apps.api.main import create_app
from apps.api.models import PhotoInput
from apps.edge.outbox import PendingPhoto, PhotoOutbox


@pytest.fixture
def environment(tmp_path, monkeypatch):
    frames = []
    for index in range(5):
        output = BytesIO()
        Image.new("RGB", (16, 12), (20 + index * 30, 80, 140)).save(output, format="JPEG")
        frames.append(output.getvalue())
    state = SimpleNamespace(online=False, calls=0, online_at=None, fail_at=None,
                            failure=None, lose_next=False, bad_receipt=False, server_status=None,
                            authorization=None)
    real_client = httpx.Client
    with TestClient(create_app(tmp_path / "api.db")) as api:
        inspection_id = UUID(api.post(
            "/inspections", json={"name": "Recovery", "source_mode": "live"},
        ).json()["id"])

        def forward(request):
            state.authorization = request.headers.get("authorization")
            if not state.online:
                raise httpx.ConnectError("API offline", request=request)
            if state.server_status is not None:
                return httpx.Response(state.server_status, json={"detail": "server unavailable"})
            response = api.request(request.method, str(request.url),
                                   content=request.content, headers=request.headers)
            if state.lose_next:
                state.lose_next = False
                raise httpx.ReadError("reply lost after commit", request=request)
            if state.bad_receipt and request.url.path.endswith("/photos"):
                return httpx.Response(response.status_code, json=response.json() | {"device_id": "wrong"})
            return httpx.Response(response.status_code, content=response.content, headers=response.headers)

        def capture(target, device):
            assert (target, device) == ("tester@jetson", "/dev/video0")
            state.calls += 1
            if state.fail_at == state.calls:
                raise state.failure
            if state.online_at == state.calls:
                state.online = True
            return frames[(state.calls - 1) % len(frames)]

        def make_client(**kwargs):
            assert kwargs["trust_env"] is False
            return real_client(transport=httpx.MockTransport(forward), **kwargs)

        monkeypatch.setattr(recovery, "capture", capture)
        monkeypatch.setattr(recovery.httpx, "Client", make_client)
        yield SimpleNamespace(api=api, state=state, frames=frames, inspection_id=inspection_id,
                              path=tmp_path / "outbox.db")


def capture_args(env, count=5):
    return ["--outbox", str(env.path), "capture",
            "--inspection-id", str(env.inspection_id), "--ssh-target", "tester@jetson",
            "--device-id", "jetson-test", "--camera-name", "SC-100",
            "--count", str(count), "--interval", "0"]


def queued_photo(env, index=0):
    return PendingPhoto(
        env.inspection_id,
        PhotoInput(photo_id=uuid4(), device_id="jetson-test",
                   captured_at=datetime(2026, 10, 19, tzinfo=timezone.utc),
                   frame_id=index, camera_name="SC-100"),
        env.frames[index],
    )


def test_offline_capture_commits_five_fresh_photos(environment, capsys):
    # Given an offline API but a working camera.
    env = environment
    # When finite capture runs while disconnected.
    with pytest.raises(SystemExit) as stopped:
        recovery.main(capture_args(env))
    # Then all originals are durable, not reported as uploaded.
    assert stopped.value.code == 3
    lines = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    queued = [line for line in lines if line["event"] == "queued"]
    assert len(queued) == 5 and len({line["photo"]["photo_id"] for line in queued}) == 5
    assert [line["photo"]["frame_id"] for line in queued] == list(range(5))
    assert PhotoOutbox(env.path).status().count == 5
    pending = PhotoOutbox(env.path).first()
    assert pending is not None and pending.jpeg == env.frames[0]
    assert env.api.get("/photos").json() == []
    assert lines[-1]["next_frame_id"] == 5


def test_flush_after_restart_uploads_originals_without_recapture(environment):
    env = environment
    originals = [queued_photo(env, index) for index in range(5)]
    for photo in originals:
        PhotoOutbox(env.path).put(photo)
    env.state.online = True
    recovery.main(["--outbox", str(env.path), "flush"])
    stored = env.api.get("/photos").json()
    assert {row["id"] for row in stored} == {str(photo.metadata.photo_id) for photo in originals}
    expected = {str(photo.metadata.photo_id): photo.jpeg for photo in originals}
    assert all(env.api.get(row["image_url"]).content == expected[row["id"]] for row in stored)
    assert PhotoOutbox(env.path).status().count == 0 and env.state.calls == 0
    assert env.api.get("/events").json() == []


def test_connection_recovery_during_capture_drains_old_and_new_photos(environment):
    env = environment
    env.state.online_at = 3
    recovery.main(capture_args(env))
    stored = env.api.get("/photos").json()
    assert len(stored) == 5 and PhotoOutbox(env.path).status().count == 0
    assert {row["frame_id"] for row in stored} == set(range(5))
    assert [env.api.get(row["image_url"]).content for row in sorted(stored, key=lambda row: row["frame_id"])] == env.frames


def test_lost_reply_is_replayed_without_duplicate_or_recapture(environment):
    env = environment
    env.state.online = True
    env.state.lose_next = True
    with pytest.raises(SystemExit) as stopped:
        recovery.main(capture_args(env, 1))
    assert stopped.value.code == 3
    original_receipt = env.api.get("/photos").json()[0]
    recovery.main(["--outbox", str(env.path), "flush"])
    assert env.api.get("/photos").json() == [original_receipt]
    assert PhotoOutbox(env.path).status().count == 0 and env.state.calls == 1


@pytest.mark.parametrize("status", [404, 409, 422, 503])
def test_http_failure_preserves_original_for_later_retry(environment, status):
    env = environment
    env.state.online = True
    env.state.server_status = status
    with pytest.raises(SystemExit) as stopped:
        recovery.main(capture_args(env, 1))
    assert stopped.value.code == (3 if status == 503 else 1)
    assert PhotoOutbox(env.path).status().count == 1
    pending = PhotoOutbox(env.path).first()
    assert pending is not None and pending.jpeg == env.frames[0]
    env.state.server_status = None
    recovery.main(["--outbox", str(env.path), "flush"])
    assert len(env.api.get("/photos").json()) == 1


def test_wrong_receipt_stops_capture_and_preserves_original(environment):
    env = environment
    env.state.online = True
    env.state.bad_receipt = True
    with pytest.raises(SystemExit) as stopped:
        recovery.main(capture_args(env))
    assert stopped.value.code == 1 and env.state.calls == 1
    assert PhotoOutbox(env.path).status().count == 1
    pending = PhotoOutbox(env.path).first()
    assert pending is not None and pending.jpeg == env.frames[0]


@pytest.mark.parametrize("option,value", [("--max-photos", "1"), ("--max-bytes", "8388607")])
def test_capacity_limit_stops_before_touching_camera(environment, option, value):
    env = environment
    if option == "--max-photos":
        PhotoOutbox(env.path).put(queued_photo(env))
    with pytest.raises(SystemExit) as stopped:
        recovery.main([option, value, *capture_args(env)])
    assert stopped.value.code == 1 and env.state.calls == 0


@pytest.mark.parametrize("failure,code", [
    (subprocess.CalledProcessError(1, ["ssh"]), 1),
    (subprocess.TimeoutExpired(["ssh"], 45), 1),
    (KeyboardInterrupt(), 130),
])
def test_camera_failure_or_interrupt_keeps_committed_original(environment, failure, code):
    env = environment
    env.state.fail_at = 2
    env.state.failure = failure
    with pytest.raises(SystemExit) as stopped:
        recovery.main(capture_args(env))
    assert stopped.value.code == code and env.state.calls == 2
    assert PhotoOutbox(env.path).status().count == 1
    pending = PhotoOutbox(env.path).first()
    assert pending is not None and pending.jpeg == env.frames[0]


def test_status_requires_no_api_or_camera(environment, capsys):
    env = environment
    PhotoOutbox(env.path).put(queued_photo(env))
    recovery.main(["--outbox", str(env.path), "status"])
    assert json.loads(capsys.readouterr().out) == {
        "pending": 1, "pending_bytes": len(env.frames[0]),
    }
    assert env.state.calls == 0


def test_prepare_creates_empty_live_inspection(environment, capsys):
    env = environment
    env.state.online = True
    recovery.main(["--outbox", str(env.path), "prepare", "--name", "Prepared"])
    created = json.loads(capsys.readouterr().out)["inspection_id"]
    rows = env.api.get("/inspections").json()
    assert any(row["id"] == created and row["source_mode"] == "live" for row in rows)
    assert env.api.get("/photos").json() == [] and env.state.calls == 0


@pytest.mark.parametrize("url", ["http://192.0.2.10:8000", "https://localhost:8000"])
def test_nonloopback_or_nonhttp_address_is_rejected_before_any_work(environment, url, monkeypatch):
    env = environment
    monkeypatch.delenv("CRACKFINDER_API_TOKEN", raising=False)
    with pytest.raises(SystemExit) as stopped:
        recovery.main(["--base-url", url, *capture_args(env)])
    assert stopped.value.code == 2 and env.state.calls == 0 and not env.path.exists()


def test_lan_address_is_accepted_with_token_and_token_is_sent(environment, monkeypatch, capsys):
    env = environment
    env.state.online = True
    monkeypatch.setenv("CRACKFINDER_API_TOKEN", "lan-token")
    recovery.main(["--base-url", "http://100.64.0.1:8000", "--outbox", str(env.path), "prepare"])
    assert env.state.authorization == "Bearer lan-token"
    created = json.loads(capsys.readouterr().out)["inspection_id"]
    assert any(row["id"] == created for row in env.api.get("/inspections").json())


class FakeRealSense:
    opened = 0
    closed = 0
    exposure = "unset"

    def __init__(self, exposure=None):
        FakeRealSense.exposure = exposure

    def __enter__(self):
        FakeRealSense.opened += 1
        return self

    def __exit__(self, *exc):
        FakeRealSense.closed += 1

    skips = []

    def capture(self, skip=0):
        FakeRealSense.skips.append(skip)
        output = BytesIO()
        Image.new("RGB", (1280, 720), (90, 90, 90)).save(output, format="JPEG")
        return output.getvalue()


def test_realsense_capture_runs_without_ssh_and_stores_photos(environment, monkeypatch):
    env = environment
    env.state.online = True
    FakeRealSense.opened = FakeRealSense.closed = 0
    monkeypatch.setattr(recovery, "RealSenseCamera", FakeRealSense)
    recovery.main(["--outbox", str(env.path), "capture", "--camera", "realsense",
                   "--inspection-id", str(env.inspection_id), "--device-id", "jetson-d435i",
                   "--camera-name", "D435i", "--count", "2", "--interval", "0"])
    stored = env.api.get("/photos").json()
    assert sorted((row["frame_id"], row["width"], row["height"], row["camera_name"]) for row in stored) == [
        (0, 1280, 720, "D435i"), (1, 1280, 720, "D435i")]
    assert (FakeRealSense.opened, FakeRealSense.closed, env.state.calls) == (1, 1, 0)
    assert FakeRealSense.exposure is None


def test_realsense_exposure_is_passed_to_camera_and_rejected_for_ssh(environment, monkeypatch):
    env = environment
    env.state.online = True
    monkeypatch.setattr(recovery, "RealSenseCamera", FakeRealSense)
    common = ["--outbox", str(env.path), "capture", "--inspection-id", str(env.inspection_id),
              "--device-id", "jetson-d435i", "--count", "1", "--interval", "0", "--exposure", "300"]
    recovery.main([*common, "--camera", "realsense"])
    assert FakeRealSense.exposure == 300
    with pytest.raises(SystemExit) as stopped:
        recovery.main([*common, "--ssh-target", "tester@jetson"])
    assert stopped.value.code == 2
    assert PhotoOutbox(env.path).status().count == 0


def test_ssh_camera_still_requires_target(environment):
    env = environment
    with pytest.raises(SystemExit) as stopped:
        recovery.main(["--outbox", str(env.path), "capture", "--inspection-id", str(env.inspection_id),
                       "--device-id", "jetson-test"])
    assert stopped.value.code == 2 and env.state.calls == 0


@pytest.mark.parametrize("keys,expected", [("\n\nq\n", 2), ("\n", 1), ("q\n", 0)])
def test_manual_capture_takes_one_photo_per_enter(environment, monkeypatch, keys, expected):
    import io
    env = environment
    env.state.online = True
    FakeRealSense.skips = []
    monkeypatch.setattr(recovery, "RealSenseCamera", FakeRealSense)
    monkeypatch.setattr(recovery.sys, "stdin", io.StringIO(keys))
    recovery.main(["--outbox", str(env.path), "capture", "--camera", "realsense", "--manual",
                   "--inspection-id", str(env.inspection_id), "--device-id", "jetson-d435i",
                   "--count", "50", "--interval", "5"])
    stored = env.api.get("/photos").json()
    assert sorted(row["frame_id"] for row in stored) == list(range(expected))
    assert FakeRealSense.skips == [recovery.STALE_FRAMES] * expected


def test_preview_capture_stores_each_shot_until_window_is_closed(environment, monkeypatch, tmp_path):
    env = environment
    env.state.online = True
    shots = iter([FakeRealSense().capture(), FakeRealSense().capture(), None])

    class FakePreview:
        closed = False

        def __init__(self, camera, markers):
            assert isinstance(camera, FakeRealSense) and markers == tmp_path / "table.json"

        def __call__(self, number):
            return next(shots)

        def close(self):
            FakePreview.closed = True

    (tmp_path / "table.json").write_text('{"marker_size_mm": 100, "markers": {"0": 0.0}}')
    monkeypatch.setattr(recovery, "RealSenseCamera", FakeRealSense)
    monkeypatch.setattr(recovery, "PreviewShutter", FakePreview)
    recovery.main(["--outbox", str(env.path), "capture", "--camera", "realsense", "--preview",
                   "--markers", str(tmp_path / "table.json"), "--inspection-id", str(env.inspection_id),
                   "--device-id", "jetson-d435i", "--count", "50", "--interval", "5"])
    assert sorted(row["frame_id"] for row in env.api.get("/photos").json()) == [0, 1]
    assert FakePreview.closed


def test_preview_is_rejected_for_ssh_camera(environment):
    env = environment
    with pytest.raises(SystemExit) as stopped:
        recovery.main(["--outbox", str(env.path), "capture", "--preview", "--ssh-target", "tester@jetson",
                       "--inspection-id", str(env.inspection_id), "--device-id", "jetson-test"])
    assert stopped.value.code == 2 and env.state.calls == 0
