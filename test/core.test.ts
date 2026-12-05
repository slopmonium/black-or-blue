import { describe, expect, test } from 'vitest';
import { heldChoices, teachMessage } from '../src/core/feedback';
import { hintFor, type HintContext } from '../src/core/hints';
import { biasFromLean, calibrationSummary, leanFromBias, leanLabel } from '../src/core/summaries';
import { checkPaper, evaluatePaper, WHITE_FRAMES } from '../src/core/white-paper';
import { confidenceText, formatBlueness, gaugePosition, headline, spoken } from '../src/core/wording';
import { reading, roi } from './fixtures';

describe('hints', () => {
  const base: HintContext = {
    reading: reading(), roi: roi(), mode: 'camera', whiteRef: null,
    torch: { supported: true, on: false }, boundarySource: 'default', busy: false,
  };
  const hint = (over: Partial<HintContext>) => hintFor({ ...base, ...over });
  const white = { rg: 0, yb: -0.4, t: 0, torch: false, locked: false };

  test('nothing to say about a good reading', () => {
    expect(hint({})).toBeNull();
  });

  test('no tips while holding or calibrating', () => {
    expect(hint({ busy: true, roi: { ok: false, reason: 'clipped', clippedFrac: 0.9 } })).toBeNull();
  });

  test('glare comes first, even before there is a reading', () => {
    expect(hint({ reading: null, roi: { ok: false, reason: 'clipped', clippedFrac: 0.9 } })?.text).toMatch(/glare/);
  });

  test('too dark: offers the light only when it can be turned on', () => {
    expect(hint({ reading: reading({ level: 0.001 }) })?.action).toEqual({ id: 'torch-on', label: 'Turn on light' });
    expect(hint({ reading: reading({ level: 0.001 }), torch: { supported: false, on: false } })?.action).toBeUndefined();
  });

  test('warm light in Quick: the light if there is one, else calibrating', () => {
    const navyish = reading({ yb: -0.5, label: 'black' });
    expect(hint({ reading: navyish })?.action?.id).toBe('torch-on');
    expect(hint({ reading: navyish, torch: { supported: false, on: false } })?.action).toEqual({ id: 'calibrate', label: 'Calibrate' });
    expect(hint({ reading: navyish, torch: { supported: true, on: true } })).toBeNull();
  });

  test('White paper: not calibrated, or calibrated under different light', () => {
    expect(hint({ mode: 'white' })).toEqual({ text: 'Calibrate with white paper first.', action: { id: 'calibrate', label: 'Calibrate' } });
    expect(hint({ mode: 'white', whiteRef: white, torch: { supported: true, on: true } })).toEqual({
      text: 'You calibrated with the light off.', action: { id: 'calibrate', label: 'Recalibrate' },
    });
    expect(hint({ mode: 'white', whiteRef: white })).toBeNull();
  });

  test('disagreeing examples offer a review', () => {
    expect(hint({ boundarySource: 'conflict' })?.action?.id).toBe('review');
  });
});

describe('held answers', () => {
  test('a sure answer can be confirmed or corrected to the other colour', () => {
    const c = heldChoices('black', 0.95);
    expect(c).toMatchObject({ question: 'Is this right?', showYes: true, showBlack: false, showBlue: true, blueText: "No, it's blue" });
  });

  test('a sure "Neither" can be confirmed or corrected to either colour', () => {
    const c = heldChoices('neither', 0.95);
    expect(c).toMatchObject({ showYes: true, showBlack: true, showBlue: true, blackText: "It's black", blueText: "It's blue" });
  });

  test('an unsure answer asks what it really is', () => {
    expect(heldChoices('blue', 0.5)).toMatchObject({ question: 'What is it really?', showYes: false, showBlack: true, showBlue: true });
  });

  test('a confirmation is saved as an example; a correction moves the line', () => {
    expect(teachMessage('black', 0.95, 'black')).toBe('Thanks! Saved as an example of black.');
    expect(teachMessage('black', 0.95, 'blue')).toBe('Thanks! It will lean towards blue for fabric like this.');
    expect(teachMessage('black', 0.5, 'black')).toMatch(/lean towards black/);
  });
});

