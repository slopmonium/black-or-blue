// Plain-language names for tints.

import { inBlueRegion, linearHue } from './hue';

/**
 * Name the colour family of a tint that isn't black or blue. Lightness is
 * unknown (auto-exposure), so pairs like brown/orange or red/pink share a name.
 * Angle bands come from typical garment colours.
 */
export function hueName(rg: number, yb: number): string {
  const a = (Math.atan2(yb, rg) * 180) / Math.PI; // 0° = red, 90° = blue, ±180° = green, −90° = yellow
  if (a >= -35 && a < 0) return 'red / burgundy';
  if (a >= 0 && a < 25) return 'pink / magenta';
  if (a >= 25 && a < 60) return 'purple / violet';
  if (a >= 60 && a < 128) {
    // Blue in log terms; outside the blue region it leans one way or the other.
    if (inBlueRegion(rg, yb)) return 'blue';
    return linearHue(rg, yb).angle > 0 ? 'purple / violet' : 'teal / turquoise';
  }
  if (a >= 128 && a < 165) return 'teal / turquoise';
  if (a >= 165 || a < -112) return 'green';
  if (a >= -112 && a < -75) return 'yellow / olive / khaki';
  return 'brown / orange / tan';
}

/** Plain-language description of a corrected tint relative to the boundary `t`. */
export function describeTint(rg: number, yb: number, t: number): string {
  const chroma = Math.hypot(rg, yb);
  if (yb >= t) {
    if (rg > 0.6 * Math.max(yb, 0.05) && rg > 0.12) return 'purple-ish blue';
    if (rg < -0.6 * Math.max(yb, 0.05) && rg < -0.12) return 'teal-ish blue';
    const over = yb - t;
    if (over < 0.08) return 'faint blue — navy-black?';
    if (over < 0.3) return 'navy / dark blue';
    return 'clearly blue';
  }
  // Auto-exposure hides lightness, so grey looks just like black.
  if (chroma < 0.1) return 'neutral (black or grey)';
  if (rg > 0.15 && yb < 0) return 'warm black';
  if (rg < -0.15) return 'greenish black';
  if (yb < -0.15) return 'warm black (yellow light?)';
  if (yb > 0) return 'slightly cool black';
  return 'black';
}
