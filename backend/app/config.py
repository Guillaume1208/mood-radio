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
    # The curator's local model (free, via Ollama). "off" = no model: the radio shuffles the station.
    ollama_url: str = "http://127.0.0.1:11434"
    # Measured on a laptop RTX 3050: llama3.2:3b labels at ~0.4 s/song with 92% mood accuracy and
    # scouts in ~5 s. gemma3:4b scouts better songs but ~3x slower (see backend/README.md).
    ollama_model: str = "llama3.2:3b"
    # Mood/genre labels the model gave each song, kept so each song is labelled once.
    song_labels_file: Path | None = BACKEND_DIR / ".cache" / "song_labels.json"
    # Study logs: one JSON-lines file per session (git-ignored).
    study_log_dir: Path = BACKEND_DIR / "logs"
    # The host's voice (Kokoro, local). "off" = no voice files are made (the browser's voice is used).
    host_voice: str = "am_echo:60+am_puck:40"
    host_voice_speed: float = 1.2
    voice_model_dir: Path = BACKEND_DIR / "models"
    voice_cache_dir: Path = BACKEND_DIR / ".cache" / "voice"

    @property
    def spotify_configured(self) -> bool:
        return bool(self.client_id and self.client_secret)


def load_settings() -> Settings:
    # .env wins over settings left in the terminal (an old `export OLLAMA_MODEL=...` would otherwise
    # silently keep the old value). Loaded last = wins, so the repo's .env beats backend/.env.
    load_dotenv(BACKEND_DIR / ".env", override=True)
    load_dotenv(REPO_DIR / ".env", override=True)
    return Settings(
        client_id=os.getenv("SPOTIFY_CLIENT_ID", "").strip(),
        client_secret=os.getenv("SPOTIFY_CLIENT_SECRET", "").strip(),
        redirect_uri=os.getenv("SPOTIFY_REDIRECT_URI", "").strip() or Settings.redirect_uri,
        frontend_url=(os.getenv("FRONTEND_URL", "").strip() or Settings.frontend_url).rstrip("/"),
        ollama_url=(os.getenv("OLLAMA_URL", "").strip() or Settings.ollama_url).rstrip("/"),
        ollama_model=os.getenv("OLLAMA_MODEL", "").strip() or Settings.ollama_model,
        host_voice=os.getenv("HOST_VOICE", "").strip() or Settings.host_voice,
        host_voice_speed=_float(os.getenv("HOST_VOICE_SPEED"), Settings.host_voice_speed),
    )


def _float(raw: str | None, default: float) -> float:
    try:
        return float(raw) if raw and raw.strip() else default
    except ValueError:
        return default
