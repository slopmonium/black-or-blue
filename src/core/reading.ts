// From a smoothed camera measurement to an answer: remove the light, classify,
// and check whether it's black or blue at all.

import {
  classify, neither, verdict, NEITHER_SIG,
  type BoundaryModel, type NeitherSigma, type Tint, type Verdict,
} from '../analysis';
import type { Mode } from './types';

/** The box's tint relative to the camera's own white balance, smoothed over frames. */
export interface Measurement extends Tint {
  level: number;
  seYb: number;
  cellSdYb: number;
  /** Fraction of recent frames that had lighter threads set aside. */
  mixed: number;
}

/** The light's tint, to be removed. `ok` is false when the mode can't estimate it. */
export interface Illuminant extends Tint {
  ok: boolean;
}

export interface Reading extends Tint {
  raw: Tint;
  il: Illuminant;
  /** Total uncertainty of yb. */
  se: number;
  jitter: number;
  level: number;
  cellSd: number;
  /** Lighter threads (denim weft, heather) were set aside. */
  mixed: boolean;
  pBlue: number;
  /** Confidence of the black/blue call alone, 0..1. */
  confidence: number;
  z: number;
  label: Verdict;
  pNeither: number;
  /** Distance from the black-or-blue region. */
  nd: number;
  /** Probability of the chosen label. */
  sure: number;
}

export type SureLevel = 'high' | 'mid' | 'low';

export const sureLevel = (sure: number): SureLevel => (sure >= 0.8 ? 'high' : sure >= 0.6 ? 'mid' : 'low');

/** Uncertainty of the light correction for the "neither" check; no correction yet = Camera WB. */
export function neitherSigma(mode: Mode, il: Illuminant, torchOn: boolean): NeitherSigma {
  if (mode !== 'camera' && il.ok) return NEITHER_SIG[mode];
  return torchOn ? NEITHER_SIG.torch : NEITHER_SIG.camera;
}

export interface ReadingInput {
  measurement: Measurement;
  jitter: number;
  illuminant: Illuminant;
  model: BoundaryModel;
  sigma: NeitherSigma;
  /** Examples labelled in this mode: they count as black-or-blue. */
  samples: readonly Tint[];
}

export function computeReading({ measurement: m, jitter, illuminant: il, model, sigma, samples }: ReadingInput): Reading {
  const rg = m.rg - il.rg;
  const yb = m.yb - il.yb;
  const se = Math.hypot(m.seYb, 0.5 * jitter);
  const cls = classify(yb, model, se);
  const nb = neither(rg, yb, { ...sigma, se, samples });
  const v = verdict(cls, nb.p);
  return {
    rg, yb, raw: { rg: m.rg, yb: m.yb }, il, se, jitter, level: m.level, cellSd: m.cellSdYb,
    mixed: m.mixed > 0.5,
    pBlue: cls.pBlue, confidence: cls.confidence, z: cls.z,
    label: v.label,
    pNeither: nb.p, nd: nb.d,
    sure: v.label === 'neither' ? nb.p : (1 - nb.p) * Math.max(cls.pBlue, 1 - cls.pBlue),
  };
}
