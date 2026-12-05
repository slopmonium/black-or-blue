// How an answer is put into words.

import { describeTint, hueName, swatch, type Rgb8 } from '../analysis';
import { sureLevel, type Reading } from './reading';

const NAME = { black: 'Black', blue: 'Blue', neither: 'Neither' } as const;

export const capitalize = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);

/** The big word: "Blue" when sure, "Blue?" when only leaning (shown in capitals). */
export const headline = (r: Reading): string => NAME[r.label] + (sureLevel(r.sure) === 'high' ? '' : '?');

/** The same answer in a sentence, for screen readers: "Blue", "Probably blue", "Hard to tell, leaning blue". */
export function spoken(r: Reading): string {
  switch (sureLevel(r.sure)) {
    case 'high':
      return NAME[r.label];
    case 'mid':
      return `Probably ${r.label}`;
    case 'low':
      return `Hard to tell, leaning ${r.label}`;
  }
}

/** What it looks like: "navy / dark blue", "looks green". */
export function describe(r: Reading, boundary: number): string {
  if (r.label === 'neither') return `looks ${hueName(r.rg, r.yb)}`;
  return `${describeTint(r.rg, r.yb, boundary)}${r.mixed ? ' · reading the dyed threads' : ''}`;
}

export function confidenceText(r: Reading): string {
  const pct = Math.round(100 * r.sure);
  return pct >= 97 ? 'very sure' : pct >= 80 ? 'sure' : pct >= 60 ? 'fairly sure' : 'close call';
}

/** The line under the answer: "navy / dark blue · very sure". */
export const caption = (r: Reading, boundary: number): string => `${describe(r, boundary)} · ${confidenceText(r)}`;

/** Everything a screen reader should announce. */
export const announcement = (r: Reading, boundary: number): string =>
  `${spoken(r)}. ${capitalize(describe(r, boundary))}. ${capitalize(confidenceText(r))}.`;

/** The colour chip: dark for black/blue (as they are), lighter for other colours so the hue shows. */
export const chipColour = (r: Reading): Rgb8 => swatch(r.rg, r.yb, r.label === 'neither' ? 0.12 : 0.05);

/** Blueness relative to a boundary, as a signed whole number: "+31", "0", "−12". */
export function formatBlueness(v: number): string {
  const n = Math.round(v * 100);
  return n === 0 ? '0' : `${n > 0 ? '+' : '−'}${Math.abs(n)}`;
}

/** Where the gauge marker sits, 0 (black) .. 1 (blue), 0.5 on the boundary. */
export const gaugePosition = (yb: number, boundary: number): number => 0.5 + 0.5 * Math.tanh((yb - boundary) / 0.3);
