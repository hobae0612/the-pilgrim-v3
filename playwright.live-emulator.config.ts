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
const authEmulatorHost = process.env['FIREBASE_AUTH_EMULATOR_HOST'] ?? '127.0.0.1:9099';
const firestoreEmulatorHost = process.env['FIRESTORE_EMULATOR_HOST'] ?? '127.0.0.1:8085';

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/live-emulator-*.spec.ts',
  timeout: 60_000,
  retries: 0,
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:4174',
    headless: true,
    ...(executablePath ? { launchOptions: { executablePath } } : {}),
  },
  webServer: [
    {
      command: 'node apps/api/dist/server.mjs',
      url: 'http://127.0.0.1:8788/healthz',
      reuseExistingServer: false,
      timeout: 30_000,
      env: {
        PORT: '8788',
        PILGRIM_ENV: 'development',
        FIREBASE_PROJECT_ID: 'demo-the-pilgrim',
        FIRESTORE_EMULATOR_HOST: firestoreEmulatorHost,
        FIREBASE_AUTH_EMULATOR_HOST: authEmulatorHost,
        CORS_ALLOWED_ORIGINS: 'http://127.0.0.1:4174,http://localhost:4174',
      },
    },
    {
      command:
        'corepack pnpm --filter @pilgrim/web exec vite --host 127.0.0.1 --port 4174 --strictPort',
      url: 'http://127.0.0.1:4174',
      reuseExistingServer: false,
      timeout: 30_000,
      env: {
        PILGRIM_API_PROXY_TARGET: 'http://127.0.0.1:8788',
        VITE_APP_ENV: 'development',
        VITE_API_BASE_URL: '',
        VITE_FIREBASE_API_KEY: 'demo-api-key',
        VITE_FIREBASE_AUTH_DOMAIN: 'localhost',
        VITE_FIREBASE_PROJECT_ID: 'demo-the-pilgrim',
        VITE_FIREBASE_APP_ID: '1:1234567890:web:demo',
        VITE_FIREBASE_AUTH_EMULATOR_HOST: `http://${authEmulatorHost}`,
      },
    },
  ],
});
