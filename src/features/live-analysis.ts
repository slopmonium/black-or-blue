// Each camera frame: measure the box, smooth it, remove the light, and
// publish the answer to the session.

import { roiStats, sceneIlluminant, type RoiStats } from '../analysis';
import type { CameraInfo } from '../camera/camera';
import type { FrameSampler } from '../camera/viewfinder';
import { illuminantFor } from '../core/illuminant';
import { boundaryModel, samplesFor } from '../core/model';
import { computeReading, neitherSigma, type Reading } from '../core/reading';
import { MeasurementSmoother, SceneTracker, SMOOTHING_ALPHA } from '../core/smoothing';
import type { AppState } from '../core/types';
import type { Session } from '../state/session';
import type { Store } from '../lib/store';

export interface LiveAnalysisDeps {
  app: Store<AppState>;
  session: Store<Session>;
  camera: Store<CameraInfo>;
  sampler: FrameSampler;
}

export class LiveAnalysis {
  private readonly deps: LiveAnalysisDeps;
  private readonly measurement = new MeasurementSmoother();
  private readonly scene = new SceneTracker();
  private readonly boxListeners = new Set<(roi: RoiStats) => void>();

  constructor(deps: LiveAnalysisDeps) {
    this.deps = deps;
  }

  /** Every analysed box, before it's turned into an answer (calibration listens to these). */
  onBox(listener: (roi: RoiStats) => void): () => void {
    this.boxListeners.add(listener);
    return () => this.boxListeners.delete(listener);
  }

  /** Forget what was seen, e.g. after switching lens. */
  reset(): void {
    this.measurement.reset();
    this.scene.reset();
  }

  /** Analyse the current video frame. Does nothing while an answer is held. */
  analyseFrame(): void {
    const { app, session, sampler } = this.deps;
    if (session.get().phase === 'held') return;
    const frame = sampler.sampleBox();
    if (!frame) return;
    const roi = roiStats(frame.pixels, frame.side, frame.side);
    const { settings } = app.get();
    const alpha = SMOOTHING_ALPHA[settings.smoothing];
    if (settings.mode === 'scene') {
      const sc = sampler.sampleScene(frame.geometry);
      this.scene.add(sceneIlluminant(sc.pixels, sc.w, sc.h, sc.exclude), alpha);
    }
    if (roi.ok) this.measurement.add(roi, alpha);
    this.boxListeners.forEach((l) => l(roi));
    const reading = this.read(app.get());
    session.update((s) => ({ ...s, roi, reading, boxPx: frame.side }));
  }

  private read(state: AppState): Reading | null {
    const m = this.measurement.current;
    if (!m) return null;
    const { mode, sceneStrength } = state.settings;
    const illuminant = illuminantFor(mode, state.whiteRef, this.scene.current, sceneStrength);
    return computeReading({
      measurement: m,
      jitter: this.measurement.jitter,
      illuminant,
      model: boundaryModel(state),
      sigma: neitherSigma(mode, illuminant, this.deps.camera.get().torchOn),
      samples: samplesFor(state.samples, mode),
    });
  }
}