describe('white paper', () => {
  test('live check, in order of what to fix first', () => {
    expect(checkPaper(null, false).message).toMatch(/Waiting/);
    expect(checkPaper(roi(), true)).toEqual({ ok: true, message: 'Hold still…' });
    expect(checkPaper({ ok: false, reason: 'clipped', clippedFrac: 0.5 }, false).message).toMatch(/Too bright/);
    expect(checkPaper(roi({ level: 0.01 }), false).message).toMatch(/Too dark/);
    expect(checkPaper(roi({ cellSdYb: 0.3 }), false).message).toMatch(/Fill the whole box/);
    expect(checkPaper(roi({ yb: 1.5 }), false).message).toMatch(/doesn't look white/);
    expect(checkPaper(roi({ yb: -0.4 }), false)).toEqual({ ok: true, message: 'Looks good. Tap “Use this paper”.' });
  });

  test('captured frames are averaged', () => {
    const frames = Array.from({ length: WHITE_FRAMES }, (_, i) => roi({ yb: i % 2 ? -0.3 : -0.5, rg: 0.1 }));
    const r = evaluatePaper(frames);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.paper.yb).toBeCloseTo(-0.4);
      expect(r.paper.rg).toBeCloseTo(0.1);
    }
  });

  test('a capture with too many glare frames or overexposure is refused', () => {
    const glare = { ok: false as const, reason: 'clipped' as const, clippedFrac: 1 };
    expect(evaluatePaper([roi(), glare, glare])).toEqual({ ok: false, error: expect.stringMatching(/glare/) });
    expect(evaluatePaper([roi({ clippedFrac: 0.4 })])).toEqual({ ok: false, error: expect.stringMatching(/Overexposed/) });
  });
});

describe('wording', () => {
  test('the big word gets a question mark unless very sure', () => {
    expect(headline(reading({ sure: 0.9 }))).toBe('Blue');
    expect(headline(reading({ sure: 0.7, label: 'black' }))).toBe('Black?');
    expect(spoken(reading({ sure: 0.7 }))).toBe('Probably blue');
    expect(spoken(reading({ sure: 0.5, label: 'black' }))).toBe('Hard to tell, leaning black');
  });

  test('confidence words', () => {
    expect([0.99, 0.85, 0.65, 0.5].map((sure) => confidenceText(reading({ sure })))).toEqual(['very sure', 'sure', 'fairly sure', 'close call']);
  });

  test('blueness as a signed whole number', () => {
    expect(formatBlueness(0.312)).toBe('+31');
    expect(formatBlueness(-0.12)).toBe('−12');
    expect(formatBlueness(0.004)).toBe('0');
  });

  test('the gauge is centred on the dividing line and rises towards blue', () => {
    expect(gaugePosition(0.2, 0.2)).toBe(0.5);
    expect(gaugePosition(1, 0.2)).toBeGreaterThan(0.9);
    expect(gaugePosition(-1, 0.2)).toBeLessThan(0.1);
  });
});

describe('settings summaries', () => {
  test('lean slider ↔ bias', () => {
    expect(leanFromBias(biasFromLean(25))).toBe(25);
    expect(leanLabel(0)).toBe('neither');
    expect(leanLabel(-10)).toBe('black (10)');
  });

  test('calibration summary', () => {
    expect(calibrationSummary(null).action).toBe('Calibrate now');
    const s = calibrationSummary({ rg: 0, yb: -0.5, t: 0, torch: true, locked: true }, 0);
    expect(s.detail).toBe('The light looked warm (yellowish), with the phone light on. Camera colour balance locked. Recalibrate when the lighting changes.');
  });
});
