"""Manual hardware check; run from the repository root with its existing venv.

uv run --no-sync python tests/check_photo_recovery.py \
    --ssh-target user@jetson --device-id jetson-dev [--device /dev/video0]
Takes exactly five NEW SSH camera photos. Runtime evidence is retained.
Scope: capture-controller Mac outbox only; no Jetson standalone/offline SSH capture or AI.
"""
import argparse
import json
import os
import queue
import re
import signal
import sqlite3
import subprocess
import sys
import tempfile
import threading
from collections.abc import Generator
from contextlib import closing, contextmanager
from hashlib import sha256
from pathlib import Path
from typing import ClassVar, Final
from uuid import UUID

import httpx
from pydantic import BaseModel, ConfigDict, JsonValue, TypeAdapter

ROOT: Final = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from apps.api.models import PhotoInput, StoredPhoto
from apps.edge.capture import device_id, ssh_target, video_device
from apps.edge.outbox import PendingPhoto


class Output(BaseModel):
    model_config: ClassVar[ConfigDict] = ConfigDict(frozen=True)
    event: str | None = None
    inspection_id: UUID | None = None
    photo: PhotoInput | StoredPhoto | None = None
    captured: int | None = None
    acknowledged: int | None = None
    pending: int | None = None
    pending_bytes: int | None = None


class Args(BaseModel):
    model_config: ClassVar[ConfigDict] = ConfigDict(frozen=True)
    ssh_target: str
    device_id: str
    device: str


def require(condition: bool, message: str) -> None:
    if not condition:
        raise RuntimeError(message)


def stop(process: subprocess.Popen[str]) -> None:
    """Reap owned processes, killing the POSIX group if descendants remain."""
    try:
        if process.returncode is None:
            process.terminate()
        try:
            _ = process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            if os.name == "posix":
                os.killpg(process.pid, signal.SIGKILL)
            else:
                process.kill()
            _ = process.wait(timeout=5)
            raise RuntimeError(f"child required forced shutdown: {process.args}")
    finally:
        if os.name == "posix":
            try:
                os.killpg(process.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass  # The whole owned process group has already exited.


@contextmanager
def server(db: Path, log: Path, port: int, exits: list[int]) -> Generator[int, None, None]:
    """Subscribe to Uvicorn's bound-port log, never probe or sleep for readiness."""
    ready: queue.Queue[int | None] = queue.Queue()
    process: subprocess.Popen[str] = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "apps.api.main:app", "--host", "127.0.0.1",
         "--port", str(port), "--no-use-colors"],
        cwd=ROOT, env={**os.environ, "CRACKFINDER_DB_PATH": str(db)},
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
        start_new_session=os.name == "posix",
    )

    def consume() -> None:
        announced = False
        assert process.stdout is not None
        with process.stdout, log.open("w", encoding="utf-8") as output:
            for line in map(str, process.stdout):
                _ = output.write(line)
                output.flush()
                match = re.search(r"Uvicorn running on http://127\.0\.0\.1:(\d+)", line)
                if match and not announced:
                    ready.put(int(match.group(1)))
                    announced = True
        if not announced:
            ready.put(None)

    reader = threading.Thread(target=consume, daemon=True)
    try:
        reader.start()
        bound = ready.get(timeout=30)
        require(bound is not None and bound > 0, f"API startup failed; see {log}")
        assert bound is not None
        require(port == 0 or bound == port, "API restart changed port")
        yield bound
    finally:
        try:
            stop(process)
        finally:
            reader.join(timeout=5)
            require(not reader.is_alive(), f"API log reader did not close: {log}")
            if process.returncode is not None:
                exits.append(process.returncode)
        require(process.returncode in (0, -signal.SIGTERM), f"API failed; see {log}")


