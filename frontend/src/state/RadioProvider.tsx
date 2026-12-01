import { useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { readMood } from '../lib/mood';
import type { PlaybackEngine } from '../player/engine';
import { FakeEngine } from '../player/FakeEngine';
import { SpotifyEngine } from '../player/SpotifyEngine';
import { SteerSync } from '../player/steerSync';
import type { Skin } from '../types';
import { RadioContext, type Controls } from './context';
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

const round2 = (v: number) => Math.round(v * 100) / 100;

export function RadioProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(radioReducer, undefined, () => createInitialState(initialSkin()));
  const mode = state.session.status === 'signed-in' ? 'spotify' : state.session.status === 'demo' ? 'demo' : null;
  const engineRef = useRef<PlaybackEngine | null>(null);
  const [steer] = useState(() => new SteerSync());

  // On load: `?demo` skips Spotify; otherwise check the login and fetch the stations.
  const booted = useRef(false);
  useEffect(() => {
    if (booted.current) return; // StrictMode runs effects twice in dev
    booted.current = true;
    const { authError, demo } = readBootParams();
    if (demo) dispatch({ type: 'session/demo' });
    else void connectSpotify(dispatch, authError);
  }, []);

  // One playback engine per session: the Spotify player, or the pretend one in demo mode.
  useEffect(() => {
    if (!mode) return;
    const engine = mode === 'spotify' ? new SpotifyEngine(dispatch, steer.flush) : new FakeEngine(dispatch);
    engineRef.current = engine;
    void engine.start();
    return () => {
      engine.destroy();
      engineRef.current = null;
      steer.reset();
    };
  }, [mode, steer]);

  // Tell the back end what the listener tuned to; it rebuilds the queue (debounced).
  const stationId = state.stations[state.stationIndex]?.id ?? 'library';
  useEffect(() => {
    if (mode !== 'spotify') return;
    steer.schedule({
      station: stationId,
      discovery: state.discovery,
      mood: state.mood.map((p) => {
        const m = readMood(p);
        return { label: m.name, valence: round2(m.valence), arousal: round2(m.arousal), intensity: m.intensity };
      }),
      driver: state.driver,
    });
  }, [mode, steer, stationId, state.discovery, state.mood, state.driver]);

  const controls = useMemo<Controls>(
    () => ({
      togglePlay: () => {
        dispatch({ type: 'transport/toggle' });
        engineRef.current?.togglePlay();
      },
      skip: () => {
        dispatch({ type: 'transport/skip' });
        void engineRef.current?.next();
      },
      thumbDown: () => {
        dispatch({ type: 'thumb/down' });
        void engineRef.current?.next();
      },
      back: () => {
        dispatch({ type: 'transport/back' });
        void engineRef.current?.back();
      },
    }),
    [],
  );

  useEffect(() => {
    document.documentElement.dataset.skin = state.skin;
    window.localStorage.setItem(SKIN_KEY, state.skin);
  }, [state.skin]);

  const value = useMemo(() => ({ state, dispatch, controls }), [state, controls]);
  return <RadioContext.Provider value={value}>{children}</RadioContext.Provider>;
}
