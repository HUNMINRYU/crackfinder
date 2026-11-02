"""Validated version 1.0 models; bounding boxes are normalized xywh."""
from datetime import datetime
from typing import Annotated, Final, Literal
from uuid import UUID
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator, model_validator

SourceMode = Literal["mock", "replay", "live"]
Decision = Literal["pending", "confirmed", "rejected", "repair_needed", "repair_done"]
InspectionStatus = Literal["scheduled", "in_progress", "complete"]
InspectionType = Literal["정기", "긴급", "정밀"]
InferenceStatus = Literal["not_run", "done", "failed"]
PositionSource = Literal["marker", "interpolated", "wheel", "cable"]
SCENE_CLASSES: Final = frozenset({"IN", "PJ", "OUT"})
Coordinate = Annotated[float, Field(strict=True, ge=0, le=1)]
DeviceId = Annotated[str, Field(min_length=1, max_length=64, pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]*$")]

class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

class InspectionInput(Model):
    name: str = Field(min_length=1, max_length=200)
    source_mode: SourceMode
    inspection_status: InspectionStatus = "in_progress"
    location: str | None = Field(default=None, max_length=200)
    scheduled_at: AwareDatetime | None = None
    start_position_m: float | None = Field(default=None, ge=0)
    end_position_m: float | None = Field(default=None, ge=0)
    assignee: str | None = Field(default=None, max_length=100)
    robot_id: DeviceId | None = None
    inspection_type: InspectionType | None = None
    diameter_mm: int | None = Field(default=None, gt=0, le=5000)
    material: str | None = Field(default=None, max_length=100)
    memo: str | None = Field(default=None, max_length=1000)

    @model_validator(mode="after")
    def ordered_range(self):
        if (self.start_position_m is not None and self.end_position_m is not None
                and self.end_position_m <= self.start_position_m):
            raise ValueError("end_position_m must be greater than start_position_m")
        return self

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

class Position(Model):
    s_m: float = Field(ge=0, strict=True)
    source: PositionSource
    est_error_m: float | None = Field(ge=0, strict=True)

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
    position: Position | None = None

    @model_validator(mode="after")
    def position_matches_scalar(self):
        if self.position is not None and self.observed_position_m != self.position.s_m:
            raise ValueError("observed_position_m must equal position.s_m")
        return self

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

class InspectionUpdate(Model):
    inspection_status: InspectionStatus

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

