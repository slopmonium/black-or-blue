// Exponential smoothing of per-frame measurements, so the answer is steady
// but still follows the camera.

import type { RoiReading, SceneEstimate, Tint } from '../analysis';
import type { Measurement } from './reading';
import type { Smoothing } from './types';

/** EMA weight per analysed frame (~15 fps). */
export const SMOOTHING_ALPHA: Readonly<Record<Smoothing, number>> = { l: 0.45, m: 0.22, h: 0.1 };

/** Smooths the box's measurement and tracks how much it jumps around. */
export class MeasurementSmoother {
  private m: Measurement | null = null;
  private jitterVar = 0;

  get current(): Measurement | null {
    return this.m;
  }

  /** Frame-to-frame spread of yb. */
  get jitter(): number {
    return Math.sqrt(this.jitterVar);
  }

  reset(): void {
    this.m = null;
    this.jitterVar = 0;
  }

  add(roi: RoiReading, alpha: number): void {
    const mixed = roi.mixed ? 1 : 0;
    const m = this.m;
    if (!m) {
      this.m = { rg: roi.rg, yb: roi.yb, level: roi.level, seYb: roi.seYb, cellSdYb: roi.cellSdYb, mixed };
      this.jitterVar = 0;
      return;
    }
    const d = roi.yb - m.yb;
    m.rg += alpha * (roi.rg - m.rg);
    m.yb += alpha * d;
    m.level += alpha * (roi.level - m.level);
    m.seYb += alpha * (roi.seYb - m.seYb);
    m.cellSdYb += alpha * (roi.cellSdYb - m.cellSdYb);
    m.mixed += alpha * (mixed - m.mixed);
    this.jitterVar += alpha * (d * d - this.jitterVar);
  }
}

/** Frames without a usable scene estimate before Auto gives up (and restarts afresh). */
const SCENE_PATIENCE = 15;

/** Smooths the room-light estimate used by Auto, and forgets it when the room drops out of view. */
export class SceneTracker {
  private tint: Tint | null = null;
  private misses = 99;

  /** The light's tint, or null when there hasn't been a usable estimate recently. */
  get current(): Tint | null {
    return this.tint && this.misses < SCENE_PATIENCE ? this.tint : null;
  }

  reset(): void {
    this.tint = null;
  }

  add(estimate: SceneEstimate, alpha: number): void {
    if (!estimate.ok) {
      this.misses++;
      return;
    }
    if (!this.tint || this.misses > SCENE_PATIENCE) this.tint = { rg: estimate.rg, yb: estimate.yb };
    else {
      this.tint.rg += alpha * (estimate.rg - this.tint.rg);
      this.tint.yb += alpha * (estimate.yb - this.tint.yb);
    }
    this.misses = 0;
  }
}
