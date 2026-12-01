"""Stations: the user's library (liked songs) plus the playlists they own."""

from typing import Any, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from .auth import current_user
from .spotify import UserAPI, pick_image

router = APIRouter()

# Station covers are 54 px (108 px on a 2x screen); pick the smallest image at least this wide.
COVER_TARGET_PX = 100


class SourceOut(BaseModel):
    id: str
    name: str
    kind: Literal["library", "playlist"]
    image: str | None
    total: int | None


def track_total(playlist: dict[str, Any]) -> int | None:
    # The playlist's track count is under "items" in the newer API shape, "tracks" in the older one.
    for key in ("items", "tracks"):
        ref = playlist.get(key)
        if isinstance(ref, dict) and isinstance(ref.get("total"), int):
            return ref["total"]
    return None


@router.get("/api/sources")
async def sources(user: UserAPI = Depends(current_user)) -> list[SourceOut]:
    liked = await user.get("/me/tracks", {"limit": 1})
    out = [SourceOut(id="library", name="Your library", kind="library", image=None, total=liked.get("total"))]

    # Development Mode only lets us read playlists the user owns, so skip followed ones.
    async for playlist in user.paginate("/me/playlists"):
        if (playlist.get("owner") or {}).get("id") != user.session.user_id:
            continue
        out.append(
            SourceOut(
                id=playlist["id"],
                name=playlist.get("name") or "Untitled playlist",
                kind="playlist",
                image=pick_image(playlist.get("images"), COVER_TARGET_PX),
                total=track_total(playlist),
            )
        )
    return out
