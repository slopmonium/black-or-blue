// Top bar: the phone light, the light-correction status, help.

import { byId } from './dom';

export interface TopBarProps {
  status: string;
  tone: 'good' | 'warn' | 'plain';
  torchSupported: boolean;
  torchOn: boolean;
}

export interface TopBarHandlers {
  onTorch(): void;
  onStatus(): void;
  onHelp(): void;
}

export class TopBarView {
  private readonly torch = byId<HTMLButtonElement>('torchBtn');
  private readonly chip = byId('statusChip');
  private readonly text = byId('statusText');

  constructor(h: TopBarHandlers) {
    this.torch.addEventListener('click', h.onTorch);
    this.chip.addEventListener('click', h.onStatus);
    byId('helpBtn').addEventListener('click', h.onHelp);
  }

  render(p: TopBarProps): void {
    this.text.textContent = p.status;
    this.chip.className = `status-chip ${p.tone === 'plain' ? '' : p.tone}`;
    this.torch.hidden = !p.torchSupported;
    this.torch.setAttribute('aria-pressed', String(p.torchOn));
    this.torch.querySelector('use')?.setAttribute('href', p.torchOn ? '#i-bolt' : '#i-bolt-off');
  }
}
