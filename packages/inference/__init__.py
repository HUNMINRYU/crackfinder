"""Synthetic inference only: no images, learned weights, CUDA, or defect claims."""

class MockPredictor:
    model_version = "mock-v0"

    def predict(self, frame_id: int) -> list[dict]:
        """Return repeatable transport-test data, NOT trained defect predictions."""
        if isinstance(frame_id, bool) or not isinstance(frame_id, int) or frame_id < 0:
            raise ValueError("frame_id must be a nonnegative integer")
        return [{"class_id": "test_candidate", "score": round(0.5 + (frame_id % 5) * 0.05, 2),
                 "bbox": [0.1, 0.2, 0.3, 0.15]}]
