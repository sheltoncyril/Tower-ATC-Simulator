import { defineConfig } from '@playwright/test';

// Browser smoke tests against the production build (`npm run build` first).
// Locally, PW_CHROMIUM can point at an existing Chromium binary instead of a downloaded one.
const executablePath = process.env.PW_CHROMIUM || undefined;

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:4173',
    viewport: { width: 1400, height: 860 },
    // Real host ICE candidates (not mDNS names) so two pages on one machine can connect.
    launchOptions: { executablePath, args: ['--disable-features=WebRtcHideLocalIpsWithMdns', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
  },
});
