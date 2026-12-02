import type { Dispatch } from 'react';
import { api, ApiError, UNREACHABLE, type SourceResponse } from '../api/client';
import { MOOD_LABELS } from '../lib/mood';
import type { Station } from '../types';
import type { RadioAction } from './radioReducer';

const LIBRARY_COLOR = '#F2F2F4';
/** Placeholder colours for playlists without a cover image. */
const PALETTE = MOOD_LABELS.map((l) => l.color);

export function toStations(sources: SourceResponse[]): Station[] {
  return sources.map((s, i) => ({
    id: s.id,
    name: s.name,
    image: s.image,
    color: s.kind === 'library' ? LIBRARY_COLOR : PALETTE[i % PALETTE.length],
    isLibrary: s.kind === 'library',
  }));
}

/**
 * Ask the back end who's logged in and load their stations.
 * `authError` is the code the back end put in the URL after a failed login.
 */
export async function connectSpotify(dispatch: Dispatch<RadioAction>, authError: string | null = null): Promise<void> {
  dispatch({ type: 'session/checking' });
  try {
    const me = await api.me();
    if (me.missing_scopes.length) {
      // Logged in, but without a permission we now need: logging in again asks for it.
      dispatch({ type: 'session/signedOut', error: 'needs_reconnect' });
      return;
    }
    const sources = await api.sources();
    dispatch({
      type: 'session/signedIn',
      user: { name: me.display_name, premium: me.premium },
      stations: toStations(sources),
    });
  } catch (e) {
    const err = e instanceof ApiError ? e : new ApiError(0, UNREACHABLE);
    if (err.status === 401) {
      dispatch({ type: 'session/signedOut', error: authError ?? (err.message === 'session_expired' ? err.message : null) });
    } else {
      dispatch({ type: 'session/failed', error: err.message });
    }
  }
}

export async function signOut(dispatch: Dispatch<RadioAction>): Promise<void> {
  try {
    await api.logout();
  } catch {
    // Back end unreachable: still show the signed-out screen.
  }
  dispatch({ type: 'session/signedOut', error: null });
}

let bootParams: { authError: string | null; demo: boolean } | null = null;

/**
 * Read `?auth_error=` (set by the back end after a failed login) and `?demo` once,
 * then remove auth_error from the address bar so a reload doesn't show it again.
 */
export function readBootParams(): { authError: string | null; demo: boolean } {
  if (!bootParams) {
    const url = new URL(window.location.href);
    bootParams = { authError: url.searchParams.get('auth_error'), demo: url.searchParams.has('demo') };
    if (bootParams.authError) {
      url.searchParams.delete('auth_error');
      window.history.replaceState(null, '', url);
    }
  }
  return bootParams;
}
