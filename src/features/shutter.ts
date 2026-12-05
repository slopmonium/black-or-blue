// The big round button does what the moment calls for.

import type { Phase } from '../state/session';

export interface ShutterTargets {
  phase(): Phase;
  cameraRunning(): boolean;
  hold(): void;
  resume(): void;
  captureWhite(): void;
}

/** Calibrating: capture the paper. Holding: back to scanning. Scanning: hold the answer. */
export function pressShutter(t: ShutterTargets): void {
  if (!t.cameraRunning()) return;
  switch (t.phase()) {
    case 'calibrating':
      return t.captureWhite();
    case 'held':
      return t.resume();
    case 'live':
      return t.hold();
  }
}
