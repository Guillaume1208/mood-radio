import { createContext, useContext, type Dispatch } from 'react';
import type { RadioAction, RadioState } from './radioReducer';

export interface RadioContextValue {
  state: RadioState;
  dispatch: Dispatch<RadioAction>;
}

export const RadioContext = createContext<RadioContextValue | null>(null);

export function useRadio(): RadioContextValue {
  const ctx = useContext(RadioContext);
  if (!ctx) throw new Error('useRadio must be used inside <RadioProvider>');
  return ctx;
}
