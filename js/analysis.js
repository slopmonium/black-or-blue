// Pure colour analysis — no DOM, so it can be unit tested in Node.
//
// The pipeline works in *log-opponent chromaticity* of linear RGB:
//
//   rg = ln R − ln G               (red ↔ green)
//   yb = ln B − (ln R + ln G) / 2  (blue ↔ yellow; >0 means "bluer than neutral")
//
// Both are ratios, so they ignore overall brightness. That matters because a
// phone's auto-exposure will happily brighten a black shirt to mid-grey; the
// absolute level tells us little, the channel *ratios* tell us the tint.
//
// White balance in this space is a subtraction: dividing every pixel by the
// illuminant colour is the same as subtracting the illuminant's (rg, yb).

export const EPS = 1e-4;

/** 8-bit sRGB code value → linear light (0..1). */
export const LIN = (() => {
  const t = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const c = i / 255;
    t[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  return t;
})();

export function linearToSrgb8(x) {
  const c = x <= 0 ? 0 : x >= 1 ? 1 : x;
  const v = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return Math.round(v * 255);
}

export function luminance(r, g, b) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function logOpponent(r, g, b) {
  const lr = Math.log(Math.max(r, EPS));
  const lg = Math.log(Math.max(g, EPS));
  const lb = Math.log(Math.max(b, EPS));
  return { rg: lr - lg, yb: lb - 0.5 * (lr + lg), l: (lr + lg + lb) / 3 };
}

/** Inverse of logOpponent: (rg, yb, l) → linear RGB. */
export function fromLogOpponent(rg, yb, l) {
  const lb = l + (2 * yb) / 3;
  const base = l - yb / 3;
  return {
    r: Math.exp(base + rg / 2),
    g: Math.exp(base - rg / 2),
    b: Math.exp(lb),
  };
}

/**
 * Robust colour of the target region.
 *
 * - drops clipped pixels (any channel ≥ clip) — highlights carry the light's
 *   colour, not the fabric's;
 * - reads the colour from the *darker half* of the pixels (5th–50th luma
 *   percentile). Many fabrics mix dyed threads with lighter, near-neutral
 *   ones: denim is indigo warp over an undyed white weft, heathers mix in
 *   white fibres, and there's lint and sheen. In linear light a white thread
 *   is ~10× brighter than indigo, so an ordinary average is dominated by the
 *   white and dark denim reads as grey/black. The dye lives in the darker
 *   pixels; for a plain fabric the darker half has the same tint anyway;
 * - averages those in *linear* light (ratio of means, not mean of ratios,
 *   which is far less noisy for dark fabric);
 * - separately measures the brighter pixels, so callers can tell when lighter
 *   threads were present (`mixed`);
 * - splits the region into a grid so we can tell a uniform fabric from a
 *   pattern / logo / edge of the garment.
 *
 * For the threads to be separable the region must be analysed at (close to)
 * camera resolution — downsampling first blends threads into every pixel.
 *
 * @param {Uint8ClampedArray} data RGBA pixels
 */
export function roiStats(data, w, h, opts = {}) {
  const trimLow = opts.trimLow ?? 0.05;
  const trimHigh = opts.trimHigh ?? 0.5;
  const brightTop = opts.brightTop ?? 0.85; // upper bound of the "bright threads" sample
  const clip = opts.clip ?? 250;
  const grid = opts.grid ?? 4;
  const n = w * h;

  const hist = new Uint32Array(256);
  const luma = new Int16Array(n);
  let clipped = 0;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const r = data[p], g = data[p + 1], b = data[p + 2];
    if (r >= clip || g >= clip || b >= clip) {
      clipped++;
      luma[i] = -1;
      continue;
    }
    const y = (54 * r + 183 * g + 19 * b + 128) >> 8; // Rec.709 weights on code values
    luma[i] = y;
    hist[y]++;
  }
  const valid = n - clipped;
  const clippedFrac = clipped / n;
  if (valid < n * 0.25) {
    return { ok: false, reason: 'clipped', clippedFrac };
  }

  // Luma cut-offs at the requested percentiles (ties are kept).
  const pct = (f) => {
    const target = valid * f;
    let acc = 0;
    for (let y = 0; y < 256; y++) {
      acc += hist[y];
      if (acc > target) return y;
    }
    return 255;
  };
  const lo = pct(trimLow);
  const hi = Math.max(lo, pct(1 - trimHigh));
  const top = Math.max(hi, pct(brightTop));

  const cells = new Float64Array(grid * grid * 4);
  let sr = 0, sg = 0, sb = 0, kept = 0;
  let br = 0, bg = 0, bb = 0, nb = 0;
  for (let yy = 0; yy < h; yy++) {
    const cy = ((yy * grid) / h) | 0;
    for (let xx = 0; xx < w; xx++) {
      const i = yy * w + xx;
      const y = luma[i];
      if (y < lo || y > top) continue; // also skips clipped (-1)
      const p = i * 4;
      const r = LIN[data[p]], g = LIN[data[p + 1]], b = LIN[data[p + 2]];
      // Uniformity grid uses every usable pixel, so a logo or the garment's
      // edge still shows up even when it isn't in the darker half.
      const c = (cy * grid + (((xx * grid) / w) | 0)) * 4;
      cells[c] += r; cells[c + 1] += g; cells[c + 2] += b; cells[c + 3]++;
      if (y > hi) { br += r; bg += g; bb += b; nb++; continue; }
      sr += r; sg += g; sb += b; kept++;
    }
  }
  if (kept === 0) return { ok: false, reason: 'empty', clippedFrac };

  const r = sr / kept, g = sg / kept, b = sb / kept;
  const o = logOpponent(r, g, b);

  // Spread of tint across grid cells → uniformity + standard error estimate.
  const perCell = (n * 0.2) / (grid * grid);
  const cy = [], cr = [];
  for (let c = 0; c < grid * grid; c++) {
    const k = cells[c * 4 + 3];
    if (k < perCell) continue;
    const co = logOpponent(cells[c * 4] / k, cells[c * 4 + 1] / k, cells[c * 4 + 2] / k);
    cy.push(co.yb);
    cr.push(co.rg);
  }
  const sd = (a) => {
    if (a.length < 2) return 0;
    const m = a.reduce((s, v) => s + v, 0) / a.length;
    return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1));
  };
  const cellSdYb = sd(cy);
  const cellSdRg = sd(cr);

  // Lighter threads: much brighter than the dark half *and* a different tint.
  // Compared with each other (not with neutral), so the light's own colour
  // cancels out and this works before white balance is applied.
  let bright = null;
  let mixed = false;
  if (nb > n * 0.05) {
    const bo = logOpponent(br / nb, bg / nb, bb / nb);
    const ratio = luminance(br / nb, bg / nb, bb / nb) / Math.max(luminance(r, g, b), EPS);
    bright = { rg: bo.rg, yb: bo.yb, ratio };
    mixed = ratio > 1.8 && Math.hypot(o.rg - bo.rg, o.yb - bo.yb) > 0.1;
  }

  return {
    ok: true,
    r, g, b,
    rg: o.rg, yb: o.yb, l: o.l,
    level: luminance(r, g, b),
    clippedFrac,
    keptFrac: kept / n,
    cellSdYb,
    cellSdRg,
    // Standard error of the mean tint (cells are roughly independent).
    seYb: cy.length > 1 ? cellSdYb / Math.sqrt(cy.length) : 0.1,
    nCells: cy.length,
    bright,
    mixed,
  };
}

