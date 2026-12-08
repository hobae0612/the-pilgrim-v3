import { build } from 'esbuild';

const external = [
  'hono',
  '@hono/node-server',
  'zod',
  'firebase-admin',
  'firebase-admin/app',
  'firebase-admin/auth',
  'firebase-admin/app-check',
  'firebase-admin/firestore',
];

await Promise.all([
  build({
    entryPoints: ['src/server.ts'],
    bundle: true,
    platform: 'node',
    target: 'node24',
    format: 'esm',
    outfile: 'dist/server.mjs',
    external,
    sourcemap: true,
  }),
  build({
    entryPoints: ['src/worker-cli.ts'],
    bundle: true,
    platform: 'node',
    target: 'node24',
    format: 'esm',
    outfile: 'dist/worker-cli.mjs',
    external,
    sourcemap: true,
  }),
]);
