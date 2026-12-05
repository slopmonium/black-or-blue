// Colour-space conversions. Everything else works in *log-opponent
// chromaticity* of linear RGB:
//
//   rg = ln R − ln G               (red ↔ green)
//   yb = ln B − (ln R + ln G) / 2  (blue ↔ yellow; >0 means "bluer than neutral")
//
// Both are ratios, so they ignore overall brightness. That matters because a
// phone's auto-exposure will happily brighten a black shirt to mid-grey; the
// absolute level tells us little, the channel *ratios* tell us the tint.
//
// White balance in this space is a subtraction: dividing every pixel by the
// illuminant colour is the same as subtracting the illuminant's (rg, yb).

import type { Rgb8, Tint } from './types';

export const EPS = 1e-4;

/** 8-bit sRGB code value → linear light (0..1). */
export const LIN: Float32Array = (() => {
  const t = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const c = i / 255;
    t[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  return t;
})();

export function linearToSrgb8(x: number): number {
  const c = x <= 0 ? 0 : x >= 1 ? 1 : x;
  const v = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return Math.round(v * 255);
}

export function luminance(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export interface LogOpponent extends Tint {
  /** Mean log level. */
  l: number;
}

export function logOpponent(r: number, g: number, b: number): LogOpponent {
  const lr = Math.log(Math.max(r, EPS));
  const lg = Math.log(Math.max(g, EPS));
  const lb = Math.log(Math.max(b, EPS));
  return { rg: lr - lg, yb: lb - 0.5 * (lr + lg), l: (lr + lg + lb) / 3 };
}

/** Inverse of logOpponent: (rg, yb, l) → linear RGB. */
export function fromLogOpponent(rg: number, yb: number, l: number): { r: number; g: number; b: number } {
  const lb = l + (2 * yb) / 3;
  const base = l - yb / 3;
  return {
    r: Math.exp(base + rg / 2),
    g: Math.exp(base - rg / 2),
    b: Math.exp(lb),
  };
}

/** A displayable sRGB swatch for a corrected tint at a fixed dark-fabric level. */
export function swatch(rg: number, yb: number, level = 0.05): Rgb8 {
  const c = fromLogOpponent(rg, yb, 0);
  const k = level / luminance(c.r, c.g, c.b);
  return [linearToSrgb8(c.r * k), linearToSrgb8(c.g * k), linearToSrgb8(c.b * k)];
}
