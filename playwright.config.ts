import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests/browser', timeout: 45_000, workers: 1,
  use: { baseURL: 'http://localhost:3000', channel: 'chrome', headless: true, viewport: { width: 1440, height: 1000 } },
  webServer: {
    command: 'node node_modules/vite/bin/vite.js --host localhost --port 3000 --strictPort',
    url: 'http://localhost:3000',
    reuseExistingServer: false,
    timeout: 60_000,
    env: { SCANNER_UI_TEST: '1' },
  },
});
