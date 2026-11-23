"""Run a detector on stored photos that have not been analyzed and store linked results.

Run on the machine that hosts the API, or on the Jetson with CRACKFINDER_API_TOKEN set:
  uv run --group inference python -m apps.edge.analyze --model best.pt
  uv run --group inference python -m apps.edge.analyze --model best.pt --markers table.json --watch 2
Each result is a detection event with photo_id; retries reuse a deterministic event_id.
With --markers, ArUco pipe markers give each photo a position; photos between two marker fixes
are interpolated by capture time.
"""
import argparse
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Protocol
from uuid import NAMESPACE_URL, UUID, uuid5

import httpx

from apps.api.models import Detection, EventInput, Position, StoredPhoto
from apps.edge.markers import DEFAULT_HFOV_DEG, interpolate
from apps.edge.mock import api_headers, api_url

Locator = Callable[[bytes], Position | None]
Anchors = dict[UUID, tuple[datetime, Position]]


class JpegPredictor(Protocol):
    def predict_jpeg(self, jpeg: bytes) -> list[dict[str, object]]: ...


@dataclass(frozen=True, slots=True)
class AnalysisSummary:
    analyzed: int
    failed: int
    deferred: int = 0


def event_id_for(photo_id: UUID, model_version: str) -> UUID:
    return uuid5(NAMESPACE_URL, f"crackfinder:{photo_id}:{model_version}")


def locate(photos: list[tuple[StoredPhoto, bytes]], locator: Locator | None,
           anchors: Anchors) -> list[Position | None]:
    if locator is None:
        return [None] * len(photos)
    fixes = [locator(jpeg) for _, jpeg in photos]
    result: list[Position | None] = list(fixes)
    for inspection_id in {photo.inspection_id for photo, _ in photos}:
        indexes = [i for i, (photo, _) in enumerate(photos) if photo.inspection_id == inspection_id]
        keyed: list[tuple[datetime, Position | None, int | None]] = [
            (photos[i][0].captured_at, fixes[i], i) for i in indexes]
        anchor = anchors.get(inspection_id)
        if anchor is not None:
            keyed.append((anchor[0], anchor[1], None))
        keyed.sort(key=lambda sample: sample[0])
        located = interpolate([(when, fix) for when, fix, _ in keyed])
        for (_, _, i), position in zip(keyed, located):
            if i is not None:
                result[i] = position
        for i in reversed(indexes):
            fix = fixes[i]
            if fix is not None:
                anchors[inspection_id] = (photos[i][0].captured_at, fix)
                break
    return result


def analyze_pending(client: httpx.Client, predictor: JpegPredictor, model_version: str,
                    inspection_id: UUID | None = None, limit: int = 200, locator: Locator | None = None,
                    anchors: Anchors | None = None, hold: timedelta | None = None) -> AnalysisSummary:
    anchors = {} if anchors is None else anchors
    params: dict[str, str | int] = {"inference_status": "not_run", "limit": limit}
    if inspection_id is not None:
        params["inspection_id"] = str(inspection_id)
    response = client.get("/photos", params=params)
    response.raise_for_status()
    photos = sorted((StoredPhoto.model_validate(item) for item in response.json()), key=lambda p: (p.captured_at, p.frame_id))
    images: list[tuple[StoredPhoto, bytes]] = []
    for photo in photos:
        image = client.get(photo.image_url)
        image.raise_for_status()
        images.append((photo, image.content))
    positions = locate(images, locator, anchors)
    now = datetime.now(timezone.utc)
    analyzed = failed = deferred = 0
    for (photo, jpeg), position in zip(images, positions):
        if position is None and locator is not None and hold is not None and now - photo.captured_at < hold:
            deferred += 1
            continue
        try:
            detections = [Detection.model_validate(item) for item in predictor.predict_jpeg(jpeg)]
            event = EventInput(
                schema_version="1.0", event_id=event_id_for(photo.id, model_version),
                inspection_id=str(photo.inspection_id), frame_id=photo.frame_id,
                captured_at=photo.captured_at, source_mode="live", model_version=model_version,
                detections=detections, observed_position_m=position.s_m if position else None,
                photo_id=photo.id, position=position,
            )
        except Exception as exc:  # model/runtime boundary: record the failure on the photo and move on
            failure = client.put(f"/photos/{photo.id}/analysis", json={
                "status": "failed", "model_version": model_version,
                "error": f"{type(exc).__name__}: {exc}"[:500]})
            failure.raise_for_status()
            failed += 1
            print(f"failed photo={photo.id} error={type(exc).__name__}: {exc}", flush=True)
            continue
        stored = client.post("/events", json=event.model_dump(mode="json"))
        stored.raise_for_status()
        analyzed += 1
        where = f"{position.s_m:.2f}m({position.source})" if position else "unknown"
        print(f"analyzed photo={photo.id} detections={len(detections)} position={where} event={event.event_id}",
              flush=True)
    return AnalysisSummary(analyzed=analyzed, failed=failed, deferred=deferred)


