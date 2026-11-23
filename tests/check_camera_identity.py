"""Manual hardware check: fresh A three times, fresh B once, conflicting ID once.

Start the local API, then run:
uv run python tests/check_camera_identity.py --ssh-target user@jetson --device-id jetson-dev
This is deliberately not an automatic pytest test: it takes two NEW camera photos.
"""
import argparse
import json
from datetime import datetime, timezone
from uuid import uuid4

import httpx

from apps.api.models import PhotoInput
from apps.edge.capture import capture, device_id, ssh_target, video_device
from apps.edge.mock import api_headers, api_url


def main() -> None:
    parser = argparse.ArgumentParser(description="Verify real camera photo identity on local API")
    parser.add_argument("--ssh-target", type=ssh_target, required=True)
    parser.add_argument("--device-id", type=device_id, required=True)
    parser.add_argument("--device", type=video_device, default="/dev/video0")
    parser.add_argument("--base-url", type=api_url, default="http://127.0.0.1:8000")
    args = parser.parse_args()
    with httpx.Client(base_url=args.base_url, timeout=30, trust_env=False, headers=api_headers()) as client:
        response = client.post("/inspections", json={"name": "1주차 사진 중복 검증", "source_mode": "live"})
        response.raise_for_status()
        inspection_id = response.json()["id"]
        route = f"/inspections/{inspection_id}/photos"
        metadata = PhotoInput(photo_id=uuid4(), device_id=args.device_id, frame_id=0,
                              captured_at=datetime.now(timezone.utc), camera_name="SC-100")
        image_a = capture(args.ssh_target, args.device)
        responses = [client.post(route, params=metadata.model_dump(mode="json"), content=image_a,
                                 headers={"Content-Type": "image/jpeg"}) for _ in range(3)]
        statuses = [response.status_code for response in responses]
        if statuses != [201, 200, 200]:
            raise RuntimeError(f"unexpected retry statuses: {statuses}")
        saved_a = responses[0].json()
        if any(response.json() != saved_a for response in responses):
            raise RuntimeError("retry receipt changed")
        rows = client.get("/photos", params={"inspection_id": inspection_id}).json()
        if len(rows) != 1 or rows[0]["device_id"] != args.device_id:
            raise RuntimeError("photo A duplicated or device identity lost")
        if client.get(saved_a["image_url"]).content != image_a:
            raise RuntimeError("stored original image changed")

        next_metadata = PhotoInput(photo_id=uuid4(), device_id=args.device_id, frame_id=1,
                                   captured_at=datetime.now(timezone.utc), camera_name="SC-100")
        image_b = capture(args.ssh_target, args.device)
        response_b = client.post(route, params=next_metadata.model_dump(mode="json"), content=image_b,
                                 headers={"Content-Type": "image/jpeg"})
        if response_b.status_code != 201:
            raise RuntimeError(f"new photo B failed: {response_b.status_code}")
        # Trailing data leaves the JPEG decodable while changing its exact bytes.
        conflict = client.post(route, params=metadata.model_dump(mode="json"),
                               content=image_a + b"identity-conflict",
                               headers={"Content-Type": "image/jpeg"})
        rows = client.get("/photos", params={"inspection_id": inspection_id}).json()
        if conflict.status_code != 409 or len(rows) != 2:
            raise RuntimeError("conflicting photo was not rejected atomically")
        if client.get(saved_a["image_url"]).content != image_a:
            raise RuntimeError("conflict overwrote photo A")
        print(json.dumps({"inspection_id": inspection_id, "device_id": args.device_id,
                          "same_photo_statuses": statuses, "conflict_status": conflict.status_code,
                          "stored_photos": len(rows), "photo_a": saved_a,
                          "photo_b": response_b.json()}, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
