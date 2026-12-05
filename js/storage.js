// Persistent calibration + settings (localStorage), with JSON export/import.

const KEY = 'black-or-blue:v1';

export const DEFAULT_SETTINGS = {
  mode: 'camera', // 'camera' | 'scene' | 'white'
  bias: 0, // added to the threshold; negative = call more things blue
  softness: 0.05,
  roiSize: 'm', // 's' | 'm' | 'l'
  smoothing: 'm', // 'l' | 'm' | 'h'
  sceneStrength: 0.7,
  showNumbers: false,
  wbLock: false,
  deviceId: null,
};

function fresh() {
  return { version: 1, settings: { ...DEFAULT_SETTINGS }, whiteRef: null, samples: [], seenHelp: false };
}

function sanitize(obj) {
  const s = fresh();
  if (!obj || typeof obj !== 'object') return s;
  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
  const ENUMS = { mode: ['camera', 'scene', 'white'], roiSize: ['s', 'm', 'l'], smoothing: ['l', 'm', 'h'] };
  const o = obj.settings;
  if (o && typeof o === 'object') {
    for (const [k, def] of Object.entries(DEFAULT_SETTINGS)) {
      const v = o[k];
      if (ENUMS[k]) { if (ENUMS[k].includes(v)) s.settings[k] = v; }
      else if (k === 'deviceId') { if (typeof v === 'string') s.settings[k] = v; }
      else if (typeof def === 'number') { if (isNum(v)) s.settings[k] = v; }
      else if (typeof v === typeof def) s.settings[k] = v;
    }
  }
  if (obj.whiteRef && isNum(obj.whiteRef.rg) && isNum(obj.whiteRef.yb)) {
    s.whiteRef = {
      rg: obj.whiteRef.rg,
      yb: obj.whiteRef.yb,
      t: isNum(obj.whiteRef.t) ? obj.whiteRef.t : Date.now(),
      torch: !!obj.whiteRef.torch,
      locked: !!obj.whiteRef.locked,
    };
  }
  if (Array.isArray(obj.samples)) {
    s.samples = obj.samples
      .filter((x) => x && (x.label === 'black' || x.label === 'blue') && isNum(x.yb) && isNum(x.rg))
      .map((x) => ({
        id: typeof x.id === 'string' ? x.id : Math.random().toString(36).slice(2),
        label: x.label,
        yb: x.yb,
        rg: x.rg,
        mode: ['camera', 'scene', 'white'].includes(x.mode) ? x.mode : 'camera',
        t: isNum(x.t) ? x.t : Date.now(),
        torch: !!x.torch,
      }))
      .slice(-200);
  }
  s.seenHelp = !!obj.seenHelp;
  return s;
}

export function load() {
  try {
    return sanitize(JSON.parse(localStorage.getItem(KEY)));
  } catch {
    return fresh();
  }
}

export function save(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* storage full or disabled (private mode) — keep working in memory */
  }
}

export function reset() {
  const s = fresh();
  s.seenHelp = true;
  save(s);
  return s;
}

export function exportJson(state) {
  return JSON.stringify({ app: 'black-or-blue', exported: new Date().toISOString(), ...state }, null, 2);
}

export function importJson(text) {
  const obj = JSON.parse(text);
  if (!obj || (obj.app && obj.app !== 'black-or-blue')) throw new Error('Not a Black or Blue calibration file');
  const s = sanitize(obj);
  s.seenHelp = true;
  return s;
}
