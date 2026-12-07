"""The curator (the radio host): picks the next few songs from the listener's controls.

Free and local: a small model running in Ollama does two simple jobs, everything else is code.
1. Labelling (songtags.py): each song gets mood words + genres from fixed lists, once, saved to
   disk. moods.py places the words on the mood grid.
2. Familiar ("known") picks: the station's songs ranked by mood fit, 👍/👎 and variety. No model
   call needed once the station is labelled.
3. New picks: the model suggests real songs (or artists) that fit the mood and the listener's
   taste; Spotify search verifies them, so invented songs are dropped.
4. The discovery step sets the mix of known and new. Gaps are filled from the station, so the
   radio keeps playing even if Ollama isn't running.
"""

import asyncio
from collections import Counter
import json
import logging
import math
import random
import re
import time
from dataclasses import dataclass, field
from typing import Any

from .moods import MOOD_VOCAB, MoodEstimate, estimate_mood, mood_fit, nearest_mood_words, tag_similarity
from .names import clean_title, norm, same_artist, same_song, script_of, song_key
from .ollama import Ollama, OllamaError
from .pool import TrackOut, normalize_track
from .songtags import SongTagger, labels_to_tags
from .spotify import SpotifyAPIError, UserAPI

log = logging.getLogger("mood_radio.curator")

PICKS_PER_REFILL = 4
# Discovery step 0..4 -> share of familiar (known) picks: 100/0, 75/25, 50/50, 25/75, 0/100.
KNOWN_SHARE = (1.0, 0.75, 0.5, 0.25, 0.0)
# While a station is still being labelled, consider at least this many songs.
MIN_CANDIDATES = 24
# Longest we wait for labels before picking (unlabelled songs then count as mood-neutral).
LABEL_WAIT_S = 8.0
# Ask for more than needed: a small model's suggestions are often not on Spotify or already known.
SCOUT_EXTRA = 4
TASTE_EXAMPLES = 6
# Spotify Development Mode rejects search limits above 10.
SEARCH_LIMIT = 5
ARTIST_SEARCH_LIMIT = 10
RECENT_ARTISTS = 5
HOST_STEP = 0.35

# Score weights.
LIKE_BONUS = 0.35
DISLIKE_PENALTY = 0.5
NEW_DIRECTION_PENALTY = 0.35
RECENT_ARTIST_PENALTY = 0.25
NOISE = 0.08

SCOUT_PROMPT = f"""You are the host of a personal radio show. Suggest songs for your listener to discover.
Answer with JSON only: {{"songs": [{{"t": "title", "a": "main artist", "m": "the song's mood word"}}, ...]}}.
- Real, existing songs only, with the usual title and main artist as released. Well-known releases are best.
- Every song must fit the requested mood and match the listener's taste (taste_examples).
- Never suggest a song from not_these, or anything by avoid_artists. Never repeat a song or an artist.
- If new_direction is true, the listener rejected the last songs: pick a clearly different genre or era.
- Keep about the same mix of languages as taste_examples (language_mix says what it is): mostly the
  languages that appear most there, and other languages only as often as they appear there.
- Write titles and artists exactly as released, in their original alphabet (e.g. "Группа крови" by "Кино",
  not a Latin transliteration).
Mood words: {", ".join(MOOD_VOCAB)}."""


def scout_schema(count: int) -> dict[str, Any]:
    return {
        "type": "object",
        "properties": {
            "songs": {
                "type": "array",
                "minItems": count,
                "maxItems": count,
                "items": {
                    "type": "object",
                    "properties": {
                        "t": {"type": "string"},
                        "a": {"type": "string"},
                        "m": {"type": "string", "enum": list(MOOD_VOCAB)},
                    },
                    "required": ["t", "a", "m"],
                },
            }
        },
        "required": ["songs"],
    }


@dataclass
class Profile:
    tags: dict[str, float]
    mood: MoodEstimate | None


