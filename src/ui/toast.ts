import { restartAnimation } from './dom';

/** A short message near the top of the screen (bottom while a sheet is open). */
export class Toast {
  private readonly el: HTMLElement;
  private timer = 0;

  constructor(el: HTMLElement) {
    this.el = el;
  }

  show(message: string, durationMs = 2600): void {
    this.el.textContent = message;
    this.el.hidden = false;
    restartAnimation(this.el);
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => (this.el.hidden = true), durationMs);
  }
}
