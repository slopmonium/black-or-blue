// The black/blue boundary for the current mode, learned from the user's examples.

import { learnModel, type BoundaryModel } from '../analysis';
import { DEFAULT_BOUNDARY } from './modes';
import type { AppState, Mode, Sample } from './types';

export const samplesFor = (samples: readonly Sample[], mode: Mode): Sample[] => samples.filter((s) => s.mode === mode);

let last: { samples: readonly Sample[]; mode: Mode; softness: number; bias: number; model: BoundaryModel } | null = null;

/** The boundary model for the state's current mode. Recomputed only when its inputs change. */
export function boundaryModel(state: AppState): BoundaryModel {
  const { samples, settings: { mode, softness, bias } } = state;
  if (last && last.samples === samples && last.mode === mode && last.softness === softness && last.bias === bias) return last.model;
  const model = learnModel(samplesFor(samples, mode), { t0: DEFAULT_BOUNDARY[mode], softness, bias });
  last = { samples, mode, softness, bias, model };
  return model;
}