def snapshot(path: Path, backup: Path) -> list[PendingPhoto]:
    """Read committed originals without acknowledging; backup via SQLite itself."""
    with closing(sqlite3.connect(f"{path.as_uri()}?mode=ro", uri=True)) as source:
        rows = TypeAdapter(list[tuple[str, str, str, bytes]]).validate_python(source.execute(
            "SELECT photo_id, inspection_id, metadata, jpeg FROM pending_photos ORDER BY sequence"
        ).fetchall())
        with closing(sqlite3.connect(backup)) as destination:
            source.backup(destination)
    originals: list[PendingPhoto] = []
    for photo_id, inspection_id, metadata, jpeg in rows:
        parsed = PhotoInput.model_validate_json(metadata)
        require(str(parsed.photo_id) == photo_id, "outbox identity disagrees with metadata")
        originals.append(PendingPhoto(UUID(inspection_id), parsed, bytes(jpeg)))
    return originals


def verify(client: httpx.Client, originals: list[PendingPhoto]) -> list[StoredPhoto]:
    """Check all API rows, complete receipts, unchanged JPEGs and absent inference."""
    response = client.get("/photos")
    _ = response.raise_for_status()
    saved = TypeAdapter(list[StoredPhoto]).validate_json(response.content)
    by_id = {photo.id: photo for photo in saved}
    require(len(saved) == len(by_id) == 5, "expected precisely five unique saved photos")
    require(set(by_id) == {photo.metadata.photo_id for photo in originals}, "saved IDs changed")
    for original in originals:
        metadata, photo = original.metadata, by_id[original.metadata.photo_id]
        require(
            (photo.id, photo.inspection_id, photo.device_id, photo.frame_id, photo.camera_name,
             photo.captured_at, photo.size_bytes, photo.inference_status, photo.source_mode)
            == (metadata.photo_id, original.inspection_id, metadata.device_id, metadata.frame_id,
                metadata.camera_name, metadata.captured_at, len(original.jpeg), "not_run", "live"),
            f"original metadata changed: {photo.id}",
        )
        require(photo.image_url == f"/photos/{photo.id}/image", "nonlocal image URL")
        image = client.get(photo.image_url)
        _ = image.raise_for_status()
        require(sha256(image.content).digest() == sha256(original.jpeg).digest(),
                f"original JPEG changed: {photo.id}")
    events = client.get("/events")
    _ = events.raise_for_status()
    require(TypeAdapter(list[JsonValue]).validate_json(events.content) == [],
            "photo recovery created detection events")
    return saved


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    _ = parser.add_argument("--ssh-target", type=ssh_target, required=True)
    _ = parser.add_argument("--device-id", type=device_id, required=True)
    _ = parser.add_argument("--device", type=video_device, default="/dev/video0")
    args = Args.model_validate(parser.parse_args(), from_attributes=True)
    (ROOT / "runtime").mkdir(exist_ok=True)
    runtime = Path(tempfile.mkdtemp(prefix="crackfinder-photo-recovery-", dir=ROOT / "runtime")).resolve()
    db, outbox, replay = (runtime / name for name in ("api.sqlite3", "outbox.sqlite3", "replay.sqlite3"))
    codes: dict[str, int] = {}
    api_exits: list[int] = []
    summary: dict[str, JsonValue] = {
               "runtime": str(runtime), "api_db": str(db), "outbox": str(outbox),
               "replay_outbox": str(replay),
               "scope": "capture-controller Mac outbox only; no Jetson standalone/offline SSH capture or AI",
               "success": False}
    base_url = ""

    def cli(path: Path, label: str, command: str, *flags: str, expected: int = 0) -> list[Output]:
        process: subprocess.Popen[str] = subprocess.Popen(
            [sys.executable, "-m", "apps.edge.recovery", "--outbox", str(path),
             "--base-url", base_url, command, *flags], cwd=ROOT,
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
            start_new_session=os.name == "posix",
        )
        try:
            stdout, stderr = process.communicate(timeout=300)
        finally:
            stop(process)
        codes[label] = process.returncode
        _ = (runtime / f"{label}.stdout").write_text(stdout, encoding="utf-8")
        _ = (runtime / f"{label}.stderr").write_text(stderr, encoding="utf-8")
        require(process.returncode == expected, f"{label} exit {process.returncode}: {stderr}")
        return [Output.model_validate_json(line) for line in stdout.splitlines() if line.strip()]

    def drained(path: Path, label: str) -> list[StoredPhoto]:
        messages = cli(path, label, "flush")
        stored = [message.photo for message in messages if message.event == "stored"]
        require(len(stored) == 5 and all(isinstance(photo, StoredPhoto) for photo in stored),
                f"{label}: missing stored receipts")
        require(messages[-1].event == "finished" and messages[-1].captured == 0
                and messages[-1].acknowledged == 5 and messages[-1].pending == 0,
                f"{label}: unexpected flush summary")
        require(cli(path, f"{label}_status", "status") == [Output(pending=0, pending_bytes=0)],
                f"{label}: outbox not empty")
        return [photo for photo in stored if isinstance(photo, StoredPhoto)]

    try:
        with server(db, runtime / "api-initial.log", 0, api_exits) as port:
            base_url = f"http://127.0.0.1:{port}"
            summary["base_url"] = base_url
            prepared = cli(outbox, "prepare", "prepare", "--name", "Manual photo recovery")
            require(len(prepared) == 1 and prepared[0].inspection_id is not None, "missing inspection")
            inspection_id = str(prepared[0].inspection_id)
            summary["inspection_id"] = inspection_id
        captured = cli(outbox, "capture", "capture", "--inspection-id", inspection_id,
                       "--ssh-target", args.ssh_target, "--device-id", args.device_id,
                       "--device", args.device, "--camera-name", "Recovery hardware check",
                       "--frame-id", "0", "--count", "5", "--interval", "0", expected=3)
        queued = [message for message in captured if message.event == "queued"]
        require(len(queued) == 5 and not any(message.event == "stored" for message in captured),
                "offline capture did not retain all five originals")
        require(captured[-1].event == "finished" and captured[-1].captured == 5
                and captured[-1].acknowledged == 0 and captured[-1].pending == 5, "capture summary")
        status = cli(outbox, "offline_status", "status")
        originals = snapshot(outbox, replay)
        total = sum(len(photo.jpeg) for photo in originals)
        require(len(originals) == 5 and status == [Output(pending=5, pending_bytes=total)],
                "five originals did not survive writer exit")
        require(captured[-1].pending_bytes == total, "capture byte count differs from retained bytes")
        require([photo.metadata.frame_id for photo in originals] == list(range(5))
                and all(str(photo.inspection_id) == inspection_id
                        and photo.metadata.device_id == args.device_id
                        and photo.metadata.camera_name == "Recovery hardware check" for photo in originals),
                "queued inspection/device/frame identity changed")
        require([message.photo for message in queued] == [photo.metadata for photo in originals],
                "queued metadata differs from committed originals")
        summary["originals"] = [{"metadata": photo.metadata.model_dump(mode="json"),
                                 "sha256": sha256(photo.jpeg).hexdigest(), "bytes": len(photo.jpeg)}
                                for photo in originals]
        summary["offline_pending"] = status[0].model_dump(exclude_none=True)
        with server(db, runtime / "api-drain.log", port, api_exits):
            with httpx.Client(base_url=base_url, timeout=10, trust_env=False) as client:
                receipts = drained(outbox, "flush")
                saved = verify(client, originals)
                require({photo.id: photo for photo in receipts} == {photo.id: photo for photo in saved},
                        "flush receipts differ from stored receipts")
                replayed = drained(replay, "replay")
                require(replayed == receipts and verify(client, originals) == saved,
                        "ambiguous-ack replay changed original receipts/received_at or duplicated photos")
                summary["replay"] = {"acknowledged": len(replayed), "receipts_unchanged": True}
        with server(db, runtime / "api-persist.log", port, api_exits):
            with httpx.Client(base_url=base_url, timeout=10, trust_env=False) as client:
                require(verify(client, originals) == saved, "receipts/bytes changed after API restart")
        summary.update(success=True, saved_count=len(saved), event_count=0,
                       receipts=[photo.model_dump(mode="json") for photo in saved],
                       restart_outcomes=["same DB/port drained originals", "same receipts/bytes persisted"])
    finally:
        summary["exit_codes"] = {name: code for name, code in codes.items()}
        summary["api_exit_codes"] = [code for code in api_exits]
        print(json.dumps(summary, ensure_ascii=True), flush=True)


if __name__ == "__main__":
    main()
