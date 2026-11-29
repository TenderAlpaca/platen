import { defineConfig, devices } from '@playwright/test';

const PORT = 8790;
export default defineConfig({
  testDir: 'tests/browser',
  timeout: 60_000,
  expect: { timeout: 8_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1366, height: 860 },
    acceptDownloads: true,
    trace: 'retain-on-failure',
    // A UTF-8 locale, as people's browsers have: without one Chromium won't save a file whose
    // name has a dash like "—" or an accent in it, and calls it "download" instead.
    launchOptions: { env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } },
  },
  // The full Chromium build (new headless), not the stripped-down shell: closer to a real browser,
  // and it names downloads the way people see them.
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], channel: 'chromium', viewport: { width: 1366, height: 860 } } }],
  webServer: { command: `node tests/browser/serve.mjs`, env: { PORT: String(PORT) }, url: `http://localhost:${PORT}/index.html`, reuseExistingServer: !process.env.CI },
});
