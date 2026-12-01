# Mood Radio: build brief for vibe coding

> **How to use this document**
> Give this whole file to Claude (or another coding assistant) at the start of a session, then ask for one phase at a time (see section 9). It contains everything needed: the idea, the metaphor, every control and interaction, the visual style, the Spotify limits we already found, the architecture and a step-by-step build plan.
>
> **Interactive mockups:** https://claude.ai/artifact/8Bz7hZkdFYGAQtFLP7fkSK
> The "Radio flow (for the team)" tab has the 10-step flow plus the two "Try it" prototypes (black radio skin on top, Y2K skin underneath). Screenshot boards from it and attach them to Claude when building the UI.

---

## 1. What we are building

**Mood Radio** is a music-listening web app for an HCI course project. It plays music from the listener's own Spotify account, picked by an AI "radio host". The listener can let the host decide everything or steer it with a few physical-feeling controls: knobs, a needle dial, a mood button and thumbs.

**Research question.** Spotify DJ gives almost no control: you can only skip or ask for "something different". We test whether we can add more steering controls while keeping the experience **lightweight and fun**, not just whether people feel more agency. So the aesthetics and the "feel" of the controls are part of what we study.

**What we compare.** A Spotify-DJ-like baseline (skip, play/pause, back, Surprise me only) against the full Mood Radio controls.

---

## 2. The metaphor: a radio host, not a DJ

We are **not** using the DJ metaphor. The app is a **radio host who tunes in to what you want.**

- A radio is something you **tune**: you turn a knob to find a station, and a needle moves along a dial. Our controls work the same way: you tune the host toward your playlist, how new you want the music to be, and your mood.
- The **host** runs the show. When you're not touching anything, the host chooses (shown as "HOST IS CHOOSING" with a red on-air light). As soon as you turn a knob or press 👍/👎, you're steering ("YOU ARE STEERING"). Pressing **Surprise me** hands control back to the host.
- The result is a **personal, well-fitted listening session**: the host keeps choosing, but always inside the frequency you tuned it to. This is the improvement over Spotify DJ, where you can only skip and hope.
- **Vocabulary used in the UI and code:**
  - Station = a source playlist (your library or one of your own playlists)
  - Discovery = familiar ↔ new
  - Mood = a point on an emotion grid
  - On air = the host is choosing

---

## 3. Controls (final set) and what each one does

| Control | Looks like | What it does | Notes |
|---|---|---|---|
| **Play / pause, back, skip** | Hardware buttons | Same as Spotify DJ. Skip is neutral: no steering signal. | Kept from the original so the baseline is fair. |
| **👍** (no label) | Hardware button with a blue light | Marks the current song as a good example and **steers toward it**. Switches to "You are steering". | Toggle: the light stays on while liked. |
| **👎** (no label) | Hardware button | **Skip + steer away + try a new direction.** This replaces the old "die/randomize" idea. Switches to "You are steering". | Different from plain skip, which sends no signal. |
| **Station knob** | Big round knob | Turn to pick the source: *Your library* first, then each of the user's own playlists. The playlist row on the screen slides under a fixed selection frame. **45° of rotation = one station**; it snaps on release. Tapping a cover or using the arrow keys also works. | No dots and no indicator line on the knob; the screen shows where you are. |
| **Discovery dial + knob** | Backlit horizontal scale with a red needle, plus a smaller knob to its right | Familiarity in **5 steps**: All familiar · Mostly familiar · Mix · Mostly new · All new. Turn the knob (**40° per step**) or drag the needle. | "Familiar" = tracks already in the chosen station or library; "new" = tracks not in it. |
| **Mood button** | Wide pill button: a glowing lamp in the mood colour(s), the label "MOOD", the mood name(s) and a small 2D-grid symbol | Tap to open the **mood grid** (a bottom sheet). | The lamp splits into two colours when two moods are blended. |
| **Mood grid** | 2D square with a colour field | **x = unpleasant → pleasant (valence), y = calm → energetic (arousal)**; distance from the centre = intensity. Tap to place a point and drag to move it. **Up to 2 points** to blend moods. Clear removes them; Done closes the sheet. | Based on Russell's Affect Grid / circumplex. The colours are drawn on the grid; there are no labels outside it. |
| **Surprise me** | Pill button with a red on-air light | Hands control to the host ("HOST IS CHOOSING"). Any knob, the dial, the mood grid or 👍/👎 takes control back. | This is our version of the DJ "hand-off" mode. |
| **Host voice button** | Small silver round button with sound-wave bars | Plays a very short spoken intro or comment from the host (optional TTS). | **No AI text on screen.** The voice is optional; build it last. |

