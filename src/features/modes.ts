// Switching light-correction mode.

import { modeHelp, neighbourMode } from '../core/modes';
import type { AppState, Mode } from '../core/types';
import { setMode } from '../state/app-state';
import type { Session } from '../state/session';
import type { Store } from '../lib/store';
import type { Notify } from './notify';

export interface ModeSwitcherDeps {
  app: Store<AppState>;
  session: Store<Session>;
  notify: Notify;
}

export class ModeSwitcher {
  private readonly deps: ModeSwitcherDeps;

  constructor(deps: ModeSwitcherDeps) {
    this.deps = deps;
  }

  /**
   * Switch mode. Drops a held answer; White paper without a calibration goes
   * straight to calibrating. `announce` shows a line about the mode.
   */
  set(mode: Mode, { announce = true }: { announce?: boolean } = {}): void {
    const { app, session, notify } = this.deps;
    const { whiteRef } = app.get();
    const phase = mode === 'white' && !whiteRef ? 'calibrating' : 'live';
    session.update((s) => ({ ...s, phase, snapshot: null }));
    app.update((s) => setMode(s, mode));
    if (announce && phase === 'live') notify(modeHelp(mode, whiteRef), 3200);
  }

  /** Next or previous mode (swipe), only while scanning. */
  step(direction: 1 | -1): void {
    if (this.deps.session.get().phase !== 'live') return;
    const next = neighbourMode(this.deps.app.get().settings.mode, direction);
    if (next) this.set(next);
  }
}
