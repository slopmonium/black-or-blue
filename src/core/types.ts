// The app's own vocabulary: what gets saved, and what a reading is.

import type { Label, Tint } from '../analysis';

/** Light correction: the phone's own colours, the room around the target, or a white-paper reference. */
export type Mode = 'camera' | 'scene' | 'white';
export type BoxSize = 's' | 'm' | 'l';
export type Smoothing = 'l' | 'm' | 'h';

export interface Settings {
  mode: Mode;
  /** Added to the boundary; negative = call more things blue. */
  bias: number;
  softness: number;
  roiSize: BoxSize;
  smoothing: Smoothing;
  /** How much of the Auto (scene) correction to apply, 0..1. */
  sceneStrength: number;
  showNumbers: boolean;
  wbLock: boolean;
  deviceId: string | null;
}

/** A white-paper calibration: the light's tint relative to the camera's own white balance. */
export interface WhiteRef extends Tint {
  t: number;
  torch: boolean;
  locked: boolean;
}

/** An example the user labelled, in the mode it was taken in. */
export interface Sample extends Tint {
  id: string;
  label: Label;
  mode: Mode;
  t: number;
  torch: boolean;
}

/** Everything that is saved on the device. */
export interface AppState {
  version: 1;
  settings: Settings;
  whiteRef: WhiteRef | null;
  samples: Sample[];
  seenHelp: boolean;
}
