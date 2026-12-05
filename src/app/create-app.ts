// The composition root: creates the state, services, features and views, and
// connects them. The only module that knows about all the others.

import type { Label } from '../analysis';
import { Camera } from '../camera/camera';
import { FrameSampler, viewGeometry } from '../camera/viewfinder';
import { hintFor, type HintActionId } from '../core/hints';
import { boundaryModel } from '../core/model';
import { sureLevel } from '../core/reading';
import { announcement } from '../core/wording';
import { Calibration } from '../features/calibration';
import { CameraControl, startErrorMessage } from '../features/camera-control';
import { Hold } from '../features/hold';
import { Installer, type InstallPromptEvent } from '../features/install';
import { LiveAnalysis } from '../features/live-analysis';
import { ModeSwitcher } from '../features/modes';
import type { Notify } from '../features/notify';
import { SettingsActions } from '../features/settings';
import { pressShutter } from '../features/shutter';
import { Store } from '../lib/store';
import { markHelpSeen } from '../state/app-state';
import { createPersistence } from '../state/persistence';
import { initialSession, type Session } from '../state/session';
import { Announcer } from '../ui/announcer';
import { CalibrationView } from '../ui/calibration-view';
import { byId } from '../ui/dom';
import { download } from '../ui/download';
import { FeedbackView } from '../ui/feedback-view';
import { FreezeView } from '../ui/freeze-view';
import { HintView } from '../ui/hint-view';
import { bindKeys, bindSwipe } from '../ui/input';
import { InstallView } from '../ui/install-view';
import { LiveControlsView } from '../ui/live-controls-view';
import { ReadoutView } from '../ui/readout-view';
import { SettingsView } from '../ui/settings-view';
import { Sheets } from '../ui/sheets';
import { StartView } from '../ui/start-view';
import { TargetView } from '../ui/target-view';
import { Toast } from '../ui/toast';
import { TopBarView } from '../ui/top-bar-view';
import { VERSION } from '../version';
import { bind } from './bind';
import {
  currentBlueness, heldChoicesFor, paperCheckFor, readoutProps, settingsProps, stripInput, targetProps, topBarProps,
} from './presenters';

/** How often the settings strip follows the camera while the sheet is open. */
const STRIP_INTERVAL_MS = 200;
/** How often "calibrated 5 min ago" is refreshed. */
const CLOCK_INTERVAL_MS = 30_000;

