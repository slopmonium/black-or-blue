import { defineConfig } from 'vitest/config';
import { serviceWorker } from './build/service-worker-plugin.ts';

// The deploy workflow sets BUILD_ID to the commit; local builds say "dev".
const version = process.env.BUILD_ID || 'dev';

export default defineConfig({
  // Relative URLs, so the same build works at https://<owner>.github.io/black-or-blue/ and locally.
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
  build: {
    target: 'es2022',
    rolldownOptions: {
      input: { main: 'index.html', sw: 'src/sw/sw.ts' },
      output: {
        // The service worker must keep a fixed name at the site root: its URL is its identity.
        entryFileNames: (chunk) => (chunk.name === 'sw' ? '[name].js' : 'assets/[name]-[hash].js'),
      },
    },
  },
  plugins: [serviceWorker({ name: 'sw', version, skipPublic: ['screenshots'] })],
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
  },
});
