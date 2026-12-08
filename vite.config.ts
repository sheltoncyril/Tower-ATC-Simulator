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
  test: { include: ['tests/**/*.test.ts'] },
} as any);
