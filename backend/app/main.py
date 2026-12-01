"""Mood Radio back end.

Run from backend/:  uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
"""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, RedirectResponse

from . import auth, radio, sources
from .config import Settings, load_settings
from .sessions import SessionStore
from .spotify import SpotifyAPIError, SpotifyAuthError, SpotifyClient


def create_app(
    settings: Settings | None = None,
    store: SessionStore | None = None,
    transport: httpx.AsyncBaseTransport | None = None,
) -> FastAPI:
    """Build the app. Tests pass their own settings, an in-memory store and a fake Spotify transport."""
    settings = settings or load_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        app.state.spotify = SpotifyClient(settings, transport)
        yield
        await app.state.spotify.aclose()

    app = FastAPI(title="Mood Radio API", lifespan=lifespan)
    app.state.settings = settings
    app.state.store = store if store is not None else SessionStore(settings.session_file)
    # Per-listener radio state (queue, steer, pool cache), keyed by session id. Memory only.
    app.state.radio = {}

    app.include_router(auth.router)
    app.include_router(sources.router)
    app.include_router(radio.router)

    @app.exception_handler(SpotifyAuthError)
    async def on_auth_error(_: Request, __: SpotifyAuthError) -> JSONResponse:
        # The refresh token stopped working: the user has to log in again.
        response = JSONResponse({"detail": "session_expired"}, status_code=401)
        response.delete_cookie(auth.SESSION_COOKIE)
        return response

    @app.exception_handler(SpotifyAPIError)
    async def on_api_error(_: Request, e: SpotifyAPIError) -> JSONResponse:
        # 403 (e.g. "Premium required") and 429 (rate limit) mean something to the
        # front end; anything else is "Spotify had a problem".
        status = e.status if e.status in (403, 429) else 502
        headers = {"Retry-After": e.retry_after} if e.retry_after else None
        return JSONResponse({"detail": f"Spotify error {e.status}: {e.message}"}, status_code=status, headers=headers)

    @app.get("/api/health")
    def health() -> dict[str, bool]:
        return {"ok": True, "spotify_configured": settings.spotify_configured}

    @app.get("/", include_in_schema=False)
    def root() -> RedirectResponse:
        return RedirectResponse(f"{settings.frontend_url}/")

    return app


app = create_app()
