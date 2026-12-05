// Small builders for test data, so each test states only what it cares about.

import { DEFAULT_BOUNDARY } from '../src/core/modes';
import type { BoundaryModel, RoiReading } from '../src/analysis';
import type { CameraInfo } from '../src/camera/camera';
import type { Reading } from '../src/core/reading';
import type { KeyValueStorage } from '../src/state/persistence';

export function reading(over: Partial<Reading> = {}): Reading {
  return {
    rg: 0, yb: 0.5, raw: { rg: 0, yb: 0.5 }, il: { rg: 0, yb: 0, ok: true },
    se: 0.02, jitter: 0.01, level: 0.05, cellSd: 0.02, mixed: false,
    pBlue: 0.99, confidence: 0.98, z: 5, label: 'blue', pNeither: 0.01, nd: 0, sure: 0.97,
    ...over,
  };
}

export function roi(over: Partial<RoiReading> = {}): RoiReading {
  return {
    ok: true, rg: 0, yb: 0, r: 0.5, g: 0.5, b: 0.5, l: 0.5, level: 0.4, clippedFrac: 0, keptFrac: 0.45,
    cellSdYb: 0.02, cellSdRg: 0.02, seYb: 0.005, nCells: 64, bright: null, mixed: false,
    ...over,
  };
}

export function model(over: Partial<BoundaryModel> = {}): BoundaryModel {
  return { t: DEFAULT_BOUNDARY.camera, base: DEFAULT_BOUNDARY.camera, s: 0.05, bias: 0, source: 'default', black: null, blue: null, ...over };
}

export function camera(over: Partial<CameraInfo> = {}): CameraInfo {
  return { running: true, torchSupported: true, torchOn: false, lockSupported: true, devices: [], deviceId: null, width: 1280, height: 720, ...over };
}

/** An in-memory stand-in for localStorage. */
export function memoryStorage(initial: Record<string, string> = {}): KeyValueStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; } };
}
