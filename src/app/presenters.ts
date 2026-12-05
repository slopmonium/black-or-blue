// State → what each view shows. Pure functions, so the views stay dumb and
// these can be tested without a browser.

import { swatch, type BoundaryModel, type RoiStats } from '../analysis';
import type { CameraInfo } from '../camera/camera';
import { measurementText } from '../core/diagnostics';
import { heldChoices, type HeldChoices } from '../core/feedback';
import { MODE_NAME } from '../core/modes';
import { samplesFor } from '../core/model';
import { sureLevel, type Reading } from '../core/reading';
import { boundarySummary, calibrationSummary, leanFromBias, leanLabel } from '../core/summaries';
import { ago } from '../core/time';
import type { AppState, Mode, WhiteRef } from '../core/types';
import { checkPaper, type PaperCheck } from '../core/white-paper';
import { caption, chipColour, formatBlueness, gaugePosition, headline } from '../core/wording';
import type { Session } from '../state/session';
import type { ReadoutProps } from '../ui/readout-view';
import type { SettingsProps } from '../ui/settings-view';
import type { StripInput } from '../ui/strip';
import type { TargetProps } from '../ui/target-view';
import type { TopBarProps } from '../ui/top-bar-view';

/** The status pill: which light correction is in use, and how fresh the calibration is. */
export function topBarProps(mode: Mode, whiteRef: WhiteRef | null, camera: CameraInfo, now = Date.now()): TopBarProps {
  const torch = { torchSupported: camera.torchSupported, torchOn: camera.torchOn };
  switch (mode) {
    case 'white':
      return whiteRef
        ? { status: `White paper · ${ago(whiteRef.t, now)}`, tone: 'good', ...torch }
        : { status: 'White paper · not set', tone: 'warn', ...torch };
    case 'camera':
      return { status: camera.torchOn ? 'Quick · light on' : 'Quick', tone: 'plain', ...torch };
    case 'scene':
      return { status: MODE_NAME.scene, tone: 'good', ...torch };
  }
}

export function readoutProps(reading: Reading, model: BoundaryModel, numbers: { show: boolean; boxPx: number; roi: RoiStats | null }): ReadoutProps {
  return {
    verdict: reading.label,
    sure: sureLevel(reading.sure),
    word: headline(reading),
    caption: caption(reading, model.t),
    chip: chipColour(reading),
    gauge: gaugePosition(reading.yb, model.t),
    numbers: numbers.show ? measurementText(reading, model, numbers.boxPx, numbers.roi?.ok ? numbers.roi.bright : null) : null,
  };
}

export function targetProps(session: Session, state: AppState): TargetProps {
  const caption = session.phase === 'calibrating' ? 'White paper here' : session.phase === 'held' ? 'Paused' : null;
  return { size: state.settings.roiSize, caption, progress: session.capture };
}

export function paperCheckFor(session: Session): PaperCheck | null {
  return session.phase === 'calibrating' ? checkPaper(session.roi, session.capture > 0) : null;
}

export function heldChoicesFor(session: Session): HeldChoices | null {
  const s = session.snapshot;
  return session.phase === 'held' && s ? heldChoices(s.label, s.sure) : null;
}

/** The yb shown on the settings strip: the live reading, or the held one. */
export function currentBlueness(session: Session): number | null {
  if (session.phase === 'held') return session.snapshot?.yb ?? null;
  return session.reading?.yb ?? null;
}

/** The settings strip: this mode's examples, the dividing line, and the current reading. */
export function stripInput(state: AppState, model: BoundaryModel, current: number | null): StripInput {
  return { examples: samplesFor(state.samples, state.settings.mode), boundary: model.t, current };
}

export function settingsProps(state: AppState, model: BoundaryModel, camera: CameraInfo, current: number | null, now = Date.now()): SettingsProps {
  const { settings: st, whiteRef: wr } = state;
  const mode = st.mode;
  const inMode = samplesFor(state.samples, mode);
  // This mode's examples first, newest first.
  const sorted = [...state.samples].sort((x, y) => Number(x.mode === mode) - Number(y.mode === mode) || x.t - y.t).reverse();
  const lean = leanFromBias(st.bias);
  const strength = Math.round(st.sceneStrength * 100);
  return {
    calibration: { ...calibrationSummary(wr, now), swatch: wr ? swatch(wr.rg, wr.yb, 0.55) : null },
    modeName: MODE_NAME[mode],
    boundaryText: boundarySummary(model, mode, st.bias),
    strip: stripInput(state, model, current),
    samples: sorted.map((s) => ({
      id: s.id,
      label: s.label,
      swatch: swatch(s.rg, s.yb),
      meta: `${st.showNumbers ? `${formatBlueness(s.yb)} · ` : ''}${s.mode === mode ? '' : `${MODE_NAME[s.mode]} · `}${s.torch ? 'light on · ' : ''}${ago(s.t, now)}`,
      otherMode: s.mode !== mode,
    })),
    canClearSamples: inMode.length > 0,
    lean,
    leanLabel: leanLabel(lean),
    roiSize: st.roiSize,
    smoothing: st.smoothing,
    sceneStrengthPct: strength,
    torch: { supported: camera.torchSupported, on: camera.torchOn },
    lock: { supported: camera.lockSupported, on: st.wbLock },
    showNumbers: st.showNumbers,
    lenses: camera.devices.map((d, i) => ({ id: d.deviceId, label: d.label || `Camera ${i + 1}`, selected: d.deviceId === camera.deviceId })),
    cameraText: camera.running
      ? `${camera.width ?? '?'}×${camera.height ?? '?'} · phone light ${camera.torchSupported ? 'available' : 'not available'} · colour-balance lock ${camera.lockSupported ? 'available' : 'not available'} in this browser`
      : 'Camera not started.',
  };
}
