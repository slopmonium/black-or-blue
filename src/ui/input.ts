// Gestures and keys on the camera screen.

export interface SwipeOptions {
  /** Taps starting on these don't count (controls, sheets, the answer). */
  ignore: string;
  /** Called with +1 for a swipe left (next), −1 for a swipe right (previous). */
  onSwipe(direction: 1 | -1): void;
}

/** Swipe sideways across the picture, like a camera's mode dial. */
export function bindSwipe(surface: HTMLElement, { ignore, onSwipe }: SwipeOptions): void {
  let start: { x: number; y: number } | null = null;
  surface.addEventListener('pointerdown', (e) => {
    start = (e.target as Element).closest(ignore) ? null : { x: e.clientX, y: e.clientY };
  });
  surface.addEventListener('pointerup', (e) => {
    if (!start) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    start = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) onSwipe(dx < 0 ? 1 : -1);
  });
}

export interface KeyHandlers {
  /** Escape. */
  onBack(): void;
  /** Space or Enter with nothing focused. */
  onShutter(): void;
  /** Keys are ignored while this returns true (e.g. a sheet is open), except Escape. */
  isBusy(): boolean;
}

export function bindKeys(h: KeyHandlers): void {
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') h.onBack();
    if ((e.key === ' ' || e.key === 'Enter') && e.target === document.body && !h.isBusy()) {
      e.preventDefault();
      h.onShutter();
    }
  });
}
