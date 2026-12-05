import { EPS, LIN, logOpponent, luminance } from './color';
import type { Pixels, Tint } from './types';

export interface RoiOptions {
  /** Lower luma percentile of the dyed-thread sample. */
  trimLow?: number;
  /** Fraction of the brightest pixels left out of the dyed-thread sample. */
  trimHigh?: number;
  /** Upper bound of the "bright threads" sample. */
  brightTop?: number;
  /** Code value at which a channel counts as clipped. */
  clip?: number;
  /** Uniformity grid size (grid × grid cells). */
  grid?: number;
}

/** The lighter threads set aside (denim weft, heather fibres). */
export interface BrightThreads extends Tint {
  /** How many times brighter than the dyed threads. */
  ratio: number;
}

export interface RoiReading extends Tint {
  ok: true;
  r: number;
  g: number;
  b: number;
  l: number;
  /** Linear luminance of the dyed-thread sample. */
  level: number;
  clippedFrac: number;
  keptFrac: number;
  /** Spread of tint across grid cells: high for patterns, logos and edges. */
  cellSdYb: number;
  cellSdRg: number;
  /** Standard error of the mean tint (cells are roughly independent). */
  seYb: number;
  nCells: number;
  bright: BrightThreads | null;
  /** Lighter threads of a different tint were present and set aside. */
  mixed: boolean;
}

export interface RoiFailure {
  ok: false;
  reason: 'clipped' | 'empty';
  clippedFrac: number;
}

export type RoiStats = RoiReading | RoiFailure;

const sd = (a: number[]): number => {
  if (a.length < 2) return 0;
  const m = a.reduce((s, v) => s + v, 0) / a.length;
  return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1));
};

/**
 * Robust colour of the target region.
 *
 * - drops clipped pixels (any channel ≥ clip) — highlights carry the light's
 *   colour, not the fabric's;
 * - reads the colour from the *darker half* of the pixels (5th–50th luma
 *   percentile). Many fabrics mix dyed threads with lighter, near-neutral
 *   ones: denim is indigo warp over an undyed white weft, heathers mix in
 *   white fibres, and there's lint and sheen. In linear light a white thread
 *   is ~10× brighter than indigo, so an ordinary average is dominated by the
 *   white and dark denim reads as grey/black. The dye lives in the darker
 *   pixels; for a plain fabric the darker half has the same tint anyway;
 * - averages those in *linear* light (ratio of means, not mean of ratios,
 *   which is far less noisy for dark fabric);
 * - separately measures the brighter pixels, so callers can tell when lighter
 *   threads were present (`mixed`);
 * - splits the region into a grid so we can tell a uniform fabric from a
 *   pattern / logo / edge of the garment.
 *
 * For the threads to be separable the region must be analysed at (close to)
 * camera resolution — downsampling first blends threads into every pixel.
 */
export function roiStats(data: Pixels, w: number, h: number, opts: RoiOptions = {}): RoiStats {
  const trimLow = opts.trimLow ?? 0.05;
  const trimHigh = opts.trimHigh ?? 0.5;
  const brightTop = opts.brightTop ?? 0.85;
  const clip = opts.clip ?? 250;
  const grid = opts.grid ?? 4;
  const n = w * h;

  const hist = new Uint32Array(256);
  const luma = new Int16Array(n);
  let clipped = 0;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const r = data[p], g = data[p + 1], b = data[p + 2];
    if (r >= clip || g >= clip || b >= clip) {
      clipped++;
      luma[i] = -1;
      continue;
    }
    const y = (54 * r + 183 * g + 19 * b + 128) >> 8; // Rec.709 weights on code values
    luma[i] = y;
    hist[y]++;
  }
  const valid = n - clipped;
  const clippedFrac = clipped / n;
  if (valid < n * 0.25) {
    return { ok: false, reason: 'clipped', clippedFrac };
  }

  // Luma cut-offs at the requested percentiles (ties are kept).
  const pct = (f: number): number => {
    const target = valid * f;
    let acc = 0;
    for (let y = 0; y < 256; y++) {
      acc += hist[y];
      if (acc > target) return y;
    }
    return 255;
  };
  const lo = pct(trimLow);
  const hi = Math.max(lo, pct(1 - trimHigh));
  const top = Math.max(hi, pct(brightTop));

  const cells = new Float64Array(grid * grid * 4);
  let sr = 0, sg = 0, sb = 0, kept = 0;
  let br = 0, bg = 0, bb = 0, nb = 0;
  for (let yy = 0; yy < h; yy++) {
    const cy = ((yy * grid) / h) | 0;
    for (let xx = 0; xx < w; xx++) {
      const i = yy * w + xx;
      const y = luma[i];
      if (y < lo || y > top) continue; // also skips clipped (-1)
      const p = i * 4;
      const r = LIN[data[p]], g = LIN[data[p + 1]], b = LIN[data[p + 2]];
      // Uniformity grid uses every usable pixel, so a logo or the garment's
      // edge still shows up even when it isn't in the darker half.
      const c = (cy * grid + (((xx * grid) / w) | 0)) * 4;
      cells[c] += r; cells[c + 1] += g; cells[c + 2] += b; cells[c + 3]++;
      if (y > hi) { br += r; bg += g; bb += b; nb++; continue; }
      sr += r; sg += g; sb += b; kept++;
    }
  }
  if (kept === 0) return { ok: false, reason: 'empty', clippedFrac };

  const r = sr / kept, g = sg / kept, b = sb / kept;
  const o = logOpponent(r, g, b);

  // Spread of tint across grid cells → uniformity + standard error estimate.
  const perCell = (n * 0.2) / (grid * grid);
  const cy: number[] = [], cr: number[] = [];
  for (let c = 0; c < grid * grid; c++) {
    const k = cells[c * 4 + 3];
    if (k < perCell) continue;
    const co = logOpponent(cells[c * 4] / k, cells[c * 4 + 1] / k, cells[c * 4 + 2] / k);
    cy.push(co.yb);
    cr.push(co.rg);
  }
  const cellSdYb = sd(cy);
  const cellSdRg = sd(cr);

  // Lighter threads: much brighter than the dark half *and* a different tint.
  // Compared with each other (not with neutral), so the light's own colour
  // cancels out and this works before white balance is applied.
  let bright: BrightThreads | null = null;
  let mixed = false;
  if (nb > n * 0.05) {
    const bo = logOpponent(br / nb, bg / nb, bb / nb);
    const ratio = luminance(br / nb, bg / nb, bb / nb) / Math.max(luminance(r, g, b), EPS);
    bright = { rg: bo.rg, yb: bo.yb, ratio };
    mixed = ratio > 1.8 && Math.hypot(o.rg - bo.rg, o.yb - bo.yb) > 0.1;
  }

  return {
    ok: true,
    r, g, b,
    rg: o.rg, yb: o.yb, l: o.l,
    level: luminance(r, g, b),
    clippedFrac,
    keptFrac: kept / n,
    cellSdYb,
    cellSdRg,
    seYb: cy.length > 1 ? cellSdYb / Math.sqrt(cy.length) : 0.1,
    nCells: cy.length,
    bright,
    mixed,
  };
}
