"""A fake Spotify (accounts.spotify.com + api.spotify.com) and a fake Ollama for tests,
served through httpx.MockTransport, plus helpers to build a test client and log in."""

import base64
import json
import re
import tempfile
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import httpx
from fastapi.testclient import TestClient

from app.config import SCOPES, Settings
from app.main import create_app
from app.sessions import SessionStore

API = "https://api.spotify.com/v1"
FRONTEND = "http://127.0.0.1:5173"
REDIRECT = "http://127.0.0.1:8000/callback"


def track(tid: str, name: str, artist: str, ms: int = 200_000, **extra) -> dict:
    return {
        "type": "track",
        "id": tid,
        "uri": f"spotify:track:{tid}",
        "name": name,
        "artists": [{"name": artist}],
        "album": {
            "name": f"Album {tid}",
            "images": [
                {"url": f"https://img/{tid}-640", "width": 640, "height": 640},
                {"url": f"https://img/{tid}-300", "width": 300, "height": 300},
                {"url": f"https://img/{tid}-64", "width": 64, "height": 64},
            ],
        },
        "duration_ms": ms,
        "is_local": False,
        "is_playable": True,
        **extra,
    }


LIBRARY = [track(f"L{i:02d}", f"Library Song {i}", f"Artist {i}") for i in range(1, 13)]
PLAYLIST_A = [track(f"A{i}", f"Song A{i}", "Band A") for i in range(1, 6)]
PLAYLIST_D = [track(f"D{i}", f"Song D{i}", "Band D") for i in range(1, 4)]
# Songs that exist on Spotify but aren't in the listener's music ("new" for discovery).
NEW_SONGS = [track(f"N{k}", f"New Song {k}", f"New Artist {k}") for k in range(1, 7)]
# Playlist E: songs that are sad AND energetic, next to purely sad and purely energetic ones.
PLAYLIST_E = [
    track("E1", "Driving Tears", "Blend Band 1"), track("E2", "Angry Goodbye", "Blend Band 2"),
    track("E3", "Quiet Sorrow", "Pure Sad 1"), track("E4", "Lonely Rain", "Pure Sad 2"),
    track("E5", "Jump Around Now", "Pure Energy 1"), track("E6", "Party Engine", "Pure Energy 2"),
]

# Moods: library 1-4 sad, 5-8 happy, 9-12 calm; new songs 1-2 sad, 3-4 happy, 5-6 calm.
MOOD_LABELS = {
    "sad": ["sad", "melancholy"], "happy": ["happy", "upbeat"], "calm": ["chill", "relaxing"],
    "sad+energetic": ["sad", "energetic"], "energetic": ["energetic", "exciting"],
}
LIBRARY_MOOD = {t["uri"]: ("sad" if i < 4 else "happy" if i < 8 else "calm") for i, t in enumerate(LIBRARY)}
NEW_MOOD = {t["uri"]: ("sad", "sad", "happy", "happy", "calm", "calm")[i] for i, t in enumerate(NEW_SONGS)}
E_MOOD = {t["uri"]: m for t, m in zip(PLAYLIST_E, ("sad+energetic", "sad+energetic", "sad", "sad", "energetic", "energetic"))}
SONG_MOOD = {**LIBRARY_MOOD, **NEW_MOOD, **E_MOOD}
MODEL = "fake-model"


def uris_with_mood(mood: str, tracks: list[dict]) -> set[str]:
    return {t["uri"] for t in tracks if SONG_MOOD.get(t["uri"]) == mood}


