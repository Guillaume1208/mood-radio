# Mood Radio — back end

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
| POST | `/api/feedback` | `{type: like\|unlike\|dislike\|skip\|back, uri}`: 👍 steers toward, 👎 away (skip/back: no signal). |
| GET | `/api/next` | Next song `{id, uri, title, artist, album, image, duration_ms}`; 404 `empty_station` if none. |
| POST | `/api/play` | `{device_id, uri}`: starts that one track on the browser's Web Playback SDK device. |
| GET | `/api/health` | `{ok, spotify_configured, ollama_running, model, model_installed, songs_labelled, songs_double_checked}` |

## How playback works

- The browser runs Spotify's Web Playback SDK and becomes a Spotify device called **Mood Radio**.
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
