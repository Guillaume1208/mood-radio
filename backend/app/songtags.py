"""Song labels from the local model: 1-2 mood words and a genre per song, picked from fixed
lists (moods.MOOD_VOCAB / GENRE_VOCAB). Choosing from a list is something small models do
reliably; moods.py then turns the words into a point on the mood grid.

Each song is labelled twice, with two differently worded prompts (self-consistency): a small
model labels songs it really knows the same way both times, and guesses differently for songs it
doesn't. The two runs are averaged, and the more they disagree, the less the curator trusts that
song's mood. Labels are saved to disk; stations are labelled in the background (first run soon,
second run after), so picking familiar songs needs no model call.
"""

import asyncio
import json
import logging
import math
import os
from collections import deque
from pathlib import Path
from typing import Any

from .moods import GENRE_VOCAB, MOOD_VOCAB, estimate_mood
from .names import song_key
from .ollama import Ollama, OllamaError
from .pool import TrackOut

log = logging.getLogger("mood_radio.tags")

BATCH = 12  # songs per request when someone is waiting
# Background batches are smaller so a pick someone is waiting for never queues behind a long one.
BACKGROUND_BATCH = 6
SAVE_EVERY = 4  # batches
RUNS = 2
# Label weights: the first mood word counts most; a genre says less about mood than mood words.
MOOD_WEIGHTS = (100.0, 60.0)
GENRE_WEIGHT = 50.0
UNKNOWN_SONG_FACTOR = 0.5
# Trust in a song's mood: one run only (not double-checked yet), and how fast trust drops
# with disagreement (distance between the two runs' points on the grid).
SINGLE_RUN_FACTOR = 0.8
DISAGREE_AT = 1.0
MIN_TRUST = 0.25

_LISTS = f"""Mood words: {", ".join(MOOD_VOCAB)}.
Genres: {", ".join(GENRE_VOCAB)}."""
_FORMAT = """Answer with JSON only: {"songs": [one entry per song, in the order given]}.
Each entry is {"m": [1 or 2 mood words, strongest first], "g": "one genre"}."""

# Answers are kept short (short keys, at most 2 mood words): a laptop model writes ~15-40 tokens/s.
PROMPTS = (
    f"""You label songs for a radio station by how they sound and feel.
{_FORMAT}
- m describes the feeling of the song itself. Never combine opposites like happy and sad.
- If you don't know a song, judge from the artist's usual style.
{_LISTS}""",
    f"""You are a music critic describing how songs sound, for a mood radio.
Each song is given as: title — artist (album, year).
{_FORMAT}
- m: how the music feels when you listen to it (sound, tempo, energy), not what the title words mean.
- If you don't know a song, judge from the artist's usual sound.
{_LISTS}""",
)
SYSTEM_PROMPT = PROMPTS[0]


def _line(i: int, t: TrackOut, run: int) -> str:
    if run == 0:
        return f"{i}. {t.title} — {t.artist}"
    return f"{i}. {t.title} — {t.artist} ({t.album}, {t.year or '?'})"


def label_schema(count: int) -> dict[str, Any]:
    """Exactly one answer per song, words only from the lists (Ollama enforces this)."""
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
                        "m": {"type": "array", "items": {"type": "string", "enum": list(MOOD_VOCAB)}, "minItems": 1, "maxItems": 2},
                        "g": {"type": "string", "enum": list(GENRE_VOCAB)},
                    },
                    "required": ["m", "g"],
                },
            }
        },
        "required": ["songs"],
    }


def labels_to_tags(moods: list[str], genre: str | None, known: bool = True) -> dict[str, float]:
    factor = 1.0 if known else UNKNOWN_SONG_FACTOR
    tags: dict[str, float] = {}
    for word, weight in zip([m for m in moods if m in MOOD_VOCAB], MOOD_WEIGHTS):
        tags[word] = tags.get(word, 0.0) + weight * factor
    if genre in GENRE_VOCAB:
        tags[genre] = tags.get(genre, 0.0) + GENRE_WEIGHT * factor
    return tags


def merge_runs(runs: list[dict[str, float]]) -> dict[str, float]:
    """Average the runs; scale by trust (agreement between them)."""
    usable = [r for r in runs if r]
    if not usable:
        return {}
    merged: dict[str, float] = {}
    for run in usable:
        for word, weight in run.items():
            merged[word] = merged.get(word, 0.0) + weight / len(usable)
    if len(usable) == 1:
        trust = SINGLE_RUN_FACTOR
    else:
        moods = [estimate_mood(r) for r in usable]
        if any(m is None for m in moods):
            trust = MIN_TRUST
        else:
            gap = max(math.hypot(a.valence - b.valence, a.arousal - b.arousal) for a in moods for b in moods)
            trust = max(MIN_TRUST, 1.0 - gap / DISAGREE_AT)
    return {word: weight * trust for word, weight in merged.items()}