class FakeOllama:
    """Just enough of Ollama's /api/chat and /api/tags. It labels the test songs with their
    moods, and as a scout suggests the new songs, a song the station already has, and a song
    that doesn't exist (like a small model sometimes does)."""

    def __init__(self) -> None:
        self.calls: list[dict] = []
        self.running = True
        self.by_title = {t["name"].lower(): t for t in LIBRARY + NEW_SONGS + PLAYLIST_E}

    @staticmethod
    def _reply(answer: dict) -> httpx.Response:
        return httpx.Response(200, json={"message": {"role": "assistant", "content": json.dumps(answer)}, "eval_count": 42})

    def handler(self, request: httpx.Request) -> httpx.Response:
        if not self.running:
            raise httpx.ConnectError("connection refused")
        if request.url.path == "/api/tags":
            return httpx.Response(200, json={"models": [{"name": f"{MODEL}:latest"}]})
        body = json.loads(request.content)
        self.calls.append(body)
        if body["model"] != MODEL:
            return httpx.Response(404, json={"error": f"model '{body['model']}' not found"})
        assert body["stream"] is False and body["format"]["type"] == "object"
        songs_schema = body["format"]["properties"]["songs"]
        user = body["messages"][1]["content"]
        if "t" not in songs_schema["items"]["properties"]:  # labelling: "1. Title — Artist" per line, answers in order
            songs = []
            for line in user.splitlines():
                m = re.match(r"^(\d+)\. (.*) — (.*)$", line)
                t = self.by_title.get(m.group(2).lower()) if m else None
                # A real model answers every song; for ones it can't know it guesses something bland.
                songs.append({"m": MOOD_LABELS[SONG_MOOD[t["uri"]]], "g": "indie"} if t else {"m": ["calm"], "g": "pop"})
            assert len(songs) == songs_schema["minItems"] == songs_schema["maxItems"]
            return self._reply({"songs": songs})
        # scouting
        suggestions = [
            {"t": t["name"], "a": t["artists"][0]["name"], "m": MOOD_LABELS[NEW_MOOD[t["uri"]]][0]} for t in NEW_SONGS
        ]
        suggestions.append({"t": LIBRARY[4]["name"], "a": "Artist 5", "m": "happy"})
        suggestions.append({"t": "Ghost Song", "a": "Nobody At All", "m": "sad"})
        suggestions.append(dict(suggestions[0]))  # small models repeat themselves
        return self._reply({"songs": suggestions})


# Things a playlist can contain that we must not try to play.
JUNK = [
    None,  # removed track
    {"type": "episode", "id": "E1", "uri": "spotify:episode:E1", "name": "A podcast"},
    {**track("LOC", "Local file", "Me"), "is_local": True},
    track("GONE", "Not in your country", "Nobody", is_playable=False),
]


def playlist(pid: str, owner: str, images=None, total_key: str = "items", total: int = 10) -> dict:
    return {"id": pid, "name": f"Playlist {pid}", "owner": {"id": owner}, "images": images, total_key: {"total": total}}


def page(base: str, items: list, request: httpx.Request, wrap) -> dict:
    limit = int(request.url.params.get("limit", "20"))
    offset = int(request.url.params.get("offset", "0"))
    end = offset + limit
    next_url = f"{base}?offset={end}&limit={limit}&market=from_token" if end < len(items) else None
    return {"items": [wrap(x) for x in items[offset:end]], "total": len(items), "next": next_url}


