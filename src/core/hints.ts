// One tip at a time, most useful first. A tip can name an action that fixes
// the problem; *what* the action does is up to whoever shows the tip, so this
// stays free of camera and UI code.

import type { BoundarySource, RoiStats } from '../analysis';
import type { Reading } from './reading';
import type { Mode, WhiteRef } from './types';

export type HintActionId = 'torch-on' | 'calibrate' | 'review';

export interface Hint {
  text: string;
  action?: { id: HintActionId; label: string };
}

export interface HintContext {
  reading: Reading | null;
  roi: RoiStats | null;
  mode: Mode;
  whiteRef: WhiteRef | null;
  torch: { supported: boolean; on: boolean };
  boundarySource: BoundarySource;
  /** Holding an answer or calibrating: no tips then. */
  busy: boolean;
}

export function hintFor(c: HintContext): Hint | null {
  const { reading: r, roi, mode, whiteRef } = c;
  const torch = c.torch.supported && !c.torch.on ? ({ id: 'torch-on', label: 'Turn on light' } as const) : undefined;
  const calibrate = (label: string) => ({ id: 'calibrate', label }) as const;
  if (c.busy) return null;
  if (roi && !roi.ok && roi.reason === 'clipped') return { text: 'Too much glare. Tilt the phone a little.' };
  if (!r) return null;
  if (r.level < 0.004) return { text: "It's too dark to see colour.", action: torch };
  if (r.jitter > 0.12) return { text: 'Hold steady…' };
  if (r.cellSd > 0.22) return { text: 'Different colours in the box. Aim at a plain area.' };
  if (r.mixed && r.label !== 'neither' && r.confidence < 0.5) return { text: 'Move closer so the threads look sharp.' };
  if (mode === 'white' && !whiteRef) return { text: 'Calibrate with white paper first.', action: calibrate('Calibrate') };
  if (mode === 'white' && whiteRef && c.torch.supported && whiteRef.torch !== c.torch.on) {
    return { text: `You calibrated with the light ${whiteRef.torch ? 'on' : 'off'}.`, action: calibrate('Recalibrate') };
  }
  if (mode === 'scene' && !r.il.ok) return { text: 'Step back so some of the room shows around the clothes.', action: calibrate('Use paper') };
  if (c.boundarySource === 'conflict') return { text: 'Some of your examples disagree.', action: { id: 'review', label: 'Review' } };
  if (mode === 'camera' && r.yb < -0.3 && !c.torch.on) {
    return { text: 'Warm indoor light can make navy look black.', action: torch ?? calibrate('Calibrate') };
  }
  return null;
}