/**
 * Estimate the colour of the light from everything *around* the target, using
 * "Shades of Grey" (Finlayson & Trezzi 2004): the Minkowski p-norm of each
 * channel. p = 1 is grey-world, p = ∞ is white-patch; p ≈ 6 is a well known
 * sweet spot that leans on bright surfaces (walls, paper, sheets) which are
 * usually close to neutral.
 *
 * Strongly saturated pixels (e.g. a red cushion, or a vivid blue garment) are
 * left out, as are clipped and very dark ones. The limit is generous because
 * under a warm bulb even a white wall can sit ~0.8 away from neutral. The result is already relative to
 * the camera's own white balance, i.e. it measures the *residual* cast.
 *
 * @param exclude {x0,y0,x1,y1} pixel rect to ignore (the target)
 */
export function sceneIlluminant(data, w, h, exclude, opts = {}) {
  const p = opts.p ?? 6;
  const clip = opts.clip ?? 250;
  const minLevel = opts.minLevel ?? 0.008;
  const maxChroma = opts.maxChroma ?? 1.0;
  let sr = 0, sg = 0, sb = 0, n = 0, total = 0;
  for (let y = 0; y < h; y++) {
    const inY = exclude && y >= exclude.y0 && y < exclude.y1;
    for (let x = 0; x < w; x++) {
      if (inY && x >= exclude.x0 && x < exclude.x1) continue;
      total++;
      const q = (y * w + x) * 4;
      const R = data[q], G = data[q + 1], B = data[q + 2];
      if (R >= clip || G >= clip || B >= clip) continue;
      const r = LIN[R], g = LIN[G], b = LIN[B];
      if (luminance(r, g, b) < minLevel) continue;
      const lr = Math.log(r + EPS), lg = Math.log(g + EPS), lb = Math.log(b + EPS);
      const crg = lr - lg, cyb = lb - 0.5 * (lr + lg);
      if (crg * crg + cyb * cyb > maxChroma * maxChroma) continue;
      const r3 = r * r * r, g3 = g * g * g, b3 = b * b * b;
      if (p === 6) { sr += r3 * r3; sg += g3 * g3; sb += b3 * b3; }
      else { sr += r ** p; sg += g ** p; sb += b ** p; }
      n++;
    }
  }
  const frac = total ? n / total : 0;
  if (n < 30 || frac < 0.05) return { ok: false, frac };
  const o = logOpponent((sr / n) ** (1 / p), (sg / n) ** (1 / p), (sb / n) ** (1 / p));
  return { ok: true, rg: o.rg, yb: o.yb, frac };
}

