// Spectral simulation of black vs. blue fabric under indoor lights, run through
// the app's real analysis code. Used to pick sensible default thresholds and to
// sanity-check which white-balance strategies hold up.
//
//   npm run simulate
//
// Model (deliberately simple but physically shaped):
//   light spectrum × fabric reflectance → CIE 1931 XYZ (Wyman et al. 2013 fit)
//   → linear sRGB → camera auto-white-balance with partial adaptation
//   (phones deliberately leave warm light a bit warm) → auto-exposure
//   → veiling flare → texture + noise → 8-bit sRGB → roiStats().

import { roiStats, neither, NEITHER_SIG, type RoiOptions, type RoiReading } from '../src/analysis';

type Spectrum = (nm: number) => number;
export type Kind = 'black' | 'blue' | 'borderline' | 'other';
export interface Fabric {
  kind: Kind;
  /** Reflectance of the dyed threads. */
  R: Spectrum;
  /** Lighter threads showing through (denim weft, heather). */
  weft?: { R: Spectrum; coverage: number };
}
export interface SimRow {
  light: string;
  awb: number;
  level: number;
  fabric: string;
  kind: Kind;
  /** yb with the camera's own white balance only. */
  camera: number;
  /** yb relative to a white-paper reading under the same light. */
  whiteRef: number;
  rg: number;
  rgCamera: number;
  se: number;
}

const WL: number[] = [];
for (let l = 400; l <= 700; l += 5) WL.push(l);

const g = (x: number, mu: number, s1: number, s2: number) => Math.exp(-0.5 * ((x - mu) / (x < mu ? s1 : s2)) ** 2);
const gauss = (x: number, mu: number, s: number) => Math.exp(-0.5 * ((x - mu) / s) ** 2);
const xbar = (l: number) => 1.056 * g(l, 599.8, 37.9, 31.0) + 0.362 * g(l, 442.0, 16.0, 26.7) - 0.065 * g(l, 501.1, 20.4, 26.2);
const ybar = (l: number) => 0.821 * g(l, 568.8, 46.9, 40.5) + 0.286 * g(l, 530.9, 16.3, 31.1);
const zbar = (l: number) => 1.217 * g(l, 437.0, 11.8, 36.0) + 0.681 * g(l, 459.0, 26.0, 13.8);

const planck = (T: number): Spectrum => (l) => {
  const lm = l * 1e-9;
  return 1 / (lm ** 5 * (Math.exp(1.4388e-2 / (lm * T)) - 1));
};

export const LIGHTS: Record<string, Spectrum> = {
  'tungsten 2700K': planck(2700),
  'warm LED 2700K': (l) => 0.22 * gauss(l, 450, 10) + gauss(l, 605, 62),
  'warm fluoro 3000K': (l) => 0.05 + 0.35 * gauss(l, 435, 4) + 0.75 * gauss(l, 545, 5) + 1.0 * gauss(l, 611, 5),
  'neutral LED 4000K': (l) => 0.45 * gauss(l, 450, 11) + gauss(l, 580, 65),
  'phone torch ~5500K': (l) => 0.9 * gauss(l, 450, 10) + gauss(l, 565, 60),
  'daylight 6500K': planck(6500),
};

const smooth = (l: number, a: number, b: number) => Math.min(1, Math.max(0, (l - a) / (b - a)));
export const FABRICS: Record<string, Fabric> = {
  'black (neutral)': { kind: 'black', R: () => 0.035 },
  'black (warm/red NIR)': { kind: 'black', R: (l) => 0.03 + 0.025 * smooth(l, 620, 700) },
  'blue-black (borderline)': { kind: 'borderline', R: (l) => 0.03 + 0.006 * gauss(l, 460, 40) },
  'charcoal': { kind: 'black', R: () => 0.08 },
  'very dark navy': { kind: 'blue', R: (l) => 0.026 + 0.018 * gauss(l, 460, 35) },
  'dark navy': { kind: 'blue', R: (l) => 0.028 + 0.035 * gauss(l, 460, 35) },
  'navy': { kind: 'blue', R: (l) => 0.03 + 0.07 * gauss(l, 465, 38) },
  'royal blue': { kind: 'blue', R: (l) => 0.04 + 0.3 * gauss(l, 470, 40) },
  // Woven / mixed-fibre fabrics: dyed threads with lighter threads showing through.
  // Denim is indigo warp + undyed (slightly ecru) weft in a twill.
  'dark raw denim': {
    kind: 'blue', R: (l) => 0.035 + 0.08 * gauss(l, 460, 40),
    weft: { R: (l) => 0.5 + 0.08 * smooth(l, 420, 560), coverage: 0.3 },
  },
  'mid-wash jeans': {
    kind: 'blue', R: (l) => 0.07 + 0.18 * gauss(l, 465, 45),
    weft: { R: (l) => 0.55 + 0.08 * smooth(l, 420, 560), coverage: 0.35 },
  },
  'navy heather': {
    kind: 'blue', R: (l) => 0.03 + 0.07 * gauss(l, 465, 38),
    weft: { R: () => 0.65, coverage: 0.2 },
  },
  'black denim, grey weft': { kind: 'black', R: () => 0.035, weft: { R: () => 0.25, coverage: 0.3 } },
  'charcoal heather': { kind: 'black', R: () => 0.035, weft: { R: () => 0.6, coverage: 0.25 } },
  // Neither black nor blue.
  'brown': { kind: 'other', R: (l) => 0.04 + 0.12 * smooth(l, 550, 650) },
  'burgundy': { kind: 'other', R: (l) => 0.03 + 0.15 * smooth(l, 600, 680) + 0.015 * gauss(l, 420, 20) },
  'forest green': { kind: 'other', R: (l) => 0.03 + 0.08 * gauss(l, 530, 35) },
  'olive': { kind: 'other', R: (l) => 0.03 + 0.08 * smooth(l, 490, 560) },
  'mustard': { kind: 'other', R: (l) => 0.05 + 0.4 * smooth(l, 500, 560) },
  'red': { kind: 'other', R: (l) => 0.04 + 0.5 * smooth(l, 580, 630) },
  'purple': { kind: 'other', R: (l) => 0.03 + 0.12 * gauss(l, 440, 30) + 0.22 * smooth(l, 590, 660) },
  'violet-blue (borderline)': { kind: 'borderline', R: (l) => 0.04 + 0.12 * gauss(l, 430, 30) + 0.12 * smooth(l, 620, 700) },
};

