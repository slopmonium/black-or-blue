// The answer under the target: the pill (colour chip + word), the
// black-to-blue gauge, and the caption.

import type { Rgb8 } from '../analysis';
import type { SureLevel } from '../core/reading';
import type { Verdict } from '../analysis';
import { byId, rgbCss } from './dom';

export interface ReadoutProps {
  verdict: Verdict;
  sure: SureLevel;
  word: string;
  caption: string;
  chip: Rgb8;
  /** Gauge marker position, 0 (black) .. 1 (blue). */
  gauge: number;
  /** Raw numbers, when "Show measurements" is on. */
  numbers: string | null;
}

export class ReadoutView {
  private readonly app: HTMLElement;
  private readonly word = byId('word');
  private readonly caption = byId('sub');
  private readonly chip = byId('swatch');
  private readonly marker = byId('gaugeMarker');
  private readonly numbers = byId('numbers');

  /** `app` carries data-state / data-verdict / data-sure for the CSS. */
  constructor(app: HTMLElement) {
    this.app = app;
  }

  /** Nothing to show yet. */
  renderIdle(): void {
    this.app.dataset.state = 'idle';
    delete this.app.dataset.verdict;
    delete this.app.dataset.sure;
    this.word.textContent = '—';
    this.caption.textContent = 'Fill the box with plain fabric';
  }

  render(p: ReadoutProps): void {
    const d = this.app.dataset;
    d.state = 'live';
    d.verdict = p.verdict;
    d.sure = p.sure;
    this.word.textContent = p.word;
    this.caption.textContent = p.caption;
    this.chip.style.background = rgbCss(p.chip);
    this.marker.style.left = `${(p.gauge * 100).toFixed(1)}%`;
    this.numbers.hidden = p.numbers === null;
    if (p.numbers !== null) this.numbers.textContent = p.numbers;
  }
}
