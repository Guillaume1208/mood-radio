"""Phase 5: study logging (/api/log) and the baseline's Surprise me."""

import json

from fakes import LIBRARY, FakeSpotify, log_in
from fastapi.testclient import TestClient

BATCH = {
    "participant": "P07",
    "session": "20261201-153012-ab12",
    "condition": "full",
    "events": [
        {"t": 1764603012345, "elapsed_ms": 0, "type": "session_start", "data": {"skin": "radio"}},
        {"t": 1764603015000, "elapsed_ms": 2655, "type": "station_change", "data": {"from": "library", "to": "A", "via": "knob"}},
    ],
}


def log_file(client: TestClient):
    return client.app.state.settings.study_log_dir / "P07_20261201-153012-ab12.jsonl"


def test_events_are_appended_as_json_lines(client: TestClient) -> None:
    assert client.post("/api/log", json=BATCH).status_code == 204
    more = {**BATCH, "events": [{"t": 1764603020000, "elapsed_ms": 7655, "type": "skip", "data": {"uri": "spotify:track:L01"}}]}
    assert client.post("/api/log", json=more).status_code == 204
    lines = [json.loads(line) for line in log_file(client).read_text(encoding="utf-8").splitlines()]
    assert [e["type"] for e in lines] == ["session_start", "station_change", "skip"]
    first = lines[0]
    assert first["participant"] == "P07" and first["condition"] == "full" and first["session"] == BATCH["session"]
    assert first["iso"] == "2025-12-01T15:30:12.345+00:00"
    assert lines[1]["data"] == {"from": "library", "to": "A", "via": "knob"}
    assert all("received" in e for e in lines)


def test_log_needs_no_spotify_login(client: TestClient) -> None:
    # Logging must work even if the Spotify session expires mid-study.
    assert client.post("/api/log", json=BATCH).status_code == 204


def test_ids_cannot_escape_the_log_folder(client: TestClient) -> None:
    for bad in ("../evil", "P 07", "a/b", "", "x" * 41):
        assert client.post("/api/log", json={**BATCH, "participant": bad}).status_code == 422
    assert client.post("/api/log", json={**BATCH, "session": r"..\x"}).status_code == 422
    assert client.post("/api/log", json={**BATCH, "condition": "other"}).status_code == 422
    bad_type = {**BATCH, "events": [{"t": 1, "type": "Drop Table", "data": {}}]}
    assert client.post("/api/log", json=bad_type).status_code == 422
    assert list(client.app.state.settings.study_log_dir.iterdir()) == []


def test_next_says_where_a_song_came_from(client: TestClient) -> None:
    log_in(client)
    track = client.get("/api/next").json()
    assert track["source"] == "station" and track["uri"] in {t["uri"] for t in LIBRARY}


def test_baseline_surprise_switches_direction_right_away(client: TestClient, fake: FakeSpotify) -> None:
    log_in(client)
    client.post("/api/steer", json={"station": "library", "driver": "host"})
    client.get("/api/next")
    from app.auth import SESSION_COOKIE

    radio = client.app.state.radio[client.cookies[SESSION_COOKIE]]
    assert client.post("/api/feedback", json={"type": "surprise", "uri": None}).status_code == 204
    assert radio.new_direction is True or radio.queue  # a fresh refill was started with a new direction
    assert client.get("/api/next").status_code == 200
    assert radio.new_direction is False  # used by that refill
