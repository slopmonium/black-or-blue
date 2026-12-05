// Using the camera: starting it with the saved lens, switching lens, the
// light, and coming back from the background.

import type { Camera } from '../camera/camera';
import { runFrameLoop } from '../camera/frame-loop';
import { keepScreenOn } from '../camera/wake-lock';
import type { AppState } from '../core/types';
import { updateSettings } from '../state/app-state';
import type { Store } from '../lib/store';
import type { Notify } from './notify';

/** About 15 analyses a second is plenty, and leaves the phone cool. */
const FRAME_INTERVAL_MS = 62;
/** Let auto white balance settle on the scene before freezing it. */
const LOCK_DELAY_MS = 1500;

export interface CameraControlDeps {
  camera: Camera;
  video: HTMLVideoElement;
  app: Store<AppState>;
  notify: Notify;
  /** Called for each frame to analyse. */
  onFrame: () => void;
  /** Called after (re)starting, before the first frame. */
  onStarted: () => void;
}

/** A sentence for the start screen when the camera won't start. */
export function startErrorMessage(e: unknown): string {
  const name = e instanceof Error ? e.name : '';
  const messages: Record<string, string> = {
    InsecureContext: 'The camera needs a secure (https://) page. Open this app over HTTPS.',
    NotAllowedError: 'Camera permission was denied. Allow camera access for this site in your browser settings, then try again.',
    NotFoundError: 'No camera was found on this device.',
    NotReadableError: 'The camera is busy in another app. Close it and try again.',
  };
  return messages[name] ?? `Could not start the camera (${name || (e instanceof Error ? e.message : String(e))}).`;
}

export class CameraControl {
  private readonly deps: CameraControlDeps;

  constructor(deps: CameraControlDeps) {
    this.deps = deps;
  }

  /** Start with the saved lens. Throws the browser's error; see startErrorMessage. */
  async start(): Promise<void> {
    const { camera, video, app, onFrame, onStarted } = this.deps;
    const { fellBack } = await camera.start(app.get().settings.deviceId);
    if (fellBack) app.update((s) => updateSettings(s, { deviceId: null }));
    if (app.get().settings.wbLock && camera.info.get().lockSupported) {
      setTimeout(() => void camera.lockWhiteBalance(true), LOCK_DELAY_MS);
    }
    onStarted();
    void keepScreenOn();
    const stream = camera.currentStream;
    if (stream) runFrameLoop(video, () => camera.isCurrent(stream), onFrame, FRAME_INTERVAL_MS);
  }

  /** Use a particular lens. */
  async useDevice(deviceId: string): Promise<void> {
    this.deps.app.update((s) => updateSettings(s, { deviceId }));
    await this.start();
  }

  /** Cycle to the next lens. */
  async nextDevice(): Promise<void> {
    const { devices, deviceId } = this.deps.camera.info.get();
    if (devices.length < 2) return;
    const i = devices.findIndex((d) => d.deviceId === deviceId);
    await this.useDevice(devices[(i + 1) % devices.length].deviceId);
  }

  async setTorch(on: boolean): Promise<void> {
    if ((await this.deps.camera.setTorch(on)) === 'failed') this.deps.notify("Could not switch the phone's light");
  }

  /** The app is visible again: restart the camera if the browser stopped it. Throws if it can't. */
  async resumeFromBackground(): Promise<void> {
    void keepScreenOn();
    if (this.deps.camera.stopped) await this.start();
    else this.deps.camera.resume();
  }
}
