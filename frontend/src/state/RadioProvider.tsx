import { useEffect, useMemo, useReducer, useRef, type ReactNode } from 'react';
import type { Skin } from '../types';
import { RadioContext } from './context';
import { createInitialState, radioReducer } from './radioReducer';
import { connectSpotify, readBootParams } from './session';

const SKIN_KEY = 'mood-radio.skin';

/** `?skin=y2k` in the URL wins, then the last choice from the ⋯ menu, then the black radio. */
function initialSkin(): Skin {
  const fromUrl = new URLSearchParams(window.location.search).get('skin');
  if (fromUrl === 'radio' || fromUrl === 'y2k') return fromUrl;
  const saved = window.localStorage.getItem(SKIN_KEY);
  return saved === 'y2k' ? 'y2k' : 'radio';
}

export function RadioProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(radioReducer, undefined, () => createInitialState(initialSkin()));
  const ready = state.session.status === 'signed-in' || state.session.status === 'demo';

  // On load: `?demo` skips Spotify; otherwise check the login and fetch the stations.
  const booted = useRef(false);
  useEffect(() => {
    if (booted.current) return; // StrictMode runs effects twice in dev
    booted.current = true;
    const { authError, demo } = readBootParams();
    if (demo) dispatch({ type: 'session/demo' });
    else void connectSpotify(dispatch, authError);
  }, []);

  // Fake playback clock. Phase 3 replaces this with the Web Playback SDK's state.
  useEffect(() => {
    if (!state.playing || !ready) return;
    const id = window.setInterval(() => dispatch({ type: 'clock/tick', ms: 1000 }), 1000);
    return () => window.clearInterval(id);
  }, [state.playing, ready]);

  useEffect(() => {
    document.documentElement.dataset.skin = state.skin;
    window.localStorage.setItem(SKIN_KEY, state.skin);
  }, [state.skin]);

  const value = useMemo(() => ({ state, dispatch }), [state]);
  return <RadioContext.Provider value={value}>{children}</RadioContext.Provider>;
}