**Mood labels by angle** (0° = pleasant, measured anticlockwise):

| Angle | Label | Colour |
|---|---|---|
| 0° | Happy | #F5C542 |
| 45° | Excited | #F08A3C |
| 90° | Energetic | #FF7A59 |
| 135° | Angry | #D93A4A |
| 180° | Tense | #9B5DE5 |
| 225° | Sad | #4E6BB5 |
| 270° | Calm | #3FA7C4 |
| 315° | Relaxed | #4CC38A |

- If the point is within 0.12 of the centre, the mood is "Neutral".
- Intensity = distance from the centre, mapped to 1–5.

**Removed on purpose** (don't add these back):
- the die/randomize button
- an "Up next" list
- on-screen AI explanations
- labels on the thumbs
- dropdown menus

---

## 4. Screens and interactions

The app has **two screens**, like Spotify DJ's full-screen player.

### Screen 1: Now playing (full screen)
From top to bottom:
1. Top bar: a chevron (close), the title "MOOD RADIO", and ⋯ (more).
2. A big cover image (album art) in a framed display.
3. Radio display (dark screen, glowing dot-matrix text):
   - the status line with its light (HOST IS CHOOSING or YOU ARE STEERING) and the station name
   - the song title and artist
   - a segmented progress bar and the elapsed / total times
   - the host voice button
4. Button row: 👎 · back · **play/pause (bigger)** · skip · 👍. Small lights above play (green) and 👍 (blue).
5. Bottom: a silver grip labelled **RADIO PANEL**. **Swipe up (or tap) to open screen 2.**

### Screen 2: Radio panel (slides up over screen 1)
1. Top: the **mini player** (grip, small cover, "TITLE · ARTIST", ⋯). Swipe down or tap it to go back. Tapping ⋯ must not trigger the swipe.
2. **Stations display:** the status line and "STATION 04 / 09", the station name in large glowing text, and a horizontal row of playlist covers under a fixed glowing frame. The **STATION knob** sits centred right below it, with "PREV/NEXT" turn hints.
3. **Discovery:** the needle dial, with the **DISCOVERY knob** on its right.
4. **Mood button** (wide) + **Surprise me** (square-ish).
5. Play controls: back · play/pause · skip, with the host voice button at the bottom right.

**Swipe mechanics:**
- The two screens are stacked vertically.
- Dragging the grip moves them with your finger.
- When you release:
  - a drag of more than 60 px switches screens
  - a drag under 6 px counts as a tap, which also switches
  - otherwise it snaps back
- Animation: 0.35 s ease-out.

**The 10-step flow shown in the mockup:**
1. Now playing (host choosing)
2. Swiping up
3. Panel open
4. Turning the station knob
5. Turning discovery to "All new"
6. Tapping Mood: the grid opens with 1 point
7. Adding a 2nd point to blend
8. The lamp shows both colours
9. Surprise me: the host is back on air
10. Swipe down and 👍 a song

---

## 5. Visual style

Two skins share the same layout. **Build the black radio skin first.** Put all colours in CSS variables or a theme object so the Y2K skin is just a theme swap.

### A. Black hi-fi radio (main)
- **Panel:** near-black gradient (#111215 → #050506), with thin brushed-silver rails down the left and right edges.
- **Screens (glass):** near-black blue (#0B1822 → #020304) inside a thick glossy black bezel, with a faint diagonal glare.
- **Display text:** dot-matrix font (**Doto**, with **VT323** as a fallback), colour #8BEAFF with a glow (`text-shadow: 0 0 4px rgba(90,210,255,.85), 0 0 12px rgba(40,160,255,.4)`), uppercase.
- **Discovery dial:** backlit blue scale (#1B6FA8 → #08243C), light-blue tick marks and labels, and a red needle (#FF4A3A) with a glow.
- **Knobs:**
  - a dark ridged outer edge (`repeating-conic-gradient`) that **rotates**
  - a fixed polished silver ring (`conic-gradient`)
  - a black brushed face with a fixed sheen
- **Buttons:** raised black rectangles (radius 7 px) with a top highlight and a hard drop shadow; icons in #C9CDD4.
- **Status lights:** play = #4CE38A, 👍 = #8BEAFF, on air = #FF5A3C. Off = #2A2B2F.
- **Panel labels:** Inter 600, 9 px, letter-spacing 0.22em, #9DA3AE (STATION, DISCOVERY, MOOD).
- **Mood grid sheet:** dark bottom sheet with the coloured grid (radial gradients of the 8 mood colours at the matching edges and corners).

### B. Y2K futurism (alternative skin)
Inspired by early-2000s media-player skins, translucent plastic gadgets, chrome and bubbles. Same layout and behaviour as skin A; only the theme changes.

- **Feel:** glossy, soft, bubbly, optimistic. Translucent periwinkle and ice-blue plastic, chrome accents, blobby shapes, nothing sharp or flat.
- **Background:**
  - Base: `linear-gradient(180deg, #EEF2FF 0, #C9D4FF 50%, #B4C2FA 100%)`.
  - Soft colour glows on top: white at the top left, lilac `rgba(170,140,255,.55)` at the right, sky blue `rgba(120,200,255,.65)` at the bottom left.
  - 2–4 decorative **bubbles** behind the controls (`pointer-events: none`): `radial-gradient(circle at 32% 28%, rgba(255,255,255,.95) 0, rgba(255,255,255,.35) 18%, rgba(160,190,255,.25) 55%, rgba(110,140,240,.45) 100%)`.
  - No silver side rails.
- **Plastic frames** (around the screens, cover and needle dial):
  - Background `linear-gradient(180deg, #E6EBFF 0, #A9B6FA 30%, #7C8DEB 70%, #6677DC 100%)`.
  - Shadow `inset 0 2px 1px rgba(255,255,255,.95), inset 0 -3px 6px rgba(40,50,160,.35), 0 10px 22px rgba(60,70,170,.35), 0 0 0 1px rgba(70,80,190,.55)`.
  - **Blobby asymmetric corners**: `border-radius: 30px 30px 40px 40px / 26px 26px 44px 44px` for the main screens; 26 px for the dial.
- **Screens (glass inside the frames):**
  - Deep blue: `linear-gradient(160deg, #0A1446 0, #071033 55%, #040A22 100%)`.
  - Faint swirls: a violet glow at the top left, `rgba(150,110,255,.28)`, and a cyan glow at the bottom right, `rgba(60,170,255,.30)`.
  - Rounded blobby corners to match the frame. Display text stays the glowing cyan dot-matrix from skin A.
- **Buttons:** round bubbles or pills (`border-radius: 999px`).
  - Background `radial-gradient(90% 55% at 50% 12%, rgba(255,255,255,.95) 0, rgba(255,255,255,0) 70%), linear-gradient(180deg, #F2F5FF 0, #C3CDFA 45%, #8D9DEB 100%)`.
  - Border `1px solid #5B69D2`; shadow `inset 0 -3px 5px rgba(60,70,190,.35), 0 4px 10px rgba(60,70,170,.35)`.
  - Icons #2B3796.
  - Sizes: transport buttons 54 px circles, play 68 px circle. Mood and Surprise me are pills.
  - 👍 icon turns #0A7BFF when liked; the Surprise me icon turns #D9145B when the host is on air.
- **Knobs:**
  - Ridged edge `repeating-conic-gradient(#7484E6 0deg 3deg, #C7D0FF 3deg 6deg)`; it rotates.
  - Fixed silver chrome ring, same as skin A.
  - **Glass-orb face** `radial-gradient(circle at 34% 26%, #FFFFFF 0, rgba(255,255,255,0) 26%), radial-gradient(circle at 50% 60%, #A8E4FF 0, #4D8CF5 45%, #2A3FB8 100%)`.
  - Soft blue drop shadow.
- **Status lights:** same "on" colours as skin A. When off, they're pale periwinkle #AEB8EE instead of dark grey.
- **Text and labels:**
  - **Michroma** (Google Fonts), regular, letter-spacing 0.14–0.22em, deep blue #2E3A9C / #1D2A8C, for STATION, DISCOVERY, MOOD, the "MOOD RADIO" title and the RADIO PANEL grip.
  - Text that sits on light plastic (mood names on the Mood button, song on the mini player) is #1D2A8C with no glow.
- **Mini player / RADIO PANEL grip:**
  - Glossy white-lilac plastic `linear-gradient(180deg, rgba(255,255,255,.92) 0, rgba(214,222,255,.92) 60%, rgba(185,198,255,.92) 100%)`.
  - Top corners 28 px, with a white top edge.
- **Mood grid sheet:** periwinkle gradient `linear-gradient(180deg, #8E9DF0 0, #5B6CD8 40%, #3A4AB8 100%)`, 34 px top corners, a white top edge, and a white Done button with #2B3796 text.
- **Cover image:** follows the blobby corner shape of its frame.
- **Things to avoid in this skin:**
  - Flat matte surfaces or sharp square corners.
  - Brand logos from the reference images.
  - Copyrighted characters.

**Tip for coding:** define both skins as two theme objects, or two sets of CSS variables (`[data-skin="radio"]` and `[data-skin="y2k"]`), and put a hidden switch in the settings (⋯) menu so you can compare them or use either one in the study.

**Accessibility:**
- Every knob is a focusable `button` that responds to the arrow keys and has an `aria-label` stating its current value.
- The dial uses `role="slider"` with `aria-valuetext`.
- Tap targets are at least 44 px.

---

## 6. Spotify Web API: what we can and can't use (Development Mode, tested Nov 2026)

**Available:**
- Up to **5 users** in Development Mode; add each tester's Spotify account in the developer dashboard. The **app owner needs Premium**.
- **Search:** works, but `limit` must be **≤ 10** (50 returns a 400 error).
- The user's **own playlists** and their contents via `GET /playlists/{id}/items`. In that response the track is at `items[].item`.
- **Liked songs** (`/me/tracks`) and **recently played**; here the track is at `items[].track`.
- **Playback control** and the **Web Playback SDK** (browser player; needs Premium).
  - The browser must have **protected-content playback (DRM / Widevine)** turned on, or the player fails with "Failed to initialize player". Microsoft Edge works out of the box; in Chrome allow "protected content"; VS Code's built-in browser can't play. (Found Dec 2026.)

**Blocked or missing (don't build on these):**
- Recommendations, audio features, related artists, browse/featured, and batch endpoints.
- **No `genres` and no `popularity`** fields.
- Searching for playlists returns `null`s.
- **We can't clear the Spotify queue.** We keep **our own queue in the back end** and start one track at a time with `PUT /me/player/play` and `{ "uris": [uri] }` on our Web Playback SDK device.

**Scopes:**
- `user-read-private`
- `user-read-email`: not used by our code, but the Web Playback SDK rejects tokens without it (found Dec 2026). We never store the email.
- `user-library-read`
- `playlist-read-private`
- `user-read-recently-played`
- `streaming`
- `user-read-playback-state`
- `user-modify-playback-state`

**Redirect URI for local development:** `http://127.0.0.1:8000/callback`. Spotify allows loopback IPs; don't use `localhost`.

---

## 7. Architecture

> **Decision (Dec 2026): the curator runs on a free local model (Ollama), split into two small jobs.** It must be 100% free (hosted APIs and Last.fm need payment). Small local models are unreliable at picking songs directly, so instead: (1) the model **labels** every station song once with mood words + genres chosen from fixed lists, saved to disk, and a word→valence/arousal table (`backend/app/moods.py`) places songs on the mood grid, so familiar picks need no model call; (2) the model **scouts** new songs, which Spotify search verifies (invented songs are dropped). Pool, known/new mix, resolver, queue, 👍/👎 and host mode below are unchanged. Setup and details: `backend/README.md`.

```
Browser (React + Vite)                 Back end (Python FastAPI)                 Outside services
┌───────────────────────┐   REST      ┌──────────────────────────────┐          ┌──────────────┐
│ Screen 1 / Screen 2    │ ─────────▶ │ /auth  (Spotify OAuth)        │ ───────▶ │ Spotify API  │
│ Controls → state       │            │ /api/sources                  │          └──────────────┘
│ Web Playback SDK player│ ◀───────── │ /api/steer   /api/next        │          ┌──────────────┐
│ Event logger           │            │ Curator (LLM) + Resolver      │ ───────▶ │ LLM (local    │
└───────────────────────┘            │ Session queue + event log     │          │ Ollama or API)│
                                       └──────────────────────────────┘          └──────────────┘
```

**How a song gets chosen:**
1. **Candidate pool.** Load the tracks of the selected station (playlist or liked songs). Keep the title, artist, album, URI and image.
2. **Curator (LLM).** Send the controls plus a small sample of the pool plus recent history. The LLM returns a strict JSON list of about 5 picks, each marked `known` (from the pool) or `new` (not in the pool).
   - Use a local model through **Ollama** (free) or a hosted model through an OpenAI-compatible client.
   - Keep the provider swappable behind one function.
3. **Familiarity mix.** The discovery step sets the ratio of known to new picks:
   - 0 = 100/0
   - 1 = 75/25
   - 2 = 50/50
   - 3 = 25/75
   - 4 = 0/100
4. **Resolver.**
   - `known` picks: take the URI straight from the pool.
   - `new` picks: call `/search?type=track&q=track:{title} artist:{artist}&limit=5`, keep the first close match, and drop any pick that is already in the pool.
5. **Queue.** The back end keeps its session queue. When the front end asks for `/api/next`, it gets the next URI and plays it on the SDK device. Refill when fewer than 2 are left.
6. **Feedback:**
   - 👍 adds the song to the "steer toward" list sent to the LLM.
   - 👎 adds it to "steer away", marks "try a new direction", and **refills the queue right away**.
   - Skip sends no signal.
   - Any control change also refills the queue.

**Host mode (Surprise me):** the LLM gets the same request without the user's mood and discovery settings. It may pick its own mood or discovery for variety but stays within the user's library.

**Example request to the LLM** (system prompt summary): *"You are a radio host curating a personal listening session. Return ONLY JSON."*
```json
{
  "station": "Late-night drives",
  "discovery_step": 3,
  "mood": [{"label": "Excited", "valence": 0.55, "arousal": 0.55, "intensity": 4},
           {"label": "Happy", "valence": 0.7, "arousal": -0.15, "intensity": 4}],
  "steer_toward": [{"title": "Song A", "artist": "Artist A"}],
  "steer_away": [{"title": "Song B", "artist": "Artist B"}],
  "new_direction": false,
  "recently_played": ["Song C — Artist C", "Song D — Artist D"],
  "pool_sample": [{"title": "…", "artist": "…"}],
  "want": {"known": 1, "new": 4}
}
```
**Expected response:**
```json
{ "picks": [ {"title": "…", "artist": "…", "known": true}, {"title": "…", "artist": "…", "known": false} ] }
```
Validate it with a schema (Pydantic). If the JSON is invalid, retry once, then fall back to random pool tracks.

**Back-end endpoints (suggested):**

| Method | Path | Purpose |
|---|---|---|
| GET | `/auth/login` | Redirect to Spotify login. |
| GET | `/callback` | OAuth callback; store the tokens in the server session. |
| GET | `/api/token` | Short-lived access token for the Web Playback SDK. |
| GET | `/api/sources` | `[{id:"library", name:"Your library"}, …own playlists]` with images. |
| POST | `/api/steer` | Body: `{station, discovery, mood[], driver}`; rebuilds the queue. |
| POST | `/api/feedback` | Body: `{type:"like"|"unlike"|"dislike"|"skip"|"back", uri}`. |
| GET | `/api/next` | Returns the next `{uri, title, artist, image, duration_ms}`. |
| POST | `/api/log` | Study event logging (see below). |

**Front-end state (single store):**
```ts
{
  view: 'play' | 'radio',
  driver: 'host' | 'user',
  stationIndex: number,
  discovery: 0..4,
  mood: { x: number, y: number }[],   // x, y in -1..1; screen y grows downward, arousal = -y
  liked: boolean,
  playing: boolean,
  current: Track | null,
  moodSheetOpen: boolean
}
```

**Study logging.** Log every interaction with a timestamp and participant ID:
- knob turns (from → to)
- dial changes
- mood points added, moved or cleared
- 👍 / 👎 / skip / back / play-pause
- Surprise me
- swipes between screens
- time spent on each screen

Save as JSON lines on the back end. This is our data for the agency and fun analysis.

---

## 8. Security and teamwork rules

- **Never commit the Spotify Client Secret** or paste it into shared docs or chats. Share it privately.
- Put secrets in `.env`; commit a `.env.example` with empty values.
- Make sure `.gitignore` contains `.env`, `.cache`, `samples/`, `glossary/`, `node_modules/`, `.venv/` and any study logs.
- Don't put personal info (emails, real listening history) in shared files or screenshots. Use placeholders.
- Use one GitHub repo with two folders, `frontend/` and `backend/`. Work on feature branches with small PRs, and let each person own one phase at a time.

---

## 9. Step-by-step build plan

**Should we start with plain HTML?** A single HTML file is fine for a one-hour test of how a knob feels. But build the real thing **front-end first with fake data, in React + Vite**: it's just as fast to vibe code, and the knob, swipe and state logic grows fast, so starting in React avoids a rewrite. Spotify and the LLM come in later phases.

**Phase 0: Setup **
1. Create the repo with the `frontend/` and `backend/` folders, plus `.gitignore` and `.env.example`.
2. `npm create vite@latest frontend -- --template react-ts`
3. Back end: Python 3.12 venv, then `pip install fastapi uvicorn python-dotenv httpx pydantic`.

**Phase 1: UI with fake data.** This is the most important phase for the study.
1. Build screen 1 and screen 2 to match the mockup (black skin), using a fake list of 6 songs and 9 stations.
2. Make the **Station knob** work: pointer drag, rotation from `atan2`, accumulate the angle, 45° per station, snap on release, arrow keys.
3. Make the **Discovery knob + needle dial** work: 40° per step, a draggable needle, 5 steps.
4. Build the **Mood button + mood grid sheet**: tap or drag up to 2 points, colour the lamp, Clear, Done.
5. Add the thumbs, transport buttons, Surprise me and the host/steering status logic.
6. Add the **swipe between screens.**
7. Put the theme tokens in CSS variables, then add the Y2K skin as a second theme.

**Phase 2: Spotify login and data**
1. Add the OAuth flow in FastAPI, store tokens and refresh them.
2. `/api/sources`: liked songs ("Your library") plus the user's own playlists, with covers.
3. Show the real stations and covers in the station row.

**Phase 3: Playback **
1. Add the Web Playback SDK in the browser and register the device.
2. Play one track by URI. Connect play/pause, skip and back.
3. Show the real cover, title, artist, progress and duration.

**Phase 4: Curator and queue**
1. Load the candidate pool, write the LLM prompt and JSON schema, and build the resolver through search (limit ≤ 10).
2. Build the session queue, refill rules, and the 👍/👎/steer effects.
3. Add host mode (Surprise me).

**Phase 5: Study features**
1. Add the event logger, participant ID, a baseline-mode switch (DJ-like controls only), and a session timer.

**Phase 6: Polish (optional)**
1. Host voice button (short TTS clip), small animations, and better error states (no Premium, no active device, empty playlist).

---

## 10. Ready-to-paste prompts for Claude

**Start of the session:**
> I'm building "Mood Radio", a web app for an HCI study. The full brief is below. Read it fully, then do **Phase 1 step 1 only**: set up the React + Vite (TypeScript) front end and build Screen 1 and Screen 2 with fake data, matching the black radio skin. Use CSS variables for all colours. No Spotify or back end yet. Explain how to run it.
> *(paste this whole document, plus screenshots of the mockup boards)*

**For each next step:**
> Next: Phase 1 step 2, the Station knob. Rotation from pointer angle (`atan2`), accumulate the angle, 45° per station, snap on release, arrow keys, `aria-label` with the current station. The station row slides under the fixed frame. Don't change other components.

**Tips:**
- Ask for **one step at a time**, run it, then continue.
- If something breaks, paste the exact error and the file.
- When a step works, commit it before asking for the next one.
- Keep this brief in the repo as `BRIEF.md` so every new chat can be given it again.

---

## 11. Done checklist (for the study prototype)

- [ ] Both screens match the mockup; swiping works, and tapping the grip works too.
- [ ] The Station knob changes the playlist; the row slides and snaps.
- [ ] The Discovery knob and needle set 5 steps, and they really change the known/new mix.
- [ ] The mood grid supports up to 2 points; the lamp and names update; the picks reflect the mood.
- [ ] 👍 steers toward, 👎 skips and steers away, skip is neutral.
- [ ] Surprise me switches to host mode; any control switches back to "You are steering".
- [ ] Real playback from the user's own library and playlists through the Web Playback SDK.
- [ ] Every interaction is logged with a timestamp and participant ID.
- [ ] Baseline mode (DJ-like controls only) can be switched on for the comparison.
- [ ] No secrets or personal data in the repo.
