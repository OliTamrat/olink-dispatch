import { defineConfig, devices } from '@playwright/test'

/**
 * Screen checks (e2e/): every dashboard page at phone and laptop width, against
 * recorded API data (e2e/fixtures/api.json) so no backend is needed.
 * Locally: E2E_BASE_URL=http://localhost:3005 npx playwright test
 * In CI the production build is started on port 3100.
 */
const external = process.env.E2E_BASE_URL
const executablePath = process.env.E2E_CHROMIUM_PATH

export default defineConfig({
  testDir: 'e2e',
  timeout: 45_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: external ?? 'http://localhost:3100',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: executablePath ? { executablePath } : undefined,
  },
  projects: [
    { name: 'phone', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } } },
    { name: 'laptop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
  ],
  webServer: external ? undefined : {
    command: 'npx next start -p 3100',
    url: 'http://localhost:3100/login',
    timeout: 120_000,
    reuseExistingServer: !process.env.CI,
  },
})
