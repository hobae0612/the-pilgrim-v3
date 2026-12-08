import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';

function resolveChromiumExecutablePath(): string | undefined {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  return candidates.find((p) => existsSync(p));
}

const executablePath = resolveChromiumExecutablePath();

export default defineConfig({
  testDir: './tests/e2e',
  testIgnore: '**/live-emulator-*.spec.ts',
  timeout: 45_000,
  retries: 0,
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:4173',
    headless: true,
    ...(executablePath ? { launchOptions: { executablePath } } : {}),
  },
  webServer: [
    {
      command: 'node apps/api/dist/server.mjs',
      url: 'http://127.0.0.1:8787/healthz',
      reuseExistingServer: false,
      timeout: 30_000,
      env: {
        PORT: '8787',
        PILGRIM_ENV: 'development',
      },
    },
    {
      command: 'corepack pnpm --filter @pilgrim/web exec vite preview --host 127.0.0.1 --port 4173 --strictPort',
      url: 'http://127.0.0.1:4173',
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
});
