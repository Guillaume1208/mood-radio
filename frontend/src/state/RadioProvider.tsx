import { useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import type { FeedbackType } from '../api/client';
import { readMood } from '../lib/mood';
import type { PlaybackEngine } from '../player/engine';
import { FakeEngine } from '../player/FakeEngine';
import { RadioSync } from '../player/radioSync';
import { SpotifyEngine } from '../player/SpotifyEngine';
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
  const [sync] = useState(() => new RadioSync());

  // The controls are created once; they read the latest state through this ref.
  const stateRef = useRef(state);
  const modeRef = useRef(mode);
  useEffect(() => {
    stateRef.current = state;
    modeRef.current = mode;
  }, [state, mode]);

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
    const engine = mode === 'spotify' ? new SpotifyEngine(dispatch, sync.flush) : new FakeEngine(dispatch);
    engineRef.current = engine;
    void engine.start();
    return () => {
      engine.destroy();
      engineRef.current = null;
      sync.reset();
    };
  }, [mode, sync]);

  // Tell the back end what the listener tuned to; the curator re-picks (debounced).
  const stationId = state.stations[state.stationIndex]?.id ?? 'library';
  useEffect(() => {
    if (mode !== 'spotify') return;
    sync.schedule({
      station: stationId,
      discovery: state.discovery,
      mood: state.mood.map((p) => {
        const m = readMood(p);
        return { label: m.name, valence: round2(m.valence), arousal: round2(m.arousal), intensity: m.intensity };
      }),
      driver: state.driver,
    });
  }, [mode, sync, stationId, state.discovery, state.mood, state.driver]);

  const controls = useMemo<Controls>(() => {
    // 👍/👎 steer the curator; skip and back are sent too (no signal, but part of the record).
    const feedback = (type: FeedbackType) => {
      if (modeRef.current === 'spotify') sync.feedback(type, stateRef.current.current?.uri ?? null);
    };
    return {
      togglePlay: () => {
        dispatch({ type: 'transport/toggle' });
        engineRef.current?.togglePlay();
      },
      skip: () => {
        dispatch({ type: 'transport/skip' });
        feedback('skip');
        void engineRef.current?.next();
      },
      back: () => {
        dispatch({ type: 'transport/back' });
        feedback('back');
        void engineRef.current?.back();
      },
      thumbUp: () => {
        const wasLiked = stateRef.current.liked;
        dispatch({ type: 'thumb/up' });
        feedback(wasLiked ? 'unlike' : 'like');
      },
      thumbDown: () => {
        dispatch({ type: 'thumb/down' });
        feedback('dislike'); // reaches the back end before the next song is asked for
        void engineRef.current?.next();
      },
    };
  }, [sync]);

  useEffect(() => {
    document.documentElement.dataset.skin = state.skin;
    window.localStorage.setItem(SKIN_KEY, state.skin);
  }, [state.skin]);

  const value = useMemo(() => ({ state, dispatch, controls }), [state, controls]);
  return <RadioContext.Provider value={value}>{children}</RadioContext.Provider>;
}
