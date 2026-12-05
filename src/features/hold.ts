// Holding an answer, and teaching from it: "Is this right?"

import type { Label } from '../analysis';
import type { CameraInfo } from '../camera/camera';
import { teachMessage } from '../core/feedback';
import type { AppState } from '../core/types';
import { addSample } from '../state/app-state';
import type { Session } from '../state/session';
import type { Store } from '../lib/store';
import type { Notify } from './notify';

export interface HoldDeps {
  app: Store<AppState>;
  session: Store<Session>;
  camera: Store<CameraInfo>;
  notify: Notify;
  newId?: () => string;
}

export class Hold {
  private readonly deps: HoldDeps;

  constructor(deps: HoldDeps) {
    this.deps = deps;
  }

  /** Freeze the current answer. */
  hold(): void {
    const { app, session, camera, notify } = this.deps;
    const reading = session.get().reading;
    if (!reading) {
      notify('Aim the box at some fabric first');
      return;
    }
    const snapshot = { ...reading, mode: app.get().settings.mode, torch: camera.get().torchOn, t: Date.now() };
    session.update((s) => ({ ...s, phase: 'held', snapshot }));
  }

  /** Back to scanning. */
  resume(): void {
    this.deps.session.update((s) => (s.phase === 'held' ? { ...s, phase: 'live', snapshot: null } : s));
  }

  /** The held fabric is really `label`: save it as an example. */
  teach(label: Label): void {
    const { app, session, notify } = this.deps;
    const s = session.get().snapshot;
    if (!s) return;
    if (s.mode === 'white' && !app.get().whiteRef) {
      notify('Calibrate with white paper first');
      return;
    }
    const id = this.deps.newId?.() ?? Math.random().toString(36).slice(2, 10);
    app.update((st) => addSample(st, { label, yb: s.yb, rg: s.rg, mode: s.mode, torch: s.torch }, id));
    this.resume();
    notify(teachMessage(s.label, s.sure, label));
  }

  /** "Yes, that's right." */
  confirm(): void {
    const s = this.deps.session.get().snapshot;
    if (!s) return;
    if (s.label === 'neither') {
      this.resume();
      this.deps.notify('Thanks!');
      return;
    }
    this.teach(s.label);
  }
}
