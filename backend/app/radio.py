"""The radio: what the listener tuned to (/api/steer), 👍/👎 (/api/feedback), what plays
next (/api/next), and starting a track on the browser's player (/api/play).

We can't clear Spotify's own queue, so we keep our own here and start one track at a
time on the Web Playback SDK device. The curator refills the queue in the background:
- when fewer than REFILL_BELOW songs are left,
- right away when a control changes or after 👎 (the old queue is dropped),
- after 👍 (the old queue keeps playing until the new picks are ready).
A generation counter makes sure a refill started before a change is thrown away.
"""

import asyncio
import logging
import random
import time
from collections import deque
from dataclasses import dataclass, field
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field

from .auth import current_user
from .curator import CurateContext, Curator, blend_target
from .moods import mood_fit
from .names import song_key
from .pool import LIBRARY_ID, TrackOut, load_pool, normalize_track
from .spotify import SpotifyAPIError, UserAPI

log = logging.getLogger("mood_radio.radio")
router = APIRouter()

POOL_TTL_S = 10 * 60
# How long the "songs you already know" set (library + recent Spotify plays) is reused.
FAMILIAR_TTL_S = 10 * 60
REFILL_BELOW = 2
# How long "next song" waits for the curator before playing a station song instead.
FALLBACK_TOP = 5  # a slow curator's stand-in song: random among the 5 best mood fits
# How long the next song waits for the curator. None = as long as it takes: after a Request the
# listener hears the host, then a song that follows it, never a stand-in. (Each model call has its
# own time limit, so the curator always finishes.)
NEXT_WAIT_S: float | None = None
RECENT_MAX = 30
STEER_MEMORY = 5
SERVED_MAX = 300


class MoodIn(BaseModel):
    label: str
    valence: float = Field(ge=-1, le=1)
    arousal: float = Field(ge=-1, le=1)
    intensity: int = Field(ge=0, le=5)


class SteerIn(BaseModel):
    station: str = LIBRARY_ID
    discovery: int = Field(default=2, ge=0, le=4)
    mood: list[MoodIn] = Field(default_factory=list, max_length=2)
    driver: Literal["host", "user"] = "host"


class FeedbackIn(BaseModel):
    # surprise: the baseline's "switch it up" (new direction right away, no song needed)
    type: Literal["like", "unlike", "dislike", "skip", "back", "surprise"]
    uri: str | None = None


class NextOut(TrackOut):
    """A track plus what the study log needs: where it came from and its mood point."""

    source: Literal["station", "new"]
    valence: float | None = None
    arousal: float | None = None


class PlayIn(BaseModel):
    device_id: str = Field(min_length=1)
    uri: str = Field(pattern=r"^spotify:track:[A-Za-z0-9]+$")
    position_ms: int = Field(default=0, ge=0)


@dataclass
class RadioSession:
    steer: SteerIn = field(default_factory=SteerIn)
    queue: deque[TrackOut] = field(default_factory=deque)
    recent: deque[TrackOut] = field(default_factory=lambda: deque(maxlen=RECENT_MAX))
    # Songs we handed out, so feedback (which only sends a URI) can find title and artist.
    served: dict[str, TrackOut] = field(default_factory=dict)
    liked: list[TrackOut] = field(default_factory=list)
    disliked: list[TrackOut] = field(default_factory=list)
    new_direction: bool = False
    pools: dict[str, tuple[float, list[TrackOut]]] = field(default_factory=dict)
    # Station loads in progress, shared so quick knob turns don't load a playlist twice.
    pool_loads: dict[str, asyncio.Task] = field(default_factory=dict)
    # (loaded at, song keys, URIs) of songs the listener already knows: library + recent Spotify plays.
    familiar: tuple[float, set[str], set[str]] | None = None
    generation: int = 0
    refill_task: asyncio.Task | None = None


def _radio(request: Request, user: UserAPI) -> RadioSession:
    return request.app.state.radio.setdefault(user.sid, RadioSession())


def _curator(request: Request) -> Curator:
    return request.app.state.curator


