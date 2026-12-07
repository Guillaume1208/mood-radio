"""Phase 4: the curator (local model labels + scouting, via a fake Ollama) and the radio's steering."""

import math
import time

import pytest
from fakes import LIBRARY, MODEL, NEW_SONGS, PLAYLIST_E, FakeSpotify, log_in, make_client, uris_with_mood
from fastapi.testclient import TestClient

from app import radio as radio_module
from app.auth import SESSION_COOKIE
from app.curator import SCOUT_EXTRA, _interleave, _script_caps, blend_target, want_for
from app.moods import GENRE_VOCAB, MOOD_VOCAB, TAG_MOODS, estimate_mood, mood_fit, nearest_mood_words, normalize_tag
from app.names import norm, same_song, script_of, song_key
from app.songtags import labels_to_tags
from app.pool import TrackOut

# Points on the mood grid, as the front end sends them.
SAD = {"label": "Sad", "valence": -0.65, "arousal": -0.55, "intensity": 4}
HAPPY = {"label": "Happy", "valence": 0.7, "arousal": 0.25, "intensity": 4}
CALM = {"label": "Calm", "valence": 0.1, "arousal": -0.75, "intensity": 4}
ALL_LIBRARY = {t["uri"] for t in LIBRARY}
ALL_NEW = {t["uri"] for t in NEW_SONGS}


@pytest.fixture
def model_client(fake: FakeSpotify):
    with make_client(fake, ollama_model=MODEL) as c:
        log_in(c)
        yield c


def nexts(client: TestClient, n: int) -> list[str]:
    out = []
    for _ in range(n):
        r = client.get("/api/next")
        assert r.status_code == 200, r.text
        out.append(r.json()["uri"])
    return out


def wait_for_labelling(client: TestClient, timeout: float = 10.0) -> None:
    """Background labelling runs between requests; wait until it's done."""
    deadline = time.monotonic() + timeout
    tagger = client.app.state.tagger
    while (tagger.worker and not tagger.worker.done()) and time.monotonic() < deadline:
        time.sleep(0.05)


def steer(client: TestClient, **body) -> None:
    assert client.post("/api/steer", json={"station": "library", "driver": "user", **body}).status_code == 204


def radio_of(client: TestClient):
    return client.app.state.radio[client.cookies[SESSION_COOKIE]]


# --- Mood: the station's songs ranked by the model's labels ---


@pytest.mark.parametrize("mood, expected", [(SAD, "sad"), (HAPPY, "happy"), (CALM, "calm")])
def test_mood_picks_matching_songs_from_the_station(model_client: TestClient, mood: dict, expected: str) -> None:
    steer(model_client, discovery=0, mood=[mood])
    assert set(nexts(model_client, 4)) == uris_with_mood(expected, LIBRARY)


def test_two_moods_blend_into_songs_that_feel_both(model_client: TestClient) -> None:
    # Sad + energetic: the songs labelled sad AND energetic come first, not a mix of pure ones.
    energetic = {"label": "Energetic", "valence": 0.0, "arousal": 0.85, "intensity": 4}
    model_client.post("/api/steer", json={"station": "E", "discovery": 0, "mood": [SAD, energetic], "driver": "user"})
    first_two = nexts(model_client, 2)
    assert set(first_two) == uris_with_mood("sad+energetic", PLAYLIST_E)


def test_blend_target_is_weighted_by_intensity() -> None:
    sad = {"valence": -0.6, "arousal": -0.6, "intensity": 4}
    energetic = {"valence": 0.0, "arousal": 0.8, "intensity": 4}
    assert blend_target([sad, energetic]) == pytest.approx((-0.3, 0.1))
    faint_energetic = {**energetic, "intensity": 1}
    v, a = blend_target([sad, faint_energetic])
    assert v == pytest.approx(-0.48) and a == pytest.approx(-0.32)  # a strong mood pulls harder
    assert blend_target([sad]) == (-0.6, -0.6) and blend_target([]) is None


# --- Discovery: the known/new mix ---


def test_all_new_finds_real_new_songs_that_fit_the_mood(model_client: TestClient, fake: FakeSpotify) -> None:
    steer(model_client, discovery=4, mood=[HAPPY])
    played = nexts(model_client, 4)
    assert set(played) <= ALL_NEW  # none from the station; the invented "Ghost Song" was dropped
    assert uris_with_mood("happy", NEW_SONGS) <= set(played)  # the best mood matches are in
    searches = [r for r in fake.requests if r.url.path == "/v1/search"]
    assert searches and all(int(r.url.params["limit"]) <= 10 for r in searches)


