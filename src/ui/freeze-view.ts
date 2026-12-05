// While an answer is held, show the frame it came from (with a flash).

import { byId } from './dom';

/** The part of the video frame on screen, and the screen size it fills. */
export interface VisibleFrame {
  source: { x: number; y: number; w: number; h: number };
  width: number;
  height: number;
}

export class FreezeView {
  private readonly video: HTMLVideoElement;
  private readonly canvas = byId<HTMLCanvasElement>('freeze');
  private readonly flash = byId('flash');

  constructor(video: HTMLVideoElement) {
    this.video = video;
  }

  freeze({ source: s, width, height }: VisibleFrame): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.canvas.getContext('2d')?.drawImage(this.video, s.x, s.y, s.w, s.h, 0, 0, this.canvas.width, this.canvas.height);
    this.canvas.hidden = false;
    this.flash.classList.remove('go');
    void this.flash.offsetWidth; // restart the animation
    this.flash.classList.add('go');
    navigator.vibrate?.(8);
  }

  unfreeze(): void {
    this.canvas.hidden = true;
  }
}
