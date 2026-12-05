// Builds src/sw/sw.ts into /sw.js and fills in what it can only know after
// bundling: the list of files to keep offline, and a cache id that changes
// whenever any of them changes (so installed copies drop the old cache).
//
// The worker refers to two free globals, __PRECACHE__ and __CACHE_ID__,
// declared in src/sw/globals.d.ts and replaced here with literals.

import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import type { Plugin } from 'vite';

export interface ServiceWorkerOptions {
  /** Entry name used in the build input, e.g. 'sw'. Emitted as `${name}.js` at the site root. */
  name: string;
  /** Version label shown in the app; part of the cache id. */
  version: string;
  /** Folders under public/ not worth keeping offline (e.g. store screenshots). */
  skipPublic?: string[];
}

function listFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? listFiles(join(dir, d.name)) : [join(dir, d.name)],
  );
}

export function serviceWorker({ name, version, skipPublic = [] }: ServiceWorkerOptions): Plugin {
  let publicDir = '';
  return {
    name: 'black-or-blue:service-worker',
    apply: 'build',
    enforce: 'post', // after Vite's HTML plugin has emitted index.html
    configResolved(config) {
      publicDir = config.publicDir;
    },
    generateBundle(_options, bundle) {
      const swFile = `${name}.js`;
      const sw = bundle[swFile];
      if (!sw || sw.type !== 'chunk') this.error(`service worker chunk ${swFile} not found`);
      if (!bundle['index.html']) this.error('index.html not in the bundle yet');

      const hash = createHash('sha256');
      const files: string[] = [];
      for (const [file, out] of Object.entries(bundle).sort(([a], [b]) => a.localeCompare(b))) {
        if (file === swFile || file.endsWith('.map')) continue;
        files.push(file);
        hash.update(file).update(out.type === 'chunk' ? out.code : out.source);
      }
      const publicFiles = publicDir
        ? listFiles(publicDir)
          .map((f) => relative(publicDir, f).split(sep).join('/'))
          .filter((f) => !skipPublic.some((s) => f.startsWith(`${s}/`)))
          .sort()
        : [];
      for (const f of publicFiles) hash.update(f).update(readFileSync(join(publicDir, f)));

      const precache = ['./', ...files, ...publicFiles];
      const cacheId = `${version}-${hash.digest('hex').slice(0, 10)}`;
      sw.code = sw.code
        .replaceAll('__PRECACHE__', JSON.stringify(precache))
        .replaceAll('__CACHE_ID__', JSON.stringify(cacheId));
      if (sw.code.includes('__PRECACHE__') || sw.code.includes('__CACHE_ID__')) this.error('placeholders left in the service worker');
    },
  };
}
