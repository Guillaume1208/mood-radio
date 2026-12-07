import type { Dispatch } from 'react';
import { FAKE_TRACKS } from '../data/fakeData';
import type { RadioAction } from '../state/radioReducer';
import { BACK_RESTART_MS, type PlaybackEngine } from './engine';

const TICK_MS = 1000;

/** Demo mode: cycles through the fake songs with a pretend clock. No sound. */
export class FakeEngine implements PlaybackEngine {
  private readonly dispatch: Dispatch<RadioAction>;
  private index = 0;
  private elapsedMs = 0;
  private playing = true;
  private timer: number | undefined;

  constructor(dispatch: Dispatch<RadioAction>) {
    this.dispatch = dispatch;
  }

  start(): void {
    this.dispatch({ type: 'player/status', status: 'ready' });
    this.emit();
    this.timer = window.setInterval(() => this.tick(), TICK_MS);
  }

  destroy(): void {
    window.clearInterval(this.timer);
  }

  togglePlay(): void {
    this.playing = !this.playing;
    this.emit();
  }

  pause(): void {
    this.playing = false;
    this.emit();
  }

  next(): void {
    this.go(this.index + 1);
  }

  back(): void {
    if (this.elapsedMs > BACK_RESTART_MS) {
      this.elapsedMs = 0;
      this.emit();
    } else {
      this.go(this.index - 1);
    }
  }

  seek(positionMs: number): void {
    this.elapsedMs = Math.max(0, Math.min(positionMs, FAKE_TRACKS[this.index].durationMs - 1));
    this.emit();
  }

  private go(index: number): void {
    const n = FAKE_TRACKS.length;
    this.index = ((index % n) + n) % n;
    this.elapsedMs = 0;
    this.emit();
  }

  private tick(): void {
    if (!this.playing) return;
    this.elapsedMs += TICK_MS;
    if (this.elapsedMs >= FAKE_TRACKS[this.index].durationMs) this.go(this.index + 1);
    else this.emit();
  }

  private emit(): void {
    this.dispatch({ type: 'player/state', current: FAKE_TRACKS[this.index], elapsedMs: this.elapsedMs, playing: this.playing });
  }
}