def test_new_means_not_in_station_library_or_recent_plays(model_client: TestClient, fake: FakeSpotify) -> None:
    # On playlist A, the scout also suggests "Library Song 5" (a liked song) and the listener
    # just heard New Song 3 on Spotify: neither may be played as "new".
    fake.recently_played = [NEW_SONGS[2]]
    model_client.post("/api/steer", json={"station": "A", "discovery": 4, "mood": [HAPPY], "driver": "user"})
    played = set(nexts(model_client, 4))
    assert not played & ALL_LIBRARY
    assert NEW_SONGS[2]["uri"] not in played
    assert played <= ALL_NEW


@pytest.mark.parametrize("step, known", [(0, 4), (1, 3), (2, 2), (3, 1), (4, 0)])
def test_discovery_step_sets_the_mix(model_client: TestClient, step: int, known: int) -> None:
    steer(model_client, discovery=step, mood=[HAPPY])
    played = set(nexts(model_client, 4))
    assert len(played & ALL_LIBRARY) == known
    assert len(played & ALL_NEW) == 4 - known


# --- 👍 / 👎 ---


def test_like_steers_toward_similar_songs(model_client: TestClient) -> None:
    steer(model_client, discovery=0)  # any mood
    calm = uris_with_mood("calm", LIBRARY)
    for _ in range(12):  # play until a calm song comes up, then like it
        uri = nexts(model_client, 1)[0]
        if uri in calm:
            break
    assert model_client.post("/api/feedback", json={"type": "like", "uri": uri}).status_code == 204
    radio = radio_of(model_client)
    assert [t.uri for t in radio.liked] == [uri]
    played = set(nexts(model_client, 3))
    assert played <= calm - {uri}  # the other calm songs, by tag similarity


def test_dislike_skips_away_and_changes_direction(model_client: TestClient) -> None:
    steer(model_client, discovery=0)
    first = nexts(model_client, 1)[0]
    model_client.post("/api/feedback", json={"type": "dislike", "uri": first})
    radio = radio_of(model_client)
    assert [t.uri for t in radio.disliked] == [first]
    mood_of_first = next(m for m in ("sad", "happy", "calm") if first in uris_with_mood(m, LIBRARY))
    played = nexts(model_client, 3)
    assert not set(played) & uris_with_mood(mood_of_first, LIBRARY)  # away from that feel
    assert radio.new_direction is False  # used by the refill


def test_unlike_and_skip_carry_no_signal(model_client: TestClient) -> None:
    steer(model_client, discovery=0)
    uri = nexts(model_client, 1)[0]
    model_client.post("/api/feedback", json={"type": "like", "uri": uri})
    model_client.post("/api/feedback", json={"type": "unlike", "uri": uri})
    model_client.post("/api/feedback", json={"type": "skip", "uri": uri})
    radio = radio_of(model_client)
    assert radio.liked == [] and radio.disliked == [] and radio.new_direction is False
    # Feedback about a song we never played is ignored.
    assert model_client.post("/api/feedback", json={"type": "like", "uri": "spotify:track:nope"}).status_code == 204


# --- Host mode, robustness ---


def test_surprise_me_stays_in_the_station(model_client: TestClient) -> None:
    model_client.post("/api/steer", json={"station": "library", "discovery": 4, "mood": [SAD], "driver": "host"})
    assert set(nexts(model_client, 4)) <= ALL_LIBRARY  # host mode ignores "all new"


def test_without_a_model_the_radio_still_plays(client: TestClient) -> None:
    log_in(client)  # this client has OLLAMA_MODEL=off
    steer(client, discovery=4, mood=[HAPPY])
    assert set(nexts(client, 4)) <= ALL_LIBRARY  # no labels or discoveries: station songs


def test_ollama_not_running_is_survivable(fake: FakeSpotify) -> None:
    fake.ollama.running = False
    with make_client(fake, ollama_model=MODEL) as c:
        log_in(c)
        steer(c, discovery=2, mood=[SAD])
        assert set(nexts(c, 4)) <= ALL_LIBRARY
        assert c.get("/api/health").json()["ollama_running"] is False


