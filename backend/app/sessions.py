"""Server-side sessions. The browser only holds a random session id in an HttpOnly cookie;
Spotify tokens stay here."""

import asyncio
import json
import os
import secrets
from dataclasses import asdict, dataclass
from pathlib import Path


@dataclass
class SpotifySession:
    access_token: str
    refresh_token: str
    expires_at: float  # unix time
    user_id: str = ""
    display_name: str = ""
    product: str = ""  # "premium", "free", or "" if Spotify didn't say
    scope: str = ""  # scopes the user granted, space-separated ("" = unknown: older login)


class SessionStore:
    def __init__(self, path: Path | None = None) -> None:
        self._path = path
        self._sessions: dict[str, SpotifySession] = {}
        self._locks: dict[str, asyncio.Lock] = {}
        if path and path.exists():
            try:
                raw = json.loads(path.read_text(encoding="utf-8"))
                self._sessions = {sid: SpotifySession(**data) for sid, data in raw.items()}
            except (ValueError, TypeError):
                self._sessions = {}  # unreadable file: start fresh

    def create(self, session: SpotifySession) -> str:
        sid = secrets.token_urlsafe(32)
        self._sessions[sid] = session
        self.save()
        return sid

    def get(self, sid: str | None) -> SpotifySession | None:
        return self._sessions.get(sid) if sid else None

    def delete(self, sid: str | None) -> None:
        if sid and self._sessions.pop(sid, None) is not None:
            self._locks.pop(sid, None)
            self.save()

    def lock(self, sid: str) -> asyncio.Lock:
        """One lock per session so parallel requests don't refresh the token twice."""
        return self._locks.setdefault(sid, asyncio.Lock())

    def save(self) -> None:
        if not self._path:
            return
        self._path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self._path.with_suffix(".tmp")
        data = {sid: asdict(s) for sid, s in self._sessions.items()}
        tmp.write_text(json.dumps(data), encoding="utf-8")
        os.replace(tmp, self._path)
