// Plain-language summaries for the settings sheet.

import type { BoundaryModel } from '../analysis';
import { DEFAULT_BOUNDARY } from './modes';
import { ago } from './time';
import type { Mode, WhiteRef } from './types';
import { formatBlueness } from './wording';

const examples = (count: number, label: string) => `${count} ${label} example${count === 1 ? '' : 's'}`;

/** Where the dividing line is and why. */
export function boundarySummary(model: BoundaryModel, mode: Mode, bias: number): string {
  const k = model.black?.n ?? 0;
  const b = model.blue?.n ?? 0;
  const base = formatBlueness(model.base);
  const text = {
    default: `No examples yet, so it uses the standard dividing line (${formatBlueness(DEFAULT_BOUNDARY[mode])}). Add a few to tune it to your clothes.`,
    learned: `Dividing line ${base}, halfway between your ${examples(k, 'black')} and ${examples(b, 'blue')}.`,
    'black-only': `Dividing line ${base}, just above your ${examples(k, 'black')}. Add a blue one to refine it.`,
    'blue-only': `Dividing line ${base}, just below your ${examples(b, 'blue')}. Add a black one to refine it.`,
    conflict: 'Some of your black examples look bluer than your blue ones. Check the lighting or calibration, or remove odd ones.',
  }[model.source];
  const lean = bias ? ` Leaning towards ${bias < 0 ? 'blue' : 'black'} as set below.` : '';
  return text + lean;
}

export interface CalibrationSummary {
  title: string;
  detail: string;
  action: string;
}

export function calibrationSummary(wr: WhiteRef | null, now = Date.now()): CalibrationSummary {
  if (!wr) {
    return { title: 'Not calibrated', detail: 'Hold plain white paper under the same light as the clothes.', action: 'Calibrate now' };
  }
  const tint = wr.yb < -0.15 ? 'warm (yellowish)' : wr.yb > 0.15 ? 'cool (bluish)' : 'fairly neutral';
  return {
    title: `Calibrated ${ago(wr.t, now)}`,
    detail: `The light looked ${tint}${wr.torch ? ', with the phone light on' : ''}${wr.locked ? '. Camera colour balance locked' : ''}. Recalibrate when the lighting changes.`,
    action: 'Recalibrate',
  };
}

/** The "lean towards" slider: positive = blue. */
export const leanFromBias = (bias: number): number => Math.round(-bias * 100);
export const biasFromLean = (lean: number): number => -lean / 100;
export const leanLabel = (lean: number): string =>
  lean === 0 ? 'neither' : `${lean > 0 ? 'blue' : 'black'} (${Math.abs(lean)})`;
