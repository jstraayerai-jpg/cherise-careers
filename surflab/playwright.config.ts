import { defineConfig, devices } from '@playwright/test'

// Mobile-first: every test runs as an iPhone-sized touch device. The preinstalled
// Chromium is used (WebKit is not available in this environment).
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  fullyParallel: true,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4180',
    trace: 'off',
  },
  projects: [{ name: 'iphone', use: { ...devices['iPhone 15'], browserName: 'chromium', deviceScaleFactor: 1 } }],
  webServer: {
    command: 'npx vite build && npx vite preview',
    url: 'http://127.0.0.1:4180',
    reuseExistingServer: true,
    timeout: 120_000,
    env: { VITE_CONFIG_NATIVE_IGNORE_WARNING: 'true', ANTHROPIC_API_KEY: '', SURFLAB_ACCESS_TOKEN: '' },
  },
})
