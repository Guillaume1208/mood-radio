"""Local language model through Ollama (free; runs on this computer, nothing leaves it).

One request at a time: Ollama on a laptop GPU answers sequentially anyway, and song
picks the listener is waiting for ("foreground") go before background labelling.
"""

import asyncio
import json
import logging
import time
from typing import Any

import httpx

log = logging.getLogger("mood_radio.ollama")

DEFAULT_URL = "http://127.0.0.1:11434"
# Generous: the first request also loads the model into memory.
TIMEOUT_S = 120.0
KEEP_ALIVE = "30m"
CONTEXT_TOKENS = 4096
# Model families that "think" before answering; we switch that off for speed.
THINKING_FAMILIES = ("qwen3", "deepseek-r1")


class OllamaError(Exception):
    """Ollama isn't running, the model isn't installed, or the answer was unusable."""


class Ollama:
    def __init__(self, model: str, http: httpx.AsyncClient, base_url: str = DEFAULT_URL) -> None:
        self.model = model
        self.http = http
        self.base_url = base_url.rstrip("/")
        self._lock = asyncio.Lock()
        self._foreground_waiting = 0
        self._warned = False

    async def chat_json(
        self, system: str, user: str, schema: dict[str, Any], *, temperature: float, foreground: bool
    ) -> dict[str, Any]:
        """Ask the model; its answer must match `schema` (Ollama enforces it while generating)."""
        if foreground:
            self._foreground_waiting += 1
            try:
                await self._lock.acquire()
            finally:
                self._foreground_waiting -= 1
        else:
            # Background work waits until nobody is waiting for a song.
            while True:
                while self._foreground_waiting:
                    await asyncio.sleep(0.1)
                await self._lock.acquire()
                if not self._foreground_waiting:
                    break
                self._lock.release()
        try:
            return await self._chat(system, user, schema, temperature)
        finally:
            self._lock.release()

    async def _chat(self, system: str, user: str, schema: dict[str, Any], temperature: float) -> dict[str, Any]:
        body: dict[str, Any] = {
            "model": self.model,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
            "stream": False,
            "format": schema,
            "options": {"temperature": temperature, "num_ctx": CONTEXT_TOKENS},
            "keep_alive": KEEP_ALIVE,
        }
        if self.model.startswith(THINKING_FAMILIES):
            body["think"] = False
        started = time.monotonic()
        try:
            r = await self.http.post(f"{self.base_url}/api/chat", json=body, timeout=TIMEOUT_S)
        except httpx.ConnectError as e:
            if not self._warned:
                log.warning("Can't reach Ollama at %s - is it running? Song picks fall back to shuffling.", self.base_url)
                self._warned = True
            raise OllamaError("Ollama isn't running") from e
        except httpx.HTTPError as e:
            raise OllamaError(f"Ollama request failed: {e!r}") from e
        if r.status_code == 404:
            raise OllamaError(f"model '{self.model}' isn't installed - run: ollama pull {self.model}")
        if r.status_code != 200:
            raise OllamaError(f"Ollama error {r.status_code}: {r.text[:200]}")
        self._warned = False
        data = r.json()
        content = (data.get("message") or {}).get("content") or ""
        try:
            answer = json.loads(content)
        except ValueError as e:
            raise OllamaError("the model's answer wasn't valid JSON") from e
        if not isinstance(answer, dict):
            raise OllamaError("the model's answer wasn't a JSON object")
        log.debug(
            "Ollama %s: %.1fs, %s tokens out", self.model, time.monotonic() - started, data.get("eval_count", "?")
        )
        return answer

    async def status(self) -> dict[str, Any]:
        """For /api/health: is Ollama running, and is our model installed?"""
        try:
            r = await self.http.get(f"{self.base_url}/api/tags", timeout=3)
            names = {m.get("name", "") for m in r.json().get("models", [])}
        except (httpx.HTTPError, ValueError):
            return {"ollama_running": False, "model": self.model, "model_installed": False}
        installed = self.model in names or f"{self.model}:latest" in names
        return {"ollama_running": True, "model": self.model, "model_installed": installed}
