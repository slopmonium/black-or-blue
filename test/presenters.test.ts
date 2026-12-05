import { describe, expect, test } from 'vitest';
import {
  currentBlueness, heldChoicesFor, paperCheckFor, readoutProps, settingsProps, targetProps, topBarProps,
} from '../src/app/presenters';
import { addSample, setWhiteRef } from '../src/state/app-state';
import { freshState } from '../src/state/persistence';
import { initialSession, type Session } from '../src/state/session';
import { camera, model, reading, roi } from './fixtures';

const now = 10 * 60_000;
const held = (over: Partial<Session> = {}): Session => ({
  ...initialSession, phase: 'held', snapshot: { ...reading({ yb: 0.42, label: 'blue', sure: 0.95 }), mode: 'camera', torch: false, t: 0 }, ...over,
});

describe('top bar', () => {
  test('White paper shows whether and when it was calibrated', () => {
    expect(topBarProps('white', null, camera(), now)).toMatchObject({ status: 'White paper · not set', tone: 'warn' });
    expect(topBarProps('white', { rg: 0, yb: 0, t: now, torch: false, locked: false }, camera(), now)).toMatchObject({ status: 'White paper · just now', tone: 'good' });
  });

  test('Quick shows when the light is on; torch state is passed through', () => {
    expect(topBarProps('camera', null, camera({ torchOn: true }), now)).toEqual({ status: 'Quick · light on', tone: 'plain', torchSupported: true, torchOn: true });
  });
});

describe('readout', () => {
  test('words, gauge and numbers', () => {
    const p = readoutProps(reading({ yb: 0.2, sure: 0.7 }), model({ t: 0.2 }), { show: false, boxPx: 120, roi: null });
    expect(p).toMatchObject({ verdict: 'blue', sure: 'mid', word: 'Blue?', gauge: 0.5, numbers: null });
    const withNumbers = readoutProps(reading(), model(), { show: true, boxPx: 120, roi: roi() });
    expect(withNumbers.numbers).toEqual(expect.any(String));
  });
});

describe('session-driven views', () => {
  test('the box caption follows the phase', () => {
    const st = freshState();
    expect(targetProps(initialSession, st).caption).toBeNull();
    expect(targetProps(held(), st).caption).toBe('Paused');
    expect(targetProps({ ...initialSession, phase: 'calibrating', capture: 0.5 }, st)).toEqual({ size: 'm', caption: 'White paper here', progress: 0.5 });
  });

  test('held choices and paper checks only in their phase', () => {
    expect(heldChoicesFor(initialSession)).toBeNull();
    expect(heldChoicesFor(held())?.question).toBe('Is this right?');
    expect(paperCheckFor(initialSession)).toBeNull();
    expect(paperCheckFor({ ...initialSession, phase: 'calibrating', roi: roi() })?.ok).toBe(true);
  });

  test('the strip shows the held reading while holding, the live one otherwise', () => {
    expect(currentBlueness(held({ reading: reading({ yb: 0.9 }) }))).toBe(0.42);
    expect(currentBlueness({ ...initialSession, reading: reading({ yb: 0.9 }) })).toBe(0.9);
    expect(currentBlueness(initialSession)).toBeNull();
  });
});

describe('settings', () => {
  test("this mode's examples first, newest first; others are marked", () => {
    let st = freshState();
    st = addSample(st, { label: 'black', rg: 0, yb: 0, mode: 'camera', torch: false }, 'old', 1);
    st = addSample(st, { label: 'blue', rg: 0, yb: 0.5, mode: 'white', torch: true }, 'other', 2);
    st = addSample(st, { label: 'blue', rg: 0, yb: 0.6, mode: 'camera', torch: false }, 'new', 3);
    const p = settingsProps(st, model(), camera(), null, now);
    expect(p.samples.map((s) => [s.id, s.otherMode])).toEqual([['new', false], ['old', false], ['other', true]]);
    expect(p.samples[2]!.meta).toBe('White paper · light on · 10 min ago');
    expect(p.strip.examples).toHaveLength(2);
    expect(p.canClearSamples).toBe(true);
  });

  test('camera details and lens names', () => {
    const lens = { deviceId: 'b', label: '', kind: 'videoinput', groupId: '', toJSON: () => ({}) } as MediaDeviceInfo;
    const p = settingsProps(setWhiteRef(freshState(), { rg: 0, yb: 0, t: now, torch: false, locked: true }), model(), camera({ devices: [lens], deviceId: 'b', lockSupported: false }), null, now);
    expect(p.lenses).toEqual([{ id: 'b', label: 'Camera 1', selected: true }]);
    expect(p.cameraText).toBe('1280×720 · phone light available · colour-balance lock not available in this browser');
    expect(p.calibration.title).toBe('Calibrated just now');
    expect(settingsProps(freshState(), model(), camera({ running: false }), null, now).cameraText).toBe('Camera not started.');
  });
});
