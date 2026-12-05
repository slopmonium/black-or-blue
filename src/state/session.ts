// What the screen is doing right now. Not saved.

import type { RoiStats } from '../analysis';
import type { Reading } from '../core/reading';
import type { Mode } from '../core/types';

/** Scanning, holding an answer for feedback, or calibrating with white paper. */
export type Phase = 'live' | 'held' | 'calibrating';

/** A held answer, with the conditions it was taken in. */
export interface Snapshot extends Reading {
  mode: Mode;
  torch: boolean;
  t: number;
}

export interface Session {
  phase: Phase;
  /** Latest answer (null until the camera has seen something). */
  reading: Reading | null;
  /** Latest raw analysis of the box. */
  roi: RoiStats | null;
  /** Size the box was analysed at, in pixels. */
  boxPx: number;
  /** Set while holding. */
  snapshot: Snapshot | null;
  /** White-paper capture progress, 0..1 (0 = not capturing). */
  capture: number;
}

export const initialSession: Session = { phase: 'live', reading: null, roi: null, boxPx: 0, snapshot: null, capture: 0 };