def marker_locator(table_path: Path, hfov_deg: float) -> Locator:
    from apps.edge.markers import MarkerTable, detect, position_from_sightings

    table = MarkerTable.load(table_path)

    def locator(jpeg: bytes) -> Position | None:
        try:
            sightings = detect(jpeg)
        except ValueError:
            return None
        return position_from_sightings(sightings, table, hfov_deg)

    return locator


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Analyze stored photos with a YOLO model")
    _ = parser.add_argument("--model", required=True, help="YOLO weights path or name, e.g. best.pt")
    _ = parser.add_argument("--model-version", help="recorded on results (default: weights file name)")
    _ = parser.add_argument("--inspection-id", type=UUID)
    _ = parser.add_argument("--conf", type=float, default=0.25)
    _ = parser.add_argument("--imgsz", type=int, default=640)
    _ = parser.add_argument("--limit", type=int, default=200, choices=range(1, 201), metavar="1-200")
    _ = parser.add_argument("--base-url", type=api_url, default="http://127.0.0.1:8000")
    _ = parser.add_argument("--markers", type=Path, help="marker table.json from `apps.edge.markers sheet`")
    _ = parser.add_argument("--hfov", type=float, default=DEFAULT_HFOV_DEG, help="colour camera horizontal FOV")
    _ = parser.add_argument("--watch", type=float, metavar="SECONDS",
                            help="keep analyzing new photos every SECONDS until Ctrl+C")
    _ = parser.add_argument("--hold", type=float, default=10.0, metavar="SECONDS",
                            help="with --watch and --markers: wait this long for a later marker before "
                                 "storing an unlocated photo (default 10)")
    args = parser.parse_args(argv)
    if args.watch is not None and args.watch <= 0:
        parser.error("--watch must be > 0")
    if args.markers is not None and not args.markers.is_file():
        parser.error(f"marker table not found: {args.markers}")
    model_version = args.model_version or f"yolo:{Path(args.model).name}"
    from packages.inference.yolo import YoloPredictor

    predictor = YoloPredictor(args.model, conf=args.conf, imgsz=args.imgsz)
    locator = marker_locator(args.markers, args.hfov) if args.markers else None
    hold = timedelta(seconds=args.hold) if args.watch is not None else None
    anchors: Anchors = {}
    total = AnalysisSummary(0, 0)
    try:
        with httpx.Client(base_url=args.base_url, timeout=30, trust_env=False, headers=api_headers()) as client:
            while True:
                summary = analyze_pending(client, predictor, model_version, args.inspection_id, args.limit,
                                          locator, anchors, hold)
                total = AnalysisSummary(total.analyzed + summary.analyzed, total.failed + summary.failed,
                                        summary.deferred)
                if args.watch is None:
                    break
                time.sleep(args.watch)
    except KeyboardInterrupt:
        print("stopped by user", flush=True)
    except httpx.HTTPError as exc:
        parser.exit(1, f"Analysis stopped: {exc}\n")
    print(f"finished analyzed={total.analyzed} failed={total.failed} waiting={total.deferred} "
          f"model_version={model_version}")


if __name__ == "__main__":
    main()
