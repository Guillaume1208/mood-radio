import { createContext, useContext, type Dispatch } from 'react';
import type { RadioAction, RadioState } from './radioReducer';

/** Transport controls: each records the action and drives the playback engine. */
export interface Controls {
  togglePlay(): void;
  skip(): void;
  back(): void;
  /** 👍 (toggle): steer toward songs like this one. */
  thumbUp(): void;
  /** 👎: skip and steer away. */
  thumbDown(): void;
}

export interface RadioContextValue {
  state: RadioState;
  dispatch: Dispatch<RadioAction>;
  controls: Controls;
}

export const RadioContext = createContext<RadioContextValue | null>(null);

export function useRadio(): RadioContextValue {
  const ctx = useContext(RadioContext);
  if (!ctx) throw new Error('useRadio must be used inside <RadioProvider>');
  return ctx;
}