/** Scale an (rg, yb) vector so its length is at most `max`. */
export function clampVec(v, max) {
  const m = Math.hypot(v.rg, v.yb);
  if (m <= max || m === 0) return { rg: v.rg, yb: v.yb };
  return { rg: (v.rg * max) / m, yb: (v.yb * max) / m };
}

function meanSd(a) {
  if (!a.length) return null;
  const m = a.reduce((s, v) => s + v, 0) / a.length;
  const sd = a.length > 1 ? Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1)) : 0;
  return { mean: m, sd, n: a.length, min: Math.min(...a), max: Math.max(...a) };
}

/**
 * Turn labelled calibration samples into a decision threshold on `yb`.
 *
 * - both classes: the point between the class means where each side is the
 *   same number of its own standard deviations away (equal-error point);
 * - only black samples: anything noticeably bluer than your blacks is blue;
 * - only blue samples: anything noticeably less blue than your blues is black;
 * - none: the default threshold.
 *
 * `bias` is a manual nudge applied on top (negative = call more things blue).
 */
export function learnModel(samples, opts = {}) {
  const t0 = opts.t0 ?? 0.1;
  const s = opts.softness ?? 0.04;
  const bias = opts.bias ?? 0;
  const floor = opts.sdFloor ?? 0.03;
  const margin = opts.margin ?? 0.08;

  const K = meanSd(samples.filter((x) => x.label === 'black').map((x) => x.yb));
  const B = meanSd(samples.filter((x) => x.label === 'blue').map((x) => x.yb));

  let t = t0;
  let source = 'default';
  if (K && B) {
    if (B.mean > K.mean) {
      const sk = Math.max(K.sd, floor), sb = Math.max(B.sd, floor);
      t = K.mean + ((B.mean - K.mean) * sk) / (sk + sb);
      source = 'learned';
    } else {
      t = (K.mean + B.mean) / 2;
      source = 'conflict';
    }
  } else if (K) {
    t = K.mean + Math.max(3 * K.sd, margin);
    source = 'black-only';
  } else if (B) {
    t = B.mean - Math.max(3 * B.sd, margin);
    source = 'blue-only';
  }
  return { t: t + bias, base: t, s, bias, source, black: K, blue: B };
}

/**
 * Soft decision. `se` is the measurement's own uncertainty (pattern, noise,
 * jitter) and widens the logistic, so a shaky reading reports low confidence
 * instead of flipping between answers with high confidence.
 */
export function classify(yb, model, se = 0) {
  const s = Math.sqrt(model.s * model.s + se * se);
  const z = (yb - model.t) / s;
  const pBlue = 1 / (1 + Math.exp(-z));
  return {
    label: pBlue >= 0.5 ? 'blue' : 'black',
    pBlue,
    confidence: Math.abs(2 * pBlue - 1),
    z,
  };
}

