// Calibrating with white paper: the steps (in place of the answer), the live
// paper check, and the bottom-bar buttons.

import type { PaperCheck } from '../core/white-paper';
import { byId } from './dom';

export interface CalibrationHandlers {
  onCapture(): void;
  onCancel(): void;
}

export class CalibrationView {
  private readonly app: HTMLElement;
  private readonly steps = byId('banner');
  private readonly check = byId('whiteCheck');
  private readonly actions = byId('actWhite');

  constructor(app: HTMLElement, h: CalibrationHandlers) {
    this.app = app;
    byId('whiteGo').addEventListener('click', h.onCapture);
    byId('bannerCancel').addEventListener('click', h.onCancel);
  }

  /** Show the steps with the current paper check, or hide them (null). */
  render(check: PaperCheck | null): void {
    this.app.dataset.pending = check ? 'white' : '';
    this.steps.hidden = !check;
    this.actions.hidden = !check;
    if (!check) return;
    this.check.textContent = check.message;
    this.check.dataset.ok = String(check.ok);
  }
}