def test_model_not_installed_is_survivable(fake: FakeSpotify) -> None:
    with make_client(fake, ollama_model="not-pulled:7b") as c:
        log_in(c)
        steer(c, discovery=2, mood=[SAD])
        assert len(nexts(c, 4)) == 4
        health = c.get("/api/health").json()
        assert health["ollama_running"] is True and health["model_installed"] is False


def test_next_does_not_wait_forever_for_a_slow_curator(model_client: TestClient, monkeypatch) -> None:
    async def slow(*args, **kwargs):
        import asyncio

        await asyncio.sleep(30)

    monkeypatch.setattr(model_client.app.state.curator, "curate", slow)
    monkeypatch.setattr(radio_module, "NEXT_WAIT_S", 0.3)
    steer(model_client, discovery=0, mood=[SAD])
    started = time.monotonic()
    assert nexts(model_client, 1)[0] in ALL_LIBRARY
    assert time.monotonic() - started < 3


def test_each_song_is_labelled_once(model_client: TestClient, fake: FakeSpotify) -> None:
    steer(model_client, discovery=0, mood=[SAD])
    nexts(model_client, 2)
    wait_for_labelling(model_client)
    labelling = lambda: [c for c in fake.ollama.calls if "t" not in c["format"]["properties"]["songs"]["items"]["properties"]]  # noqa: E731
    before = len(labelling())
    assert before >= 1
    steer(model_client, discovery=0, mood=[HAPPY])
    nexts(model_client, 2)
    wait_for_labelling(model_client)
    assert len(labelling()) == before  # the whole library was already labelled (twice)
    health = model_client.get("/api/health").json()
    assert health["songs_labelled"] == health["songs_double_checked"] == len(LIBRARY)


def test_scout_is_told_the_mood_and_taste(model_client: TestClient, fake: FakeSpotify) -> None:
    steer(model_client, discovery=4, mood=[SAD])
    nexts(model_client, 1)
    scout = [c for c in fake.ollama.calls if "t" in c["format"]["properties"]["songs"]["items"]["properties"]][-1]
    request = __import__("json").loads(scout["messages"][1]["content"])
    assert "sad" in request["mood"] or "melancholy" in request["mood"]
    assert request["taste_examples"] and request["count"] == 4 + SCOUT_EXTRA


# --- Pure helpers ---


def test_want_for() -> None:
    assert [(want_for(s, False).known, want_for(s, False).new) for s in range(5)] == [(4, 0), (3, 1), (2, 2), (1, 3), (0, 4)]
    assert (want_for(4, True).known, want_for(4, True).new) == (4, 0)


def test_song_matching_is_strict_about_numbers_and_loose_about_decorations() -> None:
    t = TrackOut(id="x", uri="spotify:track:x", title="Don't Stop Me Now - Remastered 2011", artist="Queen",
                 main_artist="Queen", album="", image=None, duration_ms=1)
    assert same_song("Dont Stop Me Now", "Queen", t)
    assert same_song("Don't Stop Me Now (Live)", "The Queen", t)
    t12 = t.model_copy(update={"title": "Song 12", "artist": "Band", "main_artist": "Band"})
    assert not same_song("Song 1", "Band", t12)
    assert not same_song("Song 2", "Band", t12.model_copy(update={"title": "Song 3"}))
    assert norm("Café del Mar (feat. X)") == "cafe del mar"


def test_mood_estimate_and_fit() -> None:
    sad = estimate_mood({"sad": 100, "melancholy": 80, "seen live": 50})
    assert sad is not None and sad.valence < -0.5 and sad.arousal < 0 and sad.confidence == 1.0
    assert estimate_mood({"seen live": 100, "british": 50}) is None
    assert mood_fit(sad, (-0.65, -0.55)) > 0.8 > mood_fit(sad, (0.7, 0.25))
    assert mood_fit(None, (0, 0)) == 0.25
    assert nearest_mood_words((0.7, 0.25), 1)[0] in ("happy", "feel good", "uplifting")


def test_interleave_spreads_discoveries() -> None:
    assert _interleave(["k0", "k1", "k2"], ["n0"]) == ["k0", "k1", "n0", "k2"]
    assert _interleave(["k0"], ["n0", "n1", "n2"]) == ["n0", "k0", "n1", "n2"]
    assert _interleave(["k0", "k1"], ["n0", "n1"]) == ["n0", "k0", "n1", "k1"]


