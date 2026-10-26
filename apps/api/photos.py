"""Bounded JPEG ingestion and retrieval for real, unanalyzed camera photos."""
from datetime import datetime, timezone
from io import BytesIO
from typing import Annotated, Final
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Request, Response
from PIL import Image, UnidentifiedImageError
from starlette.concurrency import run_in_threadpool

from apps.api.models import AnalysisFailure, InferenceStatus, PhotoInput, StoredPhoto

router = APIRouter()
MAX_PHOTO_BYTES: Final = 8 * 1024 * 1024
MAX_PHOTO_PIXELS: Final = 16_000_000


def jpeg_dimensions(data: bytes) -> tuple[int, int]:
    """Decode bounded input so malformed or truncated JPEGs cannot be stored."""
    try:
        with Image.open(BytesIO(data), formats=["JPEG"]) as image:
            if image.width * image.height > MAX_PHOTO_PIXELS:
                raise HTTPException(422, "photo exceeds 16 megapixels")
            _ = image.load()
            return image.size
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise HTTPException(422, "body must be a complete, decodable JPEG") from exc


@router.post(
    "/inspections/{inspection_id}/photos", response_model=StoredPhoto, status_code=201,
    responses={200: {"model": StoredPhoto, "description": "Identical photo already stored"},
               409: {"description": "Photo ID already used for different content or metadata"}},
    openapi_extra={"requestBody": {"required": True, "content": {
        "image/jpeg": {"schema": {"type": "string", "format": "binary"}}
    }}},
)
async def upload_photo(
    inspection_id: UUID, metadata: Annotated[PhotoInput, Query()], request: Request, response: Response
) -> StoredPhoto:
    if request.headers.get("content-type", "").split(";")[0].strip().lower() != "image/jpeg":
        raise HTTPException(415, "Content-Type must be image/jpeg")
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > MAX_PHOTO_BYTES:
            raise HTTPException(413, "photo exceeds 8 MiB")
        data.extend(chunk)
    jpeg = bytes(data)
    width, height = await run_in_threadpool(jpeg_dimensions, jpeg)
    photo_id = metadata.photo_id
    photo = StoredPhoto(
        captured_at=metadata.captured_at, frame_id=metadata.frame_id, camera_name=metadata.camera_name,
        id=photo_id, device_id=metadata.device_id, inspection_id=inspection_id,
        received_at=datetime.now(timezone.utc), width=width, height=height,
        size_bytes=len(jpeg), image_url=f"/photos/{photo_id}/image",
    )
    try:
        saved, created = await run_in_threadpool(request.app.state.store.insert_photo, photo, jpeg)
        response.status_code = 201 if created else 200
        return saved
    except FileExistsError as exc:
        raise HTTPException(409, str(exc)) from exc
    except KeyError as exc:
        raise HTTPException(404, "inspection not found") from exc
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


@router.get("/photos", response_model=list[StoredPhoto])
def photos(request: Request, inspection_id: UUID | None = None,
           inference_status: InferenceStatus | None = None,
           limit: int = Query(200, ge=1, le=200)) -> list[StoredPhoto]:
    return request.app.state.store.photos(str(inspection_id) if inspection_id else None, limit,
                                          inference_status)


@router.put("/photos/{photo_id}/analysis",
            responses={404: {"description": "Photo not found"},
                       409: {"description": "Photo already has an analysis result"}})
def record_analysis_failure(photo_id: UUID, failure: AnalysisFailure, request: Request) -> dict[str, str]:
    """Successful analyses are recorded by POST /events with photo_id; this records failures."""
    try:
        return request.app.state.store.mark_analysis_failed(str(photo_id), failure)
    except KeyError as exc:
        raise HTTPException(404, "photo not found") from exc
    except FileExistsError as exc:
        raise HTTPException(409, str(exc)) from exc


@router.get("/photos/{photo_id}/image")
def photo_image(photo_id: UUID, request: Request) -> Response:
    try:
        image = request.app.state.store.photo_image(str(photo_id))
    except KeyError as exc:
        raise HTTPException(404, "photo not found") from exc
    return Response(image, media_type="image/jpeg",
                    headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "no-store"})
