// Bottom bar while scanning: light-correction modes, settings, Hold, switch lens.

import type { Mode } from '../core/types';
import { all, byId } from './dom';

export interface LiveControlsProps {
  visible: boolean;
  mode: Mode;
  canSwitchLens: boolean;
}

export interface LiveControlsHandlers {
  onMode(mode: Mode): void;
  onSettings(): void;
  onShutter(): void;
  onSwitchLens(): void;
}

export class LiveControlsView {
  private readonly root = byId('actLive');
  private readonly tabs = all<HTMLButtonElement>(this.root, '.modes button');
  private readonly flip = byId<HTMLButtonElement>('flipBtn');

  constructor(h: LiveControlsHandlers) {
    for (const tab of this.tabs) tab.addEventListener('click', () => h.onMode(tab.dataset.mode as Mode));
    byId('calibBtn').addEventListener('click', h.onSettings);
    byId('shutter').addEventListener('click', h.onShutter);
    this.flip.addEventListener('click', h.onSwitchLens);
  }

  render(p: LiveControlsProps): void {
    this.root.hidden = !p.visible;
    for (const tab of this.tabs) tab.setAttribute('aria-selected', String(tab.dataset.mode === p.mode));
    this.flip.hidden = !p.canSwitchLens;
  }
}