class SongTagger:
    def __init__(self, llm: Ollama | None, cache_file: Path | None = None) -> None:
        self.llm = llm
        self.cache_file = cache_file
        # song_key -> one label set per run ({} = no usable answer that time)
        self.runs: dict[str, list[dict[str, float]]] = {}
        # song_key -> merged labels (what the curator uses)
        self.labels: dict[str, dict[str, float]] = {}
        self.queue: deque[TrackOut] = deque()
        self.queued: set[str] = set()
        self.in_progress: set[str] = set()  # being labelled right now (don't ask twice)
        self.worker: asyncio.Task | None = None
        self.batches_since_save = 0
        if cache_file and cache_file.exists():
            try:
                saved = json.loads(cache_file.read_text(encoding="utf-8"))
            except ValueError:
                saved = {}
            if saved.get("version") == 2:
                self.runs = saved.get("runs") or {}
            else:  # older file: one run per song, the second will be added in the background
                self.runs = {key: [tags] for key, tags in saved.items() if isinstance(tags, dict)}
            self.labels = {key: merge_runs(runs) for key, runs in self.runs.items()}

    def key(self, t: TrackOut) -> str:
        return song_key(t.title, t.main_artist)

    def has(self, t: TrackOut) -> bool:
        return self.key(t) in self.labels

    def next_run(self, t: TrackOut) -> int:
        return len(self.runs.get(self.key(t), []))

    def double_checked(self) -> int:
        return sum(1 for runs in self.runs.values() if len(runs) >= RUNS)

    def tags(self, t: TrackOut) -> dict[str, float]:
        return self.labels.get(self.key(t), {})

    def remember(self, t: TrackOut, tags: dict[str, float]) -> None:
        """Labels from elsewhere (e.g. the scout's own words for a song it suggested)."""
        key = self.key(t)
        self.runs.setdefault(key, []).append(tags)
        self.labels[key] = merge_runs(self.runs[key])

    async def label_now(self, tracks: list[TrackOut]) -> None:
        """First labels for these songs now (someone is waiting for a pick)."""
        todo = [t for t in tracks if not self.has(t) and self.key(t) not in self.in_progress]
        for i in range(0, len(todo), BATCH):
            await self._label(todo[i : i + BATCH], run=0, foreground=True)
        self.save()

    def label_later(self, tracks: list[TrackOut]) -> None:
        """Label (and double-check) these songs in the background (newest request first)."""
        for t in reversed(tracks):
            k = self.key(t)
            if self.next_run(t) < RUNS and k not in self.queued:
                self.queue.appendleft(t)
                self.queued.add(k)
        if self.llm and self.queue and (self.worker is None or self.worker.done()):
            self.worker = asyncio.create_task(self._work())

    async def _work(self) -> None:
        while True:
            pending = [t for t in self.queue if self.next_run(t) < RUNS and self.key(t) not in self.in_progress]
            if not pending:
                break
            # First runs before second runs: every song gets a label soon, double-checks follow.
            run = min(self.next_run(t) for t in pending)
            batch = [t for t in pending if self.next_run(t) == run][:BACKGROUND_BATCH]
            ok = await self._label(batch, run=run, foreground=False)
            if not ok:
                return  # Ollama is down: stop; the next refill queues the songs again
            self.batches_since_save += 1
            if self.batches_since_save >= SAVE_EVERY:
                self.save()
        self.queue = deque(t for t in self.queue if self.next_run(t) < RUNS)
        self.queued = {self.key(t) for t in self.queue}
        self.save()

    async def _label(self, batch: list[TrackOut], *, run: int, foreground: bool) -> bool:
        if not self.llm or not batch:
            return False
        keys = {self.key(t) for t in batch}
        self.in_progress |= keys
        lines = "\n".join(_line(i, t, run) for i, t in enumerate(batch, start=1))
        try:
            answer = await self.llm.chat_json(
                PROMPTS[run], lines, label_schema(len(batch)), temperature=0.2, foreground=foreground
            )
        except OllamaError as e:
            log.warning("Labelling failed: %s", e)
            return False
        finally:
            self.in_progress -= keys
        answers = [s for s in answer.get("songs") or [] if isinstance(s, dict)]
        for i, t in enumerate(batch):
            # Answers come back in the order the songs were given; {} = nothing usable this time.
            song = answers[i] if i < len(answers) else {}
            tags = labels_to_tags(song.get("m") or [], song.get("g"))
            key = self.key(t)
            runs = self.runs.setdefault(key, [])
            if len(runs) == run:  # don't add a run twice if another call got there first
                runs.append(tags)
                self.labels[key] = merge_runs(runs)
        return True

    def save(self) -> None:
        self.batches_since_save = 0
        if not self.cache_file:
            return
        self.cache_file.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.cache_file.with_suffix(".tmp")
        tmp.write_text(json.dumps({"version": 2, "runs": self.runs}), encoding="utf-8")
        os.replace(tmp, self.cache_file)
