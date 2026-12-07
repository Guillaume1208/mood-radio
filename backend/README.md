# VibeFM — back end

FastAPI. Spotify login, the station list, the curator (the "radio host"), and the queue that feeds the
browser's Spotify player.

## One-time Spotify setup (app owner)

1. Go to the Spotify developer dashboard and **Create app**.
   - Redirect URI: `http://127.0.0.1:8000/callback` (exactly this; Spotify rejects `localhost`).
   - APIs used: **Web API** and **Web Playback SDK**.
2. In the app's **User Management**, add every tester's Spotify account (Development Mode allows 5).
   Anyone not on the list gets "This Spotify account isn't on the app's tester list yet" in the app.
3. Copy `.env.example` (repo root) to `.env` and fill in `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET`.
   **Never commit `.env` or paste the secret into chats or shared docs.**

The app owner's account needs Premium for playback (Phase 3).

## Local model (free, for the curator)

The curator uses a small language model that runs on your own computer through **Ollama**. It's free and
nothing leaves the machine.

1. Install Ollama: https://ollama.com/download (Windows: `winget install Ollama.Ollama`). It runs in the
   background (tray icon) at `http://127.0.0.1:11434`.
2. Download the model (once, 2 GB): `ollama pull llama3.2:3b`
3. Check: http://127.0.0.1:8000/api/health shows `"ollama_running": true, "model_installed": true`.

**Choosing a model** (`OLLAMA_MODEL=` in `.env`, then `ollama pull` it). Measured on a laptop RTX 3050 (4 GB):

| Model | Labelling | Mood accuracy* | Scouting new songs |
|---|---|---|---|
| `llama3.2:3b` (default) | 0.4 s/song | 92% | ~5 s, mostly real and fitting; some repeats/misfits (the code drops them) |
| `gemma3:4b` | 1.0 s/song | 84% | ~16 s, very good real suggestions |

\*Valence/arousal direction right for 22 well-known songs with obvious moods.

`gemma3:4b` crashed Ollama's default CUDA 13 runner on this GPU ("CUDA error: shared object initialization
failed"). Workaround: set the Windows user environment variable `OLLAMA_LLM_LIBRARY=cuda_v12`, then quit Ollama
from its tray icon and start it again.

`OLLAMA_MODEL=off` runs without a model: the radio still plays, but only shuffles the station (no mood, no new
songs).

## The host's voice (free, local)

The radio host talks (welcome, reacting to the controls, every few songs) with **Kokoro**, a
natural-sounding voice that runs on your computer. Nothing leaves the machine.

1. It's in `requirements.txt` (`kokoro-onnx`), so `pip install -r requirements-dev.txt` installs it.
2. Download the voice model (once, ~340 MB) into `backend/models/`:

   ```bash
   mkdir -p models && cd models
   curl -LO https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx
   curl -LO https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin
   ```
3. Check: http://127.0.0.1:8000/api/health shows `"host_voice": "am_michael"`.

`HOST_VOICE=` in `.env` picks the voice (male: `am_michael` default, `am_puck`, `am_liam`, `am_eric`,
`am_adam`, `am_onyx`), `HOST_VOICE_SPEED=` its pace (1.0 = normal, default 1.2). Each line is made
once (~0.5 s per sentence) and kept in `.cache/voice/`, so repeated lines play instantly. Without the
model files the app falls back to the browser's built-in voice. The lines themselves are in
`frontend/src/host/lines.ts`.

## Run

Needs Python 3.12.

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate            # Windows  (macOS/Linux: source .venv/bin/activate)
pip install -r requirements-dev.txt
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Then run the front end (`cd frontend && npm run dev`) and open **http://127.0.0.1:5173** —
use `127.0.0.1`, not `localhost`, or the login cookie won't be shared.

Tests (no Spotify account or Ollama needed; they use fakes): `pytest`

## Endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/auth/login` | Redirect to Spotify login. `?switch=1` always shows the account picker. |
| GET | `/callback` | OAuth callback; stores tokens in a server-side session, then redirects to the front end (with `?auth_error=<code>` on failure). |
| POST | `/auth/logout` | Ends the session. |
| GET | `/api/me` | `{display_name, premium}` or 401. |
| GET | `/api/token` | Short-lived access token for the Web Playback SDK (Phase 3). |
| GET | `/api/sources` | `[{id:"library", name:"Your library", …}, …own playlists]` with cover images and track counts. |
| POST | `/api/steer` | `{station, discovery, mood[], driver}`: the controls changed; rebuilds the queue. |
| POST | `/api/feedback` | `{type: like\|unlike\|dislike\|skip\|back\|surprise, uri}`: 👍 steers toward, 👎 away (skip/back: no signal; surprise: baseline's "something different"). |
| GET | `/api/next` | Next song `{id, uri, title, artist, album, year, image, duration_ms, source: station\|new, valence, arousal}`; 404 `empty_station` if none. |
| POST | `/api/log` | Study events `{participant, session, condition, events: [{t, elapsed_ms, type, data}]}`, appended to `logs/` (see below). No login needed. |
| POST | `/api/play` | `{device_id, uri}`: starts that one track on the browser's Web Playback SDK device. |
| GET | `/api/health` | `{ok, spotify_configured, ollama_running, model, model_installed, songs_labelled, songs_double_checked}` |

## Study logs

Each study session is written to `backend/logs/<participant>_<session>.jsonl`, one JSON object per line
(the folder is git-ignored; don't commit or share raw logs). Every line:

```json
{"participant": "P01", "session": "20251201-153012-a1b2", "condition": "full",
 "t": 1764603012345, "iso": "2025-12-01T15:30:12.345+00:00", "elapsed_ms": 8123,
 "type": "station_change", "data": {"from": "library", "to": "37i9…", "from_index": 0, "to_index": 1, "via": "knob"},
 "received": "2025-12-01T15:30:14.002+00:00"}
```

`t`/`iso` = when it happened in the browser, `elapsed_ms` = since the session started, `received` = when the
server got it (events arrive in batches every ~3 s). Lines are in order; if in doubt, sort by `t`.

| `type` | `data` |
|---|---|
| `session_start` / `session_resume` | condition, minutes_limit, skin, music (spotify/demo), stations, station, discovery, uri (song already loaded), viewport. `session_resume` = the page was reloaded mid-session. |
| `session_end` | reason (`timer` / `researcher`), duration_ms |
| `station_change` | from, to (station ids), from_index, to_index, via (`knob`/`key`/…) |
| `discovery_change` | from, to (0 = All familiar … 4 = All new), via |
| `mood_change` | change (`add`/`move`/`remove`/`clear`), via, points `[{x, y, valence, arousal, label, intensity}]` |
| `mood_sheet_open` / `mood_sheet_close` | points |
| `thumb_up` | liked (true = 👍 on, false = un-liked), uri |
| `thumb_down`, `skip`, `back` | uri, position_ms |
| `play_pause` | playing (after the press), uri, position_ms |
| `surprise` | driver_before, uri |
| `driver_change` | from, to (`host`/`user`), cause |
| `screen_change` | from, to (`play`/`radio`), via (`swipe`/`tap`/`key`) |
| `screen_time` | screen, ms (logged when leaving a screen, hiding the tab, and at the end) |
| `track_start` | uri, source (`station`/`new`), valence, arousal, duration_ms, station, discovery, driver, moods |
| `visibility` | state (`hidden`/`visible`) |
| `menu_open` / `menu_close`, `skin_change` | – |

Songs are identified only by Spotify URI (no titles, no account details).

## How playback works

- The browser runs Spotify's Web Playback SDK and becomes a Spotify device called **VibeFM**.
- We can't clear Spotify's own queue, so we keep **our own** here: the front end asks `/api/next` for a song,
  then `/api/play` starts exactly that track on the browser device (`PUT /me/player/play` with one URI).
  If Spotify doesn't know the device yet, playback is transferred to it first.
- The queue comes from the selected station's tracks (the candidate pool, cached 10 minutes). Podcasts,
  local files, removed songs and songs not available in the listener's country are skipped.

## How a song gets chosen (the curator, `app/curator.py`)

Small local models are unreliable at choosing songs directly, so the model only does two simple jobs and
plain code does the rest.

1. **Labelling** (`app/songtags.py`). The model labels each song with 1–2 mood words and a genre, chosen
   **only from fixed lists** (Ollama enforces this). `app/moods.py` places those words on the mood grid;
   the 8 words printed on the grid (happy, excited, energetic, angry, tense, sad, calm, relaxed) sit exactly
   where the grid shows them, other words and genres in between (tune the table freely).
   Every song is labelled **twice** with two differently worded prompts: a small model labels songs it
   really knows the same way both times and guesses differently for songs it doesn't, so the two runs are
   averaged and **the more they disagree, the less the song's mood is trusted**. Labels are saved in
   `backend/.cache/song_labels.json`; stations are labelled in the background (first run, then the
   double-check), so familiar picks need no model call.
2. **Mood target.** One point = that point. **Two points = a blend**: the point between them, weighted
   by intensity (distance from the centre), so every song should feel like both (sad + energetic → dark,
   driving songs; happy + sad → bittersweet ones).
3. **Familiar picks** come from the station: **every labelled song** is ranked by closeness to the target,
   plus 👍 (songs whose labels resemble a liked song) and 👎 (away from disliked songs; after 👎 also away
   from what just played), no artist twice, no recent repeats.
4. **New picks**: the model suggests songs that fit the mood and the listener's taste (liked songs and the
   station's best matches). **Spotify search verifies each one** (invented songs are dropped; if only the
   title is wrong, one of that artist's songs is used). "New" means **not in the station, not in the
   listener's library (liked songs), and not in their last 50 Spotify plays**.
5. The **discovery step** sets the mix per batch of 4: 4/0, 3/1, 2/2, 1/3, 0/4 familiar/new.
   **Surprise me**: the host picks its own mood (drifting from what just played), from the station only.
6. The queue refills in the background when < 2 songs are left, right away after a control change or 👎
   (the next song waits up to 15 s, then a station song plays instead), and after 👍 (the old queue plays
   until the new picks are ready). Picks the listener is waiting for go before background labelling.

Measured on the real library of a test account (118 songs): picks matched the target as closely as the best
possible songs for every mood and blend tried, no "new" song was ever one the listener already had, and a
batch of 4 new songs takes ~6–10 s on a laptop RTX 3050. The weak spot is the small model's knowledge: songs
it doesn't know (e.g. less famous non-English songs) get uncertain labels, which the double-check trusts less.

The terminal shows what the host did, e.g.:
```
Curator: discovery=4 host=False targets=[(-0.28, 0.12)] want=0/4 -> known=0 new=4 filled=0 in 7.1s
Scout: model 4.1s, Spotify search 2.6s, 4 of 6 suggestions usable
Next: [NEW] bad guy — Billie Eilish (v=-0.42 a=+0.21)
```
If Ollama isn't running, the radio keeps playing station songs.

## How login works

- The browser only gets a random session id in an HttpOnly cookie (`mr_session`). Spotify tokens stay on the server
  in `backend/.cache/sessions.json` (git-ignored) so a restart doesn't log everyone out.
- Access tokens are refreshed a minute before they expire, and once more if Spotify answers 401.
  If the refresh token is revoked, the API answers 401 `session_expired` and the front end asks to connect again.
- A random `state` value (cookie + query) protects the callback against forged logins.
- `/api/sources` only lists playlists the user **owns**: Development Mode can't read other people's playlists.
