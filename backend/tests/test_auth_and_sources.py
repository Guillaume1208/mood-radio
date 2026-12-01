"""End-to-end tests of login, token refresh and /api/sources against a fake Spotify."""

import base64
import time
from urllib.parse import parse_qs, urlparse

import httpx
import pytest
from fastapi.testclient import TestClient

from app.auth import SESSION_COOKIE, STATE_COOKIE
from app.config import SCOPES, Settings
from app.main import create_app
from app.sessions import SessionStore

FRONTEND = "http://127.0.0.1:5173"
REDIRECT = "http://127.0.0.1:8000/callback"
PL = "https://api.spotify.com/v1/me/playlists"


def playlist(pid: str, owner: str, images=None, total_key="items", total=10):
    return {"id": pid, "name": f"Playlist {pid}", "owner": {"id": owner}, "images": images, total_key: {"total": total}}


class FakeSpotify:
    """Just enough of accounts.spotify.com and api.spotify.com for these tests."""

    def __init__(self) -> None:
        self.valid_tokens: set[str] = set()
        self.issued = 0
        self.refreshes = 0
        self.refresh_ok = True
        self.profile_status = 200
        self.max_playlist_limit = 50
        self.requests: list[httpx.Request] = []

    def issue(self, with_refresh: bool) -> httpx.Response:
        self.issued += 1
        token = f"at-{self.issued}"
        self.valid_tokens.add(token)
        body = {"access_token": token, "token_type": "Bearer", "expires_in": 3600}
        if with_refresh:
            body["refresh_token"] = "rt-1"
        return httpx.Response(200, json=body)

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        url = request.url
        if url.host == "accounts.spotify.com" and url.path == "/api/token":
            assert request.headers["Authorization"] == "Basic " + base64.b64encode(b"cid:secret").decode()
            form = {k: v[0] for k, v in parse_qs(request.content.decode()).items()}
            if form["grant_type"] == "authorization_code":
                if form["code"] != "good-code" or form["redirect_uri"] != REDIRECT:
                    return httpx.Response(400, json={"error": "invalid_grant"})
                return self.issue(with_refresh=True)
            if form["grant_type"] == "refresh_token":
                self.refreshes += 1
                if not self.refresh_ok or form["refresh_token"] != "rt-1":
                    return httpx.Response(400, json={"error": "invalid_grant"})
                return self.issue(with_refresh=False)

        assert url.host == "api.spotify.com"
        token = request.headers.get("Authorization", "").removeprefix("Bearer ")
        if token not in self.valid_tokens:
            return httpx.Response(401, json={"error": {"status": 401, "message": "The access token expired"}})
        if url.path == "/v1/me":
            if self.profile_status != 200:
                return httpx.Response(self.profile_status, json={"error": {"status": 403, "message": "User not registered"}})
            return httpx.Response(200, json={"id": "me", "display_name": "Test Listener", "product": "premium"})
        if url.path == "/v1/me/tracks":
            return httpx.Response(200, json={"total": 42, "items": [], "next": None})
        if url.path == "/v1/me/playlists":
            if int(url.params.get("limit", "20")) > self.max_playlist_limit:
                return httpx.Response(400, json={"error": {"status": 400, "message": "Invalid limit"}})
            if url.params.get("offset") == "4":
                page2 = [playlist("D", "me", images=[{"url": "https://img/D-custom", "width": None, "height": None}], total_key="tracks", total=7)]
                return httpx.Response(200, json={"items": page2, "next": None})
            page1 = [
                playlist("A", "me", images=[
                    {"url": "https://img/A-640", "width": 640, "height": 640},
                    {"url": "https://img/A-300", "width": 300, "height": 300},
                    {"url": "https://img/A-60", "width": 60, "height": 60},
                ]),
                playlist("B", "someone-else"),
                None,
                playlist("C", "me", images=[]),
            ]
            # Like Spotify, the next-page link keeps the requested page size.
            return httpx.Response(200, json={"items": page1, "next": f"{PL}?offset=4&limit={url.params['limit']}"})
        return httpx.Response(404, json={"error": {"status": 404, "message": "not found"}})


@pytest.fixture
def fake() -> FakeSpotify:
    return FakeSpotify()


def make_client(fake: FakeSpotify, **settings_overrides) -> TestClient:
    settings_overrides.setdefault("session_file", None)
    settings = Settings(client_id="cid", client_secret="secret", **settings_overrides)
    app = create_app(settings, store=SessionStore(settings.session_file), transport=httpx.MockTransport(fake.handler))
    return TestClient(app, base_url="http://127.0.0.1:8000", follow_redirects=False)


@pytest.fixture
def client(fake: FakeSpotify):
    with make_client(fake) as c:
        yield c


def log_in(client: TestClient, code: str = "good-code") -> httpx.Response:
    start = client.get("/auth/login")
    state = parse_qs(urlparse(start.headers["location"]).query)["state"][0]
    return client.get("/callback", params={"code": code, "state": state})


