// Calibrating with white paper: is what's in the box usable, and is the
// captured reference good enough to keep?

import type { RoiStats } from '../analysis';

/** Frames averaged into one white reference (~1 s). */
export const WHITE_FRAMES = 14;

export interface PaperCheck {
  ok: boolean;
  message: string;
}

/** Live feedback while the paper is in the box. */
export function checkPaper(roi: RoiStats | null, capturing: boolean): PaperCheck {
  if (!roi) return { ok: false, message: 'Waiting for the camera…' };
  if (capturing) return { ok: true, message: 'Hold still…' };
  if (!roi.ok && roi.reason === 'clipped') return { ok: false, message: 'Too bright. Tilt the paper away from the light.' };
  if (!roi.ok || roi.level < 0.02) return { ok: false, message: 'Too dark. Add some light.' };
  if (roi.cellSdYb > 0.15) return { ok: false, message: 'Fill the whole box with the paper.' };
  if (Math.hypot(roi.rg, roi.yb) > 1.2) return { ok: false, message: "That doesn't look white. Use plain paper." };
  return { ok: true, message: 'Looks good. Tap “Use this paper”.' };
}

export interface PaperReading {
  rg: number;
  yb: number;
  level: number;
  cellSd: number;
  clipped: number;
}

export type PaperResult = { ok: true; paper: PaperReading } | { ok: false; error: string };

/** Average the captured frames and decide whether they make a usable reference. */
export function evaluatePaper(frames: readonly RoiStats[]): PaperResult {
  const good = frames.filter((f) => f.ok);
  if (good.length < frames.length * 0.6) return { ok: false, error: 'Too much glare — tilt the paper slightly and try again' };
  const mean = (pick: (f: (typeof good)[number]) => number) => good.reduce((s, f) => s + pick(f), 0) / good.length;
  const paper: PaperReading = {
    rg: mean((f) => f.rg),
    yb: mean((f) => f.yb),
    level: mean((f) => f.level),
    cellSd: mean((f) => f.cellSdYb),
    clipped: mean((f) => f.clippedFrac),
  };
  if (paper.level < 0.02) return { ok: false, error: 'Too dark for a white reference — add some light' };
  if (paper.clipped > 0.25) return { ok: false, error: 'Overexposed — tilt the paper away from the light' };
  if (Math.hypot(paper.rg, paper.yb) > 1.2) return { ok: false, error: "That doesn't look white or grey — use plain paper" };
  if (paper.cellSd > 0.15) return { ok: false, error: 'Uneven — fill the whole box with the paper' };
  return { ok: true, paper };
}