const M = [
  [3.2406, -1.5372, -0.4986],
  [-0.9689, 1.8758, 0.0415],
  [0.0557, -0.204, 1.057],
];
function render(light: Spectrum, refl: Spectrum): number[] {
  let X = 0, Y = 0, Z = 0;
  for (const l of WL) {
    const e = light(l) * refl(l);
    X += e * xbar(l); Y += e * ybar(l); Z += e * zbar(l);
  }
  return [
    M[0][0] * X + M[0][1] * Y + M[0][2] * Z,
    M[1][0] * X + M[1][1] * Y + M[1][2] * Z,
    M[2][0] * X + M[2][1] * Y + M[2][2] * Z,
  ].map((v) => Math.max(v, 0));
}

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function normal(rand: () => number): number {
  return Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());
}

const enc = (x: number) => {
  const c = Math.min(1, Math.max(0, x));
  return Math.round((c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055) * 255);
};

/**
 * Photograph a fabric under a light and return roiStats of a 64×64 patch.
 *  fabric: a reflectance function, or { R, weft: { R, coverage } } for a weave
 *  awb:   0..1 how fully the camera neutralises the light (1 = perfectly)
 *  level: auto-exposure target luminance for the patch (linear)
 *  flare: veiling glare as a fraction of the white level
 *  blur:  0..1 optical / demosaic mixing of neighbouring threads
 *  roi:   options passed to roiStats (to compare estimators)
 */
export interface ShootOptions {
  awb?: number;
  level?: number;
  flare?: number;
  seed?: number;
  texture?: number;
  noise?: number;
  blur?: number;
  pitch?: number;
  roi?: RoiOptions;
}

export function shoot(
  light: Spectrum,
  fabric: Spectrum | Fabric,
  { awb = 0.75, level = 0.04, flare = 0.003, seed = 1, texture = 0.25, noise = 0.06, blur = 0.4, pitch = 5, roi }: ShootOptions = {},
): RoiReading {
  const f: Omit<Fabric, 'kind'> = typeof fabric === 'function' ? { R: fabric } : fabric;
  const W = render(light, () => 1);
  const gains = W.map((w) => (W[1] / w) ** awb);
  const warp = render(light, f.R).map((v, i) => v * gains[i]);
  const weft = f.weft ? render(light, f.weft.R).map((v, i) => v * gains[i]) : warp;
  const cov = f.weft ? f.weft.coverage : 0;
  const white = W.map((w, i) => w * gains[i]);
  const avg = warp.map((v, i) => v * (1 - cov) + weft[i] * cov);
  const k = level / (0.2126 * avg[0] + 0.7152 * avg[1] + 0.0722 * avg[2]); // auto-exposure
  const rand = rng(seed);
  const N = 64;
  // Linear image: twill = diagonal stripes of weft between the warp.
  const lin = new Float64Array(N * N * 3);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const isWeft = cov > 0 && (((x + 2 * y) % pitch) + pitch) % pitch < pitch * cov;
    const base = isWeft ? weft : warp;
    const tex = Math.exp(texture * normal(rand));
    for (let c = 0; c < 3; c++) lin[(y * N + x) * 3 + c] = base[c] * k * tex;
  }
  const data = new Uint8ClampedArray(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    for (let c = 0; c < 3; c++) {
      let nb = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = Math.min(N - 1, Math.max(0, x + dx)), yy = Math.min(N - 1, Math.max(0, y + dy));
        nb += lin[(yy * N + xx) * 3 + c]; n++;
      }
      const v = (1 - blur) * lin[i * 3 + c] + blur * (nb / n) + white[c] * k * flare;
      data[i * 4 + c] = enc(v + (noise * v + 0.0008) * normal(rand));
    }
    data[i * 4 + 3] = 255;
  }
  const stats = roiStats(data, N, N, roi);
  if (!stats.ok) throw new Error(`simulated patch unusable: ${stats.reason}`);
  return stats;
}