def test_login_redirects_to_spotify_with_scopes_and_state(client: TestClient) -> None:
    r = client.get("/auth/login")
    assert r.status_code == 303
    url = urlparse(r.headers["location"])
    q = {k: v[0] for k, v in parse_qs(url.query).items()}
    assert url.netloc == "accounts.spotify.com" and url.path == "/authorize"
    assert q["client_id"] == "cid"
    assert q["response_type"] == "code"
    assert q["redirect_uri"] == REDIRECT
    assert set(q["scope"].split()) == set(SCOPES)
    assert q["state"] == client.cookies[STATE_COOKIE]
    assert "show_dialog" not in q
    assert "show_dialog=true" in client.get("/auth/login?switch=1").headers["location"]


def test_full_login_then_me_and_sources(client: TestClient, fake: FakeSpotify) -> None:
    r = log_in(client)
    assert r.status_code == 303
    assert r.headers["location"] == f"{FRONTEND}/"
    assert SESSION_COOKIE in client.cookies
    assert "at-1" not in r.headers.get("set-cookie", "")  # tokens never go to the browser

    assert client.get("/api/me").json() == {"display_name": "Test Listener", "premium": True}

    sources = client.get("/api/sources").json()
    assert [s["id"] for s in sources] == ["library", "A", "C", "D"]  # B is not ours; None skipped
    library, a, c, d = sources
    assert library == {"id": "library", "name": "Your library", "kind": "library", "image": None, "total": 42}
    assert a["image"] == "https://img/A-300"  # smallest that's still >= 100 px
    assert a["total"] == 10
    assert c["image"] is None
    assert d["image"] == "https://img/D-custom" and d["total"] == 7  # old "tracks" key still works


def test_playlists_fall_back_to_page_size_10(client: TestClient, fake: FakeSpotify) -> None:
    fake.max_playlist_limit = 10
    log_in(client)
    assert [s["id"] for s in client.get("/api/sources").json()] == ["library", "A", "C", "D"]


def test_callback_rejects_wrong_state(client: TestClient) -> None:
    client.get("/auth/login")
    r = client.get("/callback", params={"code": "good-code", "state": "forged"})
    assert r.headers["location"] == f"{FRONTEND}/?auth_error=state_mismatch"
    assert SESSION_COOKIE not in client.cookies


def test_callback_reports_denied_and_bad_code(client: TestClient) -> None:
    r = client.get("/callback", params={"error": "access_denied", "state": "x"})
    assert r.headers["location"].endswith("auth_error=denied")
    assert log_in(client, code="bad-code").headers["location"].endswith("auth_error=token_exchange_failed")


def test_unregistered_dev_mode_user(client: TestClient, fake: FakeSpotify) -> None:
    fake.profile_status = 403
    assert log_in(client).headers["location"].endswith("auth_error=not_registered")
    assert SESSION_COOKIE not in client.cookies


def test_not_configured(fake: FakeSpotify) -> None:
    with make_client(fake) as c:
        c.app.state.settings = Settings(client_id="", client_secret="", session_file=None)
        assert c.get("/auth/login").headers["location"] == f"{FRONTEND}/?auth_error=not_configured"


def test_api_requires_login(client: TestClient) -> None:
    assert client.get("/api/me").status_code == 401
    assert client.get("/api/sources").status_code == 401
    assert client.get("/api/token").status_code == 401


def test_expired_token_is_refreshed(client: TestClient, fake: FakeSpotify) -> None:
    log_in(client)
    store: SessionStore = client.app.state.store
    session = store.get(client.cookies[SESSION_COOKIE])
    session.expires_at = time.time() - 1
    r = client.get("/api/token").json()
    assert r["access_token"] == "at-2"
    assert r["expires_in"] > 3500
    assert fake.refreshes == 1
    assert session.refresh_token == "rt-1"  # kept when Spotify doesn't rotate it


def test_401_from_spotify_triggers_one_refresh_and_retry(client: TestClient, fake: FakeSpotify) -> None:
    log_in(client)
    fake.valid_tokens.clear()  # Spotify revoked the access token early
    assert client.get("/api/sources").status_code == 200
    assert fake.refreshes == 1


def test_revoked_refresh_token_signs_out(client: TestClient, fake: FakeSpotify) -> None:
    log_in(client)
    sid = client.cookies[SESSION_COOKIE]
    fake.valid_tokens.clear()
    fake.refresh_ok = False
    r = client.get("/api/sources")
    assert r.status_code == 401 and r.json() == {"detail": "session_expired"}
    assert client.app.state.store.get(sid) is None


def test_logout(client: TestClient) -> None:
    log_in(client)
    sid = client.cookies[SESSION_COOKIE]
    assert client.post("/auth/logout").status_code == 204
    assert client.app.state.store.get(sid) is None
    assert client.get("/api/me").status_code == 401


def test_sessions_persist_to_disk(tmp_path, fake: FakeSpotify) -> None:
    path = tmp_path / "sessions.json"
    with make_client(fake, session_file=path) as c:
        log_in(c)
        sid = c.cookies[SESSION_COOKIE]
    reloaded = SessionStore(path)
    assert reloaded.get(sid).display_name == "Test Listener"
