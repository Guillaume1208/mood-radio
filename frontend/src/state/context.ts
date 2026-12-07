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
  /** Radio panel: send the knobs and mood to the host (it says so, then cuts to a new song). */
  request(): void;
  /** Intro screen: the tap that starts the host's welcome (and unlocks sound). */
  startIntro(): void;
  /** Intro screen: skip the welcome and go straight to the radio. */
  skipIntro(): void;
  /** Voice button: the host says the last line again. */
  replayHost(): void;
  /** How loud the host's voice is right now, 0..1 (for the animated ring). */
  hostLevel(): number;
  /** 👍 (toggle): steer toward songs like this one. */
  thumbUp(): void;
  /** 👎: skip and steer away. */
  thumbDown(): void;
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
