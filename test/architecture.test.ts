// Keeps the layers honest: each folder in src/ may import only from the
// folders listed for it. A new arrow here should be a deliberate decision.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

const SRC = join(import.meta.dirname, '../src');

const ALLOWED: Record<string, string[]> = {
  analysis: [], //                    pure colour maths
  lib: [], //                         generic helpers (the observable store)
  core: ['analysis'], //              pure app rules and wording
  state: ['analysis', 'core'], //     what's saved, and what the screen is doing
  camera: ['analysis', 'lib'], //     browser camera APIs; knows nothing about the app
  ui: ['analysis', 'core'], //        DOM views: render props, report events
  features: ['analysis', 'core', 'lib', 'state', 'camera'], // use cases
  sw: [], //                          the service worker stands alone
};

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? files(join(dir, d.name)) : [join(dir, d.name)]));

for (const [layer, allowed] of Object.entries(ALLOWED)) {
  test(`${layer}/ imports only from ${allowed.join(', ') || 'itself'}`, () => {
    const used = new Set<string>();
    for (const f of files(join(SRC, layer)).filter((f) => f.endsWith('.ts'))) {
      for (const [, dep] of readFileSync(f, 'utf8').matchAll(/from '\.\.\/([a-z-]+)/g)) used.add(dep!);
    }
    expect([...used].filter((d) => !allowed.includes(d))).toEqual([]);
  });
}
