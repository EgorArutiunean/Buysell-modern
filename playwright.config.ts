import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './test', use: {channel: 'chrome', ignoreHTTPSErrors: true},
  webServer: {command: 'npm start', ignoreHTTPSErrors: true, url: 'https://localhost:3107', reuseExistingServer: true}
});
