// End-to-end check in headless Chromium with a synthetic camera.
//
//   npm start            # in one terminal (serves on :8080)
//   node test/e2e.mjs [outDir]
//
// getUserMedia is replaced by a canvas stream so the test controls exact
// colours: a wall under a warm residual cast, white paper, black fabric, very
// dark navy, jeans, and red and green fabric (which should read "Neither"). It
// then drives the real UI: Quick mode, calibrating with white paper, holding
// an answer and confirming or correcting it, Auto mode, reload.

import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const URL = process.env.APP_URL || 'http://127.0.0.1:8080/';
const OUT = process.argv[2] || null;

const fakeCamera = () => {
  const W = 360, H = 640;
  const warm = [1.0, 0.86, 0.62]; // residual cast left by the phone's AWB under a warm bulb
  const tints = { black: [1, 1, 1], navy: [0.8, 0.9, 1.6], paper: [1, 1, 1], denim: [0.7, 0.9, 2.0], red: [3.2, 0.45, 0.5], green: [0.45, 1.5, 0.6] };
  const enc = (x) => {
    const c = Math.min(1, Math.max(0, x));
    return Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055));
  };
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-9)) * Math.cos(2 * Math.PI * rand());
  const cache = {};
  function frame(kind, variant) {
    const key = kind + variant;
    if (cache[key]) return cache[key];
    const img = new ImageData(W, H);
    const lins = new Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const inG = x >= 50 && x < 310 && y >= 130 && y < 470;
      const shade = 0.75 + 0.25 * Math.sin(x / 40) * Math.cos(y / 55); // soft folds / falloff
      let lin;
      if (!inG) lin = warm.map((w) => 0.42 * w * (0.92 + 0.08 * (y / H)));
      else if (kind === 'paper') lin = warm.map((w) => 0.55 * w * (0.97 + 0.03 * gauss()));
      else if (kind === 'denim' && ((x + y) % 6) < 2) lin = warm.map((w, c) => 0.5 * w * [1, 0.97, 0.9][c] * Math.exp(0.15 * gauss())); // cream weft
      else {
        const tex = Math.exp(0.22 * gauss()) * shade;
        lin = warm.map((w, c) => 0.05 * w * tints[kind][c] * tex);
      }
      const i = (y * W + x) * 4;
      lins[i / 4] = lin;
    }
    // Light optical blur (lens + demosaicing): mix each pixel with its neighbours, in linear light.
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const out = [0, 0, 0];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const n = lins[Math.min(H - 1, Math.max(0, y + dy)) * W + Math.min(W - 1, Math.max(0, x + dx))];
        const wgt = dx === 0 && dy === 0 ? 0.6 : 0.05;
        for (let c = 0; c < 3; c++) out[c] += wgt * n[c];
      }
      for (let c = 0; c < 3; c++) img.data[i * 4 + c] = enc(out[c] * (1 + 0.04 * gauss()));
      img.data[i * 4 + 3] = 255;
    }
    return (cache[key] = img);
  }
  window.__scene = 'black';
  navigator.mediaDevices.getUserMedia = async () => {
    const c = Object.assign(document.createElement('canvas'), { width: W, height: H });
    const ctx = c.getContext('2d');
    let n = 0;
    setInterval(() => ctx.putImageData(frame(window.__scene, n++ % 3), 0, 0), 33);
    ctx.putImageData(frame(window.__scene, 0), 0, 0);
    const stream = c.captureStream(30);
    // Pretend to be an Android phone camera with a torch and a white-balance lock.
    const track = stream.getVideoTracks()[0];
    window.__applied = [];
    track.getCapabilities = () => ({ torch: true, whiteBalanceMode: ['continuous', 'manual'] });
    track.applyConstraints = async (c) => { window.__applied.push(JSON.stringify(c)); };
    return stream;
  };
};

