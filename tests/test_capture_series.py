"""Repeated capture through the real API/store, with fake hardware and time."""
import json
import subprocess
from datetime import datetime, timedelta, timezone
from io import BytesIO
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient
from PIL import Image

import apps.edge.capture as capture_module
from apps.api.main import create_app

CAPTURE_ARGS = ("--ssh-target", "tester@jetson", "--device-id", "jetson-test")


@pytest.fixture
def series(tmp_path, monkeypatch):
    clock = SimpleNamespace(elapsed=0.0, pauses=[], starts=[], duration=0.5, failure=None)
    frames = []
    for color in [(200, 20, 30), (20, 200, 30), (20, 30, 200)]:
        output = BytesIO()
        Image.new("RGB", (16, 12), color).save(output, format="JPEG")
        frames.append(output.getvalue())

    def capture(target, device):
        assert (target, device) == ("tester@jetson", "/dev/video0")
        index = len(clock.starts)
        clock.starts.append(clock.elapsed)
        clock.elapsed += clock.duration
        if clock.failure is not None and index == 1:
            raise clock.failure
        return frames[index]

    def pause(seconds):
        clock.pauses.append(seconds)
        clock.elapsed += seconds

    class CaptureClock:
        @staticmethod
        def now(tz):
            assert tz == timezone.utc
            return datetime(2026, 10, 4, tzinfo=timezone.utc) + timedelta(seconds=clock.elapsed)

    real_client = httpx.Client
    with TestClient(create_app(tmp_path / "series.db")) as api:
        def forward(request):
            response = api.request(request.method, str(request.url), content=request.content,
                                   headers=request.headers)
            return httpx.Response(response.status_code, headers=response.headers, content=response.content)

        def make_client(**kwargs):
            return real_client(transport=httpx.MockTransport(forward), **kwargs)

        monkeypatch.setattr(capture_module, "capture", capture)
        monkeypatch.setattr(capture_module, "monotonic", lambda: clock.elapsed)
        monkeypatch.setattr(capture_module, "sleep", pause)
        monkeypatch.setattr(capture_module, "datetime", CaptureClock)
        monkeypatch.setattr(capture_module.httpx, "Client", make_client)
        yield api, clock, frames


def test_series_stores_fresh_frames_in_one_inspection(series, capsys):
    # Given distinct camera frames and a deterministic clock.
    api, clock, frames = series
    # When three captures are requested starting at frame 5.
    capture_module.main([*CAPTURE_ARGS, "--count", "3", "--interval", "2",
                         "--frame-id", "5", "--camera-name", "SC-100"])
    # Then each freshly captured image and timestamp belongs to the same inspection.
    receipts = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    assert len(receipts) == 3
    assert len({receipt["inspection_id"] for receipt in receipts}) == 1
    assert len({receipt["id"] for receipt in receipts}) == 3
    assert {receipt["device_id"] for receipt in receipts} == {"jetson-test"}
    assert len(api.get("/inspections").json()) == 1
    assert [receipt["frame_id"] for receipt in receipts] == [5, 6, 7]
    assert [api.get(receipt["image_url"]).content for receipt in receipts] == frames
    assert [receipt["captured_at"] for receipt in receipts] == [
        "2026-10-04T00:00:00Z", "2026-10-04T00:00:02Z", "2026-10-04T00:00:04Z",
    ]
    assert clock.starts == [0, 2, 4] and clock.pauses == [1.5, 1.5]
    assert api.get("/events").json() == []


def test_series_appends_to_existing_live_inspection(series, capsys):
    api, _, _ = series
    inspection_id = api.post("/inspections", json={"name": "Existing", "source_mode": "live"}).json()["id"]
    capture_module.main([*CAPTURE_ARGS, "--count", "2",
                         "--inspection-id", inspection_id, "--frame-id", "10"])
    receipts = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    assert [receipt["inspection_id"] for receipt in receipts] == [inspection_id, inspection_id]
    assert [receipt["frame_id"] for receipt in receipts] == [10, 11]
    assert len(api.get("/inspections").json()) == 1


def test_single_capture_default_has_no_trailing_delay(series, capsys):
    api, clock, _ = series
    capture_module.main(list(CAPTURE_ARGS))
    receipt = json.loads(capsys.readouterr().out)
    assert receipt["frame_id"] == 0 and len(api.get("/photos").json()) == 1
    assert clock.starts == [0] and clock.pauses == []


@pytest.mark.parametrize("interval,duration,starts", [
    ("0", 0.5, [0, 0.5, 1]),
    ("2", 3.0, [0, 3, 6]),
])
def test_zero_interval_and_slow_capture_never_queue_catchup(series, interval, duration, starts):
    api, clock, _ = series
    clock.duration = duration
    capture_module.main([*CAPTURE_ARGS, "--count", "3", "--interval", interval])
    assert clock.starts == starts and clock.pauses == []
    assert len(api.get("/photos").json()) == 3


@pytest.mark.parametrize("failure,code", [
    (subprocess.CalledProcessError(1, ["ssh"]), 1),
    (subprocess.TimeoutExpired(["ssh"], 45), 1),
    (KeyboardInterrupt(), 130),
])
def test_capture_failure_preserves_acknowledged_photos_and_stops(series, capsys, failure, code):
    api, clock, _ = series
    clock.failure = failure
    with pytest.raises(SystemExit) as exc:
        capture_module.main([*CAPTURE_ARGS, "--count", "3"])
    output = capsys.readouterr()
    receipts = [json.loads(line) for line in output.out.splitlines()]
    assert exc.value.code == code and len(receipts) == 1
    assert len(api.get("/photos").json()) == 1 and len(clock.starts) == 2
    assert clock.pauses == [1.5]
    progress = dict(field.split("=", 1) for field in output.err.splitlines()[-1].split() if "=" in field)
    assert progress == {"saved": "1", "inspection_id": receipts[0]["inspection_id"], "next_frame_id": "1"}


def test_upload_rejection_stops_without_losing_prior_image(series, capsys):
    api, clock, frames = series
    frames[1] = b"invalid camera image"
    with pytest.raises(SystemExit) as exc:
        capture_module.main([*CAPTURE_ARGS, "--count", "3"])
    receipts = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    assert exc.value.code == 1 and len(receipts) == 1 and len(clock.starts) == 2
    stored = api.get("/photos").json()
    assert len(stored) == 1 and api.get(stored[0]["image_url"]).content == frames[0]


@pytest.mark.parametrize("arguments", [
    ["--count", "0"], ["--count", "-1"], ["--count", "1.5"],
    ["--interval", "-1"], ["--interval", "nan"], ["--interval", "inf"],
])
def test_invalid_series_options_fail_before_capture(arguments, monkeypatch):
    def unexpected_capture(*args):
        pytest.fail("invalid options must not access the camera")

    monkeypatch.setattr(capture_module, "capture", unexpected_capture)
    with pytest.raises(SystemExit) as exc:
        capture_module.main([*CAPTURE_ARGS, *arguments])
    assert exc.value.code == 2
