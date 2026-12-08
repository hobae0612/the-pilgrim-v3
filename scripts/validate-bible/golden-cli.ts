import { parseArgs } from 'node:util';
import { evaluateGoldenDataset } from './golden.ts';

const { values } = parseArgs({
  options: {
    golden: { type: 'string' },
    manifest: { type: 'string' },
    strict: { type: 'boolean', default: false },
  },
  strict: true,
});

if (!values.golden || !values.manifest) {
  console.error(
    'Usage: corepack pnpm bible:golden-check --golden <golden.json> --manifest <manifest.json> [--strict]',
  );
  process.exit(1);
}

evaluateGoldenDataset(values.golden, values.manifest)
  .then((result) => {
    console.log(JSON.stringify(result, null, 2));
    if (result.status === 'GOLDEN_FAILED' || (values.strict && !result.publishEligible)) {
      process.exitCode = 1;
    }
  })
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'GOLDEN_CHECK_ERROR');
    process.exitCode = 1;
  });
