import { defineConfig } from '@playwright/test';

const crossBrowserFiles = [
  'layout.spec.ts',
  'dialogs.spec.ts',
  'bounceDate.spec.ts',
  'persistentCache.spec.ts',
  'reportStorage.spec.ts',
];

export default defineConfig({
  testDir: './tests/browser',
  timeout: 45_000,
  workers: 1,
  use: { baseURL: 'http://localhost:3000', headless: true, viewport: { width: 1440, height: 1000 } },
  projects: [
    { name: 'firefox', testMatch: crossBrowserFiles, use: { browserName: 'firefox' } },
    { name: 'webkit', testMatch: crossBrowserFiles, use: { browserName: 'webkit' } },
  ],
  webServer: {
    command: 'node node_modules/vite/bin/vite.js --host localhost --port 3000 --strictPort',
    url: 'http://localhost:3000',
    reuseExistingServer: false,
    timeout: 60_000,
    env: { SCANNER_UI_TEST: '1' },
  },
});
