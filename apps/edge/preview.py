"""Live RealSense preview window: shows detected pipe markers and takes a photo on Space/Enter."""
import time
from pathlib import Path

from apps.edge.markers import DEFAULT_HFOV_DEG, MarkerTable, Sighting, detect_gray, distance_m, position_from_sightings
from apps.edge.realsense import RealSenseCamera, to_jpeg

WINDOW = "CrackFinder capture  |  SPACE/ENTER: shoot   Q/ESC: finish"
DISPLAY_WIDTH = 1280
SHOOT_KEYS = frozenset({32, 13, 10})
QUIT_KEYS = frozenset({ord("q"), ord("Q"), 27})
SAVED_BANNER_SECONDS = 1.2


class PreviewShutter:
    def __init__(self, camera: RealSenseCamera, table_path: Path | None, hfov_deg: float = DEFAULT_HFOV_DEG) -> None:
        import cv2
        import numpy as np

        self._cv2 = cv2
        self._np = np
        self._camera = camera
        self._table = MarkerTable.load(table_path) if table_path is not None else None
        self._hfov = hfov_deg
        self._saved_at = 0.0
        self._saved_number = 0
        cv2.namedWindow(WINDOW, cv2.WINDOW_NORMAL)

    def close(self) -> None:
        self._cv2.destroyAllWindows()

    def __call__(self, number: int) -> bytes | None:
        cv2 = self._cv2
        while True:
            image = self._camera.next_image()
            frame = cv2.cvtColor(self._np.asarray(image), cv2.COLOR_RGB2BGR)
            sightings = detect_gray(cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY))
            self._draw(frame, sightings, number)
            cv2.imshow(WINDOW, frame)
            key = cv2.waitKey(1) & 0xFF
            if key in SHOOT_KEYS:
                self._saved_at, self._saved_number = time.monotonic(), number
                return to_jpeg(image)
            if key in QUIT_KEYS or cv2.getWindowProperty(WINDOW, cv2.WND_PROP_VISIBLE) < 1:
                return None

    def _draw(self, frame, sightings: list[Sighting], number: int) -> None:
        cv2 = self._cv2
        green, white, black = (60, 220, 60), (255, 255, 255), (0, 0, 0)
        height, width = frame.shape[:2]
        cv2.line(frame, (width // 2, 0), (width // 2, height), (200, 200, 200), 1)
        for sighting in sightings:
            corners = [(round(x), round(y)) for x, y in sighting.corners]
            for start, end in zip(corners, corners[1:] + corners[:1]):
                cv2.line(frame, start, end, green, 3)
            label = f"ID {sighting.marker_id}"
            if self._table is not None and sighting.marker_id in self._table.positions_m:
                ahead = distance_m(sighting, self._table.marker_size_mm, self._hfov)
                label += f" @{self._table.positions_m[sighting.marker_id]:.2f}m  dist {ahead:.2f}m"
            x, y = corners[0]
            cv2.putText(frame, label, (x, max(y - 10, 24)), cv2.FONT_HERSHEY_SIMPLEX, 0.8, black, 5, cv2.LINE_AA)
            cv2.putText(frame, label, (x, max(y - 10, 24)), cv2.FONT_HERSHEY_SIMPLEX, 0.8, green, 2, cv2.LINE_AA)
        position = position_from_sightings(sightings, self._table, self._hfov) if self._table else None
        where = (f"ROBOT {position.s_m:.2f} m (+/-{position.est_error_m:.2f})" if position
                 else "NO MARKER" if self._table else "markers off")
        cv2.rectangle(frame, (0, 0), (width, 48), black, -1)
        cv2.putText(frame, f"next #{number}   {where}", (12, 33), cv2.FONT_HERSHEY_SIMPLEX, 0.9, white, 2,
                    cv2.LINE_AA)
        if time.monotonic() - self._saved_at < SAVED_BANNER_SECONDS:
            cv2.rectangle(frame, (0, height - 60), (width, height), (40, 150, 40), -1)
            cv2.putText(frame, f"SAVED #{self._saved_number}", (12, height - 18), cv2.FONT_HERSHEY_SIMPLEX, 1.2,
                        white, 3, cv2.LINE_AA)
        if width > DISPLAY_WIDTH:
            cv2.resizeWindow(WINDOW, DISPLAY_WIDTH, round(height * DISPLAY_WIDTH / width))
