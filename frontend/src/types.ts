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

/** How a control was used. Kept on actions so the Phase 5 logger can record it. */
export type Via = 'knob' | 'tap' | 'key' | 'drag' | 'swipe';
