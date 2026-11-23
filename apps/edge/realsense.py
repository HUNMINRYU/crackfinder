"""Intel RealSense D435i colour stills captured on the Jetson itself (pyrealsense2, no SSH hop)."""
from io import BytesIO
from types import TracebackType
from typing import Self

from PIL import Image

WIDTH = 1280
HEIGHT = 720
FPS = 15
AUTO_EXPOSURE_SETTLE_FRAMES = 30
FRAME_TIMEOUT_MS = 5000


class CameraError(Exception):
    pass


class RealSenseCamera:
    def __init__(self) -> None:
        try:
            import pyrealsense2 as rs
        except ImportError as exc:
            raise CameraError("pyrealsense2 is not installed; run with `uv run --group realsense`") from exc
        self._rs = rs
        self._pipeline = rs.pipeline()

    def __enter__(self) -> Self:
        config = self._rs.config()
        config.enable_stream(self._rs.stream.color, WIDTH, HEIGHT, self._rs.format.rgb8, FPS)
        try:
            _ = self._pipeline.start(config)
        except RuntimeError as exc:
            raise CameraError(f"RealSense colour stream did not start: {exc}") from exc
        for _ in range(AUTO_EXPOSURE_SETTLE_FRAMES):
            _ = self._wait_color()
        return self

    def __exit__(self, kind: type[BaseException] | None, error: BaseException | None,
                 trace: TracebackType | None) -> None:
        self._pipeline.stop()

    def _wait_color(self):
        try:
            frame = self._pipeline.wait_for_frames(FRAME_TIMEOUT_MS).get_color_frame()
        except RuntimeError as exc:
            raise CameraError(f"RealSense frame timeout: {exc}") from exc
        if not frame:
            raise CameraError("RealSense returned a frameset without colour")
        return frame

    def capture(self) -> bytes:
        frame = self._wait_color()
        image = Image.frombytes("RGB", (frame.get_width(), frame.get_height()), bytes(frame.get_data()))
        output = BytesIO()
        image.save(output, format="JPEG", quality=90)
        return output.getvalue()