export function simulate({ roi, blur = 0.4 }: { roi?: RoiOptions; blur?: number } = {}): SimRow[] {
  const rows: SimRow[] = [];
  let seed = 1;
  for (const [lname, light] of Object.entries(LIGHTS)) {
    for (const awb of [0.6, 0.8, 1.0]) {
      // White paper, exposed brightly but unclipped, same camera WB.
      const paper = shoot(light, () => 0.85, { awb, level: 0.45, seed: seed++, roi });
      for (const [fname, f] of Object.entries(FABRICS)) {
        for (const level of [0.012, 0.06]) {
          const s = shoot(light, f, { awb, level, seed: seed++, roi, blur });
          rows.push({
            light: lname, awb, level, fabric: fname, kind: f.kind,
            camera: s.yb, whiteRef: s.yb - paper.yb, rg: s.rg - paper.rg, rgCamera: s.rg, se: s.seYb,
          });
        }
      }
    }
  }
  return rows;
}

function bestThreshold(all: SimRow[], key: 'camera' | 'whiteRef'): { t: number; err: number } {
  const rows = all.filter((r) => r.kind === 'black' || r.kind === 'blue');
  const cand = rows.map((r) => r[key]).sort((a, b) => a - b);
  let best = { t: 0, err: Infinity };
  for (let i = 0; i < cand.length - 1; i++) {
    const t = (cand[i] + cand[i + 1]) / 2;
    const err = rows.filter((r) => (r[key] >= t) !== (r.kind === 'blue')).length;
    if (err < best.err || (err === best.err && Math.abs(t) < Math.abs(best.t))) best = { t, err };
  }
  return best;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const rows = simulate();
  const fmt = (v: number) => (v >= 0 ? ' ' : '') + v.toFixed(3);
  console.log('yb = ln B − ½(ln R + ln G);  > 0 is bluer than neutral\n');
  for (const mode of ['camera', 'whiteRef'] as const) {
    console.log(`=== ${mode === 'camera' ? 'Camera AWB only' : 'White-paper reference'} ===`);
    console.log('fabric'.padEnd(24) + Object.keys(LIGHTS).map((l) => l.slice(0, 15).padStart(17)).join(''));
    for (const fname of Object.keys(FABRICS)) {
      const cells = Object.keys(LIGHTS).map((l) => {
        const v = rows.filter((r) => r.fabric === fname && r.light === l).map((r) => r[mode]);
        return `${fmt(Math.min(...v))}..${fmt(Math.max(...v))}`.padStart(17);
      });
      console.log(fname.padEnd(24) + cells.join(''));
    }
    const border = rows.filter((r) => r.kind === 'borderline').map((r) => r[mode]);
    const blacks = rows.filter((r) => r.kind === 'black').map((r) => r[mode]);
    const blues = rows.filter((r) => r.kind === 'blue').map((r) => r[mode]);
    const b = bestThreshold(rows, mode);
    console.log(`max black ${fmt(Math.max(...blacks))}   min blue ${fmt(Math.min(...blues))}   best t ${fmt(b.t)} (${b.err} wrong)   borderline ${fmt(Math.min(...border))}..${fmt(Math.max(...border))}\n`);
  }
  const torch = rows.filter((r) => r.light.startsWith('phone torch'));
  console.log('Torch only, camera mode best t:', bestThreshold(torch, 'camera'));
  const warm = rows.filter((r) => /2700|3000/.test(r.light));
  console.log('Warm lights only, camera mode best t:', bestThreshold(warm, 'camera'));
  console.log('Warm lights only, white-ref best t:', bestThreshold(warm, 'whiteRef'));
  // "Neither" detection: probability per fabric, with a white reference and with camera WB.
  const S = NEITHER_SIG;
  console.log('\n=== p(neither): white ref [min..max] | camera+torch [min..max] | camera, warm lights [min..max] ===');
  const rng2 = (v: number[]) => `${Math.min(...v).toFixed(2)}..${Math.max(...v).toFixed(2)}`;
  for (const fname of Object.keys(FABRICS)) {
    const r = rows.filter((x) => x.fabric === fname && x.awb >= 0.8);
    const w = r.map((x) => neither(x.rg, x.whiteRef, { ...S.white, se: x.se }).p);
    const t = r.filter((x) => x.light.startsWith('phone torch')).map((x) => neither(x.rgCamera, x.camera, { ...S.torch, se: x.se }).p);
    const c = r.filter((x) => /2700|3000|4000/.test(x.light)).map((x) => neither(x.rgCamera, x.camera, { ...S.camera, se: x.se }).p);
    console.log(`${fname.padEnd(24)} ${FABRICS[fname].kind.padEnd(10)} ${rng2(w).padStart(10)} | ${rng2(t).padStart(10)} | ${rng2(c).padStart(10)}`);
  }
  console.log('Median per-patch standard error:', rows.map((r) => r.se).sort((a, b) => a - b)[rows.length >> 1].toFixed(4));
}