// ------------------------------------------------------------ "neither"

/**
 * The direction a neutral surface drifts in (rg, yb) when the camera only
 * partly corrects warm indoor light (and the opposite way for cool light).
 * Measured from the spectral simulation (test/simulate.mjs): tungsten, warm
 * LED, fluorescent and neutral LED all fall on this line.
 */
export const LIGHT_AXIS = { rg: 0.366, yb: -0.931 };

/**
 * The black-or-blue region: neutral, plus every hue within these angles of
 * pure blue. Navy dyes lean a little purple or a little teal. Angles are
 * measured in *linear-light* opponent space, (R−G, B−(R+G)/2) / (R+G+B),
 * because log ratios blow up when one channel is near zero (vivid blues have
 * almost no red) and would make royal blue look "very teal".
 */
export const BLUE_HUE = { purple: (22 * Math.PI) / 180, teal: (34 * Math.PI) / 180 };

function linearHue(rg, yb) {
  const c = fromLogOpponent(rg, yb, 0);
  const sum = c.r + c.g + c.b;
  const o1 = (c.r - c.g) / sum;
  const o2 = (c.b - (c.r + c.g) / 2) / sum;
  return { o1, o2, angle: Math.atan2(o1, o2) }; // 0 = pure blue, + purple side, − teal side
}

export function inBlueRegion(rg, yb) {
  const h = linearHue(rg, yb);
  return h.o2 > 0 && h.angle <= BLUE_HUE.purple && h.angle >= -BLUE_HUE.teal;
}

/** How far from neutral (log units) a black fabric's own tint can be. */
export const BLACK_TINT = 0.12;

// The region's two edges, traced out in (rg, yb), as polylines from neutral.
const EDGES = [BLUE_HUE.purple, -BLUE_HUE.teal].map((th) => {
  const pts = [{ rg: 0, yb: 0 }];
  for (let k = 0.01; k < 0.95; k += 0.01) {
    const o1 = k * Math.sin(th), o2 = k * Math.cos(th);
    const S = (1 - o2) / 1.5; // R + G, with R + G + B = 1
    const R = (S + o1) / 2, G = (S - o1) / 2, B = 1 - S;
    if (R < 0.002 || G < 0.002 || B < 0.002) break;
    const o = logOpponent(R, G, B);
    pts.push({ rg: o.rg, yb: o.yb });
  }
  return pts;
});

/**
 * How far a corrected tint is from anything black or blue — and so how likely
 * it is to be some other colour (red, brown, green, purple…).
 *
 * Distance is measured in units of how uncertain the light correction is.
 * That uncertainty is lopsided: along LIGHT_AXIS a leftover warm cast is
 * likely (a black shirt under a bulb genuinely looks brownish to the camera),
 * across it much less so. So a brown reading under a bulb in Camera WB mode
 * isn't enough to say "neither", but a red or green one is.
 *
 * opts: { sigAlong, sigAcross, se, samples: [{rg, yb}] }; samples the user
 * labelled black or blue count as part of the black-or-blue region.
 */
export function neither(rg, yb, opts = {}) {
  const se = opts.se ?? 0;
  const sa = Math.hypot(opts.sigAlong ?? 0.15, se);
  const sx = Math.hypot(opts.sigAcross ?? 0.12, se);
  // Whitened coordinates: (along the light axis / sa, across it / sx).
  const T = (a, b) => [
    (a * LIGHT_AXIS.rg + b * LIGHT_AXIS.yb) / sa,
    (a * -LIGHT_AXIS.yb + b * LIGHT_AXIS.rg) / sx,
  ];
  let d = 0;
  if (!inBlueRegion(rg, yb)) {
    const v = T(rg, yb);
    // Black dyes themselves vary a little (brownish, greenish blacks): allow a small disc around neutral.
    const r = Math.hypot(rg, yb);
    const k = r > BLACK_TINT ? 1 - BLACK_TINT / r : 0;
    d = Math.hypot(...T(rg * k, yb * k));
    for (const edge of EDGES) {
      let prev = T(edge[0].rg, edge[0].yb);
      d = Math.min(d, Math.hypot(v[0] - prev[0], v[1] - prev[1]));
      for (let i = 1; i < edge.length; i++) {
        const cur = T(edge[i].rg, edge[i].yb);
        const ex = cur[0] - prev[0], ey = cur[1] - prev[1];
        const t = Math.min(1, Math.max(0, ((v[0] - prev[0]) * ex + (v[1] - prev[1]) * ey) / (ex * ex + ey * ey)));
        d = Math.min(d, Math.hypot(v[0] - prev[0] - t * ex, v[1] - prev[1] - t * ey));
        prev = cur;
      }
    }
  }
  for (const smp of opts.samples ?? []) {
    const w = T(rg - smp.rg, yb - smp.yb);
    d = Math.min(d, Math.hypot(w[0], w[1]));
  }
  const d0 = opts.d0 ?? 2;
  return { d, p: 1 / (1 + Math.exp(-(d - d0) / 0.4)) };
}

