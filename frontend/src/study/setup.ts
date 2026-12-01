import type { Condition, StudySession } from '../types';

/** Letters, digits, "-" and "_" (the back end uses it in a file name). */
export const PARTICIPANT_PATTERN = /^[A-Za-z0-9_-]{1,40}$/;
export const DEFAULT_MINUTES = 10;

export interface SetupDefaults {
  participant: string;
  condition: Condition;
  minutes: number;
}

const SETUP_KEY = 'mood-radio.setup';
const SETUP_PARAMS = ['participant', 'condition', 'minutes'];

/**
 * Pre-fill from the URL, e.g. ?participant=P01&condition=baseline&minutes=10 (researcher
 * convenience). Kept for this browser tab, so it survives the trip through Spotify's login.
 */
export function setupFromUrl(): SetupDefaults {
  const fromUrl = new URLSearchParams(window.location.search);
  let q = new URLSearchParams();
  try {
    if (SETUP_PARAMS.some((k) => fromUrl.has(k))) {
      for (const k of SETUP_PARAMS) if (fromUrl.has(k)) q.set(k, fromUrl.get(k)!);
      window.sessionStorage.setItem(SETUP_KEY, q.toString());
    } else {
      q = new URLSearchParams(window.sessionStorage.getItem(SETUP_KEY) ?? '');
    }
  } catch {
    q = fromUrl; // storage blocked: the URL alone
  }
  const minutes = Number(q.get('minutes'));
  return {
    participant: q.get('participant') ?? '',
    condition: q.get('condition') === 'baseline' ? 'baseline' : 'full',
    minutes: Number.isFinite(minutes) && minutes >= 0 && q.has('minutes') ? minutes : DEFAULT_MINUTES,
  };
}

/** e.g. 20261201-153012-a1b2: sortable, and unique enough for one lab. */
function newSessionId(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const random = Math.floor(Math.random() * 0xffff).toString(16).padStart(4, '0');
  return `${stamp}-${random}`;
}

export function newSession(participant: string, condition: Condition, minutes: number): StudySession {
  const now = new Date();
  return {
    participant: participant.trim(),
    sessionId: newSessionId(now),
    condition,
    startedAt: now.getTime(),
    durationMs: minutes > 0 ? Math.round(minutes * 60_000) : null,
    endedAt: null,
    endReason: null,
  };
}

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}
