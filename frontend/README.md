# Mood Radio — front end

React + Vite + TypeScript. The full radio UI, playing the listener's own Spotify music in the browser
through Spotify's Web Playback SDK (needs Spotify Premium).

## Run

Needs Node 20+. Start the back end first (see [../backend/README.md](../backend/README.md)).

```bash
cd frontend
npm install
npm run dev          # http://127.0.0.1:5173  (use 127.0.0.1, not localhost)
```

Vite proxies `/api` and `/auth` to the back end on `127.0.0.1:8000`.

**Browser:** playback needs protected-content (DRM / Widevine) support. **Microsoft Edge works out of the box.**
In Chrome, allow "protected content" (`chrome://settings/content/protectedContent`); in Firefox, tick
"Play DRM-controlled content". VS Code's built-in browser can't play Spotify. If the player can't start,
the display says which of these is the problem.

**No Spotify / no back end?** Click *Try it with demo data* on the start screen, or open
`http://127.0.0.1:5173/?demo` to go straight to the fake stations and songs.

To try it on your phone over the same Wi-Fi: `npm run dev -- --host 0.0.0.0`, then open the "Network" URL it prints
(demo data only: Spotify login needs 127.0.0.1).

Other scripts: `npm run build` (type-check + production build), `npm run lint`.

## Skins

Open **⋯ → Skin** to switch between *Black radio* and *Y2K* (remembered in localStorage).
You can also force one with the URL: `?skin=radio` or `?skin=y2k`.

All skin differences live in [src/styles/themes.css](src/styles/themes.css) as CSS variables;
component styles in [src/styles/app.css](src/styles/app.css) only read those variables.

## Where things are

| Path | What |
|---|---|
| `src/state/radioReducer.ts` | The single store: state shape, every action, the host/steering rules |
| `src/state/RadioProvider.tsx` | Store provider, login check on load, fake playback clock, skin persistence |
| `src/state/session.ts` | Connect to Spotify via the back end, load stations, sign out |
| `src/api/client.ts` | Back-end calls (`/api/me`, `/api/sources`, logout) |
| `src/components/ConnectScreen.tsx` | Start screen: connecting, signed out, errors, demo mode |
| `src/player/SpotifyEngine.ts` | Real playback: Web Playback SDK device, our queue, back/skip history, detecting when a song ends |
| `src/player/FakeEngine.ts` | Demo-mode playback (fake songs, pretend clock) |
| `src/player/radioSync.ts` | Sends control changes (`/api/steer`, debounced) and 👍/👎/skip/back (`/api/feedback`) in order |
| `src/data/fakeData.ts` | Demo stations and songs |
| `src/lib/useRotaryKnob.ts` | Knob drag: `atan2` angle, accumulated rotation, snap on release, arrow keys |
| `src/lib/mood.ts` | Mood labels/colours, point → mood name + intensity |
| `src/components/Pager.tsx` | Two stacked screens + swipe/tap grip |
| `src/components/NowPlayingScreen.tsx` | Screen 1 |
| `src/components/RadioPanel.tsx` | Screen 2 (Station, Discovery, Mood, Surprise me, transport) |
| `src/components/MoodSheet.tsx` | Mood grid bottom sheet |

Every interaction is a typed action (with `via: 'knob' | 'tap' | 'key' | 'drag' | 'swipe'`),
so the Phase 5 study logger can wrap `dispatch` and write each one as a JSON line.

## Keyboard

- Knobs and the discovery dial: ←/→ (or ↑/↓) one step, Home/End to the ends.
- Grip / mini player: Enter or Space switches screens.
- Mood grid: Enter adds a point at the centre (or switches between two), arrows move it, Delete removes it, Esc closes.
