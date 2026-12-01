"""Thin Spotify Web API client: OAuth code exchange, token refresh, and GET with retry."""

import base64
import time
from collections.abc import AsyncIterator
from typing import Any
from urllib.parse import urlencode

import httpx

from .config import SCOPES, Settings
from .sessions import SessionStore, SpotifySession

ACCOUNTS_URL = "https://accounts.spotify.com"
API_URL = "https://api.spotify.com/v1"
# Refresh a little before the token actually expires.
REFRESH_MARGIN_S = 60
MAX_PAGES = 20


class SpotifyAuthError(Exception):
    """The login can't be used any more (code rejected, refresh token revoked, ...)."""


class SpotifyAPIError(Exception):
    def __init__(self, status: int, message: str, retry_after: str | None = None) -> None:
        super().__init__(f"Spotify {status}: {message}")
        self.status = status
        self.message = message
        self.retry_after = retry_after

    @classmethod
    def from_response(cls, r: httpx.Response) -> "SpotifyAPIError":
        message = r.text[:200]
        try:
            err = r.json().get("error")
            message = err.get("message", message) if isinstance(err, dict) else str(err or message)
        except ValueError:
            pass
        return cls(r.status_code, message, r.headers.get("Retry-After"))


def pick_image(images: list[dict[str, Any]] | None, target: int) -> str | None:
    """Smallest image that is still at least `target` px wide. Images without a known
    width (custom uploads) count as large."""
    images = [i for i in images or [] if i and i.get("url")]
    if not images:
        return None
    by_width = sorted(images, key=lambda i: i.get("width") or 10_000)
    for image in by_width:
        if (image.get("width") or 10_000) >= target:
            return image["url"]
    return by_width[-1]["url"]


def apply_token(session: SpotifySession, token: dict[str, Any]) -> None:
    session.access_token = token["access_token"]
    session.expires_at = time.time() + int(token.get("expires_in", 3600))
    # Spotify only sometimes rotates the refresh token.
    session.refresh_token = token.get("refresh_token") or session.refresh_token
    session.scope = token.get("scope") or session.scope


def missing_scopes(session: SpotifySession) -> list[str]:
    """Scopes we need that this login didn't grant. A login from before we recorded
    scopes counts as missing all of them, so it gets upgraded by logging in again."""
    granted = set(session.scope.split())
    return [s for s in SCOPES if s not in granted]


class SpotifyClient:
    """App-level client (one per server). Per-user calls go through UserAPI."""

    def __init__(self, settings: Settings, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self.settings = settings
        self.http = httpx.AsyncClient(transport=transport, timeout=15)

    async def aclose(self) -> None:
        await self.http.aclose()

    def authorize_url(self, state: str, show_dialog: bool = False) -> str:
        params = {
            "client_id": self.settings.client_id,
            "response_type": "code",
            "redirect_uri": self.settings.redirect_uri,
            "scope": " ".join(SCOPES),
            "state": state,
        }
        if show_dialog:
            params["show_dialog"] = "true"  # lets a different tester log in on the same browser
        return f"{ACCOUNTS_URL}/authorize?{urlencode(params)}"

    async def exchange_code(self, code: str) -> dict[str, Any]:
        return await self._token_request(
            {"grant_type": "authorization_code", "code": code, "redirect_uri": self.settings.redirect_uri}
        )

    async def refresh(self, refresh_token: str) -> dict[str, Any]:
        return await self._token_request({"grant_type": "refresh_token", "refresh_token": refresh_token})

    async def _token_request(self, data: dict[str, str]) -> dict[str, Any]:
        basic = base64.b64encode(f"{self.settings.client_id}:{self.settings.client_secret}".encode()).decode()
        r = await self.http.post(
            f"{ACCOUNTS_URL}/api/token", data=data, headers={"Authorization": f"Basic {basic}"}
        )
        if r.status_code != 200:
            raise SpotifyAuthError(f"token request failed ({r.status_code})")
        return r.json()

    async def get_profile(self, access_token: str) -> dict[str, Any]:
        r = await self.http.get(f"{API_URL}/me", headers={"Authorization": f"Bearer {access_token}"})
        if r.status_code != 200:
            raise SpotifyAPIError.from_response(r)
        return r.json()


class UserAPI:
    """Spotify calls on behalf of one logged-in session. Refreshes the token when it is
    about to expire, and once more if Spotify answers 401."""

    def __init__(self, client: SpotifyClient, store: SessionStore, sid: str, session: SpotifySession) -> None:
        self.client = client
        self.store = store
        self.sid = sid
        self.session = session

    async def access_token(self) -> str:
        if self.session.expires_at - REFRESH_MARGIN_S <= time.time():
            await self._refresh(stale_token=self.session.access_token)
        return self.session.access_token

    async def _refresh(self, stale_token: str) -> None:
        async with self.store.lock(self.sid):
            current = self.store.get(self.sid)
            if current is None:
                raise SpotifyAuthError("session ended")
            fresh = current.expires_at - REFRESH_MARGIN_S > time.time()
            if current.access_token != stale_token and fresh:
                self.session = current  # another request already refreshed it
                return
            try:
                token = await self.client.refresh(current.refresh_token)
            except SpotifyAuthError:
                self.store.delete(self.sid)
                raise
            apply_token(current, token)
            self.store.save()
            self.session = current

    async def request(
        self,
        method: str,
        path_or_url: str,
        params: dict[str, Any] | None = None,
        json: dict[str, Any] | None = None,
    ) -> dict[str, Any] | None:
        """Call the Web API. Returns the JSON body, or None for empty answers (player commands)."""
        url = path_or_url if path_or_url.startswith("https://") else f"{API_URL}{path_or_url}"
        token = await self.access_token()
        r = await self._send(method, url, token, params, json)
        if r.status_code == 401:
            await self._refresh(stale_token=token)
            r = await self._send(method, url, self.session.access_token, params, json)
        if r.status_code >= 400:
            raise SpotifyAPIError.from_response(r)
        if r.status_code == 204 or not r.content:
            return None
        try:
            return r.json()
        except ValueError:
            return None

    async def _send(
        self, method: str, url: str, token: str, params: dict[str, Any] | None, json: dict[str, Any] | None
    ) -> httpx.Response:
        return await self.client.http.request(
            method, url, params=params, json=json, headers={"Authorization": f"Bearer {token}"}
        )

    async def get(self, path_or_url: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
        return await self.request("GET", path_or_url, params=params) or {}

    async def paginate(
        self,
        path: str,
        limit: int = 50,
        params: dict[str, Any] | None = None,
        max_items: int | None = None,
    ) -> AsyncIterator[dict[str, Any]]:
        """Yield every item of a paged endpoint by following `next`.

        Development Mode has cut some page sizes (search must be <= 10), so if the first
        page is rejected with 400 we retry it once with limit=10.
        """
        try:
            page = await self.get(path, {**(params or {}), "limit": limit})
        except SpotifyAPIError as e:
            if e.status != 400 or limit <= 10:
                raise
            page = await self.get(path, {**(params or {}), "limit": 10})
        yielded = 0
        for _ in range(MAX_PAGES):
            for item in page.get("items") or []:
                if item:
                    yield item
                    yielded += 1
                    if max_items is not None and yielded >= max_items:
                        return
            next_url = page.get("next")
            if not next_url:
                return
            page = await self.get(next_url)
