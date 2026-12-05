// End-to-end check in headless Chromium with a synthetic camera.
//
//   npm start            # in one terminal (serves on :8080)
//   node test/e2e.mjs [outDir]
//
// getUserMedia is replaced by a canvas stream so the test controls exact
// colours: a wall under a warm residual cast, white paper, black fabric, very
// dark navy, jeans, and red and green fabric (which should read NEITHER). It
// then drives the real UI: camera mode, setting a white reference with the
// shutter, teaching samples, scene mode, reload.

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
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: OUT ? 2 : 1, isMobile: true, hasTouch: true });
await ctx.addInitScript(fakeCamera);
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

const read = async () => page.evaluate(() => ({
  word: document.getElementById('word').textContent,
  sub: document.getElementById('sub').textContent,
  hint: document.getElementById('hint').hidden ? '' : document.getElementById('hint').textContent,
  status: document.getElementById('statusText').textContent,
}));
const scene = (s) => page.evaluate((v) => (window.__scene = v), s);
const settle = () => page.waitForTimeout(1600);
const shot = (name) => OUT && page.screenshot({ path: `${OUT}/${name}.png` });
const results = [];
const expect = (name, got, want) => {
  const pass = want.test(got.word);
  results.push(pass);
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name.padEnd(34)} ${got.word.padEnd(7)} ${got.sub}${got.hint ? `  [hint: ${got.hint}]` : ''}`);
};

await page.goto(URL);
await shot('0-start');
await page.click('#startBtn');
await page.waitForSelector('#helpSheet:not([hidden])');
await shot('1-help');
await page.click('#helpSheet [data-close]');
await page.click('#torchBtn');
const torchOn = (await page.getAttribute('#torchBtn', 'aria-pressed')) === 'true';
results.push(torchOn);
console.log(`${torchOn ? 'PASS' : 'FAIL'}  torch button toggles on`);
await page.click('#torchBtn');

await scene('black'); await settle();
expect('camera WB · black', await read(), /^BLACK/);
await shot('2-camera-black');
await scene('navy'); await settle();
expect('camera WB · very dark navy', await read(), /./); // borderline by design without a reference
await shot('3-camera-navy');
await scene('red'); await settle();
const camRed = await read();
expect('camera WB · red', camRed, /^NEITHER$/);
results.push(/red/.test(camRed.sub));

// White reference: switch mode → banner → paper → shutter.
await page.click('.modes [data-mode="white"]');
await page.waitForSelector('#banner:not([hidden])');
await scene('paper'); await settle();
await shot('4-white-pending');
await page.click('#shutter');
await page.waitForFunction(() => !document.getElementById('toast').hidden && /White reference saved/.test(document.getElementById('toast').textContent), null, { timeout: 5000 });
console.log('PASS  white reference saved             ', (await read()).status, '|', await page.textContent('#toast'));
const locked = await page.evaluate(() => window.__applied.some((a) => a.includes('"whiteBalanceMode":"manual"')));
results.push(locked);
console.log(`${locked ? 'PASS' : 'FAIL'}  white balance lock requested`);

await scene('navy'); await settle();
expect('white ref · very dark navy', await read(), /^BLUE$/);
await shot('5-white-navy');
await scene('denim'); await settle();
const jeans = await read();
expect('white ref · jeans (white weft)', jeans, /^BLUE$/);
results.push(/ignoring light threads/.test(jeans.sub));
await shot('5b-white-denim');
await scene('black'); await settle();
expect('white ref · black', await read(), /^BLACK$/);
await shot('6-white-black');
for (const [kind, name] of [['red', /red/], ['green', /green/]]) {
  await scene(kind); await settle();
  const r = await read();
  expect(`white ref · ${kind}`, r, /^NEITHER$/);
  results.push(name.test(r.sub));
  if (kind === 'green') await shot('6b-white-neither');
}
await page.click('#shutter');
await page.waitForSelector('#captureSheet:not([hidden])');
const cap = await page.evaluate(() => ({ word: document.getElementById('capWord').textContent, stats: document.getElementById('capStats').textContent }));
const capOk = cap.word === 'NEITHER' && /teach it/.test(cap.stats);
results.push(capOk);
console.log(`${capOk ? 'PASS' : 'FAIL'}  capture sheet · neither              ${cap.word} | ${cap.stats}`);
await page.waitForTimeout(400);
await shot('6c-capture-neither');
await page.click('#capDone');
await page.waitForSelector('#captureSheet', { state: 'hidden' });
await scene('black'); await settle();
await page.click('#torchBtn');
await page.waitForTimeout(300);
const mismatch = (await read()).hint;
results.push(/taken with the torch off/.test(mismatch));
console.log(`${/torch off/.test(mismatch) ? 'PASS' : 'FAIL'}  torch-mismatch warning                 ${mismatch}`);
await page.click('#torchBtn');

// Teach: capture black → "It's black"; capture navy → "It's blue".
await page.click('#shutter');
await page.waitForSelector('#captureSheet:not([hidden])');
await page.waitForTimeout(500);
await shot('7-capture-sheet');
await page.click('#teachBlack');
await scene('navy'); await settle();
await page.click('#shutter');
await page.waitForSelector('#captureSheet:not([hidden])');
await page.click('#teachBlue');
await page.waitForTimeout(300);
console.log('INFO  toast after teaching:              ', await page.textContent('#toast'));
await page.click('#calibBtn');
await page.waitForSelector('#settingsSheet:not([hidden])');
await page.waitForTimeout(400);
await shot('8-calibrate');
const modelText = await page.textContent('#modelText');
console.log('INFO  model:                             ', modelText);
results.push(/balanced between your 1 black and 1 blue/.test(modelText));
await page.click('#settingsSheet [data-close]');

// Scene mode (estimates the warm cast from the wall around the box).
await page.click('.modes [data-mode="scene"]');
await scene('navy'); await settle();
expect('scene · very dark navy', await read(), /^BLUE/);
await scene('black'); await settle();
expect('scene · black', await read(), /^BLACK/);
await shot('9-scene-black');

// Persistence across reloads.
await page.click('.modes [data-mode="white"]');
await page.reload();
await page.click('#startBtn').catch(() => {});
await page.waitForFunction(() => document.getElementById('start').hidden, null, { timeout: 5000 });
await scene('navy'); await settle();
const after = await read();
expect('after reload · navy (white ref kept)', after, /^BLUE$/);
const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('black-or-blue:v1')));
const persisted = !!saved.whiteRef && saved.samples.length === 2;
results.push(persisted);
console.log(`${persisted ? 'PASS' : 'FAIL'}  calibration persisted                  whiteRef=${!!saved.whiteRef} samples=${saved.samples.length}`);

if (errors.length) console.log('Page errors:\n  ' + errors.join('\n  '));
await browser.close();
const failed = results.filter((r) => !r).length + errors.length;
console.log(failed ? `\n${failed} problem(s)` : '\nAll end-to-end checks passed');
process.exit(failed ? 1 : 0);
