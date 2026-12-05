import * as A from './analysis.js';
import * as Store from './storage.js';
import { VERSION } from './version.js';

// Default black/blue boundary on the `yb` blueness axis, per white-balance
// mode. Chosen with test/simulate.mjs (spectral fabrics × indoor lights).
const DEFAULT_T = { camera: 0.2, scene: 0.2, white: 0.2 };
const MODE_NAME = { camera: 'Camera WB', scene: 'Scene', white: 'White Ref' };
const MODES = ['camera', 'scene', 'white'];
const ALPHA = { l: 0.45, m: 0.22, h: 0.1 }; // EMA weight per analysed frame (~15 fps)
// The box is analysed at (up to) camera resolution: downsampling first would
// blend denim's white weft into every pixel before it can be set aside.
const ROI_MAX = 240;
const ROI_MIN = 48;
const SCENE_W = 96;
const WHITE_FRAMES = 14;
const FRAME_MS = 62;

const $ = (id) => document.getElementById(id);
const app = $('app');
const video = $('video');
const freezeCanvas = $('freeze');
const reticle = $('reticle');
const progressRect = reticle.querySelector('.progress rect');
const ui = {
  word: $('word'), sub: $('sub'), hint: $('hint'), swatch: $('swatch'), marker: $('gaugeMarker'),
  numbers: $('numbers'), banner: $('banner'), bannerText: $('bannerText'), srLive: $('srLive'),
  statusChip: $('statusChip'), statusText: $('statusText'), torchBtn: $('torchBtn'), flipBtn: $('flipBtn'),
  thumbSwatch: $('thumbSwatch'), shutter: $('shutter'), toast: $('toast'),
};

let state = Store.load();
let model = null;
let snapshot = null; // the reading frozen by the shutter

const cam = {
  stream: null, track: null, caps: {}, devices: [],
  torch: false, torchSupported: false, lockSupported: false, wakeLock: null,
};
const live = {
  raw: null, jitterVar: 0, scene: null, sceneMiss: 99, lastRoi: null,
  frozen: false, pending: null, collect: null, result: null,
  lastTick: 0, lastSettingsDraw: 0, stableLabel: null, stableSince: 0, spoken: null,
};

const roiCanvas = Object.assign(document.createElement('canvas'), { width: ROI_MIN, height: ROI_MIN });
const roiCtx = roiCanvas.getContext('2d', { willReadFrequently: true });
const sceneCanvas = document.createElement('canvas');
const sceneCtx = sceneCanvas.getContext('2d', { willReadFrequently: true });

// ---------------------------------------------------------------- helpers

const persist = () => Store.save(state);
const fmt = (v) => {
  const n = Math.round(v * 100);
  return n === 0 ? '0' : `${n > 0 ? '+' : '−'}${Math.abs(n)}`;
};
const rgbCss = ([r, g, b]) => `rgb(${r},${g},${b})`;
const ago = (t) => {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400 * 2) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
};
let toastTimer = 0;
function toast(msg, ms = 2600) {
  ui.toast.textContent = msg;
  ui.toast.hidden = false;
  ui.toast.style.animation = 'none';
  void ui.toast.offsetWidth;
  ui.toast.style.animation = '';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (ui.toast.hidden = true), ms);
}
function rebuildModel() {
  const m = state.settings.mode;
  model = A.learnModel(state.samples.filter((s) => s.mode === m), {
    t0: DEFAULT_T[m],
    softness: state.settings.softness,
    bias: state.settings.bias,
  });
}

// ---------------------------------------------------------------- camera

async function startCamera(deviceId = state.settings.deviceId) {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    const e = new Error('insecure');
    e.name = 'InsecureContext';
    throw e;
  }
  stopCamera();
  const base = { width: { ideal: 1920 }, height: { ideal: 1080 } }; // sharper threads in jeans etc.
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: deviceId ? { ...base, deviceId: { exact: deviceId } } : { ...base, facingMode: { ideal: 'environment' } },
    });
  } catch (e) {
    if (deviceId && (e.name === 'OverconstrainedError' || e.name === 'NotFoundError')) {
      state.settings.deviceId = null;
      persist();
      return startCamera(null);
    }
    throw e;
  }
  cam.stream = stream;
  cam.track = stream.getVideoTracks()[0];
  video.srcObject = stream;
  await video.play().catch(() => {});

  cam.caps = cam.track.getCapabilities?.() ?? {};
  const t = cam.caps.torch;
  cam.torchSupported = t === true || (Array.isArray(t) && t.includes(true));
  cam.lockSupported = Array.isArray(cam.caps.whiteBalanceMode) && cam.caps.whiteBalanceMode.includes('manual');
  cam.torch = false;
  ui.torchBtn.hidden = !cam.torchSupported;
  updateTorchUi();

  cam.track.addEventListener('ended', () => {
    if (cam.track && cam.track.readyState === 'ended') showStart('The camera stopped. Tap to restart it.');
  });
  if (state.settings.wbLock && cam.lockSupported) {
    // Let auto-white-balance settle on the scene before freezing it.
    setTimeout(() => applyWbLock(true, { quiet: true }), 1500);
  }
  live.raw = null;
  live.scene = null;
  refreshDevices();
  keepAwake();
  startLoop(stream);
}

function stopCamera() {
  if (cam.stream) cam.stream.getTracks().forEach((t) => t.stop());
  cam.stream = null;
  cam.track = null;
  cam.torch = false;
}