class FakeSpotify:
    """Just enough of Spotify for these tests. Flip the attributes to simulate problems."""

    def __init__(self) -> None:
        self.valid_tokens: set[str] = set()
        self.issued = 0
        self.refreshes = 0
        self.refresh_ok = True
        self.profile_status = 200
        self.max_playlist_limit = 50
        self.premium = True
        self.require_transfer = False  # 404 "Device not found" until playback is transferred
        self.devices: set[str] = set()
        self.transfers: list[list[str]] = []
        self.played: list[dict] = []
        self.requests: list[httpx.Request] = []
        self.recently_played: list[dict] = []  # what /me/player/recently-played returns
        self.ollama = FakeOllama()
        # What the listener granted on the consent page (Spotify echoes it in token responses).
        self.granted_scope = " ".join(SCOPES)

    def issue(self, with_refresh: bool) -> httpx.Response:
        self.issued += 1
        token = f"at-{self.issued}"
        self.valid_tokens.add(token)
        body = {"access_token": token, "token_type": "Bearer", "expires_in": 3600, "scope": self.granted_scope}
        if with_refresh:
            body["refresh_token"] = "rt-1"
        return httpx.Response(200, json=body)

    def handler(self, request: httpx.Request) -> httpx.Response:
        url = request.url
        if url.port == 11434:
            return self.ollama.handler(request)
        self.requests.append(request)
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
        path = url.path.removeprefix("/v1")

        if request.method == "PUT":
            return self.player(path, request)
        if path == "/me":
            if self.profile_status != 200:
                return httpx.Response(self.profile_status, json={"error": {"status": 403, "message": "User not registered"}})
            return httpx.Response(200, json={"id": "me", "display_name": "Test Listener", "product": "premium"})
        if path == "/me/tracks":
            return httpx.Response(200, json=page(f"{API}/me/tracks", LIBRARY, request, lambda t: {"track": t}))
        if path == "/me/player/recently-played":
            return httpx.Response(200, json={"items": [{"track": t, "played_at": "2026-12-01T12:00:00Z"} for t in self.recently_played]})
        if path == "/search":
            limit = int(url.params["limit"])
            assert limit <= 10, "Development Mode rejects search limits above 10"
            q = url.params["q"].lower()
            hits = [t for t in LIBRARY + NEW_SONGS if t["name"].lower() in q and t["artists"][0]["name"].lower() in q]
            return httpx.Response(200, json={"tracks": {"items": hits[:limit]}})
        if path == "/playlists/A/items":  # newer shape: items[].item, with junk mixed in
            items = PLAYLIST_A[:2] + JUNK + PLAYLIST_A[2:]
            return httpx.Response(200, json=page(f"{API}{path}", items, request, lambda t: {"item": t}))
        if path == "/playlists/E/items":  # not listed in /me/playlists; tests steer to it directly
            return httpx.Response(200, json=page(f"{API}{path}", PLAYLIST_E, request, lambda t: {"item": t}))
        if path == "/playlists/C/items":
            return httpx.Response(200, json={"items": [], "total": 0, "next": None})
        if path == "/playlists/D/items":  # older shape: items[].track
            return httpx.Response(200, json=page(f"{API}{path}", PLAYLIST_D, request, lambda t: {"track": t}))
        if path == "/me/playlists":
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
            return httpx.Response(200, json={"items": page1, "next": f"{API}/me/playlists?offset=4&limit={url.params['limit']}"})
        return httpx.Response(404, json={"error": {"status": 404, "message": "not found"}})

    def player(self, path: str, request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content or b"{}")
        if not self.premium:
            return httpx.Response(403, json={"error": {"status": 403, "message": "Player command failed: Premium required", "reason": "PREMIUM_REQUIRED"}})
        if path == "/me/player":
            self.transfers.append(body["device_ids"])
            self.devices.update(body["device_ids"])
            return httpx.Response(204)
        if path == "/me/player/play":
            device = request.url.params.get("device_id")
            if self.require_transfer and device not in self.devices:
                return httpx.Response(404, json={"error": {"status": 404, "message": "Device not found"}})
            self.played.append({"device_id": device, **body})
            return httpx.Response(204)
        return httpx.Response(404, json={"error": {"status": 404, "message": "not found"}})


def make_client(fake: FakeSpotify, **settings_overrides) -> TestClient:
    settings_overrides.setdefault("session_file", None)
    settings_overrides.setdefault("ollama_model", "off")
    settings_overrides.setdefault("song_labels_file", None)  # never touch the real cache
    settings_overrides.setdefault("study_log_dir", Path(tempfile.mkdtemp(prefix="mood-radio-logs-")))
    settings = Settings(client_id="cid", client_secret="secret", **settings_overrides)
    app = create_app(settings, store=SessionStore(settings.session_file), transport=httpx.MockTransport(fake.handler))
    return TestClient(app, base_url="http://127.0.0.1:8000", follow_redirects=False)


def log_in(client: TestClient, code: str = "good-code") -> httpx.Response:
    start = client.get("/auth/login")
    state = parse_qs(urlparse(start.headers["location"]).query)["state"][0]
    return client.get("/callback", params={"code": code, "state": state})
