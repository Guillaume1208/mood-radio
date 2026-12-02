"""Phase 3: station pool, /api/steer + /api/next queue, and /api/play on the browser device."""

from fakes import LIBRARY, PLAYLIST_A, PLAYLIST_D, FakeSpotify, log_in
from fastapi.testclient import TestClient

from app.pool import normalize_track

URIS = lambda tracks: {t["uri"] for t in tracks}  # noqa: E731


def nexts(client: TestClient, n: int) -> list[dict]:
    out = []
    for _ in range(n):
        r = client.get("/api/next")
        assert r.status_code == 200, r.text
        out.append(r.json())
    return out


def test_next_without_steer_plays_whole_library_without_repeats(client: TestClient) -> None:
    log_in(client)
    tracks = nexts(client, len(LIBRARY))
    assert {t["uri"] for t in tracks} == URIS(LIBRARY)  # every song once before any repeat
    first = next(t for t in tracks if t["id"] == "L01")
    assert first == {
        "id": "L01",
        "uri": "spotify:track:L01",
        "title": "Library Song 1",
        "artist": "Artist 1",
        "main_artist": "Artist 1",
        "album": "Album L01",
        "image": "https://img/L01-640",  # big enough for the 300 px cover on a 2x screen
        "duration_ms": 200_000,
        "year": "",
        "source": "station",  # for the study log: from the station or new
        "valence": None,  # no model in this test: mood unknown
        "arousal": None,
    }


def test_steer_switches_station_and_skips_unplayable_items(client: TestClient, fake: FakeSpotify) -> None:
    log_in(client)
    assert client.post("/api/steer", json={"station": "A", "discovery": 3, "driver": "user"}).status_code == 204
    tracks = nexts(client, len(PLAYLIST_A))
    assert {t["uri"] for t in tracks} == URIS(PLAYLIST_A)  # episode, local file, removed and unavailable skipped
    assert nexts(client, 1)[0]["uri"] in URIS(PLAYLIST_A)  # station exhausted: it starts over
    playlist_calls = [r for r in fake.requests if r.url.path == "/v1/playlists/A/items"]
    assert playlist_calls[0].url.params["market"] == "from_token"


def test_old_playlist_item_shape(client: TestClient) -> None:
    log_in(client)
    client.post("/api/steer", json={"station": "D"})
    assert {t["uri"] for t in nexts(client, 3)} == URIS(PLAYLIST_D)


def test_empty_station(client: TestClient) -> None:
    log_in(client)
    assert client.post("/api/steer", json={"station": "C"}).status_code == 204
    r = client.get("/api/next")
    assert r.status_code == 404 and r.json() == {"detail": "empty_station"}


def test_pool_is_cached_between_steers(client: TestClient, fake: FakeSpotify) -> None:
    log_in(client)
    # Quick knob turns: the second steer cancels the first refill, but not the playlist load.
    client.post("/api/steer", json={"station": "A", "discovery": 0})
    client.post("/api/steer", json={"station": "A", "discovery": 4})
    nexts(client, 1)
    client.post("/api/steer", json={"station": "A", "discovery": 2})
    nexts(client, 1)
    assert len([r for r in fake.requests if r.url.path == "/v1/playlists/A/items"]) == 1


def test_steer_validation(client: TestClient) -> None:
    log_in(client)
    assert client.post("/api/steer", json={"discovery": 7}).status_code == 422
    mood = {"label": "Happy", "valence": 0.5, "arousal": 0.1, "intensity": 3}
    assert client.post("/api/steer", json={"mood": [mood, mood, mood]}).status_code == 422
    assert client.post("/api/steer", json={"mood": [mood], "driver": "host"}).status_code == 204


def test_play_starts_one_track_on_the_browser_device(client: TestClient, fake: FakeSpotify) -> None:
    log_in(client)
    r = client.post("/api/play", json={"device_id": "dev-1", "uri": "spotify:track:L01"})
    assert r.status_code == 204
    assert fake.played == [{"device_id": "dev-1", "uris": ["spotify:track:L01"], "position_ms": 0}]
    assert fake.transfers == []


def test_play_transfers_to_unknown_device_then_retries(client: TestClient, fake: FakeSpotify) -> None:
    fake.require_transfer = True
    log_in(client)
    assert client.post("/api/play", json={"device_id": "dev-1", "uri": "spotify:track:L01"}).status_code == 204
    assert fake.transfers == [["dev-1"]]
    assert [p["uris"] for p in fake.played] == [["spotify:track:L01"]]


def test_play_without_premium_is_403_with_reason(client: TestClient, fake: FakeSpotify) -> None:
    log_in(client)
    fake.premium = False
    r = client.post("/api/play", json={"device_id": "dev-1", "uri": "spotify:track:L01"})
    assert r.status_code == 403
    assert "Premium required" in r.json()["detail"]


def test_play_validates_input(client: TestClient) -> None:
    log_in(client)
    assert client.post("/api/play", json={"device_id": "dev-1", "uri": "spotify:episode:E1"}).status_code == 422
    assert client.post("/api/play", json={"device_id": "", "uri": "spotify:track:L01"}).status_code == 422


def test_radio_endpoints_require_login(client: TestClient) -> None:
    assert client.get("/api/next").status_code == 401
    assert client.post("/api/steer", json={}).status_code == 401
    assert client.post("/api/play", json={"device_id": "d", "uri": "spotify:track:L01"}).status_code == 401


def test_logout_forgets_the_radio_session(client: TestClient) -> None:
    log_in(client)
    nexts(client, 1)
    assert len(client.app.state.radio) == 1
    client.post("/auth/logout")
    assert client.app.state.radio == {}


def test_normalize_track_rejects_unplayable() -> None:
    assert normalize_track(None) is None
    assert normalize_track({"type": "episode", "uri": "spotify:episode:1"}) is None
    assert normalize_track({"type": "track", "uri": "spotify:local:a:b:c:1", "is_local": True}) is None
    assert normalize_track({"type": "track", "uri": "spotify:track:X", "is_playable": False}) is None
    minimal = normalize_track({"uri": "spotify:track:X"})
    assert minimal is not None and minimal.title == "Unknown title" and minimal.image is None