async function refreshDevices() {
  try {
    const all = await navigator.mediaDevices.enumerateDevices();
    cam.devices = all.filter((d) => d.kind === 'videoinput');
  } catch {
    cam.devices = [];
  }
  ui.flipBtn.hidden = cam.devices.length < 2;
  renderSettings();
}

async function setTorch(on) {
  if (!cam.track || !cam.torchSupported) return;
  try {
    await cam.track.applyConstraints({ advanced: [{ torch: on }] });
    cam.torch = on;
  } catch {
    cam.torch = false;
    toast('Could not switch the torch');
  }
  updateTorchUi();
}

function updateTorchUi() {
  ui.torchBtn.setAttribute('aria-pressed', String(cam.torch));
  ui.torchBtn.querySelector('use').setAttribute('href', cam.torch ? '#i-bolt' : '#i-bolt-off');
  $('torchToggle').checked = cam.torch;
}

async function applyWbLock(on, { quiet = false } = {}) {
  if (!cam.track || !cam.lockSupported) return false;
  try {
    await cam.track.applyConstraints({ advanced: [{ whiteBalanceMode: on ? 'manual' : 'continuous' }] });
    if (!quiet) toast(on ? 'Camera white balance locked' : 'Camera white balance on auto');
    return true;
  } catch {
    if (!quiet) toast('This camera would not lock white balance');
    return false;
  }
}

async function keepAwake() {
  try {
    if ('wakeLock' in navigator && document.visibilityState === 'visible') {
      cam.wakeLock = await navigator.wakeLock.request('screen');
    }
  } catch {
    /* not critical */
  }
}

