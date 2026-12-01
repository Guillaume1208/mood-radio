"""End-to-end tests of login, token refresh and /api/sources against a fake Spotify."""

import time
from urllib.parse import parse_qs, urlparse

from fakes import FRONTEND, LIBRARY, REDIRECT, FakeSpotify, log_in, make_client
from fastapi.testclient import TestClient

from app.auth import SESSION_COOKIE, STATE_COOKIE
from app.config import SCOPES, Settings
from app.sessions import SessionStore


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

    assert client.get("/api/me").json() == {"display_name": "Test Listener", "premium": True, "missing_scopes": []}

    sources = client.get("/api/sources").json()
    assert [s["id"] for s in sources] == ["library", "A", "C", "D"]  # B is not ours; None skipped
    library, a, c, d = sources
    assert library == {"id": "library", "name": "Your library", "kind": "library", "image": None, "total": len(LIBRARY)}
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


def test_login_without_a_needed_scope_asks_to_reconnect(client: TestClient, fake: FakeSpotify) -> None:
    # e.g. the listener's earlier consent didn't include the email permission the player needs
    fake.granted_scope = " ".join(s for s in SCOPES if s != "user-read-email")
    log_in(client)
    assert client.get("/api/me").json()["missing_scopes"] == ["user-read-email"]


def test_login_from_before_scopes_were_recorded_asks_to_reconnect(client: TestClient) -> None:
    log_in(client)
    client.app.state.store.get(client.cookies[SESSION_COOKIE]).scope = ""  # an older session
    assert client.get("/api/me").json()["missing_scopes"] == list(SCOPES)


def test_scopes_are_kept_across_refresh(client: TestClient) -> None:
    log_in(client)
    session = client.app.state.store.get(client.cookies[SESSION_COOKIE])
    session.expires_at = time.time() - 1
    client.get("/api/token")
    assert client.get("/api/me").json()["missing_scopes"] == []


def test_old_session_files_still_load(tmp_path) -> None:
    # sessions.json written before the "scope" field existed
    path = tmp_path / "sessions.json"
    path.write_text('{"sid1": {"access_token": "a", "refresh_token": "r", "expires_at": 1, "user_id": "me"}}')
    assert SessionStore(path).get("sid1").scope == ""
