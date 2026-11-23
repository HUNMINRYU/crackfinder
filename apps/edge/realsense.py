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
    def __init__(self, exposure: int | None = None) -> None:
        self._exposure = exposure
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
            profile = self._pipeline.start(config)
        except RuntimeError as exc:
            raise CameraError(f"RealSense colour stream did not start: {exc}") from exc
        if self._exposure is not None:
            self._fix_exposure(profile.get_device().first_color_sensor(), self._exposure)
        for _ in range(AUTO_EXPOSURE_SETTLE_FRAMES):
            _ = self._wait_color()
        return self

    def __exit__(self, kind: type[BaseException] | None, error: BaseException | None,
                 trace: TracebackType | None) -> None:
        self._pipeline.stop()

    def _fix_exposure(self, sensor, exposure: int) -> None:
        option = self._rs.option
        limits = sensor.get_option_range(option.exposure)
        if not limits.min <= exposure <= limits.max:
            self._pipeline.stop()
            raise CameraError(f"exposure {exposure} outside camera range {limits.min:g}-{limits.max:g}")
        sensor.set_option(option.enable_auto_exposure, 0)
        sensor.set_option(option.exposure, float(exposure))

    def _wait_color(self):
        try:
            frame = self._pipeline.wait_for_frames(FRAME_TIMEOUT_MS).get_color_frame()
        except RuntimeError as exc:
            raise CameraError(f"RealSense frame timeout: {exc}") from exc
        if not frame:
            raise CameraError("RealSense returned a frameset without colour")
        return frame

    def next_image(self) -> Image.Image:
        frame = self._wait_color()
        return Image.frombytes("RGB", (frame.get_width(), frame.get_height()), bytes(frame.get_data()))

    def capture(self, skip: int = 0) -> bytes:
        for _ in range(skip):
            _ = self._wait_color()
        return to_jpeg(self.next_image())


def to_jpeg(image: Image.Image) -> bytes:
    output = BytesIO()
    image.save(output, format="JPEG", quality=90)
    return output.getvalue()
