/**
 * Decides when the host talks, like a radio DJ. The music stops while the host talks.
 *  - the welcome, at the start (intro screen);
 *  - when the listener presses Request (after setting station, discovery and/or mood): "got it",
 *    then the radio cuts to a song in that direction, introduced by the host. While the curator
 *    is still choosing (it can take ~10 s), a short filler line covers the wait;
 *  - after 👎: "heard you", then the new song;
 *  - every few songs, before the next one: a short check-in (where we are, what's next).
 * Lines never wait for the AI model: they're ready-made.
 */
import { readMood } from '../lib/mood';
import type { PlaybackEngine } from '../player/engine';
import { pendingChanges, type RadioAction, type RadioState } from '../state/radioReducer';
import type { Track } from '../types';
import * as lines from './lines';
import type { HostVoice, LineKind } from './voice';

/** A check-in every this many songs that started without the host saying anything. */
const CHECKIN_EVERY = 5;
/** Baseline gets the host too (Spotify DJ talks), minus the lines about controls it doesn't have. */
const HOST_IN_BASELINE = true;

type Log = (type: string, data: Record<string, unknown>) => void;

const moodNames = (s: RadioState) => s.mood.map((p) => readMood(p).name);

export class HostDirector {
  /** The next song that starts gets introduced (after a steer or 👎). */
  private introduceNext = false;
  private songsSinceTalk = 0;

  private readonly voice: HostVoice;
  private readonly state: { readonly current: RadioState };
  private readonly engine: { readonly current: PlaybackEngine | null };
  private readonly log: Log;

  constructor(
    voice: HostVoice,
    state: { readonly current: RadioState },
    engine: { readonly current: PlaybackEngine | null },
    log: Log,
    onSpeaking: (speaking: boolean) => void,
  ) {
    this.voice = voice;
    this.state = state;
    this.engine = engine;
    this.log = log;
    voice.onSpeaking = (speaking) => {
      this.engine.current?.hostPause(speaking);
      onSpeaking(speaking);
    };
  }

  private get active(): boolean {
    const s = this.state.current;
    if (s.intro !== 'done' || (s.study && s.study.endedAt)) return false;
    return s.condition === 'full' || HOST_IN_BASELINE;
  }

  private say(text: string, kind: LineKind, replace = false): Promise<void> {
    this.log('host_line', { kind, text });
    return this.voice.say(text, kind, { replace });
  }

  // --- The welcome --------------------------------------------------------------------------

  welcomeText(): string {
    return this.state.current.condition === 'baseline' ? lines.WELCOME_BASELINE : lines.WELCOME_FULL;
  }

  async welcome(): Promise<void> {
    this.reset();
    await this.say(this.welcomeText(), 'welcome', true);
  }

  /** Get the voice ready while the intro screen waits for a tap. */
  prepare(): void {
    this.voice.prefetch(this.welcomeText(), { urgent: true });
  }

  /** After the welcome: make the common lines ready so they play instantly later. */
  warmUp(): void {
    for (const l of lines.FIXED_LINES) this.voice.prefetch(l);
  }

  reset(): void {
    this.introduceNext = false;
    this.songsSinceTalk = 0;
  }

  // --- Listener actions ------------------------------------------------------------------------

  onAction(action: RadioAction): void {
    if (!this.active) return;
    switch (action.type) {
      case 'thumb/down':
        if (this.state.current.condition !== 'full') return;
        this.introduceNext = true;
        void this.say(lines.dislikeLine(), 'dislike', true).then(() => this.coverTheWait());
        return;
      case 'transport/skip':
      case 'transport/back':
        // The listener is choosing by hand: don't introduce what they skip to.
        this.introduceNext = false;
        return;
      default:
        return;
    }
  }

  /**
   * Request: the listener sends the knobs and mood to the host. `before` is the state just
   * before the request (what changed). The radio cuts to a song in the new direction.
   */
  request(before: RadioState): void {
    const changed = pendingChanges(before);
    if (!changed.any) return;
    const s = this.state.current;
    const parts: string[] = [];
    if (changed.station) parts.push(lines.stationLine(s.stations[s.stationIndex]?.name ?? 'that one'));
    if (changed.mood) parts.push(lines.moodLine(moodNames(s)));
    if (changed.discovery) parts.push(lines.discoveryLine(s.discovery));
    this.introduceNext = true;
    if (this.active) void this.say(parts.slice(0, 2).join(' '), 'steer', true).then(() => this.coverTheWait());
    void this.engine.current?.next();
  }

  /** The new song isn't there yet: say something rather than leave silence. */
  private coverTheWait(): void {
    if (this.introduceNext && this.state.current.tuning && !this.voice.speaking) void this.say(lines.fillerLine(), 'filler');
  }

  // --- Songs ---------------------------------------------------------------------------------

  /** Just before a song starts (the player waits for this): introduce it, or check in. */
  announce(track: Track): Promise<void> {
    if (!this.active) return Promise.resolve();
    if (this.introduceNext) {
      this.introduceNext = false;
      this.songsSinceTalk = 0;
      return this.say(lines.songLine(track), 'song');
    }
    this.songsSinceTalk += 1;
    if (this.songsSinceTalk < CHECKIN_EVERY) return Promise.resolve();
    this.songsSinceTalk = 0;
    const s = this.state.current;
    return this.say(
      lines.checkinLine(track, {
        condition: s.condition,
        station: s.stations[s.stationIndex]?.name ?? 'your music',
        discovery: s.discovery,
        moods: moodNames(s),
      }),
      'checkin',
    );
  }

  /** The voice button: say the last line again. */
  replay(): void {
    if (!this.voice.last || this.voice.speaking) return;
    this.log('host_replay', {});
    void this.voice.say(this.voice.last, 'replay');
  }

  destroy(): void {
    this.voice.stop();
  }
}
