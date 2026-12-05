// The tip under the answer, with a button when there's a fix.

import type { Hint, HintActionId } from '../core/hints';
import { byId } from './dom';

export class HintView {
  private readonly root = byId('hint');
  private readonly text = byId('hintText');
  private readonly button = byId<HTMLButtonElement>('hintAction');
  private action: HintActionId | null = null;

  constructor(onAction: (id: HintActionId) => void) {
    this.button.addEventListener('click', () => this.action && onAction(this.action));
  }

  render(hint: Hint | null): void {
    this.root.hidden = !hint;
    this.action = hint?.action?.id ?? null;
    if (!hint) return;
    this.text.textContent = hint.text;
    this.button.hidden = !hint.action;
    if (hint.action) this.button.textContent = hint.action.label;
  }
}
