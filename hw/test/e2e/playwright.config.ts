import { defineConfig, devices } from '@playwright/test';

/**
 * RoadCount phase D · black-box E2E (mock mode) · stack: tools/stack.sh up → http://127.0.0.1:3431
 * Run from app/:  npx playwright test -c test/e2e/playwright.config.ts [file]
 * Each spec also applies the same `use` options itself (helpers.COMMON_USE) so
 * `npx playwright test test/e2e/<file>.spec.ts` without -c behaves the same.
 */
export default defineConfig({
  testDir: '.',
  testMatch: /.*\.spec\.ts$/,
  outputDir: './test-results',
  fullyParallel: false,
  workers: 1, // shared stack + reset before each TC → never parallel
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['json', { outputFile: './test-results/report.json' }]],
  use: {
    baseURL: process.env.BASE_URL ?? 'http://127.0.0.1:3431',
    viewport: { width: 1280, height: 720 },
    video: { mode: 'on', size: { width: 1280, height: 720 } },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    locale: 'th-TH',
    timezoneId: 'Asia/Bangkok',
    launchOptions: { args: ['--no-sandbox'], downloadsPath: '/tmp/rc-pw-downloads' }, // สคริปต์: ดาวน์โหลดลง /tmp (ใน /workspace ดาวน์โหลดถูก cancel)
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 } } }],
});
