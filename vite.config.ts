import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
/** The checked-out commit (a re-run release checks out the tag, which GITHUB_SHA does not name). */
function commit(): string {
  try {
    return execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return (process.env.GITHUB_SHA ?? '').slice(0, 7);
  }
}

// SINGLE=1 bundles everything (including the lazily loaded 3D view) into one script, used by
// `npm run build:single` to produce a one-file version of the game. It builds into its own folder
// so it never replaces dist/, the split build that is deployed and that the browser tests run on.
const single = process.env.SINGLE === '1';

export default defineConfig({
  base: './',
  // Shown in the menu and checked between multiplayer peers (src/version.ts).
  define: { __APP_VERSION__: JSON.stringify(pkg.version), __APP_COMMIT__: JSON.stringify(commit()) },
  build: {
    outDir: single ? 'dist-single/build' : 'dist',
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
