"""Capture NEW Jetson USB photos over SSH, then upload to the API (loopback, or LAN with a token).

Run on the Mac: uv run python -m apps.edge.capture --ssh-target user@jetson --device-id jetson-dev
The Jetson needs v4l2-ctl and timeout.
"""
import argparse
import re
import shlex
import subprocess
from datetime import datetime, timezone
from time import monotonic, sleep
from uuid import UUID, uuid4

import httpx
from pydantic import TypeAdapter, ValidationError

from apps.api.models import DeviceId, PhotoInput, StoredPhoto
from apps.edge.mock import count_value, interval_value, api_headers, api_url


def ssh_target(value: str) -> str:
    if re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9_.-]*@[A-Za-z0-9][A-Za-z0-9.-]*", value) is None:
        raise argparse.ArgumentTypeError("ssh-target must be user@hostname or user@IPv4")
    return value


def video_device(value: str) -> str:
    if re.fullmatch(r"/dev/video[0-9]+", value) is None:
        raise argparse.ArgumentTypeError("device must be /dev/video followed by a number")
    return value


def device_id(value: str) -> str:
    try:
        return TypeAdapter(DeviceId).validate_python(value)
    except ValidationError as exc:
        raise argparse.ArgumentTypeError("device-id must be a stable 1-64 character ASCII identifier") from exc


def capture(target: str, device: str) -> bytes:
    """Receive JPEG bytes via authenticated SSH, without remote photo files."""
    setup = shlex.join([
        "timeout", "-k", "3s", "10s", "v4l2-ctl", "-d", device,
        "--set-fmt-video=width=1280,height=720,pixelformat=MJPG", "--set-parm=30",
    ])
    stream = shlex.join([
        "timeout", "-k", "3s", "25s", "v4l2-ctl", "-d", device,
        "--stream-mmap=4", "--stream-skip=29", "--stream-count=1", "--stream-to=-",
    ])
    result = subprocess.run(
        ["ssh", "-T", "-o", "ConnectTimeout=10", "-o", "StrictHostKeyChecking=accept-new",
         target, f"{setup} >/dev/null && {stream}"],
        stdout=subprocess.PIPE, check=True, timeout=45,
    )
    return result.stdout


def upload(client: httpx.Client, inspection_id: UUID,
           photo: tuple[PhotoInput, bytes]) -> StoredPhoto:
    metadata, jpeg = photo
    response = client.post(
        f"/inspections/{inspection_id}/photos",
        params=metadata.model_dump(mode="json"),
        content=jpeg, headers={"Content-Type": "image/jpeg"},
    )
    response.raise_for_status()
    return StoredPhoto.model_validate(response.json())


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Capture fresh USB photos; no AI analysis")
    parser.add_argument("--ssh-target", type=ssh_target, required=True)
    parser.add_argument("--device-id", type=device_id, required=True,
                        help="stable device identifier, independent of its network address")
    parser.add_argument("--device", type=video_device, default="/dev/video0")
    parser.add_argument("--camera-name", default="USB camera")
    parser.add_argument("--inspection-id", type=UUID)
    parser.add_argument("--name", default="USB photo inspection")
    parser.add_argument("--frame-id", type=int, default=0)
    parser.add_argument("--count", type=count_value, default=1, help="number of new photos (default: 1)")
    parser.add_argument("--interval", type=interval_value, default=2.0,
                        help="minimum seconds between capture starts (default: 2)")
    parser.add_argument("--base-url", type=api_url, default="http://127.0.0.1:8000")
    args = parser.parse_args(argv)
    saved_count = 0
    inspection_id = args.inspection_id
    try:
        with httpx.Client(base_url=args.base_url, timeout=30, trust_env=False, headers=api_headers()) as client:
            client.get("/health").raise_for_status()
            for index in range(args.count):
                started = monotonic()
                # The Mac's UTC request time does not depend on the Jetson RTC.
                metadata = PhotoInput(photo_id=uuid4(), device_id=args.device_id,
                                      captured_at=datetime.now(timezone.utc),
                                      frame_id=args.frame_id + index, camera_name=args.camera_name)
                jpeg = capture(args.ssh_target, args.device)
                if inspection_id is None:
                    response = client.post("/inspections", json={"name": args.name, "source_mode": "live"})
                    response.raise_for_status()
                    inspection_id = UUID(response.json()["id"])
                saved = upload(client, inspection_id, (metadata, jpeg))
                saved_count += 1
                print(saved.model_dump_json(), flush=True)
                if index + 1 < args.count:
                    remaining = args.interval - (monotonic() - started)
                    if remaining > 0:
                        sleep(remaining)
    except KeyboardInterrupt:
        parser.exit(130, f"Stopped. saved={saved_count} inspection_id={inspection_id} "
                        f"next_frame_id={args.frame_id + saved_count}\n")
    except (httpx.HTTPError, subprocess.CalledProcessError, subprocess.TimeoutExpired,
            OSError, ValidationError) as exc:
        parser.exit(1, f"Photo capture/upload failed: {exc}\n"
                       f"saved={saved_count} inspection_id={inspection_id} "
                       f"next_frame_id={args.frame_id + saved_count}\n")


if __name__ == "__main__":
    main()