@dataclass
class CurateContext:
    discovery: int
    # From /api/steer: [{"label", "valence", "arousal", "intensity"}]; empty = any mood.
    mood: list[dict[str, Any]]
    host_mode: bool
    pool: list[TrackOut]
    recent: list[TrackOut]  # played, oldest first
    exclude: set[str]  # URIs not to pick (recent or already queued)
    liked: list[TrackOut] = field(default_factory=list)
    disliked: list[TrackOut] = field(default_factory=list)
    new_direction: bool = False
    # Songs the listener already knows beyond the station (their library, recent Spotify plays):
    # never offered as "new". Song keys (names.song_key) and URIs.
    familiar_keys: set[str] = field(default_factory=set)
    familiar_uris: set[str] = field(default_factory=set)


def blend_target(mood: list[dict[str, Any]]) -> tuple[float, float] | None:
    """The point to aim for. Two moods blend into the point between them, weighted by intensity
    (how far each point is from the centre), so every song should feel like both."""
    points = [(float(m["valence"]), float(m["arousal"]), max(1, int(m.get("intensity") or 1))) for m in mood[:2]]
    if not points:
        return None
    total = sum(w for _, _, w in points)
    return (sum(v * w for v, _, w in points) / total, sum(a * w for _, a, w in points) / total)


@dataclass
class CurateResult:
    tracks: list[TrackOut]
    known: int = 0
    new: int = 0
    filled: int = 0
    targets: list[tuple[float, float]] = field(default_factory=list)


@dataclass
class Want:
    known: int
    new: int


def want_for(discovery: int, host_mode: bool, total: int = PICKS_PER_REFILL) -> Want:
    if host_mode:
        return Want(known=total, new=0)  # the host stays within the listener's own music
    known = round(total * KNOWN_SHARE[max(0, min(4, discovery))])
    return Want(known=known, new=total - known)


async def search_track(user: UserAPI, title: str, artist: str) -> TrackOut | None:
    """Find a song on Spotify by title and artist; only a close match counts."""
    clean = lambda s: re.sub(r'["\':]', " ", s).strip()  # noqa: E731
    for q in (f"track:{clean(title)} artist:{clean(artist)}", f"{clean(title)} {clean(artist)}"):
        data = await user.get("/search", {"q": q, "type": "track", "limit": SEARCH_LIMIT, "market": "from_token"})
        for raw in (data.get("tracks") or {}).get("items") or []:
            track = normalize_track(raw)
            if track and same_song(title, artist, track):
                return track
    return None


async def search_artist_tracks(user: UserAPI, artist: str) -> list[TrackOut]:
    """Songs by this artist on Spotify (most popular first)."""
    clean = re.sub(r'["\':]', " ", artist).strip()
    data = await user.get("/search", {"q": f"artist:{clean}", "type": "track", "limit": ARTIST_SEARCH_LIMIT, "market": "from_token"})
    tracks = [normalize_track(raw) for raw in (data.get("tracks") or {}).get("items") or []]
    return [t for t in tracks if t and same_artist(artist, t)]


