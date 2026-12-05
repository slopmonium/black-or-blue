// Every change to the saved state, as a pure function: (state, …) → new state.
// Callers apply them with `store.update(s => setMode(s, 'white'))`.

import type { Label } from '../analysis';
import type { AppState, Mode, Sample, Settings, WhiteRef } from '../core/types';
import { freshState } from './persistence';

export const updateSettings = (s: AppState, patch: Partial<Settings>): AppState => ({ ...s, settings: { ...s.settings, ...patch } });

export const setMode = (s: AppState, mode: Mode): AppState => updateSettings(s, { mode });

/** Store a white reference and switch to White paper. */
export const setWhiteRef = (s: AppState, whiteRef: WhiteRef): AppState => ({
  ...s,
  whiteRef,
  settings: { ...s.settings, mode: 'white', wbLock: whiteRef.locked || s.settings.wbLock },
});

export const clearWhiteRef = (s: AppState): AppState => ({ ...s, whiteRef: null });

export interface NewSample {
  label: Label;
  rg: number;
  yb: number;
  mode: Mode;
  torch: boolean;
}

export const addSample = (s: AppState, sample: NewSample, id: string, now = Date.now()): AppState => ({
  ...s,
  samples: [...s.samples, { ...sample, id, t: now } satisfies Sample],
});

export const removeSample = (s: AppState, id: string): AppState => ({ ...s, samples: s.samples.filter((x) => x.id !== id) });

export const clearSamples = (s: AppState, mode: Mode): AppState => ({ ...s, samples: s.samples.filter((x) => x.mode !== mode) });

export const markHelpSeen = (s: AppState): AppState => (s.seenHelp ? s : { ...s, seenHelp: true });

export const resetState = (): AppState => ({ ...freshState(), seenHelp: true });
