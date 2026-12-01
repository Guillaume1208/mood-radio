import { api, type LogBatch } from '../api/client';
import type { StudySession } from '../types';

const FLUSH_EVERY_MS = 3000;
const MAX_PER_REQUEST = 500;
/** If the back end is unreachable, keep at most this many events and retry. */
const MAX_BUFFERED = 20_000;

type StudyEvent = LogBatch['events'][number];

function toBatch(s: StudySession, events: StudyEvent[]): LogBatch {
  return { participant: s.participant, session: s.sessionId, condition: s.condition, events };
}

/**
 * Collects study events during a session and sends them to /api/log in batches every few
 * seconds. Nothing is lost if the back end is briefly down (events wait and are retried),
 * and what's left is sent with sendBeacon if the page is closed.
 */
export class StudyLogger {
  private session: StudySession | null = null;
  private buffer: StudyEvent[] = [];
  private timer: number | undefined;
  private sending = false;

  begin(session: StudySession): void {
    this.session = session;
    this.buffer = [];
    window.clearInterval(this.timer);
    this.timer = window.setInterval(() => void this.flush(), FLUSH_EVERY_MS);
    window.addEventListener('pagehide', this.sendOnClose);
  }

  /** Log an event (ignored outside a session). */
  log(type: string, data: Record<string, unknown> = {}): void {
    if (!this.session) return;
    const t = Date.now();
    this.buffer.push({ t, elapsed_ms: t - this.session.startedAt, type, data });
    if (this.buffer.length > MAX_BUFFERED) this.buffer.splice(0, this.buffer.length - MAX_BUFFERED);
  }

  /** Stop logging (right away) and send what's left. */
  async end(): Promise<void> {
    const session = this.session;
    if (!session) return;
    window.clearInterval(this.timer);
    window.removeEventListener('pagehide', this.sendOnClose);
    const events = this.buffer.splice(0);
    this.session = null;
    for (let i = 0; i < events.length; i += MAX_PER_REQUEST) {
      const batch = toBatch(session, events.slice(i, i + MAX_PER_REQUEST));
      try {
        await api.log(batch);
      } catch {
        if (!api.logBeacon(batch)) console.warn(`Mood Radio: ${batch.events.length} study events could not be sent`);
      }
    }
  }

  async flush(): Promise<void> {
    const session = this.session;
    if (!session || this.sending || this.buffer.length === 0) return;
    this.sending = true;
    const events = this.buffer.splice(0, MAX_PER_REQUEST);
    try {
      await api.log(toBatch(session, events));
    } catch (e) {
      // Try again next time, unless this session has ended meanwhile (then it's now or never).
      if (this.session === session) this.buffer.unshift(...events);
      else api.logBeacon(toBatch(session, events));
      console.warn('Mood Radio: study log not sent yet, will retry', e);
    } finally {
      this.sending = false;
    }
  }

  private onClose: (() => void) | null = null;

  /** `fn` runs as the page goes away, to log anything still open (e.g. time on the current screen). */
  beforeClose(fn: (() => void) | null): void {
    this.onClose = fn;
  }

  private sendOnClose = (): void => {
    if (this.session) this.onClose?.();
    const session = this.session;
    if (!session || this.buffer.length === 0) return;
    const events = this.buffer.splice(0);
    if (!api.logBeacon(toBatch(session, events))) this.buffer.unshift(...events);
  };
}