def test_label_vocabulary_is_all_on_the_grid() -> None:
    assert all(normalize_tag(w) in TAG_MOODS for w in (*MOOD_VOCAB, *GENRE_VOCAB))


def test_labels_to_tags_weights() -> None:
    assert labels_to_tags(["sad", "melancholy"], "folk") == {"sad": 100.0, "melancholy": 60.0, "folk": 50.0}
    assert labels_to_tags(["sad", "not-a-word"], "not-a-genre", known=False) == {"sad": 50.0}


def test_clean_title_drops_an_appended_artist() -> None:
    from app.names import clean_title, song_key

    assert clean_title("Mad World — Gary Jules", "Gary Jules") == "Mad World"
    assert clean_title("Mad World - Gary Jules", "Gary Jules") == "Mad World"
    assert clean_title("Bohemian Rhapsody - Remastered 2011", "Queen") == "Bohemian Rhapsody - Remastered 2011"
    assert song_key("Mad World — Gary Jules", "Gary Jules") == song_key("Mad World", "Gary Jules")


def test_every_labelled_song_is_a_candidate(model_client: TestClient) -> None:
    # Label the whole library first, then ask for sad songs: all four sad songs must come up,
    # not just those that happened to be in a random sample.
    steer(model_client, discovery=0)
    first = nexts(model_client, 1)[0]
    model_client.post("/api/steer", json={"station": "library", "discovery": 0, "mood": [SAD], "driver": "user"})
    unplayed_sad = uris_with_mood("sad", LIBRARY) - {first}  # a song just played isn't repeated
    assert unplayed_sad <= set(nexts(model_client, 4))


def test_double_labelling_trusts_agreement() -> None:
    from app.songtags import MIN_TRUST, SINGLE_RUN_FACTOR, merge_runs

    sad = labels_to_tags(["sad", "melancholy"], "folk")
    also_sad = labels_to_tags(["melancholy", "lonely"], "folk")
    euphoric = labels_to_tags(["euphoric", "party"], "edm")
    assert merge_runs([sad]) == {k: v * SINGLE_RUN_FACTOR for k, v in sad.items()}
    agree = estimate_mood(merge_runs([sad, also_sad]))
    disagree = estimate_mood(merge_runs([sad, euphoric]))
    assert agree.confidence == 1.0 and agree.valence < -0.4  # consistent: fully trusted, clearly sad
    assert disagree.confidence < 0.6  # inconsistent: the curator trusts it much less
    assert merge_runs([sad, {}]) == merge_runs([sad])  # an empty answer doesn't count as a run
    assert merge_runs([{}, {}]) == {}
    assert MIN_TRUST > 0


def test_grid_words_sit_on_the_grid() -> None:
    for name, angle in (("happy", 0), ("energetic", 90), ("angry", 135), ("tense", 180), ("sad", 225), ("calm", 270)):
        assert nearest_mood_words((0.8 * math.cos(math.radians(angle)), 0.8 * math.sin(math.radians(angle))), 1) == [name]


def test_names_in_other_alphabets_are_kept() -> None:
    # Non-Latin names used to come out empty, so every Cyrillic song looked like the same song.
    assert norm("Группа крови (Remastered 2019)") == "группа крови"
    assert norm("Кино") == "кино"
    assert song_key("Группа крови", "Кино") != song_key("Звезда по имени Солнце", "Кино")
    assert song_key("Кукушка", "Кино") != song_key("Кукушка", "Полина Гагарина")
    assert norm("夜に駆ける") == "夜に駆ける"
    assert norm("Don't Stop Me Now") == "don t stop me now"


def test_script_of_finds_the_alphabet():
    assert script_of("Группа крови Кино") == "CYRILLIC"
    assert script_of("Bohemian Rhapsody Queen") == "LATIN"
    assert script_of("123 !!") == ""


def test_new_songs_keep_the_language_mix_of_the_taste_examples():
    def t(title, artist):
        return TrackOut(id=title, uri=f"spotify:track:{title}", title=title, artist=artist, main_artist=artist,
                        album="", image=None, duration_ms=1000)

    examples = [t(f"Song {i}", f"Band {i}") for i in range(5)] + [t("Кукушка", "Кино")]
    caps = _script_caps(examples, 4)
    assert caps["CYRILLIC"] == 1  # 1 of 6 examples -> at most 1 of 4 new songs
    assert caps["LATIN"] == 4
