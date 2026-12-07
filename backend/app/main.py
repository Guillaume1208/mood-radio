"""VibeFM back end.

Run from backend/:  uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
"""

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, RedirectResponse

from . import auth, radio, sources, study, voice
from .config import Settings, load_settings
from .curator import Curator
from .ollama import Ollama
from .sessions import SessionStore
from .songtags import SongTagger
from .spotify import SpotifyAPIError, SpotifyAuthError, SpotifyClient

log = logging.getLogger("mood_radio")


def _setup_logging() -> None:
    """Show our own INFO lines (curator decisions) in the uvicorn terminal."""
    if not log.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(logging.Formatter("%(levelname)s:     %(name)s: %(message)s"))
        log.addHandler(handler)
        log.setLevel(logging.INFO)
        log.propagate = False


def create_app(
    settings: Settings | None = None,
    store: SessionStore | None = None,
    transport: httpx.AsyncBaseTransport | None = None,
) -> FastAPI:
    """Build the app. Tests pass their own settings, an in-memory store, and a fake
    transport that answers for both Spotify and Ollama."""
    settings = settings or load_settings()
    _setup_logging()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        app.state.spotify = SpotifyClient(settings, transport)
        ollama_http = httpx.AsyncClient(transport=transport)
        model_off = settings.ollama_model.lower() in ("", "off", "none")
        app.state.ollama = None if model_off else Ollama(settings.ollama_model, ollama_http, settings.ollama_url)
        app.state.tagger = SongTagger(app.state.ollama, settings.song_labels_file)
        app.state.curator = Curator(app.state.ollama, app.state.tagger)
        if model_off:
            log.warning("OLLAMA_MODEL is off: the radio shuffles the station (no mood, no new songs).")
        else:
            status = await app.state.ollama.status()
            if not status["ollama_running"]:
                log.warning("Ollama isn't running at %s: start it to get mood-based picks.", settings.ollama_url)
            elif not status["model_installed"]:
                log.warning("Ollama model '%s' isn't installed: run  ollama pull %s", settings.ollama_model, settings.ollama_model)
            else:
                log.info("Curator model: %s (Ollama)", settings.ollama_model)
        yield
        for session in app.state.radio.values():
            if session.refill_task and not session.refill_task.done():
                session.refill_task.cancel()
        if app.state.tagger.worker and not app.state.tagger.worker.done():
            app.state.tagger.worker.cancel()
        app.state.tagger.save()
        await ollama_http.aclose()
        await app.state.spotify.aclose()

    app = FastAPI(title="VibeFM API", lifespan=lifespan)
    app.state.settings = settings
    app.state.store = store if store is not None else SessionStore(settings.session_file)
    # Per-listener radio state (queue, steer, likes, pool cache), keyed by session id. Memory only.
    app.state.radio = {}

    app.include_router(auth.router)
    app.include_router(sources.router)
    app.include_router(radio.router)
    app.include_router(study.router)
    app.include_router(voice.router)
    app.state.voice = voice.HostVoice(
        settings.voice_model_dir, settings.voice_cache_dir, settings.host_voice, settings.host_voice_speed
    )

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
    async def health() -> dict[str, bool | str | int]:
        status = (
            await app.state.ollama.status()
            if app.state.ollama
            else {"ollama_running": False, "model": "off", "model_installed": False}
        )
        return {
            "ok": True,
            "spotify_configured": settings.spotify_configured,
            **status,
            "songs_labelled": len(app.state.tagger.labels),
            "songs_double_checked": app.state.tagger.double_checked(),
            "host_voice": settings.host_voice if app.state.voice.enabled and app.state.voice.installed else "off",
        }

    @app.get("/", include_in_schema=False)
    def root() -> RedirectResponse:
        return RedirectResponse(f"{settings.frontend_url}/")

    return app


app = create_app()
