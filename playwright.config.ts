import { defineConfig, devices } from '@playwright/test'

const base = (process.env.BASE_PATH ?? '/monthly-expenses').replace(/\/+$/, '')
process.env.BASE_PATH = base
// WebKit, Firefox and Edge run on GitHub. A computer that has only Chromium can set E2E_BROWSERS=chromium.
const wanted = (process.env.E2E_BROWSERS ?? 'chromium,webkit,firefox,edge').split(',')
const launchOptions = process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: { baseURL: `http://localhost:4173${base}/`, trace: 'retain-on-failure', locale: 'en-GB', timezoneId: 'Europe/Berlin' },
  webServer: { command: 'npm run preview', url: `http://localhost:4173${base}/`, reuseExistingServer: false },
  projects: [
    { name: 'chromium-desktop', use: { ...devices['Desktop Chrome'], launchOptions } },
    { name: 'chromium-phone', use: { ...devices['Pixel 7'], launchOptions } },
    { name: 'firefox-desktop', use: devices['Desktop Firefox'] },
    { name: 'edge-desktop', use: { ...devices['Desktop Edge'], channel: 'msedge' } },
    { name: 'webkit-desktop', use: devices['Desktop Safari'] },
    { name: 'webkit-phone', use: devices['iPhone 15'] },
  ].filter((p) => wanted.includes(p.name.split('-')[0]!)),
})
