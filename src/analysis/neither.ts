// "Neither": how likely a corrected tint is to be some colour other than black or blue.

import { logOpponent } from './color';
import { BLUE_HUE, inBlueRegion } from './hue';
import type { Tint } from './types';

/**
 * The direction a neutral surface drifts in (rg, yb) when the camera only
 * partly corrects warm indoor light (and the opposite way for cool light).
 * Measured from the spectral simulation (test/simulate.ts): tungsten, warm
 * LED, fluorescent and neutral LED all fall on this line.
 */
export const LIGHT_AXIS: Readonly<Tint> = { rg: 0.366, yb: -0.931 };

/** How far from neutral (log units) a black fabric's own tint can be. */
export const BLACK_TINT = 0.12;

// The region's two edges, traced out in (rg, yb), as polylines from neutral.
const EDGES: Tint[][] = [BLUE_HUE.purple, -BLUE_HUE.teal].map((th) => {
  const pts: Tint[] = [{ rg: 0, yb: 0 }];
  for (let k = 0.01; k < 0.95; k += 0.01) {
    const o1 = k * Math.sin(th), o2 = k * Math.cos(th);
    const S = (1 - o2) / 1.5; // R + G, with R + G + B = 1
    const R = (S + o1) / 2, G = (S - o1) / 2, B = 1 - S;
    if (R < 0.002 || G < 0.002 || B < 0.002) break;
    const o = logOpponent(R, G, B);
    pts.push({ rg: o.rg, yb: o.yb });
  }
  return pts;
});

/** How far off the light correction may be (log units, along / across LIGHT_AXIS). */
export interface NeitherSigma {
  sigAlong: number;
  sigAcross: number;
}

export interface NeitherOptions extends Partial<NeitherSigma> {
  /** The measurement's own uncertainty. */
  se?: number;
  /** Tints the user labelled black or blue: they count as part of the region. */
  samples?: readonly Tint[];
  /** Distance at which p = 0.5. */
  d0?: number;
}

export interface NeitherResult {
  /** Whitened distance from the black-or-blue region. */
  d: number;
  /** Probability that it's neither black nor blue. */
  p: number;
}

/**
 * How far a corrected tint is from anything black or blue — and so how likely
 * it is to be some other colour (red, brown, green, purple…).
 *
 * Distance is measured in units of how uncertain the light correction is.
 * That uncertainty is lopsided: along LIGHT_AXIS a leftover warm cast is
 * likely (a black shirt under a bulb genuinely looks brownish to the camera),
 * across it much less so. So a brown reading under a bulb in Camera WB mode
 * isn't enough to say "neither", but a red or green one is.
 */
export function neither(rg: number, yb: number, opts: NeitherOptions = {}): NeitherResult {
  const se = opts.se ?? 0;
  const sa = Math.hypot(opts.sigAlong ?? 0.15, se);
  const sx = Math.hypot(opts.sigAcross ?? 0.12, se);
  // Whitened coordinates: (along the light axis / sa, across it / sx).
  const T = (a: number, b: number): [number, number] => [
    (a * LIGHT_AXIS.rg + b * LIGHT_AXIS.yb) / sa,
    (a * -LIGHT_AXIS.yb + b * LIGHT_AXIS.rg) / sx,
  ];
  let d = 0;
  if (!inBlueRegion(rg, yb)) {
    const v = T(rg, yb);
    // Black dyes themselves vary a little (brownish, greenish blacks): allow a small disc around neutral.
    const r = Math.hypot(rg, yb);
    const k = r > BLACK_TINT ? 1 - BLACK_TINT / r : 0;
    d = Math.hypot(...T(rg * k, yb * k));
    for (const edge of EDGES) {
      let prev = T(edge[0].rg, edge[0].yb);
      d = Math.min(d, Math.hypot(v[0] - prev[0], v[1] - prev[1]));
      for (let i = 1; i < edge.length; i++) {
        const cur = T(edge[i].rg, edge[i].yb);
        const ex = cur[0] - prev[0], ey = cur[1] - prev[1];
        const t = Math.min(1, Math.max(0, ((v[0] - prev[0]) * ex + (v[1] - prev[1]) * ey) / (ex * ex + ey * ey)));
        d = Math.min(d, Math.hypot(v[0] - prev[0] - t * ex, v[1] - prev[1] - t * ey));
        prev = cur;
      }
    }
  }
  for (const smp of opts.samples ?? []) {
    const w = T(rg - smp.rg, yb - smp.yb);
    d = Math.min(d, Math.hypot(w[0], w[1]));
  }
  const d0 = opts.d0 ?? 2;
  return { d, p: 1 / (1 + Math.exp(-(d - d0) / 0.4)) };
}

/**
 * How far off the light correction may be, per white-balance mode. Tuned with
 * test/simulate.ts: Camera WB under a bulb can leave a black looking brown,
 * so there only colours well away from that axis (reds, greens, clear
 * purples) count as "neither".
 */
export const NEITHER_SIG = {
  white: { sigAlong: 0.15, sigAcross: 0.12 },
  scene: { sigAlong: 0.4, sigAcross: 0.15 },
  camera: { sigAlong: 0.7, sigAcross: 0.15 },
  torch: { sigAlong: 0.25, sigAcross: 0.15 }, // Camera WB with the phone's torch on
} as const satisfies Record<string, NeitherSigma>;
