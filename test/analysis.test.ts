import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  LIN, logOpponent, fromLogOpponent, roiStats, sceneIlluminant, learnModel, classify, clampVec, swatch, describeTint,
  neither, hueName, verdict, NEITHER_SIG, type RoiStats, type RoiReading, type Rgb8,
} from '../src/analysis';
import { DEFAULT_BOUNDARY } from '../src/core/modes';
import { simulate } from './simulate';

const near = (a: number, b: number, tol: number, msg?: string) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} expected ${b}±${tol}, got ${a}`);

function patch(w: number, h: number, fn: (x: number, y: number) => Rgb8): Uint8ClampedArray {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [r, g, b] = fn(x, y);
    const i = (y * w + x) * 4;
    d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255;
  }
  return d;
}

/** roiStats for a patch that must be usable. */
function ok(r: RoiStats): RoiReading {
  assert.ok(r.ok, 'expected a usable reading');
  return r;
}

test('sRGB linearisation endpoints', () => {
  assert.equal(LIN[0], 0);
  near(LIN[255], 1, 1e-6);
  near(LIN[128], 0.2158605, 1e-5);
});

test('log-opponent round trip', () => {
  const o = logOpponent(0.02, 0.03, 0.08);
  const c = fromLogOpponent(o.rg, o.yb, o.l);
  near(c.r, 0.02, 1e-9); near(c.g, 0.03, 1e-9); near(c.b, 0.08, 1e-9);
  const n = logOpponent(0.1, 0.1, 0.1);
  near(n.rg, 0, 1e-12); near(n.yb, 0, 1e-12);
});

test('tint is independent of exposure', () => {
  // Same navy-ish fabric at two exposures (linear scale ×4).
  const dark = ok(roiStats(patch(32, 32, () => [30, 38, 70]), 32, 32));
  const lin = (v: number) => Math.round(255 * (1.055 * Math.pow(Math.min(1, LIN[v] * 4), 1 / 2.4) - 0.055));
  const bright = ok(roiStats(patch(32, 32, () => [lin(30), lin(38), lin(70)]), 32, 32));
  near(dark.yb, bright.yb, 0.03);
  assert.ok(dark.yb > 0.6);
});

test('roiStats ignores specular highlights and clipped pixels', () => {
  const base = ok(roiStats(patch(40, 40, () => [24, 24, 26]), 40, 40));
  // 8% of pixels are warm glare, some clipped.
  const glare = ok(roiStats(patch(40, 40, (x, y) => ((x * 7 + y * 13) % 25 < 2 ? [255, 240, 200] : [24, 24, 26])), 40, 40));
  near(glare.yb, base.yb, 0.01, 'glare should be trimmed');
  assert.ok(glare.clippedFrac > 0.05);
});

test('roiStats reports non-uniform targets', () => {
  const plain = ok(roiStats(patch(64, 64, () => [25, 25, 25]), 64, 64));
  const split = ok(roiStats(patch(64, 64, (x) => (x < 32 ? [25, 25, 25] : [20, 30, 90])), 64, 64));
  assert.ok(plain.cellSdYb < 0.01);
  assert.ok(split.cellSdYb > 0.3);
});

test('roiStats reads denim from the dyed threads, not the white weft', () => {
  // Diagonal twill: indigo warp with ~1/3 white weft showing through.
  const denim = (x: number, y: number): Rgb8 => (((x + y) % 6) < 2 ? [205, 200, 190] : [38, 52, 92]);
  const d = ok(roiStats(patch(96, 96, denim), 96, 96));
  const indigo = logOpponent(LIN[38], LIN[52], LIN[92]);
  near(d.yb, indigo.yb, 0.05, 'should match the indigo threads');
  assert.equal(d.mixed, true);
  // Same denim under a strong warm cast (no white balance yet) is still recognised.
  const warm = ([r, g, b]: Rgb8): Rgb8 => [r, Math.round(g * 0.9), Math.round(b * 0.7)];
  assert.equal(ok(roiStats(patch(96, 96, (x, y) => warm(denim(x, y))), 96, 96)).mixed, true);
  // Plain fabric is not flagged; black denim with a grey weft stays neutral.
  assert.equal(ok(roiStats(patch(96, 96, () => [38, 52, 92]), 96, 96)).mixed, false);
  const blackDenim = ok(roiStats(patch(96, 96, (x, y) => (((x + y) % 6) < 2 ? [120, 120, 120] : [26, 26, 26])), 96, 96));
  near(blackDenim.yb, 0, 0.02);
});

test('roiStats rejects a mostly clipped target', () => {
  const r = roiStats(patch(20, 20, () => [255, 255, 255]), 20, 20);
  assert.ok(!r.ok);
  assert.equal(r.reason, 'clipped');
});

test('sceneIlluminant finds a warm cast from the surroundings, not the centre', () => {
  const W = 60, H = 80;
  // Warm-cast wall around a strongly blue centre.
  const ex = { x0: 15, y0: 25, x1: 45, y1: 55 };
  const d = patch(W, H, (x, y) => (x >= ex.x0 && x < ex.x1 && y >= ex.y0 && y < ex.y1 ? [20, 30, 120] : [200, 180, 150]));
  const s = sceneIlluminant(d, W, H, ex);
  assert.ok(s.ok);
  const wall = logOpponent(LIN[200], LIN[180], LIN[150]);
  near(s.yb, wall.yb, 0.01);
  near(s.rg, wall.rg, 0.01);
  // Even without excluding the centre, the saturated blue is ignored.
  const s2 = sceneIlluminant(d, W, H, null);
  assert.ok(s2.ok);
  near(s2.yb, wall.yb, 0.01);
});

test('sceneIlluminant gives up when nothing usable surrounds the target', () => {
  const d = patch(40, 40, () => [10, 12, 60]);
  assert.equal(sceneIlluminant(d, 40, 40, null).ok, false);
});

test('learnModel: defaults, one class, both classes, conflict, bias', () => {
  assert.equal(learnModel([], { t0: 0.2 }).t, 0.2);
  assert.equal(learnModel([], { t0: 0.2 }).source, 'default');

  const blackOnly = learnModel([{ label: 'black', yb: -0.2 }], { t0: 0.2, margin: 0.08 });
  near(blackOnly.t, -0.12, 1e-9);
  assert.equal(blackOnly.source, 'black-only');

  const both = learnModel(
    [{ label: 'black', yb: 0.0 }, { label: 'black', yb: 0.02 }, { label: 'blue', yb: 0.5 }, { label: 'blue', yb: 0.7 }],
    { t0: 0.2 },
  );
  assert.equal(both.source, 'learned');
  assert.ok(both.t > 0.02 && both.t < 0.5);
  // The tighter black cluster pulls the boundary towards itself less than the looser blue one.
  assert.ok(both.t < (0.01 + 0.6) / 2);

  assert.equal(learnModel([{ label: 'black', yb: 0.5 }, { label: 'blue', yb: 0.1 }], {}).source, 'conflict');
  near(learnModel([], { t0: 0.2, bias: -0.05 }).t, 0.15, 1e-12);
});

test('classify is monotonic and widens with uncertainty', () => {
  const m = { t: 0.2, s: 0.05 };
  assert.equal(classify(0.5, m).label, 'blue');
  assert.equal(classify(-0.1, m).label, 'black');
  near(classify(0.2, m).pBlue, 0.5, 1e-12);
  assert.ok(classify(0.3, m, 0.2).confidence < classify(0.3, m, 0).confidence);
});

test('helpers', () => {
  const c = clampVec({ rg: 3, yb: 4 }, 1);
  near(Math.hypot(c.rg, c.yb), 1, 1e-12);
  const [r, g, b] = swatch(0, 0.8);
  assert.ok(b > r && b > g);
  assert.match(describeTint(0, -0.02, 0.2), /neutral/);
  assert.match(describeTint(0, 0.9, 0.2), /blue/);
});

const srgb = (r: number, g: number, b: number) => logOpponent(LIN[r], LIN[g], LIN[b]);

test('neither: blacks and blues stay in, other colours are flagged', () => {
  const W = NEITHER_SIG.white;
  const inside: Record<string, Rgb8> = {
    black: [20, 20, 22], 'warm black': [28, 24, 22], navy: [31, 42, 68], royal: [40, 80, 200], cobalt: [0, 71, 171],
    denim: [90, 110, 140], 'dark slate blue': [72, 61, 139], indigo: [75, 0, 130], 'steel blue': [70, 130, 180],
  };
  for (const [name, c] of Object.entries(inside)) {
    const o = srgb(...c);
    assert.ok(neither(o.rg, o.yb, W).p < (name === 'warm black' ? 0.5 : 0.1), `${name} should be black-or-blue, got ${neither(o.rg, o.yb, W).p}`);
  }
  const outside: Record<string, Rgb8> = {
    red: [180, 30, 40], burgundy: [110, 20, 40], brown: [110, 70, 40], khaki: [120, 120, 60], green: [40, 140, 60],
    teal: [20, 120, 130], purple: [110, 40, 140], plum: [94, 40, 90], pink: [230, 120, 170],
  };
  for (const [name, c] of Object.entries(outside)) {
    const o = srgb(...c);
    assert.ok(neither(o.rg, o.yb, W).p > 0.5, `${name} should be neither, got ${neither(o.rg, o.yb, W).p}`);
  }
});

test('neither: Camera WB allows for a warm cast, samples widen the region', () => {
  // A black shirt under a 2700 K bulb with partial auto-WB reads about this brown.
  const warmBlack = { rg: 0.4, yb: -1.0 };
  assert.ok(neither(warmBlack.rg, warmBlack.yb, NEITHER_SIG.camera).p < 0.5);
  assert.ok(neither(warmBlack.rg, warmBlack.yb, NEITHER_SIG.white).p > 0.5); // after a white reference it really is brown
  const red = srgb(180, 30, 40);
  assert.ok(neither(red.rg, red.yb, NEITHER_SIG.camera).p > 0.9); // red is not a warm cast
  // Noisy readings are given the benefit of the doubt.
  const brown = srgb(110, 70, 40);
  assert.ok(neither(brown.rg, brown.yb, { ...NEITHER_SIG.white, se: 1 }).p < neither(brown.rg, brown.yb, NEITHER_SIG.white).p);
  // A brown the user taught as "black" no longer counts as neither.
  const taught = { ...NEITHER_SIG.white, samples: [{ rg: brown.rg + 0.03, yb: brown.yb - 0.02 }] };
  assert.ok(neither(brown.rg, brown.yb, taught).p < 0.1);
});

test('hueName and verdict', () => {
  const name = (c: Rgb8) => {
    const o = srgb(...c);
    return hueName(o.rg, o.yb);
  };
  assert.match(name([180, 30, 40]), /red/);
  assert.match(name([110, 70, 40]), /brown/);
  assert.match(name([40, 140, 60]), /green/);
  assert.match(name([120, 120, 60]), /olive/);
  assert.match(name([110, 40, 140]), /purple/);
  assert.match(name([20, 120, 130]), /teal/);
  assert.match(name([230, 120, 170]), /pink/);
  assert.equal(name([31, 42, 68]), 'blue');

  const blue = { label: 'blue' as const, pBlue: 0.9 };
  assert.equal(verdict(blue, 0.1).label, 'blue');
  near(verdict(blue, 0.1).prob, 0.81, 1e-12);
  assert.equal(verdict(blue, 0.7).label, 'neither');
  // Two-step: a split black/blue call doesn't make "neither" win on its own.
  assert.equal(verdict({ label: 'black', pBlue: 0.5 }, 0.4).label, 'black');
});

test('spectral simulation: no black or blue fabric reads as "neither"', () => {
  const rows = simulate().filter((r) => r.kind !== 'other');
  const p = (rg: number, yb: number, sig: { sigAlong: number; sigAcross: number }, se: number) => neither(rg, yb, { ...sig, se }).p;
  const bad = [
    ...rows.filter((r) => p(r.rg, r.whiteRef, NEITHER_SIG.white, r.se) >= 0.5).map((r) => `white ref: ${r.fabric} @ ${r.light} awb=${r.awb}`),
    ...rows.filter((r) => r.light.startsWith('phone torch') && p(r.rgCamera, r.camera, NEITHER_SIG.torch, r.se) >= 0.5).map((r) => `torch: ${r.fabric} awb=${r.awb}`),
    // Camera WB under any light, even with the phone's auto-WB only 60 % adapted to a warm bulb.
    ...rows.filter((r) => p(r.rgCamera, r.camera, NEITHER_SIG.camera, r.se) >= 0.5).map((r) => `camera: ${r.fabric} @ ${r.light} awb=${r.awb}`),
  ];
  assert.deepEqual(bad, []);
});

test('spectral simulation: other colours read as "neither"', () => {
  const rows = simulate().filter((r) => r.kind === 'other');
  // With a white reference, under every light. Exception: this purple only reflects red above ~590 nm,
  // where a warm LED's phosphor is already fading, so under that light it genuinely looks violet-blue.
  const white = rows.filter((r) => !(r.fabric === 'purple' && r.light.startsWith('warm LED')));
  const bad = white.filter((r) => neither(r.rg, r.whiteRef, { ...NEITHER_SIG.white, se: r.se }).p <= 0.5)
    .map((r) => `white ref: ${r.fabric} @ ${r.light} awb=${r.awb}`);
  // With the torch in Camera WB: everything except the bluish purple.
  const torch = rows.filter((r) => r.light.startsWith('phone torch') && r.fabric !== 'purple');
  bad.push(...torch.filter((r) => neither(r.rgCamera, r.camera, { ...NEITHER_SIG.torch, se: r.se }).p <= 0.5)
    .map((r) => `torch: ${r.fabric} awb=${r.awb}`));
  assert.deepEqual(bad, []);
});

test('spectral simulation: white reference separates black from navy (incl. denim & heathers) under every light', () => {
  const rows = simulate();
  const t = DEFAULT_BOUNDARY.white;
  const wrong = rows.filter((r) => (r.kind === 'black' || r.kind === 'blue') && (r.whiteRef >= t) !== (r.kind === 'blue'));
  assert.deepEqual(wrong.map((r) => `${r.fabric} @ ${r.light} awb=${r.awb}`), []);
});

test('spectral simulation: camera WB + torch separates with the default boundary', () => {
  const rows = simulate().filter((r) => r.light.startsWith('phone torch') && r.awb >= 0.8);
  const t = DEFAULT_BOUNDARY.camera;
  const wrong = rows.filter((r) => (r.kind === 'black' || r.kind === 'blue') && (r.camera >= t) !== (r.kind === 'blue'));
  assert.deepEqual(wrong.map((r) => `${r.fabric} awb=${r.awb} lvl=${r.level}`), []);
});
