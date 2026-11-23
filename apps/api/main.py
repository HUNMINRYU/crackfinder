"""Development API. Real photos and mock inference are separate.
Bind to 127.0.0.1 by default. Bind to a LAN/Tailscale interface only with CRACKFINDER_API_TOKEN set:
non-loopback clients must then send `Authorization: Bearer <token>`. Run a single worker for WS fanout.
"""
import asyncio
import hmac
import os
from contextlib import asynccontextmanager
from uuid import UUID
from fastapi import FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from apps.api.models import EventInput, InspectionInput, InspectionUpdate, ReviewInput
from apps.api.store import Store
from apps.api.photos import router as photos_router

ALLOWED_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173"]
LOOPBACK_HOSTS = frozenset({"127.0.0.1", "::1", "localhost"})


class RemoteTokenGuard:
    """Require the shared bearer token from every non-loopback HTTP or WebSocket client."""

    def __init__(self, app, token: str):
        self.app = app
        self.expected = f"Bearer {token}".encode()

    async def __call__(self, scope, receive, send):
        if scope["type"] not in ("http", "websocket"):
            return await self.app(scope, receive, send)
        client = scope.get("client")
        if client is not None and client[0] in LOOPBACK_HOSTS:
            return await self.app(scope, receive, send)
        supplied = dict(scope["headers"]).get(b"authorization", b"")
        if hmac.compare_digest(supplied, self.expected):
            return await self.app(scope, receive, send)
        if scope["type"] == "websocket":
            return await send({"type": "websocket.close", "code": 1008})
        response = JSONResponse(status_code=401, content={"detail": "missing or invalid API token"},
                                headers={"WWW-Authenticate": "Bearer"})
        return await response(scope, receive, send)


class Hub:
    def __init__(self):
        self.clients = set()

    async def publish(self, kind, event):
        for client in tuple(self.clients):
            try:
                await asyncio.wait_for(client.send_json({"type": kind, "event": event}), timeout=2)
            except Exception:
                self.clients.discard(client)
                try:
                    await asyncio.wait_for(client.close(), timeout=1)
                except Exception:
                    pass


def create_app(db_path=None, api_token=None):
    @asynccontextmanager
    async def lifespan(app):
        app.state.store = Store(db_path or os.environ.get("CRACKFINDER_DB_PATH", "runtime/crackfinder.db"))
        app.state.hub = Hub()
        yield
        for client in tuple(app.state.hub.clients):
            try:
                await asyncio.wait_for(client.close(), timeout=1)
            except Exception:
                pass
        app.state.hub.clients.clear()

    app = FastAPI(title="CrackFinder development API", lifespan=lifespan)
    app.include_router(photos_router)
    @app.exception_handler(RequestValidationError)
    async def validation_error(request, exc):
        errors = [{k: v for k, v in error.items() if k in {'type', 'loc', 'msg'}} for error in exc.errors()]
        return JSONResponse(status_code=422, content={'detail': errors})

    app.add_middleware(CORSMiddleware, allow_origins=ALLOWED_ORIGINS,
                       allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE"], allow_headers=["Content-Type"])
    token = api_token or os.environ.get("CRACKFINDER_API_TOKEN")
    if token:
        app.add_middleware(RemoteTokenGuard, token=token)

    @app.get("/health")
    async def health():
        return {"status": "ok", "mode": "development", "mock_only": False,
                "inference_mode": "mock_only", "model_version": "mock-v0"}

    @app.post("/inspections", status_code=201)
    async def create_inspection(payload: InspectionInput):
        return app.state.store.create_inspection(payload.model_dump(mode="json"))

    @app.get("/inspections")
    async def inspections(limit: int = Query(200, ge=1, le=200)):
        return app.state.store.inspections(limit)

    @app.patch("/inspections/{inspection_id}")
    async def update_inspection(inspection_id: str, payload: InspectionUpdate):
        try:
            return app.state.store.update_inspection(inspection_id, payload.model_dump())
        except KeyError as exc:
            raise HTTPException(404, "inspection not found") from exc

    @app.delete("/inspections/{inspection_id}", status_code=204)
    async def delete_inspection(inspection_id: str):
        try:
            app.state.store.delete_inspection(inspection_id)
        except KeyError as exc:
            raise HTTPException(404, "inspection not found") from exc

    @app.post("/events")
    async def create_event(payload: EventInput):
        data = payload.model_dump(mode="json")
        for optional in ("photo_id", "position"):
            if data[optional] is None:
                # Keep events without these fields byte-identical to schema 1.0 payloads for retries.
                del data[optional]
        try:
            body, created = app.state.store.insert_event(data)
        except FileExistsError as exc:
            raise HTTPException(409, str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        if created:
            await app.state.hub.publish("detection", body)
        return body

    @app.get("/events")
    async def events(inspection_id: str | None = None, limit: int = Query(200, ge=1, le=200)):
        return app.state.store.events(inspection_id, limit)

    @app.patch("/events/{event_id}/review")
    async def review(event_id: UUID, payload: ReviewInput):
        try:
            body, changed = app.state.store.review(str(event_id), payload.model_dump())
        except KeyError as exc:
            raise HTTPException(404, "event not found") from exc
        if changed:
            await app.state.hub.publish("review", body)
        return body

    @app.websocket("/ws/events")
    async def websocket(websocket: WebSocket):
        # Browsers supply Origin; reject cross-site websocket connections.
        origin = websocket.headers.get("origin")
        if origin is not None and origin not in ALLOWED_ORIGINS:
            await websocket.close(code=1008)
            return
        await websocket.accept()
        app.state.hub.clients.add(websocket)
        try:
            while True:
                await websocket.receive_text()
        except WebSocketDisconnect:
            pass
        finally:
            app.state.hub.clients.discard(websocket)

    return app


app = create_app()