const browser = await chromium.launch();
// E2E_COLOR_SCHEME=dark checks the dark theme; E2E_VIEWPORT=1280x800 the wide layout.
const [vw, vh] = (process.env.E2E_VIEWPORT || '390x844').split('x').map(Number);
const ctx = await browser.newContext({
  viewport: { width: vw, height: vh }, deviceScaleFactor: OUT ? 2 : 1, isMobile: vw < 760, hasTouch: vw < 760,
  colorScheme: process.env.E2E_COLOR_SCHEME === 'dark' ? 'dark' : 'light',
});
await ctx.addInitScript(fakeCamera);
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

const read = async () => page.evaluate(() => ({
  word: document.getElementById('word').textContent,
  sub: document.getElementById('sub').textContent,
  hint: document.getElementById('hint').hidden ? '' : document.getElementById('hint').textContent.trim(),
  status: document.getElementById('statusText').textContent,
}));
const scene = (s) => page.evaluate((v) => (window.__scene = v), s);
const settle = () => page.waitForTimeout(1600);
const shot = (name) => OUT && page.screenshot({ path: `${OUT}/${name}.png` });
const results = [];
const check = (name, pass, detail = '') => {
  results.push(pass);
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name.padEnd(36)} ${detail}`);
};
const expect = (name, got, want) => check(name, want.test(got.word), `${got.word.padEnd(15)} ${got.sub}${got.hint ? `  [tip: ${got.hint}]` : ''}`);
const visible = (sel) => page.evaluate((q) => { const e = document.querySelector(q); return !!e && !e.hidden && e.offsetParent !== null; }, sel);

await page.goto(URL);
await shot('0-start');
await page.click('#startBtn');
await page.waitForFunction(() => document.getElementById('start').hidden, null, { timeout: 5000 });
check('no help sheet over the camera on first run', !(await visible('#helpSheet .sheet-body')));
await page.click('#torchBtn');
check('light button toggles on', (await page.getAttribute('#torchBtn', 'aria-pressed')) === 'true', await page.textContent('#torchLabel'));
await page.click('#torchBtn');

await scene('black'); await settle();
const camBlack = await read();
expect('quick · black', camBlack, /^(Probably )?black$/i);
check('warm-light tip offers a fix', /Turn on light/.test(camBlack.hint), camBlack.hint);
await shot('1-quick-black');
await scene('navy'); await settle();
expect('quick · very dark navy', await read(), /./); // borderline by design without calibration
await scene('red'); await settle();
const camRed = await read();
expect('quick · red', camRed, /^Neither$/);
check('names the colour', /red/.test(camRed.sub), camRed.sub);

// White paper: choose the mode → guided steps → paper in the box → "Use this paper".
await page.click('.modes [data-mode="white"]');
await page.waitForSelector('#banner:not([hidden])');
check('calibration steps replace the answer', await visible('#whiteGo') && !(await visible('#word')));
await scene('paper'); await settle();
check('paper check says it is usable', /Looks good/.test(await page.textContent('#whiteCheck')), await page.textContent('#whiteCheck'));
await shot('2-calibrate');
await page.click('#whiteGo');
await page.waitForFunction(() => !document.getElementById('toast').hidden && /Calibrated/.test(document.getElementById('toast').textContent), null, { timeout: 5000 });
check('calibrated', true, `${(await read()).status} | ${await page.textContent('#toast')}`);
check('colour balance lock requested', await page.evaluate(() => window.__applied.some((a) => a.includes('"whiteBalanceMode":"manual"'))));

await scene('navy'); await settle();
expect('paper · very dark navy', await read(), /^Blue$/);
await shot('3-paper-navy');
await scene('denim'); await settle();
const jeans = await read();
expect('paper · jeans (white weft)', jeans, /^Blue$/);
check('jeans read from the dyed threads', /dyed threads/.test(jeans.sub));
await shot('3b-paper-jeans');
await scene('black'); await settle();
expect('paper · black', await read(), /^Black$/);
for (const [kind, name] of [['red', /red/], ['green', /green/]]) {
  await scene(kind); await settle();
  const r = await read();
  expect(`paper · ${kind}`, r, /^Neither$/);
  check(`names ${kind}`, name.test(r.sub), r.sub);
}
await shot('4-paper-neither');
// Hold a "Neither" answer: you can confirm it or say it's actually black/blue.
await page.click('#shutter');
await page.waitForSelector('#actHeld:not([hidden])');
const heldNeither = await page.evaluate(() => ({
  q: document.querySelector('#actHeld .act-q').textContent,
  shown: [...document.querySelectorAll('#actHeld .choice')].filter((b) => !b.hidden).map((b) => b.textContent.trim()),
}));
check('held neither: confirm or correct', heldNeither.q === 'Is this right?' && heldNeither.shown.join('|') === "Yes|It's black|It's blue", heldNeither.shown.join(' | '));
await page.click('#resumeBtn');
await page.waitForSelector('#actLive:not([hidden])');

await scene('black'); await settle();
await page.click('#torchBtn');
await page.waitForTimeout(300);
const mismatch = (await read()).hint;
check('light-mismatch tip', /calibrated with the light off/.test(mismatch) && /Recalibrate/.test(mismatch), mismatch);
await page.click('#torchBtn');

// Teach: hold black → "Yes"; hold navy → "Yes". Each held answer offers the opposite as a correction.
await page.waitForTimeout(400);
await page.click('#shutter');
await page.waitForSelector('#actHeld:not([hidden])');
await page.waitForTimeout(300);
await shot('5-held-black');
const heldBlack = await page.evaluate(() => [...document.querySelectorAll('#actHeld .choice')].filter((b) => !b.hidden).map((b) => b.textContent.trim()));
check('held black: Yes / No, it\'s blue', heldBlack.join('|') === "Yes|No, it's blue", heldBlack.join(' | '));
await page.click('#teachYes');
await scene('navy'); await settle();
await page.click('#shutter');
await page.waitForSelector('#actHeld:not([hidden])');
await page.click('#teachYes');
await page.waitForTimeout(300);
console.log('INFO  toast after teaching:               ', await page.textContent('#toast'));
await page.click('#calibBtn');
await page.waitForSelector('#settingsSheet:not([hidden])');
await page.waitForTimeout(400);
await shot('6-settings');
const modelText = await page.textContent('#modelText');
check('examples tune the dividing line', /between your 1 black example and 1 blue example/.test(modelText), modelText);
await page.click('#settingsSheet [data-close]');
await page.click('#helpBtn');
await page.waitForSelector('#helpSheet:not([hidden])');
await page.waitForTimeout(400);
await shot('7-help');
await page.click('#helpSheet [data-close]');

// Auto (estimates the warm cast from the wall around the box).
await page.click('.modes [data-mode="scene"]');
await scene('navy'); await settle();
expect('auto · very dark navy', await read(), /^(Probably )?blue$/i);
await scene('black'); await settle();
expect('auto · black', await read(), /^(Probably )?black$/i);

// Persistence across reloads.
await page.click('.modes [data-mode="white"]');
await page.reload();
await page.click('#startBtn').catch(() => {});
await page.waitForFunction(() => document.getElementById('start').hidden, null, { timeout: 5000 });
await scene('navy'); await settle();
expect('after reload · navy (calibration kept)', await read(), /^Blue$/);
const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('black-or-blue:v1')));
check('calibration persisted', !!saved.whiteRef && saved.samples.length === 2, `whiteRef=${!!saved.whiteRef} samples=${saved.samples.length}`);

if (errors.length) console.log('Page errors:\n  ' + errors.join('\n  '));
await browser.close();
const failed = results.filter((r) => !r).length + errors.length;
console.log(failed ? `\n${failed} problem(s)` : '\nAll end-to-end checks passed');
process.exit(failed ? 1 : 0);
