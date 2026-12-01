import { api, type FeedbackType, type SteerBody } from '../api/client';

/** Wait this long after the last control change before telling the back end. */
const DEBOUNCE_MS = 400;

/**
 * Sends the listener's controls (/api/steer, debounced so turning a knob through five
 * stations sends one request) and 👍/👎/skip/back (/api/feedback) to the back end, one
 * request at a time and in order. `flush` sends anything pending and waits for it, so
 * "next song" never runs ahead of a control change or a 👎.
 */
export class RadioSync {
  private pending: SteerBody | null = null;
  private lastSent = '';
  private timer: number | undefined;
  private chain: Promise<void> = Promise.resolve();

  schedule(body: SteerBody): void {
    this.pending = body;
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.sendPendingSteer(), DEBOUNCE_MS);
  }

  feedback(type: FeedbackType, uri: string | null): void {
    this.sendPendingSteer();
    this.enqueue(() => api.feedback(type, uri));
  }

  flush = async (): Promise<void> => {
    this.sendPendingSteer();
    await this.chain;
  };

  reset(): void {
    window.clearTimeout(this.timer);
    this.pending = null;
    this.lastSent = '';
  }

  private sendPendingSteer(): void {
    window.clearTimeout(this.timer);
    const body = this.pending;
    this.pending = null;
    if (!body) return;
    const key = JSON.stringify(body);
    if (key === this.lastSent) return;
    this.lastSent = key;
    this.enqueue(() =>
      api.steer(body).catch((e: unknown) => {
        this.lastSent = ''; // send it again with the next change
        throw e;
      }),
    );
  }

  private enqueue(send: () => Promise<void>): void {
    this.chain = this.chain.then(send).catch((e: unknown) => console.warn('Mood Radio: back-end update failed', e));
  }
}
