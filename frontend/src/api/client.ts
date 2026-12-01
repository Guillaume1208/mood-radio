// Calls to the FastAPI back end. In dev, Vite proxies /api and /auth to 127.0.0.1:8000,
// so these are same-origin requests and the session cookie goes along automatically.

export interface MeResponse {
  display_name: string;
  premium: boolean | null;
}

export interface SourceResponse {
  id: string;
  name: string;
  kind: 'library' | 'playlist';
  image: string | null;
  total: number | null;
}

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Error code used when the back end can't be reached at all. */
export const UNREACHABLE = 'unreachable';

async function getJson<T>(path: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { headers: { Accept: 'application/json' } });
  } catch {
    throw new ApiError(0, UNREACHABLE);
  }
  if (!response.ok) {
    let detail = '';
    try {
      detail = (await response.json()).detail ?? '';
    } catch {
      // Not JSON: the Vite proxy answering because the back end is down.
    }
    throw new ApiError(response.status, detail || (response.status >= 500 ? UNREACHABLE : `HTTP ${response.status}`));
  }
  return (await response.json()) as T;
}

export const api = {
  me: () => getJson<MeResponse>('/api/me'),
  sources: () => getJson<SourceResponse[]>('/api/sources'),
  logout: () => fetch('/auth/logout', { method: 'POST' }),
};

/** Full-page navigation to Spotify's login. `switchAccount` always shows the account picker. */
export function goToLogin(switchAccount = false): void {
  window.location.assign(switchAccount ? '/auth/login?switch=1' : '/auth/login');
}
