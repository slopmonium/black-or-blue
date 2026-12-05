// The light to remove, per light-correction mode.

import { clampVec, type Tint } from '../analysis';
import type { Illuminant } from './reading';
import type { Mode, WhiteRef } from './types';

/** Auto never removes more than this much cast: beyond it the surroundings are probably coloured, not the light. */
const SCENE_MAX_CAST = 0.8;

export function illuminantFor(mode: Mode, whiteRef: WhiteRef | null, scene: Tint | null, sceneStrength: number): Illuminant {
  if (mode === 'white') {
    return whiteRef ? { rg: whiteRef.rg, yb: whiteRef.yb, ok: true } : { rg: 0, yb: 0, ok: false };
  }
  if (mode === 'scene') {
    if (!scene) return { rg: 0, yb: 0, ok: false };
    const c = clampVec(scene, SCENE_MAX_CAST);
    return { rg: c.rg * sceneStrength, yb: c.yb * sceneStrength, ok: true };
  }
  return { rg: 0, yb: 0, ok: true };
}
