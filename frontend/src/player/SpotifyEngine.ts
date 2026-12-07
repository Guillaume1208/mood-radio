import type { Dispatch } from 'react';
import { api, ApiError } from '../api/client';
import type { RadioAction } from '../state/radioReducer';
import type { Track } from '../types';
import { BACK_RESTART_MS, toTrack, type PlaybackEngine } from './engine';
import { drmStatus, loadSpotifySdk, type SdkPlaybackState, type SdkPlayer, type SdkTrack } from './spotifySdk';

const PLAYER_NAME = 'VibeFM';
const VOLUME = 0.8;
const POLL_MS = 1000;
/** After asking for a song, ignore reports about other songs for this long (the old one may still report in). */
const LOAD_TIMEOUT_MS = 10_000;
const HISTORY_MAX = 50;

/**
 * Real playback through Spotify's Web Playback SDK. The browser becomes a Spotify
 * device called "VibeFM"; the back end starts one track at a time on it
 * (/api/play), because we keep our own queue (/api/next) instead of Spotify's.
 */
export class SpotifyEngine implements PlaybackEngine {
  private readonly dispatch: Dispatch<RadioAction>;
  /** Runs before asking for the next song (sends pending control changes). */
  private readonly beforeNext: () => Promise<void>;
  private player: SdkPlayer | null = null;
  private deviceId: string | null = null;
  private current: Track | null = null;
  /** Songs before the current one (for back), and songs we went back over (for skip). */
  private history: Track[] = [];
  private forward: Track[] = [];
  /** The track we asked Spotify to play. Null when nothing of ours is playing. */
  private expectedUri: string | null = null;
  private loadingSince = 0;
  private lastPositionMs = 0;
  private busy = false;
  private destroyed = false;
  private pollTimer: number | undefined;
  private playing = false;
  /** The host paused the music to talk; it carries on when the host is done. */
  private pausedForHost = false;
  announcer: ((track: Track) => Promise<void>) | null = null;

  constructor(dispatch: Dispatch<RadioAction>, beforeNext: () => Promise<void>) {
    this.dispatch = dispatch;
    this.beforeNext = beforeNext;
  }

  async start(): Promise<void> {
    this.dispatch({ type: 'player/status', status: 'connecting' });
    try {
      await loadSpotifySdk();
    } catch {
      this.fail('sdk_load_failed');
      return;
    }
    if (this.destroyed || !window.Spotify) return;

    const player = new window.Spotify.Player({
      name: PLAYER_NAME,
      volume: VOLUME,
      getOAuthToken: (cb) => {
        api
          .token()
          .then((t) => cb(t.access_token))
          .catch((e: unknown) => this.fail('token_failed', e instanceof ApiError ? e.message : undefined));
      },
    });
    this.player = player;

    player.addListener('ready', ({ device_id }) => {
      this.deviceId = device_id;
      this.dispatch({ type: 'player/status', status: 'ready' });
    });
    player.addListener('not_ready', () => {
      this.deviceId = null; // the SDK reconnects by itself and fires 'ready' again
      this.dispatch({ type: 'player/status', status: 'connecting' });
    });
    // Keep Spotify's own wording: it's what tells us what actually went wrong.
    player.addListener('initialization_error', ({ message }) => void this.explainInitError(message));
    player.addListener('authentication_error', ({ message }) => this.fail('sdk_auth_failed', message));
    player.addListener('account_error', ({ message }) => this.fail('premium_required', message));
    player.addListener('playback_error', ({ message }) =>
      this.dispatch({ type: 'player/error', error: message || 'playback_failed' }),
    );
    player.addListener('autoplay_failed', () => this.report(this.lastPositionMs, false));
    player.addListener('player_state_changed', (s) => this.onState(s));

    const connected = await player.connect();
    if (this.destroyed) return;
    if (!connected) {
      this.fail('connect_failed');
      return;
    }
    this.pollTimer = window.setInterval(() => void this.poll(), POLL_MS);
  }

  destroy(): void {
    this.destroyed = true;
    window.clearInterval(this.pollTimer);
    this.player?.disconnect();
    this.player = null;
    this.deviceId = null;
  }

  togglePlay(): void {
    const player = this.player;
    if (!player) return;
    // Inside the click: lets browsers that block autoplay start the sound.
    void player.activateElement?.();
    if (!this.current) void this.next();
    else if (!this.expectedUri) void this.replay(this.lastPositionMs);
    else void player.togglePlay();
  }

  pause(): void {
    if (this.expectedUri) void this.player?.pause();
  }

  unlockAudio(): void {
    void this.player?.activateElement?.();
  }

  hostPause(on: boolean): void {
    if (on) {
      if (this.playing && this.expectedUri && !this.loadingSince) {
        this.pausedForHost = true;
        void this.player?.pause();
      }
      return;
    }
    // A new song is on its way (busy): it starts by itself, so don't bring the old one back.
    if (this.pausedForHost && !this.busy) void this.player?.resume();
    this.pausedForHost = false;
  }

