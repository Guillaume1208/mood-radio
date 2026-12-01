import { FAKE_STATIONS, FAKE_TRACKS } from '../data/fakeData';
import type { Driver, MoodPoint, Session, Skin, SpotifyUser, Station, Track, Via, View } from '../types';

export interface RadioState {
  session: Session;
  view: View;
  driver: Driver;
  stations: Station[];
  stationIndex: number;
  /** 0 = All familiar … 4 = All new */
  discovery: number;
  mood: MoodPoint[];
  liked: boolean;
  playing: boolean;
  current: Track | null;
  elapsedMs: number;
  moodSheetOpen: boolean;
  menuOpen: boolean;
  skin: Skin;
  /** Position in the fake track list. Replaced by the back-end queue in Phase 4. */
  fakeIndex: number;
}

export type MoodChange = 'add' | 'move' | 'remove' | 'clear';

/**
 * Every user interaction is one action. Phase 5's study logger can wrap
 * `dispatch` and write each action (with `via`) as a JSON line.
 */
export type RadioAction =
  | { type: 'session/checking' }
  | { type: 'session/signedIn'; user: SpotifyUser; stations: Station[] }
  | { type: 'session/signedOut'; error: string | null }
  | { type: 'session/failed'; error: string }
  | { type: 'session/demo' }
  | { type: 'view/set'; view: View; via: Via }
  | { type: 'station/set'; index: number; via: Via }
  | { type: 'discovery/set'; step: number; via: Via }
  | { type: 'mood/set'; points: MoodPoint[]; change: MoodChange; via: Via }
  | { type: 'moodSheet/open' }
  | { type: 'moodSheet/close' }
  | { type: 'host/surprise' }
  | { type: 'thumb/up' }
  | { type: 'thumb/down' }
  | { type: 'transport/skip' }
  | { type: 'transport/back' }
  | { type: 'transport/toggle' }
  | { type: 'clock/tick'; ms: number }
  | { type: 'menu/open' }
  | { type: 'menu/close' }
  | { type: 'skin/set'; skin: Skin };

export const DISCOVERY_STEPS = ['All familiar', 'Mostly familiar', 'Mix', 'Mostly new', 'All new'] as const;
/** Back restarts the song instead of going back when more than this has played (like Spotify). */
const BACK_RESTART_MS = 3000;

export function createInitialState(skin: Skin): RadioState {
  return {
    session: { status: 'checking' },
    view: 'play',
    driver: 'host',
    stations: FAKE_STATIONS,
    stationIndex: 1,
    discovery: 2,
    mood: [],
    liked: false,
    playing: true,
    current: FAKE_TRACKS[0],
    elapsedMs: 0,
    moodSheetOpen: false,
    menuOpen: false,
    skin,
    fakeIndex: 0,
  };
}

function goToTrack(state: RadioState, index: number): RadioState {
  const n = FAKE_TRACKS.length;
  const i = ((index % n) + n) % n;
  return { ...state, fakeIndex: i, current: FAKE_TRACKS[i], elapsedMs: 0, liked: false };
}

export function radioReducer(state: RadioState, action: RadioAction): RadioState {
  switch (action.type) {
    case 'session/checking':
      return { ...state, session: { status: 'checking' } };
    // Real stations: "Your library" first, then the user's own playlists. Start on the library.
    case 'session/signedIn':
      return {
        ...state,
        session: { status: 'signed-in', user: action.user },
        stations: action.stations,
        stationIndex: 0,
        menuOpen: false,
      };
    case 'session/signedOut':
      return { ...state, session: { status: 'signed-out', error: action.error }, menuOpen: false };
    case 'session/failed':
      return { ...state, session: { status: 'failed', error: action.error } };
    case 'session/demo':
      return { ...state, session: { status: 'demo' }, stations: FAKE_STATIONS, stationIndex: 1 };

    case 'view/set':
      return { ...state, view: action.view };

    // Steering controls: any change hands control to the user.
    case 'station/set':
      if (action.index === state.stationIndex) return state;
      return { ...state, stationIndex: action.index, driver: 'user' };
    case 'discovery/set':
      if (action.step === state.discovery) return state;
      return { ...state, discovery: action.step, driver: 'user' };
    case 'mood/set':
      return { ...state, mood: action.points, driver: 'user' };

    case 'moodSheet/open':
      return { ...state, moodSheetOpen: true };
    case 'moodSheet/close':
      return { ...state, moodSheetOpen: false };

    // Surprise me hands control back to the host.
    case 'host/surprise':
      return { ...state, driver: 'host', moodSheetOpen: false };

    // 👍 is a toggle; liking steers, un-liking leaves the driver as it was.
    case 'thumb/up': {
      const liked = !state.liked;
      return { ...state, liked, driver: liked ? 'user' : state.driver };
    }
    // 👎 = skip + steer away + try a new direction.
    case 'thumb/down':
      return { ...goToTrack(state, state.fakeIndex + 1), driver: 'user' };

    // Plain transport sends no steering signal.
    case 'transport/skip':
      return goToTrack(state, state.fakeIndex + 1);
    case 'transport/back':
      if (state.elapsedMs > BACK_RESTART_MS) return { ...state, elapsedMs: 0 };
      return goToTrack(state, state.fakeIndex - 1);
    case 'transport/toggle':
      return { ...state, playing: !state.playing };

    case 'clock/tick': {
      if (!state.playing || !state.current) return state;
      const elapsedMs = state.elapsedMs + action.ms;
      if (elapsedMs >= state.current.durationMs) return goToTrack(state, state.fakeIndex + 1);
      return { ...state, elapsedMs };
    }

    case 'menu/open':
      return { ...state, menuOpen: true };
    case 'menu/close':
      return { ...state, menuOpen: false };
    case 'skin/set':
      return { ...state, skin: action.skin };
  }
}
