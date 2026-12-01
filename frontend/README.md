# Mood Radio — front end

React + Vite + TypeScript. Phase 1: the full UI running on fake data (no Spotify, no back end yet).

## Run

Needs Node 20+.

```bash
cd frontend
npm install
npm run dev          # http://127.0.0.1:5173
```

To try it on your phone over the same Wi-Fi: `npm run dev -- --host 0.0.0.0`, then open the "Network" URL it prints.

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
| `src/state/RadioProvider.tsx` | Store provider, fake playback clock, skin persistence |
| `src/data/fakeData.ts` | 9 fake stations, 6 fake songs (replaced in Phases 2–4) |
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