  async next(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      let track = this.forward.pop();
      if (!track) {
        // The host may need a moment (e.g. right after 👎): say so on the display.
        this.dispatch({ type: 'player/tuning', tuning: true });
        await this.beforeNext();
        track = toTrack(await api.next());
      }
      // The host may introduce it first (the old song is paused or over by now).
      if (this.announcer) {
        if (this.playing && this.expectedUri) void this.player?.pause();
        this.dispatch({ type: 'player/tuning', tuning: false });
        await this.announcer(track);
      }
      await this.play(track, true);
    } catch (e) {
      this.reportError(e);
    } finally {
      this.busy = false;
      this.dispatch({ type: 'player/tuning', tuning: false });
    }
  }

  async back(): Promise<void> {
    // Ask the player for the exact position: the display's copy can be up to a poll behind.
    const live = this.expectedUri && !this.loadingSince ? await this.player?.getCurrentState() : null;
    const position = live?.position ?? this.lastPositionMs;
    if (position > BACK_RESTART_MS) await this.restart();
    else await this.previous();
  }

  private async previous(): Promise<void> {
    if (this.busy) return;
    const previous = this.history.pop();
    if (!previous) {
      await this.restart();
      return;
    }
    this.busy = true;
    try {
      if (this.current) this.forward.push(this.current);
      await this.play(previous, false);
    } catch (e) {
      this.reportError(e);
    } finally {
      this.busy = false;
    }
  }

  async seek(positionMs: number): Promise<void> {
    if (!this.player || !this.current) return;
    const ms = Math.max(0, Math.round(positionMs));
    // Spotify stopped holding our song (e.g. paused for a long time): start it again from there.
    if (!this.expectedUri) {
      await this.replay(ms);
      return;
    }
    const live = await this.player.getCurrentState();
    this.lastPositionMs = ms;
    this.report(ms, live ? !live.paused : true);
    await this.player.seek(ms);
  }

  private async restart(): Promise<void> {
    if (!this.player || !this.current) return;
    if (!this.expectedUri) {
      await this.replay(0);
      return;
    }
    await this.player.seek(0);
    this.report(0, true);
  }

  private async replay(positionMs: number): Promise<void> {
    if (!this.current || this.busy) return;
    this.busy = true;
    try {
      await this.play(this.current, false, positionMs);
    } catch (e) {
      this.reportError(e);
    } finally {
      this.busy = false;
    }
  }

  /** Ask the back end to start `track` on this browser's device. */
  private async play(track: Track, remember: boolean, positionMs = 0): Promise<void> {
    if (!this.deviceId) throw new ApiError(0, 'player_not_ready');
    if (remember && this.current && this.current.uri !== track.uri) {
      this.history.push(this.current);
      if (this.history.length > HISTORY_MAX) this.history.shift();
    }
    this.current = track;
    this.pausedForHost = false;
    this.expectedUri = track.uri;
    this.loadingSince = Date.now();
    this.lastPositionMs = positionMs;
    this.report(positionMs, true);
    try {
      await api.play(this.deviceId, track.uri, positionMs);
    } catch (e) {
      this.expectedUri = null;
      this.loadingSince = 0;
      this.report(positionMs, false);
      throw e;
    }
  }

  private onState(s: SdkPlaybackState | null): void {
    if (this.destroyed) return;
    if (!s) {
      // Playback moved to another device (e.g. the Spotify app): we're not playing any more.
      if (this.expectedUri) {
        this.expectedUri = null;
        this.report(this.lastPositionMs, false);
      }
      return;
    }
    const expected = this.expectedUri;
    if (!expected) return;
    const isOurs = (t: SdkTrack | null | undefined) => !!t && (t.uri === expected || t.linked_from?.uri === expected);
    const track = s.track_window.current_track;

    if (this.loadingSince) {
      if (!isOurs(track) && Date.now() - this.loadingSince < LOAD_TIMEOUT_MS) return;
      this.loadingSince = 0;
    }

    // Our song is over: either Spotify stopped at the start of it with it in its
    // history, or Spotify moved on to a song of its own choosing (its autoplay).
    const ended = !isOurs(track) || (s.paused && s.position === 0 && s.track_window.previous_tracks.some(isOurs));
    if (ended) {
      if (!s.loading) void this.next();
      return;
    }
    this.lastPositionMs = s.position;
    this.report(s.position, !s.paused);
  }

  private async poll(): Promise<void> {
    if (!this.player || !this.expectedUri || this.loadingSince) return;
    this.onState(await this.player.getCurrentState());
  }

  private report(elapsedMs: number, playing: boolean): void {
    this.playing = playing;
    this.dispatch({ type: 'player/state', current: this.current, elapsedMs, playing });
  }

  private reportError(e: unknown): void {
    this.dispatch({ type: 'player/error', error: e instanceof ApiError ? e.message : 'playback_failed' });
  }

  /** The player couldn't start: usually the browser's protected-content (DRM) playback. */
  private async explainInitError(message: string): Promise<void> {
    const drm = await drmStatus();
    if (drm === 'insecure') this.fail('insecure_context', message);
    else if (drm === 'missing') this.fail('drm_unavailable', message);
    else this.fail('unsupported_browser', message);
  }

  /** Playback can't work at all. `detail` is Spotify's message, shown with ours. */
  private fail(code: string, detail?: string): void {
    console.error(`VibeFM player error: ${code}`, detail ?? '');
    this.dispatch({ type: 'player/status', status: 'error', error: detail ? `${code}: ${detail}` : code });
  }
}