async def _pool(radio: RadioSession, user: UserAPI, station: str) -> list[TrackOut]:
    cached = radio.pools.get(station)
    if cached and time.time() - cached[0] < POOL_TTL_S:
        return cached[1]
    task = radio.pool_loads.get(station)
    if task is None or task.done():
        task = asyncio.create_task(load_pool(user, station))
        radio.pool_loads[station] = task
    # shield: cancelling a stale refill must not cancel a load another refill needs.
    tracks = await asyncio.shield(task)
    radio.pools[station] = (time.time(), tracks)
    radio.pool_loads.pop(station, None)
    return tracks


async def _familiar(radio: RadioSession, user: UserAPI) -> tuple[set[str], set[str]]:
    """Songs never to offer as "new": the listener's liked songs and their recent Spotify plays."""
    if radio.familiar and time.time() - radio.familiar[0] < FAMILIAR_TTL_S:
        return radio.familiar[1], radio.familiar[2]
    known = list(await _pool(radio, user, LIBRARY_ID))
    try:
        data = await user.get("/me/player/recently-played", {"limit": 50})
        known += [t for item in data.get("items") or [] if (t := normalize_track((item or {}).get("track")))]
    except SpotifyAPIError:
        pass  # not essential
    keys = {song_key(t.title, t.main_artist) for t in known}
    uris = {t.uri for t in known}
    radio.familiar = (time.time(), keys, uris)
    return keys, uris


async def _refill(curator: Curator, radio: RadioSession, user: UserAPI, generation: int, replace: bool) -> None:
    steer = radio.steer
    used_new_direction = radio.new_direction
    try:
        pool = await _pool(radio, user, steer.station)
        if not pool:
            return
        exclude = {t.uri for t in radio.recent}
        if not replace:
            exclude |= {t.uri for t in radio.queue}
        familiar_keys: set[str] = set()
        familiar_uris: set[str] = set()
        if steer.discovery > 0 and steer.driver == "user":
            familiar_keys, familiar_uris = await _familiar(radio, user)
        result = await curator.curate(
            user,
            CurateContext(
                discovery=steer.discovery,
                mood=[m.model_dump() for m in steer.mood],
                host_mode=steer.driver == "host",
                pool=pool,
                recent=list(radio.recent),
                exclude=exclude,
                liked=list(radio.liked),
                disliked=list(radio.disliked),
                new_direction=used_new_direction,
                familiar_keys=familiar_keys,
                familiar_uris=familiar_uris,
            ),
        )
    except asyncio.CancelledError:
        raise
    except Exception:  # never let a refill crash the radio; /api/next falls back
        log.exception("Refill failed")
        return
    if generation != radio.generation:
        return  # the listener changed something meanwhile; a newer refill is on its way
    if replace:
        radio.queue.clear()
    queued = {t.uri for t in radio.queue}
    radio.queue.extend(t for t in result.tracks if t.uri not in queued)
    if used_new_direction:
        radio.new_direction = False


def start_refill(request: Request, radio: RadioSession, user: UserAPI, *, replace: bool, restart: bool) -> asyncio.Task:
    """Start a refill. restart=True: the controls changed, so drop any refill in flight."""
    if restart:
        radio.generation += 1
        if radio.refill_task and not radio.refill_task.done():
            radio.refill_task.cancel()
    elif radio.refill_task and not radio.refill_task.done():
        return radio.refill_task
    radio.refill_task = asyncio.create_task(_refill(_curator(request), radio, user, radio.generation, replace))
    return radio.refill_task


def _remember(items: list[TrackOut], track: TrackOut) -> None:
    items[:] = [t for t in items if t.uri != track.uri][-(STEER_MEMORY - 1) :] + [track]


@router.post("/api/steer", status_code=204)
async def steer(body: SteerIn, request: Request, user: UserAPI = Depends(current_user)) -> Response:
    """The listener changed a control (or pressed Surprise me): new picks right away."""
    radio = _radio(request, user)
    radio.steer = body
    radio.queue.clear()
    start_refill(request, radio, user, replace=False, restart=True)
    return Response(status_code=204)


