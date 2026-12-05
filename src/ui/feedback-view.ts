// Bottom bar while holding an answer: "Is this right?"

import type { HeldChoices } from '../core/feedback';
import { byId, one } from './dom';

export interface FeedbackHandlers {
  onYes(): void;
  onBlack(): void;
  onBlue(): void;
  onResume(): void;
}

export class FeedbackView {
  private readonly app: HTMLElement;
  private readonly root = byId('actHeld');
  private readonly question = one(this.root, '.act-q');
  private readonly yes = byId<HTMLButtonElement>('teachYes');
  private readonly black = byId<HTMLButtonElement>('teachBlack');
  private readonly blue = byId<HTMLButtonElement>('teachBlue');

  constructor(app: HTMLElement, h: FeedbackHandlers) {
    this.app = app;
    this.yes.addEventListener('click', h.onYes);
    this.black.addEventListener('click', h.onBlack);
    this.blue.addEventListener('click', h.onBlue);
    byId('resumeBtn').addEventListener('click', h.onResume);
  }

  /** Show the choices for a held answer, or hide them (null). */
  render(choices: HeldChoices | null): void {
    this.app.dataset.held = String(!!choices);
    this.root.hidden = !choices;
    if (!choices) return;
    this.question.textContent = choices.question;
    this.yes.hidden = !choices.showYes;
    this.black.hidden = !choices.showBlack;
    this.blue.hidden = !choices.showBlue;
    // The label is the button's last text node (after its icon).
    if (this.black.lastChild) this.black.lastChild.textContent = choices.blackText;
    if (this.blue.lastChild) this.blue.lastChild.textContent = choices.blueText;
  }
}
