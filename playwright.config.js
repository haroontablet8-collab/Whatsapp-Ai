const { defineConfig, devices } = require('@playwright/test');

const TEST_URL = process.env.PLAYWRIGHT_TEST_BASE_URL || 'http://127.0.0.1:4199';
const isLocalTarget = TEST_URL.includes('127.0.0.1') || TEST_URL.includes('localhost');

module.exports = defineConfig({
  testDir: './tests',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: TEST_URL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure'
  },
  webServer: isLocalTarget ? {
    command: 'node tests/local_test_server.js',
    url: `${TEST_URL}/api/public/clinic`,
    reuseExistingServer: !process.env.CI,
    timeout: 30000
  } : undefined,
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] }
    }
  ]
});
