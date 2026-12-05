// The target box: its size, the caption above it, and the capture progress ring.

import type { BoxSize } from '../core/types';
import { byId, one } from './dom';

export interface TargetProps {
  size: BoxSize;
  /** Text above the box ("Paused", "White paper here"), or null. */
  caption: string | null;
  /** Capture progress 0..1; 0 hides the ring. */
  progress: number;
}

export class TargetView {
  private readonly reticle = byId('reticle');
  private readonly caption = byId('scanCaption');
  private readonly ring = one<SVGRectElement>(this.reticle, '.progress rect');

  /** The element whose on-screen box is analysed. */
  get element(): HTMLElement {
    return this.reticle;
  }

  render(p: TargetProps): void {
    this.reticle.dataset.size = p.size;
    this.caption.hidden = p.caption === null;
    if (p.caption !== null) this.caption.textContent = p.caption;
    this.ring.style.opacity = p.progress > 0 ? '1' : '0';
    this.ring.style.strokeDasharray = `${p.progress * 100} 100`;
  }
}
