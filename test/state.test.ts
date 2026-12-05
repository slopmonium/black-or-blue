import { describe, expect, test } from 'vitest';
import {
  addSample, clearSamples, clearWhiteRef, markHelpSeen, removeSample, resetState, setMode, setWhiteRef,
} from '../src/state/app-state';
import { createPersistence, DEFAULT_SETTINGS, exportJson, freshState, importJson, sanitize } from '../src/state/persistence';
import { memoryStorage } from './fixtures';

const white = { rg: 0.1, yb: -0.4, t: 1000, torch: false, locked: true };

describe('sanitize', () => {
  test('anything that is not an object gives a fresh state', () => {
    for (const v of [null, 42, 'x', []]) expect(sanitize(v)).toEqual(freshState());
  });

  test('keeps valid fields and replaces invalid ones with defaults', () => {
    const s = sanitize({
      settings: { mode: 'white', roiSize: 'xl', bias: 0.1, softness: 'soft', showNumbers: true, deviceId: 7 },
      whiteRef: { rg: 0, yb: 'blue' },
      samples: [{ label: 'blue', yb: 0.5, rg: 0, mode: 'nope' }, { label: 'green', yb: 0, rg: 0 }],
      seenHelp: 1,
    });
    expect(s.settings).toEqual({ ...DEFAULT_SETTINGS, mode: 'white', bias: 0.1, showNumbers: true });
    expect(s.whiteRef).toBeNull();
    expect(s.samples).toHaveLength(1);
    expect(s.samples[0]).toMatchObject({ label: 'blue', mode: 'camera', torch: false });
    expect(typeof s.samples[0]!.id).toBe('string');
    expect(s.seenHelp).toBe(true);
  });

  test('keeps only the newest 200 examples', () => {
    const samples = Array.from({ length: 250 }, (_, i) => ({ id: `s${i}`, label: 'black', yb: 0, rg: 0, t: i }));
    const s = sanitize({ samples });
    expect(s.samples).toHaveLength(200);
    expect(s.samples[0]!.id).toBe('s50');
  });
});

describe('persistence', () => {
  test('round-trips through storage under the original key', () => {
    const storage = memoryStorage();
    const p = createPersistence(storage);
    const state = setWhiteRef(freshState(), white);
    p.save(state);
    expect(Object.keys(storage.data)).toEqual(['black-or-blue:v1']);
    expect(p.load()).toEqual(state);
  });

  test('corrupt or missing data loads as a fresh state', () => {
    expect(createPersistence(memoryStorage()).load()).toEqual(freshState());
    expect(createPersistence(memoryStorage({ 'black-or-blue:v1': '{oops' })).load()).toEqual(freshState());
  });

  test('a storage that refuses writes is not fatal', () => {
    const p = createPersistence({ getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } });
    expect(() => p.save(freshState())).not.toThrow();
  });

  test('export and import', () => {
    const state = addSample(freshState(), { label: 'blue', rg: 0, yb: 0.4, mode: 'white', torch: true }, 'a', 5);
    const text = exportJson(state, new Date(0));
    expect(JSON.parse(text)).toMatchObject({ app: 'black-or-blue', exported: '1970-01-01T00:00:00.000Z' });
    expect(importJson(text)).toEqual({ ...state, seenHelp: true });
    expect(() => importJson('{"app":"something-else"}')).toThrow(/Not a Black or Blue/);
    expect(() => importJson('not json')).toThrow();
  });
});

describe('state changes', () => {
  test('never mutate the previous state', () => {
    const before = freshState();
    const frozen = JSON.stringify(before);
    setMode(before, 'scene');
    setWhiteRef(before, white);
    addSample(before, { label: 'black', rg: 0, yb: 0, mode: 'camera', torch: false }, 'x');
    expect(JSON.stringify(before)).toBe(frozen);
  });

  test('storing white paper switches to White paper and keeps an existing lock', () => {
    const s = setWhiteRef(freshState(), white);
    expect(s.settings.mode).toBe('white');
    expect(s.settings.wbLock).toBe(true);
    const unlockedRef = setWhiteRef(s, { ...white, locked: false });
    expect(unlockedRef.settings.wbLock).toBe(true);
    expect(clearWhiteRef(s).whiteRef).toBeNull();
    expect(clearWhiteRef(s).settings).toEqual(s.settings);
  });

  test('examples: add, remove one, clear a mode', () => {
    let s = freshState();
    s = addSample(s, { label: 'black', rg: 0, yb: 0, mode: 'camera', torch: false }, 'a', 1);
    s = addSample(s, { label: 'blue', rg: 0, yb: 0.5, mode: 'white', torch: false }, 'b', 2);
    s = addSample(s, { label: 'blue', rg: 0, yb: 0.6, mode: 'camera', torch: false }, 'c', 3);
    expect(removeSample(s, 'b').samples.map((x) => x.id)).toEqual(['a', 'c']);
    expect(clearSamples(s, 'camera').samples.map((x) => x.id)).toEqual(['b']);
  });

  test('help seen and reset', () => {
    const s = freshState();
    expect(markHelpSeen(s).seenHelp).toBe(true);
    const seen = markHelpSeen(s);
    expect(markHelpSeen(seen)).toBe(seen); // no change, same object: listeners stay quiet
    expect(resetState()).toEqual({ ...freshState(), seenHelp: true });
  });
});
