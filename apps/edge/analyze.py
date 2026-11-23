"""Run a detector on stored photos that have not been analyzed and store linked results.

Run on the machine that hosts the API:
  uv run --group inference python -m apps.edge.analyze --model yolov8n.pt
Each result is a detection event with photo_id; retries reuse a deterministic event_id.
"""
import argparse
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol
from uuid import NAMESPACE_URL, UUID, uuid5

import httpx

from apps.api.models import Detection, EventInput, StoredPhoto
from apps.edge.mock import api_headers, api_url


class JpegPredictor(Protocol):
    def predict_jpeg(self, jpeg: bytes) -> list[dict[str, object]]: ...


@dataclass(frozen=True, slots=True)
class AnalysisSummary:
    analyzed: int
    failed: int


def event_id_for(photo_id: UUID, model_version: str) -> UUID:
    return uuid5(NAMESPACE_URL, f"crackfinder:{photo_id}:{model_version}")


def analyze_pending(client: httpx.Client, predictor: JpegPredictor, model_version: str,
                    inspection_id: UUID | None = None, limit: int = 200) -> AnalysisSummary:
    params: dict[str, str | int] = {"inference_status": "not_run", "limit": limit}
    if inspection_id is not None:
        params["inspection_id"] = str(inspection_id)
    response = client.get("/photos", params=params)
    response.raise_for_status()
    photos = [StoredPhoto.model_validate(item) for item in response.json()]
    analyzed = failed = 0
    oldest_first = reversed(photos)
    for photo in oldest_first:
        image = client.get(photo.image_url)
        image.raise_for_status()
        try:
            detections = [Detection.model_validate(item) for item in predictor.predict_jpeg(image.content)]
            event = EventInput(
                schema_version="1.0", event_id=event_id_for(photo.id, model_version),
                inspection_id=str(photo.inspection_id), frame_id=photo.frame_id,
                captured_at=photo.captured_at, source_mode="live", model_version=model_version,
                detections=detections, observed_position_m=None, photo_id=photo.id,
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
        print(f"analyzed photo={photo.id} detections={len(detections)} event={event.event_id}", flush=True)
    return AnalysisSummary(analyzed=analyzed, failed=failed)


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Analyze stored photos with a YOLO model")
    _ = parser.add_argument("--model", required=True, help="YOLO weights path or name, e.g. best.pt")
    _ = parser.add_argument("--model-version", help="recorded on results (default: weights file name)")
    _ = parser.add_argument("--inspection-id", type=UUID)
    _ = parser.add_argument("--conf", type=float, default=0.25)
    _ = parser.add_argument("--imgsz", type=int, default=640)
    _ = parser.add_argument("--limit", type=int, default=200, choices=range(1, 201), metavar="1-200")
    _ = parser.add_argument("--base-url", type=api_url, default="http://127.0.0.1:8000")
    args = parser.parse_args(argv)
    model_version = args.model_version or f"yolo:{Path(args.model).name}"
    from packages.inference.yolo import YoloPredictor

    predictor = YoloPredictor(args.model, conf=args.conf, imgsz=args.imgsz)
    try:
        with httpx.Client(base_url=args.base_url, timeout=30, trust_env=False, headers=api_headers()) as client:
            summary = analyze_pending(client, predictor, model_version, args.inspection_id, args.limit)
    except httpx.HTTPError as exc:
        parser.exit(1, f"Analysis stopped: {exc}\n")
    print(f"finished analyzed={summary.analyzed} failed={summary.failed} model_version={model_version}")


if __name__ == "__main__":
    main()
