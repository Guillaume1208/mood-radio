export type View = 'play' | 'radio';
export type Driver = 'host' | 'user';
export type Skin = 'radio' | 'y2k';

/** A playable song. `image` is null for fake data; a placeholder cover is drawn from `color`. */
export interface Track {
  id: string;
  uri: string;
  title: string;
  artist: string;
  album: string;
  image: string | null;
  color: string;
  durationMs: number;
  /** For the study log: picked from the station or new to the listener, and its mood point. */
  source?: 'station' | 'new';
  valence?: number | null;
  arousal?: number | null;
}

/** full = all VibeFM controls; baseline = Spotify-DJ-like (back, play/pause, skip, Surprise me). */
export type Condition = 'full' | 'baseline';

/** One study session, set up by the researcher in the ⋯ menu. */
export interface StudySession {
  participant: string;
  sessionId: string;
  condition: Condition;
  startedAt: number;
  /** null = no time limit */
  durationMs: number | null;
  endedAt: number | null;
  endReason: 'timer' | 'researcher' | null;
}

/** A source playlist ("station"). Index 0 is always the user's library. */
export interface Station {
  id: string;
  name: string;
  image: string | null;
  color: string;
  isLibrary?: boolean;
}

/**
 * A point on the mood grid. x and y are in -1..1.
 * x = valence (unpleasant → pleasant). Screen y grows downward, so arousal = -y.
 */
export interface MoodPoint {
  x: number;
  y: number;
}

export interface SpotifyUser {
  name: string;
  /** null when Spotify didn't report the account type. Playback (Phase 3) needs Premium. */
  premium: boolean | null;
}

/**
 * Connection to Spotify. `error` is a short code (see ConnectScreen for the messages):
 * back-end login errors (denied, not_registered, …), session_expired, or unreachable.
 */
export type Session =
  | { status: 'checking' }
  | { status: 'signed-out'; error: string | null }
  | { status: 'failed'; error: string }
  | { status: 'signed-in'; user: SpotifyUser }
  | { status: 'demo' };

/** How a control was used. Kept on actions so the Phase 5 logger can record it. */
export type Via = 'knob' | 'tap' | 'key' | 'drag' | 'swipe' | 'scroll';