export function createApp(): void {
  const appEl = byId('app');
  const video = byId<HTMLVideoElement>('video');

  // ---- state
  const persistence = createPersistence(localStorage);
  const app = new Store(persistence.load());
  app.subscribe((s) => persistence.save(s));
  const session = new Store<Session>(initialSession);
  const clock = new Store(Date.now());
  setInterval(() => clock.set(Date.now()), CLOCK_INTERVAL_MS);

  // ---- services
  const toast = new Toast(byId('toast'));
  const notify: Notify = (message, ms) => toast.show(message, ms);
  const camera = new Camera(video);
  const target = new TargetView();
  const sheets = new Sheets(document);
  const installer = new Installer();

  // ---- features
  const analysis = new LiveAnalysis({ app, session, camera: camera.info, sampler: new FrameSampler(video, target.element) });
  const calibration = new Calibration({ app, session, camera, notify });
  analysis.onBox((roi) => calibration.addBox(roi));
  const modes = new ModeSwitcher({ app, session, notify });
  const hold = new Hold({ app, session, camera: camera.info, notify });
  const settings = new SettingsActions({ app, session, camera, notify });
  const cameraControl = new CameraControl({
    camera, video, app, notify,
    onFrame: () => analysis.analyseFrame(),
    onStarted: () => analysis.reset(),
  });

  // ---- actions that span features
  const startView = new StartView(() => void startCamera());

  async function startCamera(): Promise<void> {
    startView.setBusy(true);
    try {
      await cameraControl.start();
      startView.hide();
      app.update(markHelpSeen);
    } catch (e) {
      startView.show(startErrorMessage(e));
    } finally {
      startView.setBusy(false);
    }
  }

  async function switchLens(run: () => Promise<void>): Promise<void> {
    try {
      await run();
    } catch (e) {
      startView.show(`Could not switch camera (${e instanceof Error ? e.name : String(e)}).`);
    }
  }

  function startCalibration(): void {
    sheets.closeAll();
    if (app.get().settings.mode !== 'white') modes.set('white', { announce: false });
    calibration.begin();
  }

  const shutter = () => pressShutter({
    phase: () => session.get().phase,
    cameraRunning: () => camera.info.get().running,
    hold: () => hold.hold(),
    resume: () => hold.resume(),
    captureWhite: () => calibration.capture(),
  });

  const runHintAction: Record<HintActionId, () => void> = {
    'torch-on': () => void cameraControl.setTorch(true),
    calibrate: startCalibration,
    review: () => sheets.open('settingsSheet'),
  };

  async function install(): Promise<void> {
    const outcome = await installer.install();
    if (outcome === 'accepted') notify('Installing…');
    if (outcome !== 'manual') return;
    installView.showInstructions(installer.platform.isIOS(), installer.platform.isIOSSafari());
    sheets.open('installSheet');
  }

  // ---- views and their inputs
  const topBar = new TopBarView({
    onTorch: () => void cameraControl.setTorch(!camera.info.get().torchOn),
    onStatus: () => sheets.open('settingsSheet'),
    onHelp: () => sheets.open('helpSheet'),
  });
  const readout = new ReadoutView(appEl);
  const announcer = new Announcer(byId('srLive'));
  const hint = new HintView((id) => runHintAction[id]());
  const liveControls = new LiveControlsView({
    onMode: (m) => modes.set(m),
    onSettings: () => sheets.open('settingsSheet'),
    onShutter: shutter,
    onSwitchLens: () => void switchLens(() => cameraControl.nextDevice()),
  });
  const teach = (label: Label) => () => hold.teach(label);
  const feedback = new FeedbackView(appEl, {
    onYes: () => hold.confirm(),
    onBlack: teach('black'),
    onBlue: teach('blue'),
    onResume: () => hold.resume(),
  });
  const calibrationView = new CalibrationView(appEl, {
    onCapture: () => calibration.capture(),
    onCancel: () => calibration.cancel(),
  });
  const freeze = new FreezeView(video);
  const settingsView = new SettingsView({
    onCalibrate: startCalibration,
    onClearCalibration: () => settings.clearCalibration(),
    onRemoveSample: (id) => settings.removeSample(id),
    onClearSamples: () => settings.clearSamples(),
    onLean: (lean) => settings.setLean(lean),
    onBoxSize: (value) => settings.setOption({ key: 'roiSize', value }),
    onSmoothing: (value) => settings.setOption({ key: 'smoothing', value }),
    onSceneStrength: (pct) => settings.setSceneStrength(pct),
    onTorch: (on) => void cameraControl.setTorch(on),
    onLock: (on) => void settings.setWhiteBalanceLock(on),
    onShowNumbers: (on) => settings.setShowNumbers(on),
    onLens: (id) => void switchLens(() => cameraControl.useDevice(id)),
    onExport: () => {
      const file = settings.exportFile();
      download(file.name, file.json);
    },
    onImport: (text) => settings.importFile(text),
    onReset: () => settings.resetAll(),
  });
  const installView = new InstallView(() => void install());

  bindSwipe(appEl, { ignore: '.sheet, button, input, select, .readout', onSwipe: (d) => modes.step(d) });
  bindKeys({
    isBusy: () => sheets.isOpen(),
    onShutter: shutter,
    onBack: () => {
      if (sheets.isOpen()) sheets.closeAll();
      else if (session.get().phase === 'calibrating') calibration.cancel();
      else hold.resume();
    },
  });
  sheets.onClose(() => app.update(markHelpSeen));

  // ---- state → views
  bind([app, camera.info, clock], () => topBarProps(app.get().settings.mode, app.get().whiteRef, camera.info.get(), clock.get()), (p) => topBar.render(p));
  bind([app, session], () => targetProps(session.get(), app.get()), (p) => target.render(p));
  bind(
    [app, session, camera.info],
    () => ({ visible: session.get().phase === 'live', mode: app.get().settings.mode, canSwitchLens: camera.info.get().devices.length >= 2 }),
    (p) => liveControls.render(p),
  );
  bind([session], () => heldChoicesFor(session.get()), (c) => feedback.render(c));
  bind([session], () => paperCheckFor(session.get()), (c) => calibrationView.render(c));
  session.select((s) => s.phase === 'held', (held) => {
    if (!held) return freeze.unfreeze();
    const g = viewGeometry(video, target.element);
    freeze.freeze({ source: g.visible, width: g.view.width, height: g.view.height });
  });

  // The answer and its tip follow every frame.
  const renderAnswer = () => {
    const s = session.get();
    const state = app.get();
    const cam = camera.info.get();
    const model = boundaryModel(state);
    hint.render(hintFor({
      reading: s.reading,
      roi: s.roi,
      mode: state.settings.mode,
      whiteRef: state.whiteRef,
      torch: { supported: cam.torchSupported, on: cam.torchOn },
      boundarySource: model.source,
      busy: s.phase !== 'live',
    }));
    if (!s.reading) {
      readout.renderIdle();
      return;
    }
    readout.render(readoutProps(s.reading, model, { show: state.settings.showNumbers, boxPx: s.boxPx, roi: s.roi }));
    announcer.update(`${s.reading.label}:${sureLevel(s.reading.sure)}`, announcement(s.reading, model.t));
  };
  for (const s of [session, app, camera.info]) s.subscribe(renderAnswer);

  // Settings: in full when anything saved or about the camera changes, the strip as the camera moves.
  const renderSettings = () =>
    settingsView.render(settingsProps(app.get(), boundaryModel(app.get()), camera.info.get(), currentBlueness(session.get()), clock.get()));
  renderSettings();
  for (const s of [app, camera.info, clock]) s.subscribe(renderSettings);
  let stripAt = 0;
  session.subscribe((s) => {
    const now = performance.now();
    if (!sheets.isOpen('settingsSheet') || now - stripAt < STRIP_INTERVAL_MS) return;
    stripAt = now;
    settingsView.renderStrip(stripInput(app.get(), boundaryModel(app.get()), currentBlueness(s)));
  });
  sheets.onOpen((id) => {
    if (id === 'settingsSheet') renderSettings();
    installer.refresh();
  });

  installer.mode.select((m) => m, (m) => installView.render(m, VERSION));

  // ---- browser events
  camera.onEnded(() => startView.show('The camera stopped. Tap below to restart it.'));
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible' || startView.visible) return;
    try {
      await cameraControl.resumeFromBackground();
    } catch {
      startView.show('Tap to restart the camera.');
    }
  });
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installer.offer(e as InstallPromptEvent);
  });
  window.addEventListener('appinstalled', () => {
    installer.installed();
    notify('Installed. Open Black or Blue from your home screen.', 4000);
  });
  matchMedia('(display-mode: standalone)').addEventListener?.('change', () => installer.refresh());

  // ---- go
  if (import.meta.env.PROD && 'serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
  // If camera permission was already granted, skip the start screen.
  navigator.permissions?.query({ name: 'camera' as PermissionName })
    .then((p) => { if (p.state === 'granted') void startCamera(); })
    .catch(() => {});
}
