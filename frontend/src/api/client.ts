// Calls to the FastAPI back end. In dev, Vite proxies /api and /auth to 127.0.0.1:8000,
// so these are same-origin requests and the session cookie goes along automatically.

export interface MeResponse {
  display_name: string;
  premium: boolean | null;
  /** Permissions this login lacks (e.g. one added in a newer version): connect again to grant them. */
  missing_scopes: string[];
}

export interface SourceResponse {
  id: string;
  name: string;
  kind: 'library' | 'playlist';
  image: string | null;
  total: number | null;
}

export interface TrackResponse {
  id: string;
  uri: string;
  title: string;
  artist: string;
  album: string;
  image: string | null;
  duration_ms: number;
  source?: 'station' | 'new';
  valence?: number | null;
  arousal?: number | null;
}

/** A batch of study events for /api/log (one JSON-lines file per session on the back end). */
export interface LogBatch {
  participant: string;
  session: string;
  condition: 'full' | 'baseline';
  events: Array<{ t: number; elapsed_ms: number; type: string; data: Record<string, unknown> }>;
}

/** What the listener tuned to. The back end rebuilds the queue from it. */
export interface SteerBody {
  station: string;
  discovery: number;
  mood: Array<{ label: string; valence: number; arousal: number; intensity: number }>;
  driver: 'host' | 'user';
}

/** 👍 / 👎 steer the curator; skip and back carry no signal; surprise = the baseline's "switch it up". */
export type FeedbackType = 'like' | 'unlike' | 'dislike' | 'skip' | 'back' | 'surprise';

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Error code used when the back end can't be reached at all. */
export const UNREACHABLE = 'unreachable';

async function request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers: body === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, UNREACHABLE);
  }
  if (!response.ok) {
    let detail = '';
    try {
      const json = await response.json();
      detail = typeof json.detail === 'string' ? json.detail : '';
    } catch {
      // Not JSON: the Vite proxy answering because the back end is down.
    }
    throw new ApiError(response.status, detail || (response.status >= 500 ? UNREACHABLE : `HTTP ${response.status}`));
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export const api = {
  me: () => request<MeResponse>('GET', '/api/me'),
  sources: () => request<SourceResponse[]>('GET', '/api/sources'),
  logout: () => fetch('/auth/logout', { method: 'POST' }),
  /** Short-lived access token for the Web Playback SDK. */
  token: () => request<{ access_token: string; expires_in: number }>('GET', '/api/token'),
  steer: (body: SteerBody) => request<void>('POST', '/api/steer', body),
  feedback: (type: FeedbackType, uri: string | null) => request<void>('POST', '/api/feedback', { type, uri }),
  next: () => request<TrackResponse>('GET', '/api/next'),
  /** Start one track on the browser's player (our queue, one track at a time). */
  play: (deviceId: string, uri: string, positionMs = 0) =>
    request<void>('POST', '/api/play', { device_id: deviceId, uri, position_ms: Math.round(positionMs) }),
  log: (batch: LogBatch) => request<void>('POST', '/api/log', batch),
  /** For when the page is closing: the browser sends it even after the page is gone. */
  logBeacon: (batch: LogBatch) =>
    navigator.sendBeacon('/api/log', new Blob([JSON.stringify(batch)], { type: 'application/json' })),
};

/** Full-page navigation to Spotify's login. `switchAccount` always shows the account picker. */
export function goToLogin(switchAccount = false): void {
  window.location.assign(switchAccount ? '/auth/login?switch=1' : '/auth/login');
}
