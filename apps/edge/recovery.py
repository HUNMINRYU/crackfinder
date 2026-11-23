"""Finite capture (SSH webcam or local RealSense) with a durable outbox and explicit pending-photo replay."""
import argparse
import json
import sqlite3
import subprocess
import sys
from collections.abc import Callable
from contextlib import ExitStack
from datetime import datetime, timezone
from pathlib import Path
from time import monotonic, sleep
from typing import Annotated, ClassVar, Literal, assert_never
from uuid import UUID, uuid4

import httpx
from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError

from apps.api.models import InspectionInput, PhotoInput
from apps.api.photos import MAX_PHOTO_BYTES
from apps.edge.capture import capture, device_id, ssh_target, upload, video_device
from apps.edge.mock import api_headers, api_url, count_value, interval_value
from apps.edge.outbox import OutboxFull, OutboxLimits, PendingPhoto, PhotoOutbox, ReceiptMismatch
from apps.edge.preview import PreviewShutter
from apps.edge.realsense import CameraError, RealSenseCamera


class CommonArgs(BaseModel):
    model_config: ClassVar[ConfigDict] = ConfigDict(frozen=True)
    outbox: Path
    base_url: str
    max_photos: int
    max_bytes: int


class PrepareArgs(CommonArgs):
    command: Literal["prepare"]
    name: str


class CaptureArgs(CommonArgs):
    command: Literal["capture"]
    inspection_id: UUID
    camera: Literal["ssh-usb", "realsense"]
    exposure: int | None
    manual: bool
    preview: bool
    markers: Path | None
    ssh_target: str | None
    device_id: str
    device: str
    camera_name: str
    frame_id: int
    count: int
    interval: float


class FlushArgs(CommonArgs):
    command: Literal["flush"]


class StatusArgs(CommonArgs):
    command: Literal["status"]


Arguments = PrepareArgs | CaptureArgs | FlushArgs | StatusArgs


class InspectionReceipt(BaseModel):
    model_config: ClassVar[ConfigDict] = ConfigDict(frozen=True)
    id: UUID


STALE_FRAMES = 2


def shutter_pressed(number: int) -> bool:
    print(f"[{number}] Enter = 촬영, q = 끝 > ", end="", file=sys.stderr, flush=True)
    line = sys.stdin.readline()
    return line != "" and line.strip().lower() != "q"


