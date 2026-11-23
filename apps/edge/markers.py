"""Print pipe markers and turn marker sightings into robot positions.

  uv run --group inference python -m apps.edge.markers sheet --count 11 --spacing 0.5 --out runtime/markers
  uv run --group inference python -m apps.edge.markers detect runtime/markers/table.json photo.jpg
The table maps each ArUco id (DICT_4X4_50) to its measured distance from the pipe entrance in metres.
"""
import argparse
import json
import math
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

from apps.api.models import Position

DICTIONARY = "DICT_4X4_50"
DPI = 300
A4_MM = (210, 297)
DEFAULT_HFOV_DEG = 69.0


@dataclass(frozen=True, slots=True)
class MarkerTable:
    marker_size_mm: float
    positions_m: dict[int, float]

    @classmethod
    def load(cls, path: Path) -> "MarkerTable":
        data = json.loads(path.read_text(encoding="utf-8"))
        return cls(float(data["marker_size_mm"]), {int(k): float(v) for k, v in data["markers"].items()})

    def dump(self, path: Path) -> None:
        path.write_text(json.dumps({
            "dictionary": DICTIONARY, "marker_size_mm": self.marker_size_mm,
            "markers": {str(k): v for k, v in sorted(self.positions_m.items())},
        }, indent=2) + "\n", encoding="utf-8")


@dataclass(frozen=True, slots=True)
class Sighting:
    marker_id: int
    side_px: float
    image_width_px: int
    corners: tuple[tuple[float, float], ...] = ()


def distance_m(sighting: Sighting, marker_size_mm: float, hfov_deg: float = DEFAULT_HFOV_DEG) -> float:
    focal_px = (sighting.image_width_px / 2) / math.tan(math.radians(hfov_deg) / 2)
    return marker_size_mm / 1000 * focal_px / sighting.side_px


def position_from_sightings(sightings: list[Sighting], table: MarkerTable,
                            hfov_deg: float = DEFAULT_HFOV_DEG, error_ratio: float = 0.25) -> Position | None:
    known = [s for s in sightings if s.marker_id in table.positions_m]
    if not known:
        return None
    nearest = max(known, key=lambda s: s.side_px)
    ahead = distance_m(nearest, table.marker_size_mm, hfov_deg)
    s_m = max(0.0, table.positions_m[nearest.marker_id] - ahead)
    return Position(s_m=round(s_m, 3), source="marker", est_error_m=round(ahead * error_ratio + 0.05, 3))


def interpolate(samples: Sequence[tuple[datetime, Position | None]]) -> list[Position | None]:
    result = [position for _, position in samples]
    fixes = [(i, t, p) for i, (t, p) in enumerate(samples) if p is not None and p.source == "marker"]
    for (i0, t0, p0), (i1, t1, p1) in zip(fixes, fixes[1:]):
        span = (t1 - t0).total_seconds()
        base_error = max(p0.est_error_m or 0.0, p1.est_error_m or 0.0)
        for j in range(i0 + 1, i1):
            if result[j] is not None:
                continue
            fraction = (samples[j][0] - t0).total_seconds() / span if span > 0 else 0.0
            s_m = p0.s_m + (p1.s_m - p0.s_m) * min(max(fraction, 0.0), 1.0)
            gap = min(abs(s_m - p0.s_m), abs(p1.s_m - s_m))
            result[j] = Position(s_m=round(s_m, 3), source="interpolated", est_error_m=round(base_error + gap, 3))
    return result


def detect(jpeg: bytes) -> list[Sighting]:
    import cv2
    import numpy as np

    image = cv2.imdecode(np.frombuffer(jpeg, np.uint8), cv2.IMREAD_GRAYSCALE)
    if image is None:
        raise ValueError("image could not be decoded")
    return detect_gray(image)


