import { EPS, LIN, logOpponent, luminance } from './color';
import type { Pixels, Tint } from './types';

/** A pixel rectangle, half-open: x0 ≤ x < x1, y0 ≤ y < y1. */
export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface SceneOptions {
  /** Minkowski norm: 1 = grey-world, ∞ = white-patch. */
  p?: number;
  clip?: number;
  minLevel?: number;
  maxChroma?: number;
}

export type SceneEstimate = ({ ok: true } & Tint & { frac: number }) | { ok: false; frac: number };

/**
 * Estimate the colour of the light from everything *around* the target, using
 * "Shades of Grey" (Finlayson & Trezzi 2004): the Minkowski p-norm of each
 * channel. p = 1 is grey-world, p = ∞ is white-patch; p ≈ 6 is a well known
 * sweet spot that leans on bright surfaces (walls, paper, sheets) which are
 * usually close to neutral.
 *
 * Strongly saturated pixels (e.g. a red cushion, or a vivid blue garment) are
 * left out, as are clipped and very dark ones. The limit is generous because
 * under a warm bulb even a white wall can sit ~0.8 away from neutral. The
 * result is already relative to the camera's own white balance, i.e. it
 * measures the *residual* cast.
 *
 * @param exclude pixel rect to ignore (the target)
 */
export function sceneIlluminant(data: Pixels, w: number, h: number, exclude: Rect | null, opts: SceneOptions = {}): SceneEstimate {
  const p = opts.p ?? 6;
  const clip = opts.clip ?? 250;
  const minLevel = opts.minLevel ?? 0.008;
  const maxChroma = opts.maxChroma ?? 1.0;
  let sr = 0, sg = 0, sb = 0, n = 0, total = 0;
  for (let y = 0; y < h; y++) {
    const inY = exclude && y >= exclude.y0 && y < exclude.y1;
    for (let x = 0; x < w; x++) {
      if (inY && x >= exclude.x0 && x < exclude.x1) continue;
      total++;
      const q = (y * w + x) * 4;
      const R = data[q], G = data[q + 1], B = data[q + 2];
      if (R >= clip || G >= clip || B >= clip) continue;
      const r = LIN[R], g = LIN[G], b = LIN[B];
      if (luminance(r, g, b) < minLevel) continue;
      const lr = Math.log(r + EPS), lg = Math.log(g + EPS), lb = Math.log(b + EPS);
      const crg = lr - lg, cyb = lb - 0.5 * (lr + lg);
      if (crg * crg + cyb * cyb > maxChroma * maxChroma) continue;
      const r3 = r * r * r, g3 = g * g * g, b3 = b * b * b;
      if (p === 6) { sr += r3 * r3; sg += g3 * g3; sb += b3 * b3; }
      else { sr += r ** p; sg += g ** p; sb += b ** p; }
      n++;
    }
  }
  const frac = total ? n / total : 0;
  if (n < 30 || frac < 0.05) return { ok: false, frac };
  const o = logOpponent((sr / n) ** (1 / p), (sg / n) ** (1 / p), (sb / n) ** (1 / p));
  return { ok: true, rg: o.rg, yb: o.yb, frac };
}

/** Scale an (rg, yb) vector so its length is at most `max`. */
export function clampVec(v: Tint, max: number): Tint {
  const m = Math.hypot(v.rg, v.yb);
  if (m <= max || m === 0) return { rg: v.rg, yb: v.yb };
  return { rg: (v.rg * max) / m, yb: (v.yb * max) / m };
}