def flush(outbox: PhotoOutbox, client: httpx.Client) -> int:
    """Replay original identities in FIFO order, removing only confirmed receipts."""
    acknowledged = 0
    while (photo := outbox.first()) is not None:
        receipt = upload(client, photo.inspection_id, (photo.metadata, photo.jpeg))
        outbox.acknowledge(receipt)
        acknowledged += 1
        print(json.dumps({"event": "stored", "photo": receipt.model_dump(mode="json")}), flush=True)
    return acknowledged


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Durable local photo queue; no AI analysis")
    _ = parser.add_argument("--outbox", type=Path, default=Path("runtime/pending-photos.sqlite3"))
    _ = parser.add_argument("--base-url", type=api_url, default="http://127.0.0.1:8000")
    _ = parser.add_argument("--max-photos", type=count_value, default=1000)
    _ = parser.add_argument("--max-bytes", type=count_value, default=256 * 1024 * 1024)
    commands = parser.add_subparsers(dest="command", required=True)
    prepare_parser = commands.add_parser("prepare", help="create a live inspection while API is online")
    _ = prepare_parser.add_argument("--name", default="Recoverable USB inspection")
    capture_parser = commands.add_parser("capture", help="queue new photos, even while API is down")
    _ = capture_parser.add_argument("--inspection-id", type=UUID, required=True)
    _ = capture_parser.add_argument("--camera", choices=["ssh-usb", "realsense"], default="ssh-usb",
                                    help="ssh-usb: Mac pulls a webcam JPEG over SSH; realsense: run on the Jetson")
    _ = capture_parser.add_argument("--exposure", type=count_value,
                                    help="realsense only: fixed colour exposure (camera units); default auto")
    _ = capture_parser.add_argument("--manual", action="store_true",
                                    help="take one photo per Enter (q or end of input stops); --count is the maximum")
    _ = capture_parser.add_argument("--preview", action="store_true",
                                    help="realsense only: live window, Space/Enter takes a photo, Q/Esc finishes")
    _ = capture_parser.add_argument("--markers", type=Path,
                                    help="with --preview: marker table.json to show marker ids and robot position")
    _ = capture_parser.add_argument("--ssh-target", type=ssh_target)
    _ = capture_parser.add_argument("--device-id", type=device_id, required=True)
    _ = capture_parser.add_argument("--device", type=video_device, default="/dev/video0")
    _ = capture_parser.add_argument("--camera-name", default="USB camera")
    _ = capture_parser.add_argument("--frame-id", type=int, default=0)
    _ = capture_parser.add_argument("--count", type=count_value, default=1)
    _ = capture_parser.add_argument("--interval", type=interval_value, default=2.0)
    _ = commands.add_parser("flush", help="replay pending originals without taking new photos")
    _ = commands.add_parser("status", help="show local pending count and JPEG bytes, without networking")
    args = TypeAdapter[Arguments](
        Annotated[Arguments, Field(discriminator="command")]
    ).validate_python(parser.parse_args(argv), from_attributes=True)
    if isinstance(args, CaptureArgs) and args.camera == "ssh-usb" and args.ssh_target is None:
        parser.error("--ssh-target is required with --camera ssh-usb")
    if isinstance(args, CaptureArgs) and args.camera == "ssh-usb" and (args.exposure is not None or args.preview):
        parser.error("--exposure and --preview are only supported with --camera realsense")
    if isinstance(args, CaptureArgs) and args.markers is not None and not args.markers.is_file():
        parser.error(f"marker table not found: {args.markers}")
    captured = 0
    acknowledged = 0
    next_frame_id: int | None = None
    try:
        outbox = PhotoOutbox(args.outbox, OutboxLimits(args.max_photos, args.max_bytes))
        match args:
            case StatusArgs():
                status = outbox.status()
                print(json.dumps({"pending": status.count, "pending_bytes": status.bytes}), flush=True)
                return
            case PrepareArgs():
                payload = InspectionInput(name=args.name, source_mode="live")
                with httpx.Client(base_url=args.base_url, timeout=5, trust_env=False,
                                  headers=api_headers()) as client:
                    response = client.post("/inspections", json=payload.model_dump(mode="json"))
                    _ = response.raise_for_status()
                    inspection_id = InspectionReceipt.model_validate_json(response.content).id
                print(json.dumps({"inspection_id": str(inspection_id)}), flush=True)
                return
            case FlushArgs():
                with httpx.Client(base_url=args.base_url, timeout=5, trust_env=False,
                                  headers=api_headers()) as client:
                    acknowledged = flush(outbox, client)
            case CaptureArgs():
                with httpx.Client(base_url=args.base_url, timeout=5, trust_env=False,
                                  headers=api_headers()) as client, ExitStack() as camera_scope:
                    shutter: Callable[[int], bytes | None]
                    match args.camera:
                        case "realsense":
                            camera = camera_scope.enter_context(RealSenseCamera(args.exposure))
                            if args.preview:
                                preview = PreviewShutter(camera, args.markers)
                                _ = camera_scope.callback(preview.close)
                                shutter = preview
                            elif args.manual:
                                shutter = lambda number: (camera.capture(skip=STALE_FRAMES)
                                                          if shutter_pressed(number) else None)
                            else:
                                shutter = lambda _number: camera.capture()
                        case "ssh-usb":
                            target, device = args.ssh_target, args.device
                            assert target is not None
                            shutter = lambda number: (capture(target, device)
                                                      if not args.manual or shutter_pressed(number) else None)
                        case unreachable_camera:
                            assert_never(unreachable_camera)
                    for index in range(args.count):
                        started = monotonic()
                        # Leave room for the API's largest permitted JPEG before touching the camera.
                        outbox.ensure_capacity(MAX_PHOTO_BYTES)
                        shot = shutter(index + 1)
                        if shot is None:
                            break
                        jpeg = shot
                        metadata = PhotoInput(
                            photo_id=uuid4(), device_id=args.device_id,
                            captured_at=datetime.now(timezone.utc),
                            frame_id=args.frame_id + index, camera_name=args.camera_name,
                        )
                        if len(jpeg) > MAX_PHOTO_BYTES:
                            parser.exit(1, "Camera photo exceeds the API's 8 MiB limit; capture stopped.\n")
                        outbox.put(PendingPhoto(args.inspection_id, metadata, jpeg))
                        captured += 1
                        print(json.dumps({
                            "event": "queued", "inspection_id": str(args.inspection_id),
                            "photo": metadata.model_dump(mode="json"), "size_bytes": len(jpeg),
                        }), flush=True)
                        try:
                            acknowledged += flush(outbox, client)
                        except httpx.TransportError as exc:
                            print(f"Upload deferred; original retained: {exc}", file=sys.stderr, flush=True)
                        except httpx.HTTPStatusError as exc:
                            if exc.response.status_code < 500:
                                raise
                            print(f"Upload deferred; original retained: {exc}", file=sys.stderr, flush=True)
                        if index + 1 < args.count and not (args.manual or args.preview):
                            remaining = args.interval - (monotonic() - started)
                            if remaining > 0:
                                sleep(remaining)
                next_frame_id = args.frame_id + captured
            case unreachable:
                assert_never(unreachable)
        status = outbox.status()
        summary = {
            "event": "finished", "captured": captured, "acknowledged": acknowledged,
            "pending": status.count, "pending_bytes": status.bytes,
        }
        if next_frame_id is not None:
            summary["next_frame_id"] = next_frame_id
        print(json.dumps(summary), flush=True)
        if status.count:
            parser.exit(3, "Pending photos retained; restore the API and run recovery flush.\n")
    except KeyboardInterrupt:
        parser.exit(130, f"Stopped; committed pending photos retained. outbox={args.outbox}\n")
    except (httpx.HTTPError, subprocess.CalledProcessError, subprocess.TimeoutExpired,
            OSError, sqlite3.Error, ValidationError, OutboxFull, ReceiptMismatch, CameraError) as exc:
        parser.exit(1, f"Recovery failed: {exc}\nCommitted pending photos retained. outbox={args.outbox}\n")


if __name__ == "__main__":
    main()
