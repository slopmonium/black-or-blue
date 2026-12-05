// The three light-correction modes: names, default boundaries, and order.

import type { Mode, WhiteRef } from './types';
import { ago } from './time';

export const MODES: readonly Mode[] = ['camera', 'scene', 'white'];

export const MODE_NAME: Readonly<Record<Mode, string>> = { camera: 'Quick', scene: 'Auto', white: 'White paper' };

/**
 * Default black/blue boundary on the yb blueness axis, per mode. Chosen with
 * test/simulate.ts (spectral fabrics × indoor lights).
 */
export const DEFAULT_BOUNDARY: Readonly<Record<Mode, number>> = { camera: 0.2, scene: 0.2, white: 0.2 };

/** One line on what the mode does, shown when switching to it. */
export function modeHelp(mode: Mode, whiteRef: WhiteRef | null, now = Date.now()): string {
  switch (mode) {
    case 'camera':
      return "Quick: uses the phone's own colours. Best in daylight or with the light on.";
    case 'scene':
      return 'Auto: removes the colour of the room light, judged from things around the clothes.';
    case 'white':
      return whiteRef ? `White paper: using your calibration from ${ago(whiteRef.t, now)}.` : 'White paper: calibrate first.';
  }
}

/** The mode `step` places along (swipe left = +1), or null past either end. */
export function neighbourMode(mode: Mode, step: 1 | -1): Mode | null {
  return MODES[MODES.indexOf(mode) + step] ?? null;
}
