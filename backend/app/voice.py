"""The radio host's voice: text -> speech with Kokoro, a free neural voice that runs on this
computer (nothing leaves the machine). Each line is made once and kept on disk, so lines the
host says often play instantly the next time.

Setup (once, ~340 MB): put kokoro-v1.0.onnx and voices-v1.0.bin in backend/models/ (see
backend/README.md). Without them, /api/voice answers 503 and the app falls back to the
browser's own voice.
"""

import asyncio
import hashlib
import io
import logging
import re
import wave
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import FileResponse

log = logging.getLogger("mood_radio.voice")
router = APIRouter()

MAX_CHARS = 400
# Bump when the way lines are spoken changes, so lines made the old way are made again.
SPEECH_VERSION = 2
# Cyrillic words (with the spaces and punctuation between them): read with Russian pronunciation.
CYRILLIC_RUN = re.compile(r"[\u0400-\u04FF](?:[\u0400-\u04FF\s'’\-]*[\u0400-\u04FF])?")
MODEL_FILE = "kokoro-v1.0.onnx"
VOICES_FILE = "voices-v1.0.bin"


class HostVoice:
    def __init__(self, model_dir: Path, cache_dir: Path, voice: str, speed: float) -> None:
        self.model_dir = model_dir
        self.cache_dir = cache_dir
        self.voice = voice
        self.speed = speed
        self._kokoro: Any = None
        self._load_lock = asyncio.Lock()
        # One line at a time: the model uses all CPU cores anyway.
        self._speak_lock = asyncio.Lock()
        # Lines the host is about to say right now, waiting for the model: they go before
        # lines made ahead of time (after a voice change, dozens of those can queue up).
        self._urgent_waiting = 0

    @property
    def enabled(self) -> bool:
        return self.voice.lower() != "off"

    @property
    def installed(self) -> bool:
        return (self.model_dir / MODEL_FILE).exists() and (self.model_dir / VOICES_FILE).exists()

    async def _model(self) -> Any:
        async with self._load_lock:
            if self._kokoro is None:
                from kokoro_onnx import Kokoro  # imported late: tests and "off" never need it

                self._kokoro = await asyncio.to_thread(
                    Kokoro, str(self.model_dir / MODEL_FILE), str(self.model_dir / VOICES_FILE)
                )
                log.info("Host voice ready: %s", self.voice)
            return self._kokoro

    def path_for(self, text: str) -> Path:
        key = hashlib.sha1(f"{self.voice}|{self.speed}|{SPEECH_VERSION}|{text}".encode()).hexdigest()
        return self.cache_dir / f"{key}.wav"

    async def speak(self, text: str, ahead: bool = False) -> Path:
        """The line as a WAV file. `ahead` = made in advance: waits while urgent lines are queued."""
        path = self.path_for(text)
        if path.exists():
            return path
        if not ahead:
            self._urgent_waiting += 1
        try:
            while True:
                async with self._speak_lock:
                    if path.exists():
                        return path
                    if not (ahead and self._urgent_waiting):
                        await self._make(text, path)
                        return path
                await asyncio.sleep(0.05)  # let the urgent line take the model first
        finally:
            if not ahead:
                self._urgent_waiting -= 1

    async def _make(self, text: str, path: Path) -> None:
        kokoro = await self._model()
        voice = voice_style(kokoro, self.voice)

        def make_all() -> tuple[Any, int]:
            import numpy as np

            pieces, rate = [], 24_000
            for part, lang in segments(text):
                samples, rate = kokoro.create(part, voice=voice, speed=self.speed, lang=lang)
                pieces.append(samples)
            return np.concatenate(pieces), rate

        samples, rate = await asyncio.to_thread(make_all)
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".tmp")
        tmp.write_bytes(_wav_bytes(samples, rate))
        tmp.replace(path)


def segments(text: str) -> list[tuple[str, str]]:
    """Split a line into parts to read in English and parts to read with Russian pronunciation:
    "This is Группа крови, by Кино." -> [("This is", en), ("Группа крови", ru), (", by", en), ("Кино", ru), (".", en)].
    The voice was trained on English; Cyrillic letters read as English come out garbled."""
    parts: list[tuple[str, str]] = []
    at = 0
    for m in CYRILLIC_RUN.finditer(text):
        if m.start() > at:
            parts.append((text[at : m.start()], "en-us"))
        parts.append((m.group(), "ru"))
        at = m.end()
    if at < len(text):
        parts.append((text[at:], "en-us"))
    # Bits with nothing to say (just ", " or ".") are dropped; the voice pauses at the join anyway.
    return [(p.strip(), lang) for p, lang in parts if re.search(r"\w", p)]


def voice_style(kokoro: Any, spec: str) -> Any:
    """A voice name ("am_echo"), or a blend of voices with weights ("am_echo:70+am_puck:30")."""
    if "+" not in spec and ":" not in spec:
        return spec
    parts = []
    for item in spec.split("+"):
        name, _, weight = item.strip().partition(":")
        parts.append((name.strip(), float(weight) if weight.strip() else 1.0))
    total = sum(w for _, w in parts) or 1.0
    return sum(kokoro.get_voice_style(name) * (w / total) for name, w in parts)


def _wav_bytes(samples: Any, rate: int) -> bytes:
    import numpy as np

    pcm = (np.clip(samples, -1.0, 1.0) * 32767).astype("<i2")
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm.tobytes())
    return buf.getvalue()


def clean(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


@router.get("/api/voice")
async def voice(
    request: Request,
    text: str = Query(..., min_length=1, max_length=MAX_CHARS),
    ahead: bool = Query(False, description="made in advance: urgent lines go first"),
) -> FileResponse:
    """One spoken line as a WAV file. No login needed (the demo mode talks too); local only."""
    host: HostVoice = request.app.state.voice
    if not host.enabled or not host.installed:
        raise HTTPException(status_code=503, detail="voice_unavailable")
    line = clean(text)
    try:
        path = await host.speak(line, ahead=ahead)
    except Exception as e:  # a broken model file, an unknown voice name...
        log.warning("Host voice failed: %s", e)
        raise HTTPException(status_code=503, detail="voice_failed") from e
    # no-cache: the browser checks back each time (cheap: unchanged files answer "304 not modified"),
    # so changing HOST_VOICE takes effect on the next reload instead of a day later.
    return FileResponse(path, media_type="audio/wav", headers={"Cache-Control": "no-cache"})
