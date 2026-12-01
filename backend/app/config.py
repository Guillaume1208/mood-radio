"""Settings, read from the repo's .env (or backend/.env)."""

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent
REPO_DIR = BACKEND_DIR.parent

SCOPES = (
    "user-read-private",
    # The Web Playback SDK refuses tokens without this one (Spotify's SDK examples always
    # request "streaming user-read-email user-read-private"). We never store the email.
    "user-read-email",
    "user-library-read",
    "playlist-read-private",
    "user-read-recently-played",
    "streaming",
    "user-read-playback-state",
    "user-modify-playback-state",
)


@dataclass(frozen=True)
class Settings:
    client_id: str
    client_secret: str
    # Spotify only accepts loopback IPs for local redirects, never "localhost".
    redirect_uri: str = "http://127.0.0.1:8000/callback"
    frontend_url: str = "http://127.0.0.1:5173"
    # Sessions survive a back-end restart (uvicorn --reload). None = memory only.
    session_file: Path | None = BACKEND_DIR / ".cache" / "sessions.json"

    @property
    def spotify_configured(self) -> bool:
        return bool(self.client_id and self.client_secret)


def load_settings() -> Settings:
    load_dotenv(REPO_DIR / ".env")
    load_dotenv(BACKEND_DIR / ".env")
    return Settings(
        client_id=os.getenv("SPOTIFY_CLIENT_ID", "").strip(),
        client_secret=os.getenv("SPOTIFY_CLIENT_SECRET", "").strip(),
        redirect_uri=os.getenv("SPOTIFY_REDIRECT_URI", "").strip() or Settings.redirect_uri,
        frontend_url=(os.getenv("FRONTEND_URL", "").strip() or Settings.frontend_url).rstrip("/"),
    )
