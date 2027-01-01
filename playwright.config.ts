import { defineConfig, devices } from '@playwright/test';
import process from 'node:process';

const preview = 'http://127.0.0.1:4173/MotionSport/';
export default defineConfig({
  testDir: './tests/e2e',
  timeout: 65_000,
  expect: { timeout: 12_000 },
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  use: { baseURL: preview, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  reporter: [ ['list'], ['html', { open: 'never' }], ['json', { outputFile: 'test-results/results.json' }] ],
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], launchOptions: { ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? {executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE} : {}), args: ['--enable-unsafe-swiftshader'] } } },
    { name: 'firefox', use: {
      ...devices['Desktop Firefox'],
      // Console and phone run on the same host. Linux runners may lack
      // multicast DNS, so also offer a local ICE route in this test profile.
      launchOptions: { headless: false, firefoxUserPrefs: {
        'media.peerconnection.ice.loopback': true,
        'webgl.disabled': false,
        'webgl.force-enabled': true,
      } },
    } },
    // Under software rendering, transient WebKit stalls have blocked unrelated releases.
    // Retry just the failed case in a fresh worker and report it as flaky.
    { name: 'webkit', retries: process.env.CI ? 1 : 0, use: { ...devices['Desktop Safari'] } },
  ],
  webServer: [
    { command: 'npm run preview -- --port 4173 --strictPort', url: preview, reuseExistingServer: !process.env.CI },
    { command: 'npm run dev -- --port 4174 --strictPort', url: 'http://127.0.0.1:4174/MotionSport/tests/e2e/peer.html', reuseExistingServer: !process.env.CI }
  ]
});
