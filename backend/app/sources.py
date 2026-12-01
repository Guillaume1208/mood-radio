"""Stations: the user's library (liked songs) plus the playlists they own."""

from typing import Any, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from .auth import current_user
from .spotify import UserAPI

router = APIRouter()

# Station covers are 54 px (108 px on a 2x screen); pick the smallest image at least this wide.
COVER_TARGET_PX = 100


class SourceOut(BaseModel):
    id: str
    name: str
    kind: Literal["library", "playlist"]
    image: str | None
    total: int | None


def pick_image(images: list[dict[str, Any]] | None, target: int = COVER_TARGET_PX) -> str | None:
    """Smallest image that is still at least `target` px wide. Images without a known
    width (custom uploads) count as large."""
    images = [i for i in images or [] if i and i.get("url")]
    if not images:
        return None
    by_width = sorted(images, key=lambda i: i.get("width") or 10_000)
    for image in by_width:
        if (image.get("width") or 10_000) >= target:
            return image["url"]
    return by_width[-1]["url"]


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
                image=pick_image(playlist.get("images")),
                total=track_total(playlist),
            )
        )
    return out
