// Saving and loading what's stored on the device, with JSON export/import.
// Anything read back is checked field by field: storage can hold old or
// hand-edited data, and an import file can hold anything.

import type { AppState, Mode, Sample, Settings, WhiteRef } from '../core/types';

/** The part of the Web Storage API used here; lets tests pass an in-memory map. */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const KEY = 'black-or-blue:v1';
const MAX_SAMPLES = 200;
const MODES: readonly Mode[] = ['camera', 'scene', 'white'];

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  mode: 'camera',
  bias: 0,
  softness: 0.05,
  roiSize: 'm',
  smoothing: 'm',
  sceneStrength: 0.7,
  showNumbers: false,
  wbLock: false,
  deviceId: null,
};

export function freshState(): AppState {
  return { version: 1, settings: { ...DEFAULT_SETTINGS }, whiteRef: null, samples: [], seenHelp: false };
}

type Loose = Record<string, unknown>;
const isObject = (v: unknown): v is Loose => !!v && typeof v === 'object';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const oneOf = <T extends string>(v: unknown, options: readonly T[]): v is T => options.includes(v as T);
const randomId = () => Math.random().toString(36).slice(2);

function sanitizeSettings(o: unknown): Settings {
  const s: Settings = { ...DEFAULT_SETTINGS };
  if (!isObject(o)) return s;
  if (oneOf(o.mode, MODES)) s.mode = o.mode;
  if (oneOf(o.roiSize, ['s', 'm', 'l'] as const)) s.roiSize = o.roiSize;
  if (oneOf(o.smoothing, ['l', 'm', 'h'] as const)) s.smoothing = o.smoothing;
  if (isNum(o.bias)) s.bias = o.bias;
  if (isNum(o.softness)) s.softness = o.softness;
  if (isNum(o.sceneStrength)) s.sceneStrength = o.sceneStrength;
  if (typeof o.showNumbers === 'boolean') s.showNumbers = o.showNumbers;
  if (typeof o.wbLock === 'boolean') s.wbLock = o.wbLock;
  if (typeof o.deviceId === 'string') s.deviceId = o.deviceId;
  return s;
}

function sanitizeWhiteRef(o: unknown): WhiteRef | null {
  if (!isObject(o) || !isNum(o.rg) || !isNum(o.yb)) return null;
  return { rg: o.rg, yb: o.yb, t: isNum(o.t) ? o.t : Date.now(), torch: !!o.torch, locked: !!o.locked };
}

function sanitizeSample(o: unknown): Sample | null {
  if (!isObject(o) || !oneOf(o.label, ['black', 'blue'] as const) || !isNum(o.yb) || !isNum(o.rg)) return null;
  return {
    id: typeof o.id === 'string' ? o.id : randomId(),
    label: o.label,
    yb: o.yb,
    rg: o.rg,
    mode: oneOf(o.mode, MODES) ? o.mode : 'camera',
    t: isNum(o.t) ? o.t : Date.now(),
    torch: !!o.torch,
  };
}

/** Turn anything into a valid state, keeping every field that checks out. */
export function sanitize(obj: unknown): AppState {
  const s = freshState();
  if (!isObject(obj)) return s;
  s.settings = sanitizeSettings(obj.settings);
  s.whiteRef = sanitizeWhiteRef(obj.whiteRef);
  if (Array.isArray(obj.samples)) {
    s.samples = obj.samples.map(sanitizeSample).filter((x): x is Sample => x !== null).slice(-MAX_SAMPLES);
  }
  s.seenHelp = !!obj.seenHelp;
  return s;
}

export function exportJson(state: AppState, now = new Date()): string {
  return JSON.stringify({ app: 'black-or-blue', exported: now.toISOString(), ...state }, null, 2);
}

/** Parse an exported file. Throws with a readable message if it isn't one. */
export function importJson(text: string): AppState {
  const obj: unknown = JSON.parse(text);
  if (!isObject(obj) || (obj.app && obj.app !== 'black-or-blue')) throw new Error('Not a Black or Blue calibration file');
  return { ...sanitize(obj), seenHelp: true };
}

export interface Persistence {
  load(): AppState;
  save(state: AppState): void;
}

export function createPersistence(storage: KeyValueStorage, key = KEY): Persistence {
  return {
    load() {
      try {
        return sanitize(JSON.parse(storage.getItem(key) ?? 'null'));
      } catch {
        return freshState();
      }
    },
    save(state) {
      try {
        storage.setItem(key, JSON.stringify(state));
      } catch {
        /* storage full or disabled (private mode): keep working in memory */
      }
    },
  };
}
