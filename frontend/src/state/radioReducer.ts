import { FAKE_STATIONS } from '../data/fakeData';
import type { Condition, Driver, MoodPoint, Session, Skin, SpotifyUser, Station, StudySession, Track, Via, View } from '../types';

export interface PlayerStatus {
  /** off = no player yet; connecting = loading the Spotify player; error = can't play at all. */
  status: 'off' | 'connecting' | 'ready' | 'error';
  /** Error code (see lib/playerMessages.ts) or a message from Spotify. */
  error: string | null;
}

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
  // Playback, as reported by the playback engine (Spotify player or the demo player).
  player: PlayerStatus;
  /** Waiting for the host's next pick (after skip, 👎 or a control change). */
  tuning: boolean;
  playing: boolean;
  current: Track | null;
  elapsedMs: number;
  moodSheetOpen: boolean;
  menuOpen: boolean;
  skin: Skin;
  /** Which controls the listener gets (study condition). */
  condition: Condition;
  /** The running (or just ended) study session; null outside a study. */
  study: StudySession | null;
  /** The host's welcome: waiting for a tap, speaking, or done (then the radio shows). */
  intro: IntroState;
  /** The host is talking (the voice buttons animate). */
  hostSpeaking: boolean;
  /**
   * The controls the host is working with, from the last Request. Null = the same as the knobs
   * and mood on screen (nothing new to send). Turning a knob or setting a mood only changes the
   * screen; the host takes the new settings when the listener presses Request.
   */
  applied: AppliedControls | null;
}

export interface AppliedControls {
  stationIndex: number;
  discovery: number;
  mood: MoodPoint[];
}

/** What the host is working with: the last request, or the screen if nothing is waiting. */
export function appliedControls(state: RadioState): AppliedControls {
  return state.applied ?? { stationIndex: state.stationIndex, discovery: state.discovery, mood: state.mood };
}

/** Which controls the listener changed since the last Request. */
export function pendingChanges(state: RadioState): { station: boolean; discovery: boolean; mood: boolean; any: boolean } {
  const a = state.applied;
  if (!a) return { station: false, discovery: false, mood: false, any: false };
  const station = a.stationIndex !== state.stationIndex;
  const discovery = a.discovery !== state.discovery;
  const mood = JSON.stringify(a.mood) !== JSON.stringify(state.mood);
  return { station, discovery, mood, any: station || discovery || mood };
}

const snapshot = (s: RadioState): AppliedControls => s.applied ?? { stationIndex: s.stationIndex, discovery: s.discovery, mood: s.mood };

export type IntroState = 'waiting' | 'speaking' | 'done';

export type MoodChange = 'add' | 'move' | 'remove' | 'clear';

/**
 * Every user interaction is one action. Phase 5's study logger can wrap
 * `dispatch` and write each action (with `via`) as a JSON line.
 *
 * Transport actions (skip, back, toggle, thumb/down) record the intent; the playback
 * engine does the actual work and reports back with player/state.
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
  /** Request: the host takes the knobs and mood as they are now. */
  | { type: 'steer/request' }
  | { type: 'moodSheet/open' }
  | { type: 'moodSheet/close' }
  | { type: 'thumb/up' }
  | { type: 'thumb/down' }
  | { type: 'transport/skip' }
  | { type: 'transport/back' }
  | { type: 'transport/toggle' }
  | { type: 'transport/seek'; positionMs: number; via: Via }
  | { type: 'player/status'; status: PlayerStatus['status']; error?: string | null }
  | { type: 'player/error'; error: string | null }
  | { type: 'player/tuning'; tuning: boolean }
  | { type: 'player/state'; current: Track | null; elapsedMs: number; playing: boolean }
  | { type: 'menu/open' }
  | { type: 'menu/close' }
  /** A Spotify ⋯ option that VibeFM doesn't have yet (logged for the study). */
  | { type: 'menu/placeholder'; item: string }
  | { type: 'skin/set'; skin: Skin }
  | { type: 'condition/set'; condition: Condition }
  | { type: 'study/start'; session: StudySession }
  | { type: 'study/end'; reason: 'timer' | 'researcher'; at: number }
  | { type: 'study/clear' }
  | { type: 'intro/set'; intro: IntroState }
  | { type: 'host/speaking'; speaking: boolean };

export const DISCOVERY_STEPS = ['All familiar', 'Mostly familiar', 'Mix', 'Mostly new', 'All new'] as const;

const NO_PLAYBACK = {
  player: { status: 'off', error: null } as PlayerStatus,
  tuning: false,
  playing: false,
  current: null,
  elapsedMs: 0,
  liked: false,
};

/** The discovery dial starts on "Mix". */
const START_DISCOVERY = 2;

/** Baseline = Spotify-DJ-like: one screen, the host always chooses, from the library. */
function applyCondition(state: RadioState, condition: Condition): RadioState {
  if (condition === 'full') return { ...state, condition };
  return { ...state, condition, view: 'play', driver: 'host', moodSheetOpen: false, stationIndex: 0, liked: false, applied: null };
}

