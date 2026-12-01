"""Candidate pool: the playable tracks of a station (liked songs or one of the user's playlists)."""

from typing import Any
from urllib.parse import quote

from pydantic import BaseModel

from .spotify import UserAPI, pick_image

LIBRARY_ID = "library"
# Enough for most libraries (also used to recognise songs you already know); loaded once, cached.
POOL_MAX_TRACKS = 1000
# The big cover is 300 px (600 px on a 2x screen).
COVER_PX = 600


class TrackOut(BaseModel):
    id: str
    uri: str
    title: str
    artist: str  # all artists, comma-separated, for display
    main_artist: str  # first artist, for Last.fm lookups
    album: str
    image: str | None
    duration_ms: int
    year: str = ""  # release year, helps the model place songs it doesn't know


def normalize_track(raw: Any) -> TrackOut | None:
    """Spotify track object → TrackOut. None for things we can't play: episodes,
    local files, removed tracks, and tracks not available in the user's country."""
    if not isinstance(raw, dict):
        return None
    if raw.get("type", "track") != "track" or raw.get("is_local") or raw.get("is_playable") is False:
        return None
    uri = raw.get("uri") or ""
    if not uri.startswith("spotify:track:"):
        return None
    names = [a["name"] for a in raw.get("artists") or [] if a and a.get("name")]
    album = raw.get("album") or {}
    return TrackOut(
        id=raw.get("id") or uri.rsplit(":", 1)[-1],
        uri=uri,
        title=raw.get("name") or "Unknown title",
        artist=", ".join(names) or "Unknown artist",
        main_artist=names[0] if names else "Unknown artist",
        album=album.get("name") or "",
        image=pick_image(album.get("images"), COVER_PX),
        duration_ms=int(raw.get("duration_ms") or 0),
        year=(album.get("release_date") or "")[:4],
    )


def item_track(item: dict[str, Any]) -> Any:
    # Playlist items keep the track under "item" (newer API); liked songs use "track".
    return item["item"] if "item" in item else item.get("track")


async def load_pool(user: UserAPI, station_id: str) -> list[TrackOut]:
    if station_id == LIBRARY_ID:
        path = "/me/tracks"
    else:
        path = f"/playlists/{quote(station_id, safe='')}/items"
    tracks: list[TrackOut] = []
    seen: set[str] = set()
    # market=from_token makes Spotify mark tracks unavailable in the user's country.
    async for item in user.paginate(path, params={"market": "from_token"}, max_items=POOL_MAX_TRACKS):
        track = normalize_track(item_track(item))
        if track and track.uri not in seen:
            seen.add(track.uri)
            tracks.append(track)
    return tracks
