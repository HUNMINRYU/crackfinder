"""LOCAL LOOPBACK DEVELOPMENT ONLY. Synthetic events, no measured positions."""
import argparse
import math
import os
import time
from datetime import datetime, timezone
from urllib.parse import urlparse
from uuid import uuid4
import httpx
from apps.api.models import EventInput
from packages.inference import MockPredictor


def count_value(value: str) -> int:
    number = int(value)
    if number < 1:
        raise argparse.ArgumentTypeError("count must be >= 1")
    return number


def interval_value(value: str) -> float:
    number = float(value)
    if not math.isfinite(number) or number < 0:
        raise argparse.ArgumentTypeError("interval must be finite and >= 0")
    return number


def api_token() -> str | None:
    return os.environ.get("CRACKFINDER_API_TOKEN") or None


def api_headers() -> dict[str, str]:
    token = api_token()
    return {"Authorization": f"Bearer {token}"} if token else {}


def api_url(value: str) -> str:
    parsed = urlparse(value)
    if parsed.scheme != "http" or not parsed.hostname or parsed.username or parsed.password:
        raise argparse.ArgumentTypeError("base-url must be an HTTP URL without credentials")
    if parsed.hostname not in {"127.0.0.1", "localhost", "::1"} and api_token() is None:
        raise argparse.ArgumentTypeError("a non-loopback base-url requires CRACKFINDER_API_TOKEN")
    return value.rstrip("/")


def produce(client, count, interval, name="Mock transport test"):
    inspection_response = client.post("/inspections", json={"name": name, "source_mode": "mock"})
    inspection_response.raise_for_status()
    inspection = inspection_response.json()
    predictor = MockPredictor()
    for frame_id in range(count):
        event = EventInput(schema_version="1.0", event_id=uuid4(), inspection_id=inspection["id"],
                           frame_id=frame_id, captured_at=datetime.now(timezone.utc), source_mode="mock",
                           model_version=predictor.model_version, detections=predictor.predict(frame_id),
                           observed_position_m=None)
        response = client.post("/events", json=event.model_dump(mode="json"))
        response.raise_for_status()
        print(f"mock-only frame={frame_id} event={event.event_id}", flush=True)
        if frame_id + 1 < count:
            time.sleep(interval)
    return inspection["id"]


def main(argv=None):
    parser = argparse.ArgumentParser(description="Finite mock-only producer; NOT trained defect detection")
    parser.add_argument("--count", type=count_value, default=5)
    parser.add_argument("--interval", type=interval_value, default=1.0)
    parser.add_argument("--base-url", type=api_url, default="http://127.0.0.1:8000")
    args = parser.parse_args(argv)
    try:
        with httpx.Client(base_url=args.base_url, timeout=httpx.Timeout(5.0), trust_env=False,
                          headers=api_headers()) as client:
            inspection_id = produce(client, args.count, args.interval)
        print(f"Finished mock-only inspection {inspection_id}")
    except httpx.HTTPError as exc:
        parser.exit(1, f"Mock producer failed: {exc}\nStart the local API before running the producer.\n")


if __name__ == "__main__":
    main()
