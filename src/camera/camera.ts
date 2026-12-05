// The phone camera: start/stop, the torch, the white-balance lock and the
// list of lenses. Publishes what it can do in `info`; knows nothing about the
// app's state or UI.

import { Store } from '../lib/store';

export interface CameraInfo {
  running: boolean;
  torchSupported: boolean;
  torchOn: boolean;
  lockSupported: boolean;
  devices: readonly MediaDeviceInfo[];
  /** The lens in use. */
  deviceId: string | null;
  width: number | null;
  height: number | null;
}

export type TorchResult = 'done' | 'unsupported' | 'failed';

const STOPPED: CameraInfo = {
  running: false, torchSupported: false, torchOn: false, lockSupported: false, devices: [], deviceId: null, width: null, height: null,
};

// Torch and white-balance lock aren't in the standard TypeScript DOM types yet.
interface ExtendedCapabilities extends MediaTrackCapabilities {
  torch?: boolean | boolean[];
  whiteBalanceMode?: string[];
}

/** Ask for 1080p: jeans need sharp threads. */
const RESOLUTION = { width: { ideal: 1920 }, height: { ideal: 1080 } };

function namedError(name: string, message = name): Error {
  const e = new Error(message);
  e.name = name;
  return e;
}

export class Camera {
  readonly info = new Store<CameraInfo>(STOPPED);
  private readonly video: HTMLVideoElement;
  private stream: MediaStream | null = null;
  private track: MediaStreamTrack | null = null;
  private readonly endedListeners = new Set<() => void>();

  constructor(video: HTMLVideoElement) {
    this.video = video;
  }

  /** Whether `stream` is still the one being shown (frame loops stop when it isn't). */
  isCurrent(stream: MediaStream): boolean {
    return this.stream === stream && this.video.srcObject === stream;
  }

  get currentStream(): MediaStream | null {
    return this.stream;
  }

  /** True when there's no camera, or the browser stopped it. */
  get stopped(): boolean {
    return !this.track || this.track.readyState === 'ended';
  }

  /**
   * Start the camera, preferring `deviceId`. If that lens is gone, falls back
   * to the default back camera and reports `fellBack`.
   * Throws the browser's error (NotAllowedError, …) or InsecureContext.
   */
  async start(deviceId: string | null): Promise<{ fellBack: boolean }> {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw namedError('InsecureContext');
    this.stop();
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: deviceId ? { ...RESOLUTION, deviceId: { exact: deviceId } } : { ...RESOLUTION, facingMode: { ideal: 'environment' } },
      });
    } catch (e) {
      const name = e instanceof Error ? e.name : '';
      if (deviceId && (name === 'OverconstrainedError' || name === 'NotFoundError')) {
        await this.start(null);
        return { fellBack: true };
      }
      throw e;
    }
    const track = stream.getVideoTracks()[0];
    this.stream = stream;
    this.track = track;
    this.video.srcObject = stream;
    await this.video.play().catch(() => {});

    const caps: ExtendedCapabilities = track.getCapabilities?.() ?? {};
    const torch = caps.torch;
    track.addEventListener('ended', () => {
      if (this.track === track) this.endedListeners.forEach((l) => l());
    });
    const s = track.getSettings?.() ?? {};
    this.info.set({
      running: true,
      torchSupported: torch === true || (Array.isArray(torch) && torch.includes(true)),
      torchOn: false,
      lockSupported: Array.isArray(caps.whiteBalanceMode) && caps.whiteBalanceMode.includes('manual'),
      devices: this.info.get().devices,
      deviceId: s.deviceId ?? null,
      width: s.width ?? null,
      height: s.height ?? null,
    });
    void this.refreshDevices();
    return { fellBack: false };
  }

  stop(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.track = null;
    this.info.update((i) => ({ ...i, running: false, torchOn: false }));
  }

  async setTorch(on: boolean): Promise<TorchResult> {
    if (!this.track || !this.info.get().torchSupported) return 'unsupported';
    let result: TorchResult = 'done';
    try {
      await this.track.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] });
    } catch {
      result = 'failed';
    }
    this.info.update((i) => ({ ...i, torchOn: result === 'done' ? on : false }));
    return result;
  }

  /** Freeze (or release) the camera's white balance. False if unsupported or refused. */
  async lockWhiteBalance(on: boolean): Promise<boolean> {
    if (!this.track || !this.info.get().lockSupported) return false;
    try {
      await this.track.applyConstraints({ advanced: [{ whiteBalanceMode: on ? 'manual' : 'continuous' } as MediaTrackConstraintSet] });
      return true;
    } catch {
      return false;
    }
  }

  /** After the app comes back to the foreground: keep playing; browsers drop the torch. */
  resume(): void {
    this.video.play().catch(() => {});
    this.info.update((i) => ({ ...i, torchOn: false }));
  }

  /** Called when the browser stops the camera (permission revoked, another app took it). */
  onEnded(listener: () => void): () => void {
    this.endedListeners.add(listener);
    return () => this.endedListeners.delete(listener);
  }

  private async refreshDevices(): Promise<void> {
    let devices: MediaDeviceInfo[] = [];
    try {
      devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
    } catch {
      /* not critical */
    }
    this.info.update((i) => ({ ...i, devices }));
  }
}
