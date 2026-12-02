"""Spotify login (Authorization Code flow), logout, and session info."""

import secrets
import time

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel

from .sessions import SessionStore, SpotifySession
from .spotify import SpotifyAPIError, SpotifyAuthError, SpotifyClient, UserAPI, apply_token, missing_scopes

SESSION_COOKIE = "mr_session"
STATE_COOKIE = "mr_oauth_state"
SESSION_MAX_AGE_S = 30 * 24 * 3600
STATE_MAX_AGE_S = 10 * 60

router = APIRouter()


def _store(request: Request) -> SessionStore:
    return request.app.state.store


def _spotify(request: Request) -> SpotifyClient:
    return request.app.state.spotify


def current_user(request: Request) -> UserAPI:
    """Dependency: the logged-in user's Spotify API, or 401."""
    sid = request.cookies.get(SESSION_COOKIE)
    session = _store(request).get(sid)
    if session is None or sid is None:
        raise HTTPException(status_code=401, detail="not_signed_in")
    return UserAPI(_spotify(request), _store(request), sid, session)


def _back_to_frontend(request: Request, error: str | None = None) -> RedirectResponse:
    url = f"{request.app.state.settings.frontend_url}/"
    if error:
        url += f"?auth_error={error}"
    response = RedirectResponse(url, status_code=303)
    response.delete_cookie(STATE_COOKIE)
    return response


@router.get("/auth/login")
def login(request: Request, switch: bool = False) -> RedirectResponse:
    """Send the browser to Spotify's consent page. `?switch=1` always shows the account picker."""
    if not request.app.state.settings.spotify_configured:
        return _back_to_frontend(request, "not_configured")
    state = secrets.token_urlsafe(16)
    response = RedirectResponse(_spotify(request).authorize_url(state, show_dialog=switch), status_code=303)
    # Lax so the cookie comes back on Spotify's top-level redirect to /callback.
    response.set_cookie(STATE_COOKIE, state, max_age=STATE_MAX_AGE_S, httponly=True, samesite="lax")
    return response


@router.get("/callback")
async def callback(
    request: Request, code: str | None = None, state: str | None = None, error: str | None = None
) -> RedirectResponse:
    if error:
        return _back_to_frontend(request, "denied" if error == "access_denied" else "spotify_error")
    expected = request.cookies.get(STATE_COOKIE)
    if not code or not state or not expected or not secrets.compare_digest(state, expected):
        return _back_to_frontend(request, "state_mismatch")

    spotify = _spotify(request)
    try:
        token = await spotify.exchange_code(code)
        session = SpotifySession(access_token="", refresh_token="", expires_at=0)
        apply_token(session, token)
        profile = await spotify.get_profile(session.access_token)
    except SpotifyAuthError:
        return _back_to_frontend(request, "token_exchange_failed")
    except SpotifyAPIError as e:
        # In Development Mode, accounts not added to the app's user list get 403.
        return _back_to_frontend(request, "not_registered" if e.status == 403 else "profile_failed")

    session.user_id = profile.get("id", "")
    session.display_name = profile.get("display_name") or profile.get("id", "")
    session.product = profile.get("product") or ""

    store = _store(request)
    store.delete(request.cookies.get(SESSION_COOKIE))  # replace any earlier login in this browser
    sid = store.create(session)
    response = _back_to_frontend(request)
    response.set_cookie(SESSION_COOKIE, sid, max_age=SESSION_MAX_AGE_S, httponly=True, samesite="lax")
    return response


@router.post("/auth/logout", status_code=204)
def logout(request: Request) -> Response:
    sid = request.cookies.get(SESSION_COOKIE)
    _store(request).delete(sid)
    if sid:
        request.app.state.radio.pop(sid, None)
    response = Response(status_code=204)
    response.delete_cookie(SESSION_COOKIE)
    return response


class MeOut(BaseModel):
    display_name: str
    # None when Spotify didn't report the account type.
    premium: bool | None
    # Permissions this login lacks; the front end asks the listener to connect again.
    missing_scopes: list[str]


@router.get("/api/me")
def me(user: UserAPI = Depends(current_user)) -> MeOut:
    product = user.session.product
    return MeOut(
        display_name=user.session.display_name,
        premium=(product == "premium") if product else None,
        missing_scopes=missing_scopes(user.session),
    )


class TokenOut(BaseModel):
    access_token: str
    expires_in: int


@router.get("/api/token")
async def token(user: UserAPI = Depends(current_user)) -> TokenOut:
    """Short-lived access token for the browser's Web Playback SDK (Phase 3)."""
    access_token = await user.access_token()
    return TokenOut(access_token=access_token, expires_in=max(0, int(user.session.expires_at - time.time())))
