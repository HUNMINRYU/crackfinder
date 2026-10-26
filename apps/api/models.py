"""Validated version 1.0 models; bounding boxes are normalized xywh."""
from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator

SourceMode = Literal["mock", "replay", "live"]
Decision = Literal["pending", "confirmed", "rejected"]
InferenceStatus = Literal["not_run", "done", "failed"]
Coordinate = Annotated[float, Field(strict=True, ge=0, le=1)]
DeviceId = Annotated[str, Field(min_length=1, max_length=64, pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]*$")]

class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

class InspectionInput(Model):
    name: str = Field(min_length=1, max_length=200)
    source_mode: SourceMode

    @field_validator("name")
    @classmethod
    def nonblank(cls, value):
        if not value.strip():
            raise ValueError("name must not be blank")
        return value

class Detection(Model):
    class_id: str = Field(min_length=1, max_length=100)
    score: float = Field(ge=0, le=1, strict=True)
    bbox: tuple[Coordinate, Coordinate, Coordinate, Coordinate] | None

    @field_validator("bbox")
    @classmethod
    def normalized_geometry(cls, box):
        if box is not None:
            x, y, w, h = box
            if any(v < 0 or v > 1 for v in box) or x + w > 1 or y + h > 1:
                raise ValueError("bbox must be normalized xywh within frame bounds")
        return box

class EventInput(Model):
    schema_version: Literal["1.0"]
    event_id: UUID
    inspection_id: str = Field(min_length=1)
    frame_id: int = Field(ge=0, strict=True)
    captured_at: datetime
    source_mode: SourceMode
    model_version: str = Field(min_length=1, max_length=200)
    detections: list[Detection]
    observed_position_m: float | None = Field(ge=0, strict=True)
    photo_id: UUID | None = None

    @field_validator("captured_at", mode="before")
    @classmethod
    def iso_input(cls, value):
        if not isinstance(value, (str, datetime)):
            raise ValueError("captured_at must be an ISO datetime")
        if isinstance(value, str):
            try:
                datetime.fromisoformat(value.replace("Z", "+00:00"))
            except ValueError as exc:
                raise ValueError("captured_at must be an ISO datetime") from exc
        return value

    @field_validator("captured_at")
    @classmethod
    def timezone_required(cls, value):
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("captured_at requires a timezone")
        return value

class ReviewInput(Model):
    decision: Decision
    note: str = Field(max_length=1000)


class PhotoMetadata(Model):
    captured_at: AwareDatetime
    frame_id: int = Field(default=0, ge=0)
    camera_name: str = Field(default="USB camera", min_length=1, max_length=100)

    @field_validator("captured_at", mode="before")
    @classmethod
    def iso_input(cls, value: str | datetime) -> str | datetime:
        return EventInput.iso_input(value)

    @field_validator("camera_name")
    @classmethod
    def nonblank_camera(cls, value: str) -> str:
        return InspectionInput.nonblank(value).strip()


class PhotoInput(PhotoMetadata):
    photo_id: UUID
    device_id: DeviceId


class StoredPhoto(PhotoMetadata):
    id: UUID
    device_id: DeviceId | None = None
    inspection_id: UUID
    received_at: AwareDatetime
    source_mode: Literal["live"] = "live"
    inference_status: InferenceStatus = "not_run"
    width: int = Field(gt=0)
    height: int = Field(gt=0)
    size_bytes: int = Field(gt=0)
    image_url: str


class AnalysisFailure(Model):
    status: Literal["failed"]
    model_version: str = Field(min_length=1, max_length=200)
    error: str = Field(min_length=1, max_length=500)

