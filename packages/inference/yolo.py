"""Ultralytics YOLO adapter: JPEG bytes in, contract detections out.

Requires the optional `inference` dependency group (ultralytics, AGPL-3.0).
"""
from io import BytesIO

from PIL import Image


def normalized_xywh(x1: float, y1: float, x2: float, y2: float,
                    width: int, height: int) -> list[float]:
    left = min(max(x1 / width, 0.0), 1.0)
    top = min(max(y1 / height, 0.0), 1.0)
    right = min(max(x2 / width, left), 1.0)
    bottom = min(max(y2 / height, top), 1.0)
    x, y = round(left, 6), round(top, 6)
    return [x, y, round(min(right - left, 1.0 - x), 6), round(min(bottom - top, 1.0 - y), 6)]


class YoloPredictor:
    def __init__(self, weights: str, conf: float = 0.25, imgsz: int = 640) -> None:
        from ultralytics import YOLO

        self.model = YOLO(weights)
        self.conf = conf
        self.imgsz = imgsz

    def predict_jpeg(self, jpeg: bytes) -> list[dict[str, object]]:
        with Image.open(BytesIO(jpeg)) as image:
            rgb = image.convert("RGB")
        result = self.model.predict(rgb, conf=self.conf, imgsz=self.imgsz, verbose=False)[0]
        height, width = result.orig_shape
        detections: list[dict[str, object]] = []
        for (x1, y1, x2, y2), score, cls in zip(result.boxes.xyxy.tolist(), result.boxes.conf.tolist(),
                                                result.boxes.cls.tolist()):
            detections.append({"class_id": str(result.names[int(cls)]),
                               "score": round(float(score), 4),
                               "bbox": normalized_xywh(x1, y1, x2, y2, width, height)})
        return detections
