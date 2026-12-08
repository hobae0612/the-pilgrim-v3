import { parseArgs } from 'node:util';
import { validateArtifact } from './artifact.ts';

const { values } = parseArgs({
  options: {
    manifest: { type: 'string' },
    status: { type: 'string' },
    preview: { type: 'string' },
  },
  strict: true,
});

if (!values.manifest) {
  console.error(
    'Usage: corepack pnpm bible:validate --manifest <path-to-manifest.json> [--status <status.json>] [--preview <preview.json>]',
  );
  process.exit(1);
}

validateArtifact(values.manifest, {
  statusPath: values.status,
  previewPath: values.preview,
})
  .then((result) => {
    console.log(JSON.stringify(result, null, 2));
  })
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'VALIDATION_ERROR');
    process.exitCode = 1;
  });