class Curator:
    def __init__(self, llm: Ollama | None, tagger: SongTagger) -> None:
        self.llm = llm
        self.tagger = tagger
        # Labels for songs the model suggested (keyed by URI or "suggested:<song key>").
        self.extra: dict[str, dict[str, float]] = {}

    def profile(self, t: TrackOut) -> Profile:
        tags = self.extra.get(t.uri) or self.tagger.tags(t)
        return Profile(tags=tags, mood=estimate_mood(tags))

    async def curate(self, user: UserAPI, ctx: CurateContext) -> CurateResult:
        started = time.monotonic()
        want = want_for(ctx.discovery, ctx.host_mode)
        total = want.known + want.new
        fresh = [t for t in ctx.pool if t.uri not in ctx.exclude] or list(ctx.pool)

        # Every labelled song is a candidate (ranking them costs nothing). While a station is still
        # being labelled, add some unlabelled ones and label them now if the model is quick enough.
        labelled = [t for t in fresh if self.tagger.has(t)]
        unlabelled = [t for t in fresh if not self.tagger.has(t)]
        extra = random.sample(unlabelled, min(max(0, MIN_CANDIDATES - len(labelled)), len(unlabelled)))
        sample = labelled + extra
        missing = [t for t in [*extra, *ctx.liked, *ctx.disliked, *ctx.recent[-3:]] if not self.tagger.has(t)]
        if missing and self.llm:
            try:
                await asyncio.wait_for(asyncio.shield(self.tagger.label_now(missing)), LABEL_WAIT_S)
            except asyncio.TimeoutError:
                pass  # pick now; those songs count as mood-neutral this time
        self.tagger.label_later(ctx.pool)

        profiles = {t.uri: self.profile(t) for t in [*sample, *ctx.liked, *ctx.disliked, *ctx.recent[-3:]]}
        targets = self._targets(ctx, profiles)
        recent_artists = {norm(t.main_artist) for t in ctx.recent[-RECENT_ARTISTS:]}
        result = CurateResult(tracks=[], targets=targets)

        def affinity(p: Profile, t: TrackOut, other: TrackOut) -> float:
            if norm(t.main_artist) == norm(other.main_artist):
                return 1.0
            o = profiles.get(other.uri)
            return tag_similarity(p.tags, o.tags) if o else 0.0

        def score(t: TrackOut, p: Profile, target: tuple[float, float] | None) -> float:
            s = mood_fit(p.mood, target) if target else 0.5
            if ctx.liked:
                s += LIKE_BONUS * max(affinity(p, t, liked) for liked in ctx.liked)
            if ctx.disliked:
                s -= DISLIKE_PENALTY * max(affinity(p, t, bad) for bad in ctx.disliked)
            if ctx.new_direction and ctx.recent:
                s -= NEW_DIRECTION_PENALTY * max(affinity(p, t, r) for r in ctx.recent[-3:])
            if norm(t.main_artist) in recent_artists:
                s -= RECENT_ARTIST_PENALTY
            return s + random.uniform(0, NOISE)

        used_artists: set[str] = set()
        known_order = self._pick(sample, want.known, targets, score, profiles, used_artists)
        result.known = len(known_order)

        new_tracks: list[TrackOut] = []
        if want.new and self.llm:
            # "All new": if the first round found nothing usable, try once more before giving up.
            for _ in range(2 if want.known == 0 else 1):
                try:
                    new_tracks = await self._scout(user, ctx, want.new, targets, sample, score, profiles, used_artists)
                except OllamaError as e:
                    log.warning("Scouting new songs failed: %s", e)
                if new_tracks:
                    break
            result.new = len(new_tracks)

        mixed = _interleave(known_order, new_tracks)
        # Top up with the listener's own songs only when the setting asks for some, or when there's
        # nothing at all to play. In "All new", fewer (new) songs beat songs from the playlist: the
        # queue refills again soon.
        if len(mixed) < total and (want.known > 0 or not mixed):
            taken = {t.uri for t in mixed}
            rest = [t for t in sample if t.uri not in taken]
            filler = self._pick(rest, total - len(mixed), targets, score, profiles, used_artists, allow_repeat_artist=True)
            result.filled = len(filler)
            mixed.extend(filler)
        result.tracks = mixed

        self.tagger.save()
        log.info(
            "Curator: discovery=%s host=%s targets=%s want=%d/%d -> known=%d new=%d filled=%d in %.1fs%s",
            ctx.discovery, ctx.host_mode, [(round(v, 2), round(a, 2)) for v, a in targets],
            want.known, want.new, result.known, result.new, result.filled, time.monotonic() - started,
            "" if self.llm else " (no model: shuffling)",
        )
        return result

    # --- helpers ---

    def _targets(self, ctx: CurateContext, profiles: dict[str, Profile]) -> list[tuple[float, float]]:
        if not ctx.host_mode:
            target = blend_target(ctx.mood)
            return [target] if target else []
        # Host mode: the host picks its own mood, drifting from what just played.
        moods = [p.mood for t in ctx.recent[-3:] if (p := profiles.get(t.uri)) and p.mood]
        if moods:
            v = sum(m.valence for m in moods) / len(moods)
            a = sum(m.arousal for m in moods) / len(moods)
        else:
            v, a = random.uniform(-0.3, 0.8), random.uniform(-0.6, 0.6)
        angle = random.uniform(0, 2 * math.pi)
        clamp = lambda x: max(-0.9, min(0.9, x))  # noqa: E731
        return [(clamp(v + HOST_STEP * math.cos(angle)), clamp(a + HOST_STEP * math.sin(angle)))]

    @staticmethod
    def _pick(candidates, n, targets, score, profiles, used_artists, allow_repeat_artist=False) -> list[TrackOut]:
        """Best-scoring songs, one per artist, alternating between the mood targets (a blend)."""
        picked: list[TrackOut] = []
        remaining = list(candidates)
        for i in range(n):
            target = targets[i % len(targets)] if targets else None
            ranked = sorted(remaining, key=lambda t: score(t, profiles[t.uri], target), reverse=True)
            for t in ranked:
                artist = norm(t.main_artist)
                if allow_repeat_artist or artist not in used_artists:
                    picked.append(t)
                    used_artists.add(artist)
                    remaining.remove(t)
                    break
        return picked

    @staticmethod
    def _describe_mood(ctx: CurateContext, targets: list[tuple[float, float]]) -> str:
        if not targets:
            return "any mood that suits the listener"
        words = ", ".join(nearest_mood_words(targets[0], 3))
        labels = [str(m.get("label", "")) for m in ctx.mood[:2]] if not ctx.host_mode else []
        if len(labels) == 2 and labels[0] != labels[1]:
            return f"a blend of {labels[0].lower()} and {labels[1].lower()}: every song should feel both at once ({words})"
        if len(labels) == 1 and labels[0]:
            return f"{labels[0].lower()} ({words})"
        return words

    async def _scout(self, user, ctx, n, targets, sample, score, profiles, used_artists) -> list[TrackOut]:
        """Ask the model for songs outside the station, then verify them on Spotify."""
        examples = list(reversed(ctx.liked))[:3]
        examples += [t for t in self._pick(sample, TASTE_EXAMPLES, targets, score, profiles, set()) if t not in examples]
        avoid = [t.main_artist for t in ctx.disliked]
        if ctx.new_direction:
            avoid += [t.main_artist for t in ctx.recent[-3:]]
        request = {
            "mood": self._describe_mood(ctx, targets),
            "count": n + SCOUT_EXTRA,
            "language_mix": _language_mix(examples[:TASTE_EXAMPLES]),
            "taste_examples": [f"{t.title} — {t.artist}" for t in examples[:TASTE_EXAMPLES]],
            "avoid_artists": sorted(set(avoid)),
            "new_direction": ctx.new_direction,
            "not_these": [f"{t.title} — {t.artist}" for t in [*ctx.recent[-10:], *examples]],
        }
        scout_started = time.monotonic()
        answer = await self.llm.chat_json(
            SCOUT_PROMPT,
            json.dumps(request, ensure_ascii=False),
            scout_schema(request["count"]),
            temperature=0.8,
            foreground=True,
        )

        # "New" = not in the station, the library, or the listener's recent Spotify plays.
        known_keys = {song_key(t.title, t.main_artist) for t in ctx.pool} | ctx.familiar_keys
        avoid_norm = {norm(a) for a in avoid} | used_artists
        seen: set[str] = set()
        scored: list[tuple[float, str, str, dict[str, float]]] = []
        for song in answer.get("songs") or []:
            artist = str(song.get("a") or "").strip()
            title = clean_title(str(song.get("t") or ""), artist)
            key = song_key(title, artist)
            if not title or not artist or key in known_keys or key in seen or norm(artist) in avoid_norm:
                continue
            seen.add(key)
            tags = labels_to_tags([str(song.get("m") or "")], None)
            stand_in = TrackOut(id="", uri=f"suggested:{song_key(title, artist)}", title=title, artist=artist,
                                main_artist=artist, album="", image=None, duration_ms=0)
            profiles[stand_in.uri] = Profile(tags=tags, mood=estimate_mood(tags))
            scored.append((score(stand_in, profiles[stand_in.uri], targets[0] if targets else None), title, artist, tags))
        scored.sort(key=lambda s: s[0], reverse=True)

        found: list[TrackOut] = []
        known_uris = {t.uri for t in ctx.pool} | ctx.familiar_uris
        usable = lambda t: (  # noqa: E731
            t.uri not in known_uris
            and song_key(t.title, t.main_artist) not in known_keys  # same song, other release
            and t.uri not in ctx.exclude
            and t not in found
        )
        async def resolve(title: str, artist: str, tags: dict[str, float]) -> tuple[TrackOut | None, dict[str, float]]:
            try:
                track = await search_track(user, title, artist)
                if track is None or not usable(track):
                    # The model may misremember a title but rarely invents an artist: take one of theirs.
                    by_artist = [t for t in await search_artist_tracks(user, artist) if usable(t)]
                    return (random.choice(by_artist[:5]) if by_artist else None), {k: v * 0.7 for k, v in tags.items()}
                return track, tags
            except SpotifyAPIError:
                return None, tags

        # Look the candidates up on Spotify all at once (one after another took several seconds).
        searched_at = time.monotonic()
        candidates = [c for c in scored if norm(c[2]) not in used_artists]
        resolved = await asyncio.gather(*(resolve(title, artist, tags) for _, title, artist, tags in candidates))
        # Keep the alphabets in proportion to the taste examples: a small model told "other languages
        # are fine" can fill a whole batch with them.
        caps = _script_caps(examples[:TASTE_EXAMPLES], n)
        taken: Counter[str] = Counter()
        for (_, _, artist, _), (track, tags) in zip(candidates, resolved):  # best-scoring first
            if len(found) >= n:
                break
            if track and usable(track) and norm(artist) not in used_artists:
                script = script_of(f"{track.title} {track.artist}")
                if script in caps and taken[script] >= caps[script]:
                    continue
                taken[script] += 1
                self.extra[track.uri] = tags
                found.append(track)
                used_artists.add(norm(artist))
        self.tagger.label_later(found)  # proper (double-checked) labels for the new songs, in the background
        log.info("Scout: model %.1fs, Spotify search %.1fs, %d of %d suggestions usable",
                 searched_at - scout_started, time.monotonic() - searched_at, len(found), len(candidates))
        return found


def _scripts(tracks: list[TrackOut]) -> Counter[str]:
    return Counter(s for t in tracks if (s := script_of(f"{t.title} {t.artist}")))


def _language_mix(examples: list[TrackOut]) -> str:
    """For the model: "5 of 6 taste examples are in Latin script, 1 in Cyrillic script"."""
    counts = _scripts(examples)
    if not counts:
        return "unknown"
    parts = [f"{c} in {s.title()} script" for s, c in counts.most_common()]
    return f"{sum(counts.values())} taste examples: " + ", ".join(parts)


def _script_caps(examples: list[TrackOut], n: int) -> dict[str, int]:
    """Most new songs allowed per alphabet, in proportion to the examples (rounded up).
    Alphabets not among the examples get no cap (rare, and the model was told to avoid them)."""
    counts = _scripts(examples)
    total = sum(counts.values())
    return {s: math.ceil(n * c / total) for s, c in counts.items()} if total else {}


def _interleave(known: list[TrackOut], new: list[TrackOut]) -> list[TrackOut]:
    out: list[TrackOut] = []
    a, b = list(known), list(new)
    while a or b:
        if b and (not a or len(b) >= len(a)):
            out.append(b.pop(0))
        if a:
            out.append(a.pop(0))
    return out