def detect_gray(image) -> list[Sighting]:
    import cv2
    import numpy as np

    detector = cv2.aruco.ArucoDetector(cv2.aruco.getPredefinedDictionary(cv2.aruco.DICT_4X4_50),
                                       cv2.aruco.DetectorParameters())
    corners, ids, _ = detector.detectMarkers(image)
    if ids is None:
        return []
    sightings = []
    for quad, marker_id in zip(corners, ids.flatten()):
        points = quad.reshape(4, 2)
        side = max(float(np.linalg.norm(points[k] - points[(k + 1) % 4])) for k in range(4))
        sightings.append(Sighting(int(marker_id), side, int(image.shape[1]),
                                  tuple((float(x), float(y)) for x, y in points)))
    return sightings


def write_sheet(table: MarkerTable, out_dir: Path) -> Path:
    import cv2
    from PIL import Image, ImageDraw, ImageFont

    px_per_mm = DPI / 25.4
    page = (round(A4_MM[0] * px_per_mm), round(A4_MM[1] * px_per_mm))
    side = round(table.marker_size_mm * px_per_mm)
    ruler = round(100 * px_per_mm)
    big, small = ImageFont.load_default(size=72), ImageFont.load_default(size=40)
    dictionary = cv2.aruco.getPredefinedDictionary(cv2.aruco.DICT_4X4_50)
    pages = []
    for marker_id, s_m in sorted(table.positions_m.items()):
        sheet = Image.new("L", page, 255)
        top = (page[1] - side) // 2
        sheet.paste(Image.fromarray(cv2.aruco.generateImageMarker(dictionary, marker_id, side)), ((page[0] - side) // 2, top))
        draw = ImageDraw.Draw(sheet)
        draw.text((page[0] // 2, top - 140), f"ID {marker_id}  |  {s_m:.2f} m", fill=0, anchor="mm", font=big)
        y = top + side + 160
        draw.line(((page[0] - ruler) // 2, y, (page[0] + ruler) // 2, y), fill=0, width=6)
        draw.text((page[0] // 2, y + 60), f"100 mm print-scale check  |  marker {table.marker_size_mm:g} mm  |  {DICTIONARY}",
                  fill=0, anchor="mm", font=small)
        pages.append(sheet)
    out_dir.mkdir(parents=True, exist_ok=True)
    pdf = out_dir / "markers.pdf"
    pages[0].save(pdf, save_all=True, append_images=pages[1:], resolution=DPI)
    table.dump(out_dir / "table.json")
    return pdf


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True)
    sheet = commands.add_parser("sheet", help="write markers.pdf and table.json")
    sheet.add_argument("--count", type=int, default=11)
    sheet.add_argument("--spacing", type=float, default=0.5)
    sheet.add_argument("--start", type=float, default=0.0)
    sheet.add_argument("--size-mm", type=float, default=100.0)
    sheet.add_argument("--out", type=Path, default=Path("runtime/markers"))
    found = commands.add_parser("detect", help="print marker sightings and the robot position per image")
    found.add_argument("table", type=Path)
    found.add_argument("images", type=Path, nargs="+")
    found.add_argument("--hfov", type=float, default=DEFAULT_HFOV_DEG)
    args = parser.parse_args()
    if args.command == "sheet":
        if not 1 <= args.count <= 50:
            parser.error("--count must be between 1 and 50 (DICT_4X4_50)")
        table = MarkerTable(args.size_mm, {i: round(args.start + i * args.spacing, 3) for i in range(args.count)})
        print(write_sheet(table, args.out))
        return
    table = MarkerTable.load(args.table)
    for image in args.images:
        sightings = detect(image.read_bytes())
        position = position_from_sightings(sightings, table, args.hfov)
        print(json.dumps({
            "image": str(image),
            "markers": [{"id": s.marker_id, "side_px": round(s.side_px, 1),
                         "distance_m": round(distance_m(s, table.marker_size_mm, args.hfov), 3)} for s in sightings],
            "position": position.model_dump() if position else None,
        }, ensure_ascii=False))


if __name__ == "__main__":
    main()
