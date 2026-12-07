import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import type { FeedbackType, SteerBody } from '../api/client';
import { HostDirector } from '../host/director';
import { HostVoice } from '../host/voice';
import { readMood } from '../lib/mood';
import type { PlaybackEngine } from '../player/engine';
import { FakeEngine } from '../player/FakeEngine';
import { RadioSync } from '../player/radioSync';
import { SpotifyEngine } from '../player/SpotifyEngine';
import { eventFor } from '../study/events';
import { StudyLogger } from '../study/logger';
import { newSession, setupFromUrl } from '../study/setup';
import type { Condition, Driver, MoodPoint, Skin, StudySession } from '../types';
import { RadioContext, type Controls, type StudyControls } from './context';
import { appliedControls, createInitialState, pendingChanges, radioReducer, type RadioAction } from './radioReducer';
import { connectSpotify, readBootParams } from './session';

const SKIN_KEY = 'mood-radio.skin';
const STUDY_KEY = 'mood-radio.study';

/** `?skin=y2k` in the URL wins, then the last choice from the ⋯ menu, then the black radio. */
function initialSkin(): Skin {
  const fromUrl = new URLSearchParams(window.location.search).get('skin');
  if (fromUrl === 'radio' || fromUrl === 'y2k') return fromUrl;
  const saved = window.localStorage.getItem(SKIN_KEY);
  return saved === 'y2k' ? 'y2k' : 'radio';
}

/** A session still running when the page was reloaded (same tab). */
function savedSession(): StudySession | null {
  try {
    const s = JSON.parse(window.sessionStorage.getItem(STUDY_KEY) ?? 'null') as StudySession | null;
    if (!s || s.endedAt) return null;
    if (s.durationMs && Date.now() > s.startedAt + s.durationMs) return null;
    return s;
  } catch {
    return null;
  }
}

const round2 = (v: number) => Math.round(v * 100) / 100;

function steerBody(station: string, discovery: number, mood: MoodPoint[], driver: Driver): SteerBody {
  return {
    station,
    discovery,
    mood: mood.map((p) => {
      const m = readMood(p);
      return { label: m.name, valence: round2(m.valence), arousal: round2(m.arousal), intensity: m.intensity };
    }),
    driver,
  };
}

