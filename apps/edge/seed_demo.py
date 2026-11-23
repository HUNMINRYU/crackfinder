import argparse
import math
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import httpx

from apps.edge.mock import api_headers, api_url

KST = timezone(timedelta(hours=9))
DEMO = [
    (datetime(2026, 10, 25, 14, 32, tzinfo=KST), {"name": "A구역 하수관로 정기검사 01", "location": "A구역 하수관로", "inspection_status": "in_progress",
      "end_position_m": 12.5, "assignee": "현장 점검팀",
      "robot_id": "CF-RB-01", "inspection_type": "정기", "diameter_mm": 800, "material": "콘크리트"},
     [("IN", 0.97, 1.0, None), ("CR", 0.95, 3.20, 2), ("JD", 0.65, 7.45, 6), ("SD", 0.30, 10.12, 9)]),
    (datetime(2026, 10, 24, 15, 20, tzinfo=KST), {"name": "B구역 하수관로 정기검사 02", "location": "B구역 하수관로", "inspection_status": "complete",
      "end_position_m": 9.8, "assignee": "김민서",
      "robot_id": "CF-RB-02", "inspection_type": "정기", "diameter_mm": 600, "material": "철근 콘크리트"},
     [("BK", 0.72, 2.85, 4), ("SD", 0.34, 8.10, 10)]),
    (datetime(2026, 10, 23, 10, 5, tzinfo=KST), {"name": "C구역 하수관로 긴급검사 01", "location": "C구역 하수관로", "inspection_status": "complete",
      "end_position_m": 15.0, "assignee": "박지훈",
      "robot_id": "CF-RB-03", "inspection_type": "긴급", "diameter_mm": 1000, "material": "콘크리트"},
     [("CR", 0.91, 11.40, 3)]),
]


def bbox_at_clock(clock: int | None) -> list[float] | None:
    if clock is None:
        return [0.0, 0.0, 1.0, 1.0]
    angle = math.radians(clock * 30)
    cx, cy, size = 0.5 + 0.3 * math.sin(angle), 0.5 - 0.3 * math.cos(angle), 0.12
    return [round(cx - size / 2, 4), round(cy - size / 2, 4), size, size]


def seed(client: httpx.Client) -> list[str]:
    ids = []
    for scheduled_at, details, findings in DEMO:
        body = {**details, "source_mode": "mock", "start_position_m": 0, "scheduled_at": scheduled_at.isoformat()}
        response = client.post("/inspections", json=body)
        response.raise_for_status()
        inspection_id = response.json()["id"]
        ids.append(inspection_id)
        for frame_id, (class_id, score, position_m, clock) in enumerate(findings):
            event = {"schema_version": "1.0", "event_id": str(uuid4()), "inspection_id": inspection_id,
                     "frame_id": frame_id * 20,
                     "captured_at": (scheduled_at + timedelta(seconds=frame_id * 30)).isoformat(),
                     "source_mode": "mock", "model_version": "demo-seed",
                     "detections": [{"class_id": class_id, "score": score, "bbox": bbox_at_clock(clock)}],
                     "observed_position_m": position_m,
                     "position": {"s_m": position_m, "source": "marker", "est_error_m": 0.05}}
            client.post("/events", json=event).raise_for_status()
    return ids


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Store the dashboard demo inspections (mock data, not measurements)")
    parser.add_argument("--base-url", type=api_url, default="http://127.0.0.1:8000")
    args = parser.parse_args(argv)
    try:
        with httpx.Client(base_url=args.base_url, timeout=10, trust_env=False, headers=api_headers()) as client:
            ids = seed(client)
    except httpx.HTTPError as exc:
        parser.exit(1, f"Demo seed failed: {exc}\nStart the local API first.\n")
    print(f"Seeded {len(ids)} demo inspections: {', '.join(ids)}")


if __name__ == "__main__":
    main()
