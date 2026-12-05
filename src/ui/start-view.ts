// The start screen: what the app does, and the button that asks for the camera.

import { byId } from './dom';

export class StartView {
  private readonly root = byId('start');
  private readonly button = byId<HTMLButtonElement>('startBtn');
  private readonly error = byId('startError');

  constructor(onStart: () => void) {
    this.button.addEventListener('click', onStart);
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  /** Show the start screen, optionally with a problem to explain. */
  show(message?: string): void {
    this.root.hidden = false;
    this.error.hidden = !message;
    if (message) this.error.textContent = message;
  }

  hide(): void {
    this.root.hidden = true;
  }

  setBusy(busy: boolean): void {
    this.button.disabled = busy;
    this.button.textContent = busy ? 'Starting…' : 'Allow camera & start';
  }
}