export function RadioProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(radioReducer, undefined, () =>
    createInitialState(initialSkin(), savedSession()?.condition ?? setupFromUrl().condition),
  );
  const mode = state.session.status === 'signed-in' ? 'spotify' : state.session.status === 'demo' ? 'demo' : null;
  const engineRef = useRef<PlaybackEngine | null>(null);
  const [sync] = useState(() => new RadioSync());
  const [logger] = useState(() => new StudyLogger());
  const [voice] = useState(() => new HostVoice());

  // The latest state, for callbacks that are created once.
  const stateRef = useRef(state);
  const modeRef = useRef(mode);
  useEffect(() => {
    stateRef.current = state;
    modeRef.current = mode;
  }, [state, mode]);

  // The radio host: talks at the start, when the listener steers, and every few songs.
  const [host] = useState(
    () =>
      new HostDirector(
        voice,
        stateRef,
        engineRef,
        (type, data) => logger.log(type, data),
        (speaking) => dispatch({ type: 'host/speaking', speaking }),
      ),
  );
  useEffect(() => () => host.destroy(), [host]);

  /** Every listener action goes through here: dispatched, and logged during a study session. */
  const logDispatch = useCallback(
    (action: RadioAction) => {
      const prev = stateRef.current;
      const next = radioReducer(prev, action);
      stateRef.current = next;
      dispatch(action);
      const event = eventFor(action, prev);
      if (event) logger.log(event[0], event[1]);
      if (next.driver !== prev.driver) logger.log('driver_change', { from: prev.driver, to: next.driver, cause: action.type });
      host.onAction(action);
    },
    [logger, host],
  );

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
    engine.announcer = (track) => host.announce(track);
    engineRef.current = engine;
    void engine.start();
    return () => {
      engine.destroy();
      engineRef.current = null;
      sync.reset();
    };
  }, [mode, sync, host]);

  // Tell the back end what the host should work with (the last Request); the curator re-picks.
  const applied = appliedControls(state);
  const stationId = state.stations[applied.stationIndex]?.id ?? 'library';
  useEffect(() => {
    if (mode !== 'spotify') return;
    sync.schedule(steerBody(stationId, applied.discovery, applied.mood, state.driver));
  }, [mode, sync, stationId, applied.discovery, applied.mood, state.driver]);

  const finishIntro = useCallback(
    (skipped: boolean) => {
      if (stateRef.current.intro === 'done') return;
      dispatch({ type: 'intro/set', intro: 'done' });
      stateRef.current = radioReducer(stateRef.current, { type: 'intro/set', intro: 'done' });
      logger.log('intro_end', { skipped });
      host.warmUp();
      // The music starts when the host is done talking.
      if (!stateRef.current.playing) engineRef.current?.togglePlay();
    },
    [host, logger],
  );

  const controls = useMemo<Controls>(() => {
    // 👍/👎 steer the curator; skip and back are sent too (no signal, but part of the record).
    const feedback = (type: FeedbackType) => {
      if (modeRef.current === 'spotify') sync.feedback(type, stateRef.current.current?.uri ?? null);
    };
    return {
      togglePlay: () => {
        logDispatch({ type: 'transport/toggle' });
        engineRef.current?.togglePlay();
      },
      skip: () => {
        logDispatch({ type: 'transport/skip' });
        feedback('skip');
        void engineRef.current?.next();
      },
      back: () => {
        logDispatch({ type: 'transport/back' });
        feedback('back');
        void engineRef.current?.back();
      },
      seek: (positionMs, via) => {
        logDispatch({ type: 'transport/seek', positionMs, via });
        void engineRef.current?.seek(positionMs);
      },
      thumbUp: () => {
        const wasLiked = stateRef.current.liked;
        logDispatch({ type: 'thumb/up' });
        feedback(wasLiked ? 'unlike' : 'like');
      },
      thumbDown: () => {
        logDispatch({ type: 'thumb/down' });
        feedback('dislike'); // reaches the back end before the next song is asked for
        void engineRef.current?.next();
      },
      request: () => {
        const before = stateRef.current;
        if (!pendingChanges(before).any) return;
        logDispatch({ type: 'steer/request' });
        // Send it now (not after the debounce), so the next song already follows it.
        const s = stateRef.current;
        if (modeRef.current === 'spotify') {
          sync.schedule(steerBody(s.stations[s.stationIndex]?.id ?? 'library', s.discovery, s.mood, s.driver));
        }
        host.request(before);
      },
      startIntro: () => {
        if (stateRef.current.intro !== 'waiting') return;
        // Inside the tap: browsers only allow sound after one.
        voice.unlock();
        engineRef.current?.unlockAudio();
        dispatch({ type: 'intro/set', intro: 'speaking' });
        stateRef.current = radioReducer(stateRef.current, { type: 'intro/set', intro: 'speaking' });
        logger.log('intro_start', { condition: stateRef.current.condition });
        void host.welcome().then(() => finishIntro(false));
      },
      skipIntro: () => {
        voice.unlock();
        engineRef.current?.unlockAudio();
        voice.stop();
        finishIntro(true);
      },
      replayHost: () => {
        voice.unlock();
        host.replay();
      },
      hostLevel: () => voice.level(),
    };
  }, [sync, logDispatch, voice, host, logger, finishIntro]);

  // While the intro screen waits for a tap, get the welcome ready so it starts instantly.
  useEffect(() => {
    if (mode && state.intro === 'waiting') host.prepare();
  }, [mode, state.intro, state.condition, host]);

  // --- Study session ---

  // When the current screen was opened (null while the tab is hidden: that time isn't counted).
  const viewSince = useRef<number | null>(null);
  const lastView = useRef(state.view);
  const logScreenTime = useCallback(
    (screen: string) => {
      if (viewSince.current !== null) logger.log('screen_time', { screen, ms: Date.now() - viewSince.current });
    },
    [logger],
  );

  const beginLogging = useCallback(
    (session: StudySession, resumed: boolean) => {
      logger.begin(session);
      window.sessionStorage.setItem(STUDY_KEY, JSON.stringify(session));
      viewSince.current = Date.now();
      lastView.current = stateRef.current.view;
      const s = stateRef.current;
      logger.log(resumed ? 'session_resume' : 'session_start', {
        condition: session.condition,
        minutes_limit: session.durationMs ? session.durationMs / 60_000 : null,
        skin: s.skin,
        music: s.session.status === 'signed-in' ? 'spotify' : s.session.status,
        stations: s.stations.length,
        station: s.stations[s.stationIndex]?.id ?? null,
        discovery: s.discovery,
        uri: s.current?.uri ?? null, // a song already loaded (paused) when the session starts
        viewport: { w: window.innerWidth, h: window.innerHeight },
      });
    },
    [logger],
  );

  const endSession = useCallback(
    (reason: 'timer' | 'researcher') => {
      const s = stateRef.current;
      if (!s.study || s.study.endedAt) return;
      const at = Date.now();
      logScreenTime(s.view);
      logger.log('session_end', { reason, duration_ms: at - s.study.startedAt });
      dispatch({ type: 'study/end', reason, at });
      window.sessionStorage.setItem(STUDY_KEY, JSON.stringify({ ...s.study, endedAt: at, endReason: reason }));
      engineRef.current?.pause();
      voice.stop();
      void logger.end();
    },
    [logger, logScreenTime, voice],
  );

  const study = useMemo<StudyControls>(
    () => ({
      start: (participant: string, condition: Condition, minutes: number) => {
        // A new participant starts from silence and hears the host's welcome.
        engineRef.current?.pause();
        voice.stop();
        host.reset();
        const session = newSession(participant, condition, minutes);
        dispatch({ type: 'study/start', session });
        stateRef.current = radioReducer(stateRef.current, { type: 'study/start', session });
        beginLogging(session, false);
      },
      end: () => endSession('researcher'),
      clear: () => {
        window.sessionStorage.removeItem(STUDY_KEY);
        dispatch({ type: 'study/clear' });
      },
    }),
    [beginLogging, endSession, voice, host],
  );

  // Resume a session after an accidental reload.
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current) return;
    resumed.current = true;
    const session = savedSession();
    if (!session) return;
    dispatch({ type: 'study/start', session });
    stateRef.current = radioReducer(stateRef.current, { type: 'study/start', session });
    beginLogging(session, true);
  }, [beginLogging]);

  // Session timer: end when the time is up.
  useEffect(() => {
    const s = state.study;
    if (!s || s.endedAt || !s.durationMs) return;
    const id = window.setTimeout(() => endSession('timer'), Math.max(0, s.startedAt + s.durationMs - Date.now()));
    return () => window.clearTimeout(id);
  }, [state.study, endSession]);

  // Time spent on each screen.
  useEffect(() => {
    if (lastView.current === state.view) return;
    logScreenTime(lastView.current);
    lastView.current = state.view;
    viewSince.current = Date.now();
  }, [state.view, logScreenTime]);

  // Each song that starts, with where it came from and the controls at that moment.
  const currentUri = state.current?.uri;
  useEffect(() => {
    const s = stateRef.current;
    const t = s.current;
    if (!t || !currentUri) return;
    logger.log('track_start', {
      uri: t.uri,
      source: t.source ?? null,
      valence: t.valence ?? null,
      arousal: t.arousal ?? null,
      duration_ms: t.durationMs,
      station: s.stations[appliedControls(s).stationIndex]?.id ?? null,
      discovery: appliedControls(s).discovery,
      driver: s.driver,
      moods: appliedControls(s).mood.map((p) => readMood(p).name),
    });
  }, [currentUri, logger, host]);

  // Leaving the tab (or coming back) during a session. Hiding also fires on reload/close,
  // so the time on the current screen is logged before the page goes.
  useEffect(() => {
    const onVisibility = () => {
      const hidden = document.visibilityState === 'hidden';
      if (hidden) logScreenTime(stateRef.current.view);
      viewSince.current = hidden ? null : Date.now();
      logger.log('visibility', { state: document.visibilityState });
    };
    document.addEventListener('visibilitychange', onVisibility);
    // Reload/close without a "hidden" event first: log the screen time on the way out.
    logger.beforeClose(() => {
      if (viewSince.current === null) return;
      logScreenTime(stateRef.current.view);
      viewSince.current = Date.now();
    });
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      logger.beforeClose(null);
    };
  }, [logger, logScreenTime]);

  useEffect(() => {
    document.documentElement.dataset.skin = state.skin;
    window.localStorage.setItem(SKIN_KEY, state.skin);
  }, [state.skin]);

  const value = useMemo(
    () => ({ state, dispatch: logDispatch, controls, study }),
    [state, logDispatch, controls, study],
  );
  return <RadioContext.Provider value={value}>{children}</RadioContext.Provider>;
}