/**
 * How far off the light correction may be, per white-balance mode, for
 * neither() (log units, along / across LIGHT_AXIS). Tuned with
 * test/simulate.mjs: Camera WB under a bulb can leave a black looking brown,
 * so there only colours well away from that axis (reds, greens, clear
 * purples) count as "neither".
 */
export const NEITHER_SIG = {
  white: { sigAlong: 0.15, sigAcross: 0.12 },
  scene: { sigAlong: 0.4, sigAcross: 0.15 },
  camera: { sigAlong: 0.7, sigAcross: 0.15 },
  torch: { sigAlong: 0.25, sigAcross: 0.15 }, // Camera WB with the phone's torch on
};

/**
 * Name the colour family of a tint that isn't black or blue. Lightness is
 * unknown (auto-exposure), so pairs like brown/orange or red/pink share a name.
 * Angle bands come from typical garment colours.
 */
export function hueName(rg, yb) {
  const a = (Math.atan2(yb, rg) * 180) / Math.PI; // 0° = red, 90° = blue, ±180° = green, −90° = yellow
  if (a >= -35 && a < 0) return 'red / burgundy';
  if (a >= 0 && a < 25) return 'pink / magenta';
  if (a >= 25 && a < 60) return 'purple / violet';
  if (a >= 60 && a < 128) {
    // Blue in log terms; outside the blue region it leans one way or the other.
    if (inBlueRegion(rg, yb)) return 'blue';
    return linearHue(rg, yb).angle > 0 ? 'purple / violet' : 'teal / turquoise';
  }
  if (a >= 128 && a < 165) return 'teal / turquoise';
  if (a >= 165 || a < -112) return 'green';
  if (a >= -112 && a < -75) return 'yellow / olive / khaki';
  return 'brown / orange / tan';
}

/**
 * Combine the black/blue decision with the "neither" probability. It's a
 * two-step question: is it black-or-blue at all, and if so, which one.
 */
export function verdict(black, pNeither) {
  const probs = {
    neither: pNeither,
    blue: (1 - pNeither) * black.pBlue,
    black: (1 - pNeither) * (1 - black.pBlue),
  };
  const label = pNeither > 0.5 ? 'neither' : black.label;
  return { label, prob: probs[label], probs };
}

/** Plain-language description of a corrected tint (used as a subtitle). */
export function describeTint(rg, yb, t) {
  const chroma = Math.hypot(rg, yb);
  if (yb >= t) {
    if (rg > 0.6 * Math.max(yb, 0.05) && rg > 0.12) return 'purple-ish blue';
    if (rg < -0.6 * Math.max(yb, 0.05) && rg < -0.12) return 'teal-ish blue';
    const over = yb - t;
    if (over < 0.08) return 'faint blue — navy-black?';
    if (over < 0.3) return 'navy / dark blue';
    return 'clearly blue';
  }
  // Auto-exposure hides lightness, so grey looks just like black.
  if (chroma < 0.1) return 'neutral (black or grey)';
  if (rg > 0.15 && yb < 0) return 'warm black';
  if (rg < -0.15) return 'greenish black';
  if (yb < -0.15) return 'warm black (yellow light?)';
  if (yb > 0) return 'slightly cool black';
  return 'black';
}

/** A displayable sRGB swatch for a corrected tint at a fixed dark-fabric level. */
export function swatch(rg, yb, level = 0.05) {
  const c = fromLogOpponent(rg, yb, 0);
  const k = level / luminance(c.r, c.g, c.b);
  return [linearToSrgb8(c.r * k), linearToSrgb8(c.g * k), linearToSrgb8(c.b * k)];
}