@router.post("/api/feedback", status_code=204)
async def feedback(body: FeedbackIn, request: Request, user: UserAPI = Depends(current_user)) -> Response:
    radio = _radio(request, user)
    if body.type == "surprise":
        radio.new_direction = True
        radio.queue.clear()
        start_refill(request, radio, user, replace=False, restart=True)
        return Response(status_code=204)
    track = radio.served.get(body.uri or "")
    if track is None or body.type in ("skip", "back"):
        return Response(status_code=204)  # skip and back carry no steering signal
    if body.type == "like":
        _remember(radio.liked, track)
        radio.disliked = [t for t in radio.disliked if t.uri != track.uri]
        # Re-pick with the like; the current queue keeps playing until the new picks are ready.
        start_refill(request, radio, user, replace=True, restart=True)
    elif body.type == "unlike":
        radio.liked = [t for t in radio.liked if t.uri != track.uri]
    elif body.type == "dislike":
        _remember(radio.disliked, track)
        radio.liked = [t for t in radio.liked if t.uri != track.uri]
        radio.new_direction = True
        radio.queue.clear()  # the next song must already go in a new direction
        start_refill(request, radio, user, replace=False, restart=True)
    return Response(status_code=204)


@router.get("/api/next")
async def next_track(request: Request, user: UserAPI = Depends(current_user)) -> NextOut:
    radio = _radio(request, user)
    deadline = time.monotonic() + (NEXT_WAIT_S if NEXT_WAIT_S is not None else float("inf"))
    while not radio.queue and time.monotonic() < deadline:
        task = start_refill(request, radio, user, replace=False, restart=False)
        left = deadline - time.monotonic()
        await asyncio.wait({task}, timeout=None if left == float("inf") else max(0.0, left))
        if task.done() and not radio.queue and task is radio.refill_task:
            break  # the curator finished but found nothing
    if radio.queue:
        track = radio.queue.popleft()
    else:
        # The curator found nothing at all: keep the music going with a station song that fits the mood.
        pool = await _pool(radio, user, radio.steer.station)
        recent = {t.uri for t in radio.recent}
        choices = [t for t in pool if t.uri not in recent] or pool
        if not choices:
            raise HTTPException(status_code=404, detail="empty_station")
        track = _best_fallback(request, radio, choices)
        log.info("Next: curator found nothing, played a station song instead")
    radio.recent.append(track)
    radio.served[track.uri] = track
    out = _describe(request, radio, track)
    if len(radio.served) > SERVED_MAX:
        radio.served.pop(next(iter(radio.served)))
    if len(radio.queue) < REFILL_BELOW:
        start_refill(request, radio, user, replace=False, restart=False)
    return out


def _best_fallback(request: Request, radio: RadioSession, choices: list[TrackOut]) -> TrackOut:
    """A station song that fits the requested mood (from the labels we already have), so a slow
    curator doesn't play something off-mood right after a Request. Random among the best few."""
    target = blend_target([m.model_dump() for m in radio.steer.mood])
    if target is None:
        return random.choice(choices)
    curator = request.app.state.curator
    ranked = sorted(choices, key=lambda t: mood_fit(curator.profile(t).mood, target), reverse=True)
    return random.choice(ranked[:FALLBACK_TOP])


def _describe(request: Request, radio: RadioSession, track: TrackOut) -> NextOut:
    """Where the song came from and its mood point; also one terminal line per song."""
    station = {t.uri for t in radio.pools.get(radio.steer.station, (0.0, []))[1]}
    mood = request.app.state.curator.profile(track).mood
    source = "station" if track.uri in station else "new"
    feel = f"v={mood.valence:+.2f} a={mood.arousal:+.2f}" if mood else "mood unknown"
    log.info("Next: [%s] %s — %s (%s)", source.upper() if source == "new" else source, track.title, track.artist, feel)
    return NextOut(
        **track.model_dump(),
        source=source,
        valence=round(mood.valence, 3) if mood else None,
        arousal=round(mood.arousal, 3) if mood else None,
    )


@router.post("/api/play", status_code=204)
async def play(body: PlayIn, user: UserAPI = Depends(current_user)) -> Response:
    """Start one track on the browser's Web Playback SDK device."""
    command = {"uris": [body.uri], "position_ms": body.position_ms}
    params = {"device_id": body.device_id}
    try:
        await user.request("PUT", "/me/player/play", params=params, json=command)
    except SpotifyAPIError as e:
        if e.status != 404:
            raise
        # A just-registered device is sometimes unknown until playback is transferred to it.
        await user.request("PUT", "/me/player", json={"device_ids": [body.device_id], "play": False})
        await user.request("PUT", "/me/player/play", params=params, json=command)
    return Response(status_code=204)
