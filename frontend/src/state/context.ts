import { createContext, useContext, type Dispatch } from 'react';
import type { Condition, Via } from '../types';
import type { RadioAction, RadioState } from './radioReducer';

/** Transport controls: each records the action and drives the playback engine. */
export interface Controls {
  togglePlay(): void;
  skip(): void;
  back(): void;
  /** Jump to a point in the current song (dragging or clicking the progress bar). */
  seek(positionMs: number, via: Via): void;
  /** 👍 (toggle): steer toward songs like this one. */
  thumbUp(): void;
  /** 👎: skip and steer away. */
  thumbDown(): void;
  /** Full controls: hand control to the host. Baseline: switch to something different right away. */
  surprise(): void;
}

/** Researcher controls for a study session (⋯ menu). */
export interface StudyControls {
  start(participant: string, condition: Condition, minutes: number): void;
  end(): void;
  /** After a session ended: back to normal, ready for the next one. */
  clear(): void;
}

export interface RadioContextValue {
  state: RadioState;
  /** Dispatches and, during a study session, logs the interaction. */
  dispatch: Dispatch<RadioAction>;
  controls: Controls;
  study: StudyControls;
}

export const RadioContext = createContext<RadioContextValue | null>(null);

export function useRadio(): RadioContextValue {
  const ctx = useContext(RadioContext);
  if (!ctx) throw new Error('useRadio must be used inside <RadioProvider>');
  return ctx;
}
