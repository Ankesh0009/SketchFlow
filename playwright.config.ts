import { defineConfig, devices } from '@playwright/test';

const isCI = Boolean(process.env.CI);
const appURL = isCI ? 'http://localhost:4173' : 'http://localhost:5173';
const previewURL = 'http://localhost:4173';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  workers: isCI ? 2 : undefined,
  reporter: isCI ? [['github'], ['html', { open: 'never' }]] : 'list',
  timeout: 30_000,
  expect: { timeout: 8_000 },
  use: {
    baseURL: appURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    serviceWorkers: 'block',
    viewport: { width: 1280, height: 800 },
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: /pwa\.spec\.ts/,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'pwa',
      testMatch: /pwa\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        baseURL: previewURL,
        serviceWorkers: 'allow',
      },
    },
  ],
  webServer: isCI
    ? {
        command: 'npx vite build && npx vite preview --host localhost --port 4173 --strictPort',
        url: previewURL,
        reuseExistingServer: true,
        timeout: 120_000,
      }
    : [
        {
          command: 'npx vite --host localhost --port 5173 --strictPort',
          url: appURL,
          reuseExistingServer: true,
          timeout: 120_000,
        },
        {
          command: 'npx vite build && npx vite preview --host localhost --port 4173 --strictPort',
          url: previewURL,
          reuseExistingServer: true,
          timeout: 120_000,
        },
      ],
});
