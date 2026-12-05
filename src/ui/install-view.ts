// Install buttons, the "App" settings row, and the manual-install instructions.

import { all, byId } from './dom';

/** Already installed, the browser can prompt, iOS steps, or other manual steps. */
export type InstallState = 'installed' | 'prompt' | 'ios' | 'manual';

export class InstallView {
  private readonly buttons = all<HTMLButtonElement>(document, '.install-btn[data-install]');
  private readonly rowButton = byId<HTMLButtonElement>('installRowBtn');

  constructor(onInstall: () => void) {
    for (const b of all(document, '[data-install]')) b.addEventListener('click', onInstall);
  }

  render(mode: InstallState, version: string): void {
    // Start screen and help: only when there's something useful to do.
    for (const b of this.buttons) b.hidden = !(mode === 'prompt' || mode === 'ios');
    this.rowButton.hidden = mode === 'installed';
    this.rowButton.textContent = mode === 'prompt' ? 'Install' : 'How?';
    byId('installTitle').textContent = mode === 'installed' ? 'Installed ✓' : 'Install on this phone';
    byId('installDetail').textContent = mode === 'installed'
      ? 'Running as an app. It works offline and updates itself when you are online.'
      : 'Runs full-screen from your home screen and works offline.';
    byId('versionText').textContent = `Version ${version}`;
  }

  /** Prepare the instructions for this platform (then open the install sheet). */
  showInstructions(ios: boolean, iosSafari: boolean): void {
    byId('installIos').hidden = !ios;
    byId('installIosOther').hidden = !ios || iosSafari;
    byId('installOther').hidden = ios;
  }
}
