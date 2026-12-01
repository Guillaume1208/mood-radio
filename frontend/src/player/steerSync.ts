import { api, type SteerBody } from '../api/client';

/** Wait this long after the last control change before telling the back end. */
const DEBOUNCE_MS = 400;

/**
 * Sends the listener's controls to /api/steer, debounced so turning a knob through
 * five stations sends one request. `flush` sends anything pending right away and
 * waits for it, so "next song" never uses an outdated queue.
 */
export class SteerSync {
  private pending: SteerBody | null = null;
  private lastSent = '';
  private timer: number | undefined;
  private inFlight: Promise<void> = Promise.resolve();

  schedule(body: SteerBody): void {
    this.pending = body;
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.flush(), DEBOUNCE_MS);
  }

  flush = async (): Promise<void> => {
    window.clearTimeout(this.timer);
    const body = this.pending;
    this.pending = null;
    if (body) {
      const key = JSON.stringify(body);
      if (key !== this.lastSent) {
        this.lastSent = key;
        this.inFlight = api.steer(body).catch((e: unknown) => {
          this.lastSent = ''; // try again with the next change or song
          console.warn('Mood Radio: steer failed', e);
        });
      }
    }
    await this.inFlight;
  };

  reset(): void {
    window.clearTimeout(this.timer);
    this.pending = null;
    this.lastSent = '';
  }
}
