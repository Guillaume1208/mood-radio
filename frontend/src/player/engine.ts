import type { TrackResponse } from '../api/client';
import type { Track } from '../types';

/**
 * Plays music and reports what's playing by dispatching player/* actions.
 * SpotifyEngine plays real tracks in the browser; FakeEngine powers demo mode.
 */
export interface PlaybackEngine {
  start(): Promise<void> | void;
  destroy(): void;
  /** Called from a click handler (some browsers only allow sound to start inside one). */
  togglePlay(): void;
  next(): Promise<void> | void;
  /** Like Spotify: restart the song if more than BACK_RESTART_MS has played, else go to the previous one. */
  back(): Promise<void> | void;
  /** Stop the music (e.g. when a study session ends). */
  pause(): void;
  /** Jump to a point in the current song (the progress bar). */
  seek(positionMs: number): Promise<void> | void;
  /** Pause the music while the host talks, and carry on after (unless a new song is on its way). */
  hostPause(on: boolean): void;
  /**
   * Runs just before a new song starts (skip, 👎, a request, or the last song ending): the host
   * can introduce it while it's silent. The song starts when this resolves.
   */
  announcer: ((track: Track) => Promise<void>) | null;
  /** Called inside a tap: lets browsers that block autoplay start the sound later. */
  unlockAudio(): void;
}

/** Back restarts the song instead of going back when more than this has played (like Spotify). */
export const BACK_RESTART_MS = 3000;

const NO_COVER_COLOR = '#3A3B40';

export function toTrack(t: TrackResponse): Track {
  return {
    id: t.id,
    uri: t.uri,
    title: t.title,
    artist: t.artist,
    album: t.album,
    image: t.image,
    color: NO_COVER_COLOR,
    durationMs: t.duration_ms,
    source: t.source,
    valence: t.valence,
    arousal: t.arousal,
  };
}
