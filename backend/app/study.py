"""Study logging. The front end sends batches of interaction events; each session is one
JSON-lines file in backend/logs/ (git-ignored): one event per line, with the participant ID,
session, condition and a timestamp. No names or emails; songs appear only as Spotify track IDs.
"""

import json
import time
from datetime import datetime, timezone
from typing import Any, Literal

from fastapi import APIRouter, Request, Response
from pydantic import BaseModel, Field

router = APIRouter()

# Letters, digits, "-" and "_" only: the IDs become part of a file name.
ID_PATTERN = r"^[A-Za-z0-9_-]{1,40}$"
MAX_EVENTS_PER_BATCH = 1000


class EventIn(BaseModel):
    t: int = Field(description="Device time, ms since 1970")
    elapsed_ms: int | None = Field(default=None, description="Since the session started")
    type: str = Field(pattern=r"^[a-z_]{1,40}$")
    data: dict[str, Any] = Field(default_factory=dict)


class LogBatchIn(BaseModel):
    participant: str = Field(pattern=ID_PATTERN)
    session: str = Field(pattern=ID_PATTERN)
    condition: Literal["full", "baseline"]
    events: list[EventIn] = Field(max_length=MAX_EVENTS_PER_BATCH)


def _iso(ms: int) -> str:
    return datetime.fromtimestamp(ms / 1000, tz=timezone.utc).isoformat(timespec="milliseconds")


@router.post("/api/log", status_code=204)
def log_events(batch: LogBatchIn, request: Request) -> Response:
    log_dir = request.app.state.settings.study_log_dir
    log_dir.mkdir(parents=True, exist_ok=True)
    received = int(time.time() * 1000)
    lines = [
        json.dumps(
            {
                "participant": batch.participant,
                "session": batch.session,
                "condition": batch.condition,
                "t": e.t,
                "iso": _iso(e.t),
                "elapsed_ms": e.elapsed_ms,
                "type": e.type,
                "data": e.data,
                "received": received,
            },
            ensure_ascii=False,
        )
        for e in batch.events
    ]
    if lines:
        with (log_dir / f"{batch.participant}_{batch.session}.jsonl").open("a", encoding="utf-8") as f:
            f.write("\n".join(lines) + "\n")
    return Response(status_code=204)
