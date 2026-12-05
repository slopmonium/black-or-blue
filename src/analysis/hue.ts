// Where "blue" ends: the hue range counted as blue rather than purple or teal.

import { fromLogOpponent } from './color';

/**
 * The black-or-blue region: neutral, plus every hue within these angles of
 * pure blue. Navy dyes lean a little purple or a little teal. Angles are
 * measured in *linear-light* opponent space, (R−G, B−(R+G)/2) / (R+G+B),
 * because log ratios blow up when one channel is near zero (vivid blues have
 * almost no red) and would make royal blue look "very teal".
 */
export const BLUE_HUE = { purple: (22 * Math.PI) / 180, teal: (34 * Math.PI) / 180 } as const;

export interface LinearHue {
  o1: number;
  o2: number;
  /** 0 = pure blue, + purple side, − teal side. */
  angle: number;
}

export function linearHue(rg: number, yb: number): LinearHue {
  const c = fromLogOpponent(rg, yb, 0);
  const sum = c.r + c.g + c.b;
  const o1 = (c.r - c.g) / sum;
  const o2 = (c.b - (c.r + c.g) / 2) / sum;
  return { o1, o2, angle: Math.atan2(o1, o2) };
}

export function inBlueRegion(rg: number, yb: number): boolean {
  const h = linearHue(rg, yb);
  return h.o2 > 0 && h.angle <= BLUE_HUE.purple && h.angle >= -BLUE_HUE.teal;
}
