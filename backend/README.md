# Mood Radio — back end

FastAPI. Phase 2: Spotify login and the station list (`/api/sources`).

## One-time Spotify setup (app owner)

1. Go to the Spotify developer dashboard and **Create app**.
   - Redirect URI: `http://127.0.0.1:8000/callback` (exactly this; Spotify rejects `localhost`).
   - APIs used: **Web API** and **Web Playback SDK**.
2. In the app's **User Management**, add every tester's Spotify account (Development Mode allows 5).
   Anyone not on the list gets "This Spotify account isn't on the app's tester list yet" in the app.
3. Copy `.env.example` (repo root) to `.env` and fill in `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET`.
   **Never commit `.env` or paste the secret into chats or shared docs.**

The app owner's account needs Premium for playback (Phase 3).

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

Tests (no Spotify account needed; they use a fake Spotify): `pytest`

## Endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/auth/login` | Redirect to Spotify login. `?switch=1` always shows the account picker. |
| GET | `/callback` | OAuth callback; stores tokens in a server-side session, then redirects to the front end (with `?auth_error=<code>` on failure). |
| POST | `/auth/logout` | Ends the session. |
| GET | `/api/me` | `{display_name, premium}` or 401. |
| GET | `/api/token` | Short-lived access token for the Web Playback SDK (Phase 3). |
| GET | `/api/sources` | `[{id:"library", name:"Your library", …}, …own playlists]` with cover images and track counts. |
| GET | `/api/health` | `{ok, spotify_configured}` |

## How login works

- The browser only gets a random session id in an HttpOnly cookie (`mr_session`). Spotify tokens stay on the server
  in `backend/.cache/sessions.json` (git-ignored) so a restart doesn't log everyone out.
- Access tokens are refreshed a minute before they expire, and once more if Spotify answers 401.
  If the refresh token is revoked, the API answers 401 `session_expired` and the front end asks to connect again.
- A random `state` value (cookie + query) protects the callback against forged logins.
- `/api/sources` only lists playlists the user **owns**: Development Mode can't read other people's playlists.
