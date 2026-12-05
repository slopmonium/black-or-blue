// The black/blue decision: a boundary on the blueness axis (yb), learned from
// the user's labelled examples, and a soft classifier around it.

import type { Label } from './types';

export interface LabelledValue {
  label: Label;
  yb: number;
}

export interface ClassStats {
  mean: number;
  sd: number;
  n: number;
  min: number;
  max: number;
}

export type BoundarySource = 'default' | 'learned' | 'conflict' | 'black-only' | 'blue-only';

export interface BoundaryModel {
  /** Decision threshold on yb, including the manual bias. */
  t: number;
  /** Threshold before the bias. */
  base: number;
  /** Logistic softness. */
  s: number;
  bias: number;
  source: BoundarySource;
  black: ClassStats | null;
  blue: ClassStats | null;
}

export interface LearnOptions {
  /** Default threshold when there are no examples. */
  t0?: number;
  softness?: number;
  /** Manual nudge, added on top (negative = call more things blue). */
  bias?: number;
  sdFloor?: number;
  margin?: number;
}

export interface Classification {
  label: Label;
  pBlue: number;
  confidence: number;
  z: number;
}

function meanSd(a: number[]): ClassStats | null {
  if (!a.length) return null;
  const m = a.reduce((s, v) => s + v, 0) / a.length;
  const sd = a.length > 1 ? Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1)) : 0;
  return { mean: m, sd, n: a.length, min: Math.min(...a), max: Math.max(...a) };
}

/**
 * Turn labelled calibration samples into a decision threshold on `yb`.
 *
 * - both classes: the point between the class means where each side is the
 *   same number of its own standard deviations away (equal-error point);
 * - only black samples: anything noticeably bluer than your blacks is blue;
 * - only blue samples: anything noticeably less blue than your blues is black;
 * - none: the default threshold.
 */
export function learnModel(samples: readonly LabelledValue[], opts: LearnOptions = {}): BoundaryModel {
  const t0 = opts.t0 ?? 0.1;
  const s = opts.softness ?? 0.04;
  const bias = opts.bias ?? 0;
  const floor = opts.sdFloor ?? 0.03;
  const margin = opts.margin ?? 0.08;

  const K = meanSd(samples.filter((x) => x.label === 'black').map((x) => x.yb));
  const B = meanSd(samples.filter((x) => x.label === 'blue').map((x) => x.yb));

  let t = t0;
  let source: BoundarySource = 'default';
  if (K && B) {
    if (B.mean > K.mean) {
      const sk = Math.max(K.sd, floor), sb = Math.max(B.sd, floor);
      t = K.mean + ((B.mean - K.mean) * sk) / (sk + sb);
      source = 'learned';
    } else {
      t = (K.mean + B.mean) / 2;
      source = 'conflict';
    }
  } else if (K) {
    t = K.mean + Math.max(3 * K.sd, margin);
    source = 'black-only';
  } else if (B) {
    t = B.mean - Math.max(3 * B.sd, margin);
    source = 'blue-only';
  }
  return { t: t + bias, base: t, s, bias, source, black: K, blue: B };
}

/**
 * Soft decision. `se` is the measurement's own uncertainty (pattern, noise,
 * jitter) and widens the logistic, so a shaky reading reports low confidence
 * instead of flipping between answers with high confidence.
 */
export function classify(yb: number, model: Pick<BoundaryModel, 't' | 's'>, se = 0): Classification {
  const s = Math.sqrt(model.s * model.s + se * se);
  const z = (yb - model.t) / s;
  const pBlue = 1 / (1 + Math.exp(-z));
  return {
    label: pBlue >= 0.5 ? 'blue' : 'black',
    pBlue,
    confidence: Math.abs(2 * pBlue - 1),
    z,
  };
}
