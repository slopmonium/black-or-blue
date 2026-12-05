// Installing as an app: the browser's own prompt where there is one,
// instructions where there isn't (iPhone).

import { Store } from '../lib/store';

export type InstallMode = 'installed' | 'prompt' | 'ios' | 'manual';

/** Chrome's install prompt event (not in the standard DOM types). */
export interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export interface Platform {
  isStandalone(): boolean;
  isIOS(): boolean;
  /** Safari itself, not another app's in-app browser (which can't add to the home screen). */
  isIOSSafari(): boolean;
}

export const browserPlatform: Platform = {
  isStandalone: () =>
    ['standalone', 'fullscreen', 'minimal-ui'].some((m) => matchMedia(`(display-mode: ${m})`).matches)
    || (navigator as Navigator & { standalone?: boolean }).standalone === true,
  isIOS: () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1),
  isIOSSafari: () => browserPlatform.isIOS() && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\/|Instagram|FBAN|FBAV/.test(navigator.userAgent),
};

export class Installer {
  readonly mode: Store<InstallMode>;
  readonly platform: Platform;
  private promptEvent: InstallPromptEvent | null = null;

  constructor(platform: Platform = browserPlatform) {
    this.platform = platform;
    this.mode = new Store(this.currentMode());
  }

  /** The browser offers installation: keep its prompt for our own button. */
  offer(event: InstallPromptEvent): void {
    this.promptEvent = event;
    this.refresh();
  }

  installed(): void {
    this.promptEvent = null;
    this.refresh();
  }

  refresh(): void {
    this.mode.set(this.currentMode());
  }

  /** Show the browser's prompt. Resolves to 'manual' when the user needs instructions instead. */
  async install(): Promise<'accepted' | 'dismissed' | 'manual'> {
    const p = this.promptEvent;
    if (!p) return 'manual';
    this.promptEvent = null;
    try {
      await p.prompt();
      return (await p.userChoice)?.outcome === 'accepted' ? 'accepted' : 'dismissed';
    } catch {
      return 'manual';
    } finally {
      this.refresh();
    }
  }

  private currentMode(): InstallMode {
    if (this.platform.isStandalone()) return 'installed';
    if (this.promptEvent) return 'prompt';
    if (this.platform.isIOS()) return 'ios';
    return 'manual';
  }
}
