import { defineConfig } from 'vite';

// SINGLE=1 bundles everything (including the lazily loaded 3D view) into one script, used by
// `npm run build:single` to produce a one-file version of the game.
const single = process.env.SINGLE === '1';

export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    assetsInlineLimit: 100000,
    chunkSizeWarningLimit: 800,
    rollupOptions: single ? { output: { inlineDynamicImports: true } } : {},
  },
  test: {
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/sim/**'],
      reporter: ['text-summary', 'html', 'json-summary'],
      // Floors a little under the current numbers: CI fails if coverage drops noticeably.
      thresholds: { statements: 92, branches: 84, functions: 83, lines: 94 },
    },
  },
} as any);