/** Every participant starts from the same controls, whatever the last one left behind. */
function freshControls(state: RadioState): RadioState {
  return {
    ...state,
    view: 'play',
    driver: 'host',
    stationIndex: state.session.status === 'demo' ? 1 : 0,
    discovery: START_DISCOVERY,
    mood: [],
    liked: false,
    moodSheetOpen: false,
    applied: null,
  };
}

export function createInitialState(skin: Skin, condition: Condition = 'full'): RadioState {
  return {
    session: { status: 'checking' },
    view: 'play',
    driver: 'host',
    stations: FAKE_STATIONS,
    stationIndex: 1,
    discovery: START_DISCOVERY,
    mood: [],
    ...NO_PLAYBACK,
    moodSheetOpen: false,
    menuOpen: false,
    skin,
    condition,
    study: null,
    intro: 'waiting',
    hostSpeaking: false,
    applied: null,
  };
}

export function radioReducer(state: RadioState, action: RadioAction): RadioState {
  switch (action.type) {
    case 'session/checking':
      return { ...state, session: { status: 'checking' } };
    // Real stations: "Your library" first, then the user's own playlists. Start on the library.
    case 'session/signedIn':
      return applyCondition({
        ...state,
        ...NO_PLAYBACK,
        session: { status: 'signed-in', user: action.user },
        stations: action.stations,
        stationIndex: 0,
        applied: null,
        menuOpen: false,
      }, state.condition);
    case 'session/signedOut':
      return { ...state, ...NO_PLAYBACK, session: { status: 'signed-out', error: action.error }, menuOpen: false };
    case 'session/failed':
      return { ...state, session: { status: 'failed', error: action.error } };
    case 'session/demo': {
      const demo = { ...state, ...NO_PLAYBACK, session: { status: 'demo' } as Session, stations: FAKE_STATIONS, stationIndex: 1 };
      return applyCondition(demo, state.condition);
    }

    case 'view/set':
      return { ...state, view: action.view };

    // Steering controls: any change hands control to the user.
    case 'station/set':
      if (action.index === state.stationIndex) return state;
      return { ...state, stationIndex: action.index, applied: snapshot(state) };
    case 'discovery/set':
      if (action.step === state.discovery) return state;
      return { ...state, discovery: action.step, applied: snapshot(state) };
    case 'mood/set':
      return { ...state, mood: action.points, applied: snapshot(state) };
    case 'steer/request':
      return { ...state, applied: null, driver: 'user' };

    case 'moodSheet/open':
      return { ...state, moodSheetOpen: true };
    case 'moodSheet/close':
      return { ...state, moodSheetOpen: false };

    // 👍 is a toggle; liking steers, un-liking leaves the driver as it was.
    case 'thumb/up': {
      const liked = !state.liked;
      return { ...state, liked, driver: liked ? 'user' : state.driver };
    }
    // 👎 = skip + steer away + try a new direction (the engine does the skip).
    case 'thumb/down':
      return { ...state, driver: 'user' };

    // Plain transport sends no steering signal; the engine reports the result.
    case 'transport/skip':
    case 'transport/back':
    case 'transport/toggle':
    case 'transport/seek':
      return state;

    case 'player/status':
      return { ...state, player: { status: action.status, error: action.error ?? null } };
    case 'player/error':
      return { ...state, player: { ...state.player, error: action.error } };
    case 'player/tuning':
      return action.tuning === state.tuning ? state : { ...state, tuning: action.tuning };
    case 'player/state': {
      const changed = action.current?.uri !== state.current?.uri;
      if (!changed && action.elapsedMs === state.elapsedMs && action.playing === state.playing) return state;
      return {
        ...state,
        current: action.current,
        elapsedMs: action.elapsedMs,
        playing: action.playing,
        // A new song starts un-liked, and a song that plays clears an old error.
        liked: changed ? false : state.liked,
        player: changed ? { ...state.player, error: null } : state.player,
      };
    }

    case 'menu/open':
      return { ...state, menuOpen: true };
    case 'menu/close':
      return { ...state, menuOpen: false };
    case 'menu/placeholder':
      return state;
    case 'skin/set':
      return { ...state, skin: action.skin };

    case 'condition/set':
      if (state.study && !state.study.endedAt) return state; // locked while a session runs
      return applyCondition(state, action.condition);
    case 'study/start':
      // Each participant hears the host's welcome.
      return applyCondition(
        { ...freshControls(state), study: action.session, menuOpen: false, intro: 'waiting' },
        action.session.condition,
      );
    case 'study/end':
      if (!state.study || state.study.endedAt) return state;
      return { ...state, study: { ...state.study, endedAt: action.at, endReason: action.reason }, moodSheetOpen: false };
    case 'study/clear':
      return { ...state, study: null };
    case 'intro/set':
      return state.intro === action.intro ? state : { ...state, intro: action.intro, menuOpen: false };
    case 'host/speaking':
      return state.hostSpeaking === action.speaking ? state : { ...state, hostSpeaking: action.speaking };
  }
}
