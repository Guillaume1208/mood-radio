"""The radio: what the listener tuned to (/api/steer), what plays next (/api/next),
and starting a track on the browser's player (/api/play).

We can't clear Spotify's own queue, so we keep our own here and start one track at a
time on the Web Playback SDK device.

Phase 3: the queue is a shuffle of the station. Phase 4 replaces `refill` with the
LLM curator (which also uses discovery, mood, the thumbs and the driver).
"""

import asyncio
import random
import time
from collections import deque
from dataclasses import dataclass, field
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field

from .auth import current_user
from .pool import LIBRARY_ID, TrackOut, load_pool
from .spotify import SpotifyAPIError, UserAPI

router = APIRouter()

POOL_TTL_S = 10 * 60
REFILL_BELOW = 2
# Don't repeat any of the last N songs while the station has others.
RECENT_MAX = 30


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


class PlayIn(BaseModel):
    device_id: str = Field(min_length=1)
    uri: str = Field(pattern=r"^spotify:track:[A-Za-z0-9]+$")
    position_ms: int = Field(default=0, ge=0)


@dataclass
class RadioSession:
    steer: SteerIn = field(default_factory=SteerIn)
    queue: deque[TrackOut] = field(default_factory=deque)
    recent: deque[str] = field(default_factory=lambda: deque(maxlen=RECENT_MAX))
    pools: dict[str, tuple[float, list[TrackOut]]] = field(default_factory=dict)
    # Steer and next run one at a time per listener, so a slow pool load can't
    # leave the queue on an older station.
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)


def _radio(request: Request, user: UserAPI) -> RadioSession:
    return request.app.state.radio.setdefault(user.sid, RadioSession())


async def _pool(radio: RadioSession, user: UserAPI, station: str) -> list[TrackOut]:
    cached = radio.pools.get(station)
    if cached and time.time() - cached[0] < POOL_TTL_S:
        return cached[1]
    tracks = await load_pool(user, station)
    radio.pools[station] = (time.time(), tracks)
    return tracks


async def refill(radio: RadioSession, user: UserAPI) -> None:
    """Placeholder curator: the station shuffled, songs played recently last out."""
    pool = await _pool(radio, user, radio.steer.station)
    fresh = [t for t in pool if t.uri not in radio.recent] or list(pool)
    random.shuffle(fresh)
    queued = {t.uri for t in radio.queue}
    radio.queue.extend(t for t in fresh if t.uri not in queued)


@router.post("/api/steer", status_code=204)
async def steer(body: SteerIn, request: Request, user: UserAPI = Depends(current_user)) -> Response:
    """The listener changed a control (or pressed Surprise me): rebuild the queue."""
    radio = _radio(request, user)
    async with radio.lock:
        radio.steer = body
        radio.queue.clear()
        await refill(radio, user)
    return Response(status_code=204)


@router.get("/api/next")
async def next_track(request: Request, user: UserAPI = Depends(current_user)) -> TrackOut:
    radio = _radio(request, user)
    async with radio.lock:
        if len(radio.queue) < REFILL_BELOW:
            await refill(radio, user)
        if not radio.queue:
            raise HTTPException(status_code=404, detail="empty_station")
        track = radio.queue.popleft()
        radio.recent.append(track.uri)
        return track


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
