// Calibrating with white paper: guide, capture ~1 s of frames, check them,
// store the reference and lock the camera's colour balance.

import type { RoiStats } from '../analysis';
import type { Camera } from '../camera/camera';
import { evaluatePaper, WHITE_FRAMES, type PaperReading } from '../core/white-paper';
import type { AppState } from '../core/types';
import { setWhiteRef } from '../state/app-state';
import type { Session } from '../state/session';
import type { Store } from '../lib/store';
import type { Notify } from './notify';

export interface CalibrationDeps {
  app: Store<AppState>;
  session: Store<Session>;
  camera: Camera;
  notify: Notify;
}

export class Calibration {
  private readonly deps: CalibrationDeps;
  private frames: RoiStats[] | null = null;

  constructor(deps: CalibrationDeps) {
    this.deps = deps;
    // Leaving calibration, or changing mode, abandons a capture in progress.
    deps.session.select((s) => s.phase, (phase) => phase !== 'calibrating' && this.abandon());
    deps.app.select((s) => s.settings.mode, () => this.abandon());
  }

  /** Show the calibration steps (replaces any held answer). */
  begin(): void {
    this.deps.session.update((s) => ({ ...s, phase: 'calibrating', snapshot: null }));
  }

  cancel(): void {
    this.deps.session.update((s) => (s.phase === 'calibrating' ? { ...s, phase: 'live' } : s));
  }

  /** Start capturing the paper. */
  capture(): void {
    if (this.frames) return;
    this.frames = [];
    this.setProgress(0.02);
  }

  /** Feed every analysed box here; collects frames while capturing. */
  addBox(roi: RoiStats): void {
    const frames = this.frames;
    if (!frames) return;
    frames.push(roi);
    this.setProgress(frames.length / WHITE_FRAMES);
    if (frames.length < WHITE_FRAMES) return;
    this.frames = null;
    setTimeout(() => this.setProgress(0), 250);
    const result = evaluatePaper(frames);
    if (!result.ok) {
      this.deps.notify(result.error, 3500);
      return;
    }
    void this.store(result.paper);
  }

  private async store(paper: PaperReading): Promise<void> {
    const { app, session, camera, notify } = this.deps;
    const locked = await camera.lockWhiteBalance(true);
    app.update((s) => setWhiteRef(s, { rg: paper.rg, yb: paper.yb, t: Date.now(), torch: camera.info.get().torchOn, locked }));
    session.update((s) => ({ ...s, phase: 'live' }));
    notify(locked ? 'Calibrated · camera colour balance locked' : 'Calibrated for this light');
  }

  private abandon(): void {
    if (!this.frames) return;
    this.frames = null;
    this.setProgress(0);
  }

  private setProgress(capture: number): void {
    this.deps.session.update((s) => (s.capture === capture ? s : { ...s, capture }));
  }
}
