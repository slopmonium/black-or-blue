// Changes made from the settings sheet.

import type { Camera } from '../camera/camera';
import { biasFromLean } from '../core/summaries';
import type { AppState, BoxSize, Smoothing } from '../core/types';
import { clearSamples, clearWhiteRef, removeSample, resetState, updateSettings } from '../state/app-state';
import { exportJson, importJson } from '../state/persistence';
import type { Session } from '../state/session';
import type { Store } from '../lib/store';
import type { Notify } from './notify';

export interface SettingsDeps {
  app: Store<AppState>;
  session: Store<Session>;
  camera: Camera;
  notify: Notify;
}

export type Option = { key: 'roiSize'; value: BoxSize } | { key: 'smoothing'; value: Smoothing };

export class SettingsActions {
  private readonly deps: SettingsDeps;

  constructor(deps: SettingsDeps) {
    this.deps = deps;
  }

  /** Remove the white-paper calibration and release the colour-balance lock. */
  clearCalibration(): void {
    const { app, camera } = this.deps;
    app.update(clearWhiteRef);
    if (app.get().settings.wbLock && camera.info.get().lockSupported) {
      app.update((s) => updateSettings(s, { wbLock: false }));
      void camera.lockWhiteBalance(false);
    }
  }

  removeSample(id: string): void {
    this.deps.app.update((s) => removeSample(s, id));
  }

  /** Remove the current mode's examples. */
  clearSamples(): void {
    this.deps.app.update((s) => clearSamples(s, s.settings.mode));
  }

  /** "When unsure, lean towards": −30 (black) .. +30 (blue). */
  setLean(lean: number): void {
    this.deps.app.update((s) => updateSettings(s, { bias: biasFromLean(lean) }));
  }

  setOption(option: Option): void {
    this.deps.app.update((s) => updateSettings(s, { [option.key]: option.value }));
  }

  /** Auto correction strength, 0..100 %. */
  setSceneStrength(percent: number): void {
    this.deps.app.update((s) => updateSettings(s, { sceneStrength: percent / 100 }));
  }

  async setWhiteBalanceLock(on: boolean): Promise<void> {
    const { app, camera, notify } = this.deps;
    const ok = await camera.lockWhiteBalance(on);
    notify(ok ? (on ? 'Camera white balance locked' : 'Camera white balance on auto') : 'This camera would not lock white balance');
    app.update((s) => updateSettings(s, { wbLock: ok ? on : false }));
  }

  setShowNumbers(on: boolean): void {
    this.deps.app.update((s) => updateSettings(s, { showNumbers: on }));
  }

  /** The calibration as a file to save. */
  exportFile(now = new Date()): { name: string; json: string } {
    return { name: `black-or-blue-calibration-${now.toISOString().slice(0, 10)}.json`, json: exportJson(this.deps.app.get(), now) };
  }

  importFile(text: string): void {
    const { app, notify } = this.deps;
    try {
      const state = importJson(text);
      app.set(state);
      const n = state.samples.length;
      notify(`Imported ${n} example${n === 1 ? '' : 's'}${state.whiteRef ? ' and a calibration' : ''}`);
    } catch (err) {
      notify(`Import failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** Forget calibration, examples and settings. */
  resetAll(): void {
    const { app, session, camera, notify } = this.deps;
    app.set(resetState());
    session.update((s) => (s.phase === 'calibrating' ? { ...s, phase: 'live' } : s));
    void camera.lockWhiteBalance(false);
    notify('Everything reset');
  }
}