function startLoop(stream) {
  const alive = () => video.srcObject === stream && cam.stream === stream;
  if ('requestVideoFrameCallback' in HTMLVideoElement.prototype) {
    const step = (now) => {
      if (!alive()) return;
      tick(now);
      video.requestVideoFrameCallback(step);
    };
    video.requestVideoFrameCallback(step);
  } else {
    const step = (now) => {
      if (!alive()) return;
      tick(now);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
}

// ---------------------------------------------------------------- analysis loop

/** Map the on-screen reticle into video pixel coordinates (video is object-fit: cover). */
function geometry() {
  const vw = video.videoWidth, vh = video.videoHeight;
  const vr = video.getBoundingClientRect();
  const scale = Math.max(vr.width / vw, vr.height / vh);
  const vis = { w: vr.width / scale, h: vr.height / scale };
  vis.x = (vw - vis.w) / 2;
  vis.y = (vh - vis.h) / 2;
  const rr = reticle.getBoundingClientRect();
  const inset = 0.1 * rr.width; // stay inside the corner brackets
  const toV = (px, py) => ({ x: vis.x + (px - vr.left) / scale, y: vis.y + (py - vr.top) / scale });
  const a = toV(rr.left + inset, rr.top + inset);
  const b = toV(rr.right - inset, rr.bottom - inset);
  const full0 = toV(rr.left, rr.top);
  const full1 = toV(rr.right, rr.bottom);
  return { vr, vis, roi: { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y }, box: { x0: full0.x, y0: full0.y, x1: full1.x, y1: full1.y } };
}

function tick(now) {
  if (now - live.lastTick < FRAME_MS) return;
  live.lastTick = now;
  if (live.frozen || video.readyState < 2 || !video.videoWidth) return;

  const g = geometry();
  if (g.roi.w < 4 || g.roi.h < 4) return;
  const side = Math.round(Math.min(ROI_MAX, Math.max(ROI_MIN, Math.min(g.roi.w, g.roi.h))));
  if (roiCanvas.width !== side) {
    roiCanvas.width = roiCanvas.height = side;
    roiCtx.imageSmoothingQuality = 'high';
  }
  roiCtx.drawImage(video, g.roi.x, g.roi.y, g.roi.w, g.roi.h, 0, 0, side, side);
  const roi = A.roiStats(roiCtx.getImageData(0, 0, side, side).data, side, side);
  live.lastRoi = roi;
  const a = ALPHA[state.settings.smoothing];

  if (state.settings.mode === 'scene') {
    const sh = Math.max(8, Math.round((SCENE_W * g.vis.h) / g.vis.w));
    if (sceneCanvas.width !== SCENE_W || sceneCanvas.height !== sh) {
      sceneCanvas.width = SCENE_W;
      sceneCanvas.height = sh;
    }
    sceneCtx.drawImage(video, g.vis.x, g.vis.y, g.vis.w, g.vis.h, 0, 0, SCENE_W, sh);
    const k = SCENE_W / g.vis.w;
    const pad = 0.25 * (g.box.x1 - g.box.x0);
    const ex = {
      x0: Math.floor((g.box.x0 - pad - g.vis.x) * k), x1: Math.ceil((g.box.x1 + pad - g.vis.x) * k),
      y0: Math.floor((g.box.y0 - pad - g.vis.y) * k), y1: Math.ceil((g.box.y1 + pad - g.vis.y) * k),
    };
    const sc = A.sceneIlluminant(sceneCtx.getImageData(0, 0, SCENE_W, sh).data, SCENE_W, sh, ex);
    if (sc.ok) {
      if (!live.scene || live.sceneMiss > 15) live.scene = { rg: sc.rg, yb: sc.yb };
      else {
        live.scene.rg += a * (sc.rg - live.scene.rg);
        live.scene.yb += a * (sc.yb - live.scene.yb);
      }
      live.sceneMiss = 0;
    } else live.sceneMiss++;
  }

  if (roi.ok) {
    const r = live.raw;
    if (!r) {
      live.raw = { rg: roi.rg, yb: roi.yb, level: roi.level, seYb: roi.seYb, cellSdYb: roi.cellSdYb, mixed: roi.mixed ? 1 : 0 };
      live.jitterVar = 0;
    } else {
      const d = roi.yb - r.yb;
      r.rg += a * (roi.rg - r.rg);
      r.yb += a * d;
      r.level += a * (roi.level - r.level);
      r.seYb += a * (roi.seYb - r.seYb);
      r.cellSdYb += a * (roi.cellSdYb - r.cellSdYb);
      r.mixed += a * ((roi.mixed ? 1 : 0) - r.mixed);
      live.jitterVar += a * (d * d - live.jitterVar);
    }
  }

  if (live.collect) collectFrame(roi);

  live.result = computeResult();
  renderLive(live.result, now);
  if (!$('settingsSheet').hidden && now - live.lastSettingsDraw > 200) {
    live.lastSettingsDraw = now;
    drawStrip();
  }
}

function illuminant() {
  const m = state.settings.mode;
  if (m === 'white') {
    return state.whiteRef ? { rg: state.whiteRef.rg, yb: state.whiteRef.yb, ok: true } : { rg: 0, yb: 0, ok: false };
  }
  if (m === 'scene') {
    if (live.scene && live.sceneMiss < 15) {
      const c = A.clampVec(live.scene, 0.8);
      const k = state.settings.sceneStrength;
      return { rg: c.rg * k, yb: c.yb * k, ok: true };
    }
    return { rg: 0, yb: 0, ok: false };
  }
  return { rg: 0, yb: 0, ok: true };
}

/** Uncertainty of the light correction for the "neither" check; no correction yet = Camera WB. */
function neitherSigma(il) {
  const m = state.settings.mode;
  if (m !== 'camera' && il.ok) return A.NEITHER_SIG[m];
  return cam.torch ? A.NEITHER_SIG.torch : A.NEITHER_SIG.camera;
}

function computeResult() {
  const r = live.raw;
  if (!r) return null;
  const il = illuminant();
  const rg = r.rg - il.rg;
  const yb = r.yb - il.yb;
  const jitter = Math.sqrt(live.jitterVar);
  const se = Math.hypot(r.seYb, 0.5 * jitter);
  const cls = A.classify(yb, model, se);
  // Samples the user labelled black or blue in this mode also count as black-or-blue.
  const samples = state.samples.filter((s) => s.mode === state.settings.mode);
  const nb = A.neither(rg, yb, { ...neitherSigma(il), se, samples });
  const v = A.verdict(cls, nb.p);
  return {
    rg, yb, raw: { rg: r.rg, yb: r.yb }, il, se, jitter, level: r.level, cellSd: r.cellSdYb,
    mixed: r.mixed > 0.5, // lighter threads (denim weft, heather) were set aside
    ...cls,
    label: v.label, // 'black' | 'blue' | 'neither'
    pNeither: nb.p, nd: nb.d,
    sure: v.label === 'neither' ? nb.p : (1 - nb.p) * Math.max(cls.pBlue, 1 - cls.pBlue),
  };
}

const WORD = { black: 'BLACK', blue: 'BLUE', neither: 'NEITHER' };
const isSure = (res) => res.sure >= 0.65;

/** Subtitle: what the tint looks like, plus how sure. */
function describe(res, boundary) {
  const what = res.label === 'neither'
    ? `looks ${A.hueName(res.rg, res.yb)}`
    : `${A.describeTint(res.rg, res.yb, boundary)}${res.mixed ? ' · ignoring light threads' : ''}`;
  return `${what} · ${confidenceText(res)}`;
}

/** The colour chip: dark for black/blue (as they are), lighter for other colours so the hue shows. */
const chip = (res) => A.swatch(res.rg, res.yb, res.label === 'neither' ? 0.12 : 0.05);

// ---------------------------------------------------------------- rendering

function gaugePos(yb) {
  return 0.5 + 0.5 * Math.tanh((yb - model.t) / 0.3);
}

function confidenceText(res) {
  const pct = Math.round(100 * res.sure);
  return pct >= 97 ? 'very sure' : pct >= 80 ? `${pct}% sure` : pct >= 65 ? `${pct}% — fairly sure` : 'close call';
}

function hintFor(res) {
  const m = state.settings.mode;
  const roi = live.lastRoi;
  if (live.pending) return null; // the banner already says what to do
  if (roi && !roi.ok && roi.reason === 'clipped') return 'Too bright / glare — tilt the phone a little';
  if (!res) return null;
  if (res.level < 0.004) return cam.torchSupported && !cam.torch ? 'Very dark — turn on the torch ⚡' : 'Very dark — add more light';
  if (res.jitter > 0.12) return 'Hold steady…';
  if (res.cellSd > 0.22) return 'Mixed colours in the box — aim at plain fabric';
  if (res.mixed && res.label !== 'neither' && res.confidence < 0.5) return 'Lighter threads mixed in — move closer so they look sharp';
  if (m === 'white' && !state.whiteRef) return 'No white reference yet — tap the shutter with white paper in the box';
  if (m === 'white' && cam.torchSupported && state.whiteRef.torch !== cam.torch) {
    return `White ref was taken with the torch ${state.whiteRef.torch ? 'on' : 'off'}`;
  }
  if (m === 'scene' && !res.il.ok) return 'Not enough background for Scene — step back, or use White Ref';
  if (model.source === 'conflict') return 'Your samples overlap — review them in Calibrate';
  if (m === 'camera' && res.yb < -0.3 && !cam.torch) {
    return `Warm light — dark navy can read as black. Try ${cam.torchSupported ? 'the torch or ' : ''}White Ref`;
  }
  return null;
}

function renderLive(res, now) {
  const hint = hintFor(res);
  ui.hint.hidden = !hint;
  if (hint) ui.hint.textContent = hint;

  if (!res) {
    app.dataset.state = 'idle';
    delete app.dataset.verdict;
    ui.word.textContent = '—';
    ui.sub.textContent = 'Aim the box at the fabric';
    return;
  }
  app.dataset.state = 'live';
  const confident = isSure(res);
  app.dataset.verdict = res.label;
  app.dataset.confident = String(confident);
  ui.word.textContent = WORD[res.label] + (confident ? '' : '?');
  ui.swatch.style.background = rgbCss(chip(res));
  ui.marker.style.left = `${(gaugePos(res.yb) * 100).toFixed(1)}%`;
  ui.sub.textContent = describe(res, model.t);

  if (state.settings.showNumbers) {
    const r = res;
    ui.numbers.hidden = false;
    ui.numbers.textContent =
      `blue ${r.yb.toFixed(3)}  raw ${r.raw.yb.toFixed(3)}  light ${r.il.yb.toFixed(3)}\n` +
      `r-g  ${r.rg.toFixed(3)}  raw ${r.raw.rg.toFixed(3)}  light ${r.il.rg.toFixed(3)}\n` +
      `bound ${model.t.toFixed(3)} (${model.source})  p(blue) ${r.pBlue.toFixed(2)}  p(neither) ${r.pNeither.toFixed(2)} d ${r.nd.toFixed(1)}\n` +
      `se ${r.se.toFixed(3)}  jitter ${r.jitter.toFixed(3)}  cells ${r.cellSd.toFixed(3)}  lvl ${r.level.toFixed(4)}\n` +
      `box ${roiCanvas.width}px  light threads ${(() => { const b = live.lastRoi?.bright; return b ? `blue ${(b.yb - r.il.yb).toFixed(3)} ×${b.ratio.toFixed(1)} brighter` : '—'; })()}${r.mixed ? '  (ignored)' : ''}`;
  } else ui.numbers.hidden = true;

  // Screen readers: announce only once a label has been stable for a moment.
  const label = confident ? res.label : 'unsure';
  if (label !== live.stableLabel) {
    live.stableLabel = label;
    live.stableSince = now;
  } else if (now - live.stableSince > 1200 && live.spoken !== label) {
    live.spoken = label;
    ui.srLive.textContent = label === 'unsure' ? 'Not sure yet'
      : label === 'neither' ? `Neither black nor blue: looks ${A.hueName(res.rg, res.yb)}, ${confidenceText(res)}`
        : `${label}, ${confidenceText(res)}`;
  }
}

function renderChrome() {
  const m = state.settings.mode;
  document.querySelectorAll('.modes button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === m)));
  reticle.dataset.size = state.settings.roiSize;

  let text = MODE_NAME[m];
  let cls = '';
  if (m === 'white') {
    text = state.whiteRef ? `White ref · ${ago(state.whiteRef.t).replace(' ago', '')}` : 'White ref · not set';
    cls = state.whiteRef ? 'good' : 'warn';
  } else if (m === 'scene') {
    text = 'Scene WB';
    cls = 'good';
  }
  if (model.source !== 'default') text += ' · tuned';
  ui.statusText.textContent = text;
  ui.statusChip.className = `status-chip ${cls}`;

  app.dataset.pending = live.pending || '';
  ui.banner.hidden = !live.pending;
  if (live.pending === 'white') ui.bannerText.textContent = 'Fill the box with white paper, then tap the shutter';
}

// ---------------------------------------------------------------- white reference

function beginWhite() {
  live.pending = 'white';
  closeSheets();
  renderChrome();
}

function cancelPending() {
  live.pending = null;
  live.collect = null;
  setProgress(0);
  renderChrome();
}

function setProgress(f) {
  progressRect.style.opacity = f > 0 ? '1' : '0';
  progressRect.style.strokeDasharray = `${f * 100} 100`;
}

function captureWhite() {
  if (live.collect) return;
  live.collect = { frames: [], need: WHITE_FRAMES };
  setProgress(0.02);
}

function collectFrame(roi) {
  const c = live.collect;
  c.frames.push(roi);
  setProgress(c.frames.length / c.need);
  if (c.frames.length < c.need) return;
  live.collect = null;
  setTimeout(() => setProgress(0), 250);

  const ok = c.frames.filter((f) => f.ok);
  if (ok.length < c.frames.length * 0.6) return toast('Too much glare — tilt the paper slightly and try again', 3500);
  const mean = (k) => ok.reduce((s, f) => s + f[k], 0) / ok.length;
  const w = { rg: mean('rg'), yb: mean('yb'), level: mean('level'), cellSd: mean('cellSdYb'), clipped: mean('clippedFrac') };
  setWhite(w);
}

/** Validate and store a white reference. `w` is camera-relative (rg, yb) + quality stats. */
async function setWhite(w) {
  if (w.level < 0.02) return toast('Too dark for a white reference — add some light', 3500);
  if (w.clipped > 0.25) return toast('Overexposed — tilt the paper away from the light', 3500);
  if (Math.hypot(w.rg, w.yb) > 1.2) return toast("That doesn't look white or grey — use plain paper", 3500);
  if (w.cellSd > 0.15) return toast('Uneven — fill the whole box with the paper', 3500);

  let locked = false;
  if (cam.lockSupported) {
    locked = await applyWbLock(true, { quiet: true });
    if (locked) state.settings.wbLock = true;
  }
  state.whiteRef = { rg: w.rg, yb: w.yb, t: Date.now(), torch: cam.torch, locked };
  state.settings.mode = 'white';
  live.pending = null;
  persist();
  rebuildModel();
  renderChrome();
  renderSettings();
  toast(locked ? 'White reference saved · camera white balance locked' : 'White reference saved');
}

// ---------------------------------------------------------------- capture

function freezeFrame() {
  const g = geometry();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  freezeCanvas.width = Math.round(g.vr.width * dpr);
  freezeCanvas.height = Math.round(g.vr.height * dpr);
  freezeCanvas.getContext('2d').drawImage(video, g.vis.x, g.vis.y, g.vis.w, g.vis.h, 0, 0, freezeCanvas.width, freezeCanvas.height);
  freezeCanvas.hidden = false;
}

function onShutter() {
  if (!cam.stream) return;
  if (live.pending === 'white') return captureWhite();
  const res = live.result;
  if (!res) return toast('Aim the box at some fabric first');
  freezeFrame();
  const fl = $('flash');
  fl.classList.remove('go');
  void fl.offsetWidth;
  fl.classList.add('go');
  navigator.vibrate?.(8);
  live.frozen = true;
  const roi = live.lastRoi || {};
  snapshot = {
    ...res, mode: state.settings.mode, torch: cam.torch, t: Date.now(),
    boundary: model.t, source: model.source, clipped: roi.clippedFrac ?? 0,
    swatch: chip(res),
  };
  ui.thumbSwatch.style.background = rgbCss(snapshot.swatch);
  openCapture();
}

function openCapture() {
  const s = snapshot;
  $('capSwatch').style.background = rgbCss(s.swatch);
  const w = $('capWord');
  w.textContent = WORD[s.label];
  w.className = `cap-word ${s.label}`;
  $('capSub').textContent = describe(s, s.boundary);
  const src = { default: 'default', learned: 'learned', 'black-only': 'learned', 'blue-only': 'learned', conflict: 'samples conflict' }[s.source];
  $('capStats').innerHTML =
    (s.label === 'neither'
      ? `Colour distance from black/blue <b>${s.nd.toFixed(1)}</b> (above 2 reads as neither)<br>` +
        'If it really is black or blue, teach it below.<br>'
      : `Blueness <b>${fmt(s.yb)}</b> vs boundary <b>${fmt(s.boundary)}</b> (${src})<br>`) +
    `${MODE_NAME[s.mode]}${s.torch ? ' · torch on' : ''} · light correction ${fmt(s.il.yb)}`;
  $('capMode').textContent = MODE_NAME[s.mode];
  openSheet('captureSheet');
}

function resume() {
  live.frozen = false;
  freezeCanvas.hidden = true;
  snapshot = null;
}

function teach(label) {
  const s = snapshot;
  if (!s) return;
  if (s.mode === 'white' && !state.whiteRef) return toast('Set a white reference first');
  const before = model.t;
  state.samples.push({
    id: Math.random().toString(36).slice(2, 10), label, yb: s.yb, rg: s.rg, mode: s.mode, t: Date.now(), torch: s.torch,
  });
  persist();
  rebuildModel();
  closeSheets();
  renderChrome();
  const moved = Math.abs(model.t - before) >= 0.005 ? ` · boundary ${fmt(before)} → ${fmt(model.t)}` : '';
  toast(`Saved as ${label}${moved}`);
}

function whiteFromSnapshot() {
  const s = snapshot;
  if (!s) return;
  closeSheets();
  setWhite({ rg: s.raw.rg, yb: s.raw.yb, level: s.level, cellSd: s.cellSd, clipped: s.clipped });
}

// ---------------------------------------------------------------- sheets

function openSheet(id) {
  document.querySelectorAll('.sheet').forEach((s) => (s.hidden = s.id !== id));
  if (id === 'settingsSheet') renderSettings();
  renderInstall();
  const body = $(id).querySelector('.sheet-body');
  body.scrollTop = 0;
}

function closeSheets() {
  const wasCapture = !$('captureSheet').hidden;
  document.querySelectorAll('.sheet').forEach((s) => (s.hidden = true));
  if (wasCapture) resume();
  if (!state.seenHelp) {
    state.seenHelp = true;
    persist();
  }
}

function renderSettings() {
  const st = state.settings;
  const m = st.mode;

  // White reference
  const wr = state.whiteRef;
  const wrSw = $('wrSwatch');
  wrSw.classList.toggle('empty', !wr);
  wrSw.style.background = wr ? rgbCss(A.swatch(wr.rg, wr.yb, 0.55)) : '';
  $('wrTitle').textContent = wr ? `Set ${ago(wr.t)}` : 'Not set';
  if (wr) {
    const tint = wr.yb < -0.15 ? 'warm (yellowish) light' : wr.yb > 0.15 ? 'cool (bluish) light' : 'fairly neutral light';
    $('wrDetail').textContent = `Camera saw the paper as ${tint}${wr.torch ? ' · torch on' : ''}${wr.locked ? ' · WB locked' : ''}. Re-set it when the lighting changes.`;
  } else {
    $('wrDetail').textContent = 'Point the box at plain white or grey paper under the same light.';
  }
  $('wrClear').disabled = !wr;

  // Samples + model
  $('sampleModeName').textContent = MODE_NAME[m];
  const t0 = DEFAULT_T[m];
  const bias = st.bias ? ` Lean ${st.bias < 0 ? 'blue' : 'black'} ${Math.abs(Math.round(st.bias * 100))} applied.` : '';
  const k = model.black?.n ?? 0, b = model.blue?.n ?? 0;
  $('modelText').textContent = {
    default: `Using the default boundary (${fmt(t0)}). Add samples to tune it.`,
    learned: `Boundary ${fmt(model.base)} — balanced between your ${k} black and ${b} blue sample${k + b > 2 ? 's' : ''}.`,
    'black-only': `Boundary ${fmt(model.base)} — just above your black sample${k > 1 ? 's' : ''}. Add a blue one to refine.`,
    'blue-only': `Boundary ${fmt(model.base)} — just below your blue sample${b > 1 ? 's' : ''}. Add a black one to refine.`,
    conflict: 'Your black samples read bluer than your blue ones. Check the lighting / white reference, or delete odd samples.',
  }[model.source] + bias;
  drawStrip();

  const list = $('sampleList');
  list.textContent = '';
  const sorted = [...state.samples].sort((x, y) => (x.mode === m) - (y.mode === m) || x.t - y.t).reverse();
  if (!sorted.length) {
    list.innerHTML = '<div class="empty-note">No samples yet.</div>';
  }
  for (const s of sorted) {
    const row = document.createElement('div');
    row.className = `sample${s.mode === m ? '' : ' other'}`;
    row.innerHTML =
      `<span class="sw" style="background:${rgbCss(A.swatch(s.rg, s.yb))}"></span>` +
      `<span class="tag ${s.label}">${s.label}</span>` +
      `<span class="meta">${fmt(s.yb)} · ${s.mode === m ? '' : `${MODE_NAME[s.mode]} · `}${s.torch ? 'torch · ' : ''}${ago(s.t)}</span>` +
      `<button type="button" aria-label="Delete sample"><svg><use href="#i-trash"/></svg></button>`;
    row.querySelector('button').addEventListener('click', () => {
      state.samples = state.samples.filter((x) => x.id !== s.id);
      persist();
      rebuildModel();
      renderChrome();
      renderSettings();
    });
    list.append(row);
  }
  $('samplesClear').disabled = !state.samples.some((s) => s.mode === m);

  // Fine-tune
  const lean = Math.round(-st.bias * 100);
  $('bias').value = String(lean);
  $('biasVal').textContent = lean === 0 ? 'neutral' : `${Math.abs(lean)} toward ${lean > 0 ? 'blue' : 'black'}`;
  document.querySelectorAll('.seg').forEach((seg) => {
    seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(st[seg.dataset.setting] === b.dataset.v)));
  });
  $('sceneStrength').value = String(Math.round(st.sceneStrength * 100));
  $('sceneVal').textContent = `${Math.round(st.sceneStrength * 100)}%`;

  // Camera
  $('torchRow').hidden = !cam.torchSupported;
  $('torchToggle').checked = cam.torch;
  $('lockRow').hidden = !cam.lockSupported;
  $('lockToggle').checked = st.wbLock;
  $('numbersToggle').checked = st.showNumbers;
  const sel = $('deviceSelect');
  $('deviceRow').hidden = cam.devices.length < 2;
  const current = cam.track?.getSettings?.().deviceId;
  sel.textContent = '';
  cam.devices.forEach((d, i) => {
    const o = document.createElement('option');
    o.value = d.deviceId;
    o.textContent = d.label || `Camera ${i + 1}`;
    o.selected = d.deviceId === current;
    sel.append(o);
  });
  const s = cam.track?.getSettings?.() ?? {};
  $('capsText').textContent = cam.track
    ? `${s.width ?? '?'}×${s.height ?? '?'} · torch ${cam.torchSupported ? 'available' : 'not available'} · white-balance lock ${cam.lockSupported ? 'available' : 'not available'} in this browser`
    : 'Camera not started.';
}

function drawStrip() {
  const svg = $('strip');
  const m = state.settings.mode;
  const ss = state.samples.filter((s) => s.mode === m);
  const cur = live.result && !live.frozen ? live.result.yb : snapshot?.yb;
  const vals = [...ss.map((s) => s.yb), model.t, ...(cur != null ? [cur] : [])];
  const lo = Math.min(-0.3, ...vals) - 0.06;
  const hi = Math.max(0.7, ...vals) + 0.06;
  const L = 14, R = 306, y = 40;
  const x = (v) => (L + ((v - lo) / (hi - lo)) * (R - L)).toFixed(1);
  let s =
    `<defs><linearGradient id="sg" x1="0" x2="1"><stop offset="0" stop-color="#0b0b0c"/><stop offset="${((model.t - lo) / (hi - lo)).toFixed(3)}" stop-color="#2a2d36"/><stop offset="1" stop-color="#3d8bff"/></linearGradient></defs>` +
    `<rect x="${L}" y="${y - 3}" width="${R - L}" height="6" rx="3" fill="url(#sg)" stroke="rgba(255,255,255,.25)" stroke-width=".5"/>` +
    `<line x1="${x(0)}" x2="${x(0)}" y1="${y + 5}" y2="${y + 9}" stroke="rgba(255,255,255,.5)"/>` +
    `<text x="${x(0)}" y="${y + 20}" fill="rgba(235,235,245,.45)" font-size="9" text-anchor="middle">neutral</text>` +
    `<line x1="${x(model.t)}" x2="${x(model.t)}" y1="10" y2="${y + 24}" stroke="#ffd60a" stroke-width="2"/>` +
    `<text x="${x(model.t)}" y="8" fill="#ffd60a" font-size="9.5" font-weight="600" text-anchor="middle">boundary ${fmt(model.t)}</text>` +
    `<text x="${L}" y="80" fill="rgba(235,235,245,.6)" font-size="10" font-weight="700" letter-spacing=".08em">← BLACK</text>` +
    `<text x="${R}" y="80" fill="rgba(235,235,245,.6)" font-size="10" font-weight="700" letter-spacing=".08em" text-anchor="end">BLUE →</text>`;
  for (const p of ss) {
    const cy = p.label === 'black' ? y - 13 : y + 13;
    s += `<circle cx="${x(p.yb)}" cy="${cy}" r="5" fill="${p.label === 'black' ? '#111' : '#3d8bff'}" stroke="${p.label === 'black' ? '#aeaeb2' : '#cfe0ff'}" stroke-width="1.2"/>`;
  }
  if (cur != null) {
    s += `<path d="M${x(cur)} ${y - 1} l-5 -9 h10 z" fill="#fff" stroke="#000" stroke-width=".8"/>`;
  }
  svg.innerHTML = s;
}

// ---------------------------------------------------------------- install (PWA)

const install = { prompt: null };
const isStandalone = () =>
  ['standalone', 'fullscreen', 'minimal-ui'].some((m) => matchMedia(`(display-mode: ${m})`).matches) || navigator.standalone === true;
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isIOSSafari = () => isIOS() && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\/|Instagram|FBAN|FBAV/.test(navigator.userAgent);

/** Can we offer installation here, either via the browser's prompt or by explaining how? */
function installMode() {
  if (isStandalone()) return 'installed';
  if (install.prompt) return 'prompt';
  if (isIOS()) return 'ios';
  return 'manual';
}

function renderInstall() {
  const mode = installMode();
  // Start screen + help: only show when there's something useful to do.
  document.querySelectorAll('.install-btn[data-install]').forEach((b) => (b.hidden = !(mode === 'prompt' || mode === 'ios')));
  const rowBtn = $('installRowBtn');
  rowBtn.hidden = mode === 'installed';
  rowBtn.textContent = mode === 'prompt' ? 'Install' : 'How?';
  $('installTitle').textContent = mode === 'installed' ? 'Installed ✓' : 'Install on this phone';
  $('installDetail').textContent = mode === 'installed'
    ? 'Running as an app. It works offline and updates itself when you are online.'
    : 'Runs full-screen from your home screen and works offline.';
  $('versionText').textContent = `Version ${VERSION === '__BUILD__' ? 'dev' : VERSION}`;
}

async function doInstall() {
  if (install.prompt) {
    const p = install.prompt;
    install.prompt = null;
    try {
      await p.prompt();
      const choice = await p.userChoice;
      if (choice?.outcome === 'accepted') toast('Installing…');
    } catch {
      openInstallHelp();
    }
    renderInstall();
    return;
  }
  openInstallHelp();
}

function openInstallHelp() {
  const ios = isIOS();
  $('installIos').hidden = !ios;
  $('installIosOther').hidden = !ios || isIOSSafari();
  $('installOther').hidden = ios;
  openSheet('installSheet');
}

// ---------------------------------------------------------------- start screen

function showStart(msg) {
  $('start').hidden = false;
  const err = $('startError');
  err.hidden = !msg;
  if (msg) err.textContent = msg;
}

async function onStart() {
  const btn = $('startBtn');
  btn.disabled = true;
  btn.textContent = 'Starting…';
  try {
    await startCamera();
    $('start').hidden = true;
    if (!state.seenHelp) openSheet('helpSheet');
  } catch (e) {
    const msg = {
      InsecureContext: 'The camera needs a secure (https://) page. Open this app over HTTPS.',
      NotAllowedError: 'Camera permission was denied. Allow camera access for this site in your browser settings, then try again.',
      NotFoundError: 'No camera was found on this device.',
      NotReadableError: 'The camera is busy in another app. Close it and try again.',
    }[e.name] || `Could not start the camera (${e.name || e.message}).`;
    showStart(msg);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Start camera';
  }
}

// ---------------------------------------------------------------- events

function setMode(m) {
  if (!MODES.includes(m) || live.frozen) return;
  state.settings.mode = m;
  live.pending = null;
  live.collect = null;
  setProgress(0);
  if (m === 'white' && !state.whiteRef) live.pending = 'white';
  persist();
  rebuildModel();
  renderChrome();
  if (!$('settingsSheet').hidden) renderSettings();
}

function bind() {
  $('startBtn').addEventListener('click', onStart);
  document.querySelectorAll('[data-install]').forEach((b) => b.addEventListener('click', doInstall));
  ui.shutter.addEventListener('click', onShutter);
  $('bannerCancel').addEventListener('click', cancelPending);
  ui.torchBtn.addEventListener('click', () => setTorch(!cam.torch));
  $('torchToggle').addEventListener('change', (e) => setTorch(e.target.checked));
  $('helpBtn').addEventListener('click', () => openSheet('helpSheet'));
  $('calibBtn').addEventListener('click', () => openSheet('settingsSheet'));
  ui.statusChip.addEventListener('click', () => openSheet('settingsSheet'));
  ui.flipBtn.addEventListener('click', async () => {
    if (cam.devices.length < 2) return;
    const cur = cam.track?.getSettings?.().deviceId;
    const i = cam.devices.findIndex((d) => d.deviceId === cur);
    const next = cam.devices[(i + 1) % cam.devices.length];
    state.settings.deviceId = next.deviceId;
    persist();
    try { await startCamera(next.deviceId); } catch (e) { showStart(`Could not switch camera (${e.name}).`); }
  });
  $('deviceSelect').addEventListener('change', async (e) => {
    state.settings.deviceId = e.target.value;
    persist();
    try { await startCamera(e.target.value); } catch (err) { showStart(`Could not switch camera (${err.name}).`); }
  });

  document.querySelectorAll('.modes button').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));

  // Swipe left/right on the viewfinder to change mode, like a camera app.
  let sx = null, sy = 0;
  app.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.sheet, button, input, select')) return;
    sx = e.clientX;
    sy = e.clientY;
  });
  app.addEventListener('pointerup', (e) => {
    if (sx == null) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    sx = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) {
      const i = MODES.indexOf(state.settings.mode) + (dx < 0 ? 1 : -1);
      if (i >= 0 && i < MODES.length) setMode(MODES[i]);
    }
  });

  // Capture sheet
  $('teachBlack').addEventListener('click', () => teach('black'));
  $('teachBlue').addEventListener('click', () => teach('blue'));
  $('capWhite').addEventListener('click', whiteFromSnapshot);
  $('capDone').addEventListener('click', closeSheets);

  // Sheets: close buttons, backdrop, Escape
  document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', closeSheets));
  document.querySelectorAll('.sheet').forEach((s) => s.addEventListener('click', (e) => { if (e.target === s) closeSheets(); }));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { if (live.pending) cancelPending(); else closeSheets(); }
    if ((e.key === ' ' || e.key === 'Enter') && e.target === document.body && document.querySelectorAll('.sheet:not([hidden])').length === 0) {
      e.preventDefault();
      onShutter();
    }
  });

  // Settings
  $('wrSet').addEventListener('click', () => {
    if (state.settings.mode !== 'white') setMode('white');
    beginWhite();
  });
  $('wrClear').addEventListener('click', () => {
    state.whiteRef = null;
    persist();
    renderChrome();
    renderSettings();
    if (state.settings.wbLock && cam.lockSupported) {
      state.settings.wbLock = false;
      persist();
      applyWbLock(false, { quiet: true });
    }
  });
  $('samplesClear').addEventListener('click', () => {
    const m = state.settings.mode;
    if (!confirm(`Delete all ${MODE_NAME[m]} samples?`)) return;
    state.samples = state.samples.filter((s) => s.mode !== m);
    persist();
    rebuildModel();
    renderChrome();
    renderSettings();
  });
  $('bias').addEventListener('input', (e) => {
    state.settings.bias = -Number(e.target.value) / 100;
    persist();
    rebuildModel();
    renderChrome();
    renderSettings();
  });
  document.querySelectorAll('.seg').forEach((seg) => {
    seg.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      state.settings[seg.dataset.setting] = b.dataset.v;
      persist();
      renderChrome();
      renderSettings();
    });
  });
  $('sceneStrength').addEventListener('input', (e) => {
    state.settings.sceneStrength = Number(e.target.value) / 100;
    persist();
    renderSettings();
  });
  $('lockToggle').addEventListener('change', async (e) => {
    const ok = await applyWbLock(e.target.checked);
    state.settings.wbLock = ok ? e.target.checked : false;
    persist();
    renderSettings();
  });
  $('numbersToggle').addEventListener('change', (e) => {
    state.settings.showNumbers = e.target.checked;
    persist();
  });
  $('exportBtn').addEventListener('click', () => {
    const blob = new Blob([Store.exportJson(state)], { type: 'application/json' });
    const a = Object.assign(document.createElement('a'), {
      href: URL.createObjectURL(blob),
      download: `black-or-blue-calibration-${new Date().toISOString().slice(0, 10)}.json`,
    });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });
  $('importInput').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      state = Store.importJson(await f.text());
      persist();
      rebuildModel();
      renderChrome();
      renderSettings();
      const n = state.samples.length;
      toast(`Imported ${n} sample${n === 1 ? '' : 's'}${state.whiteRef ? ' + white reference' : ''}`);
    } catch (err) {
      toast(`Import failed: ${err.message}`);
    }
  });
  $('resetBtn').addEventListener('click', () => {
    if (!confirm('Reset white reference, samples and settings?')) return;
    state = Store.reset();
    live.pending = null;
    rebuildModel();
    renderChrome();
    renderSettings();
    applyWbLock(false, { quiet: true });
    toast('Everything reset');
  });

  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible') return;
    keepAwake();
    if (!$('start').hidden) return;
    if (!cam.track || cam.track.readyState === 'ended') {
      try { await startCamera(); } catch { showStart('Tap to restart the camera.'); }
    } else {
      video.play().catch(() => {});
      cam.torch = false; // most browsers drop the torch when backgrounded
      updateTorchUi();
    }
  });
  // Keep the "x min ago" label fresh.
  setInterval(renderChrome, 30000);
}

// ---------------------------------------------------------------- boot

// The browser decides when the app is installable; keep its prompt for our own button.
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  install.prompt = e;
  renderInstall();
});
window.addEventListener('appinstalled', () => {
  install.prompt = null;
  renderInstall();
  toast('Installed. Open Black or Blue from your home screen.', 4000);
});
matchMedia('(display-mode: standalone)').addEventListener?.('change', renderInstall);

rebuildModel();
bind();
renderChrome();
renderInstall();
if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
// If permission was already granted, skip the start screen.
navigator.permissions?.query({ name: 'camera' }).then((p) => {
  if (p.state === 'granted') onStart();
}).catch(() => {});
