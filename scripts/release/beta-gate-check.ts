import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const ROOT = resolve(import.meta.dirname, '..', '..');
const MAX_WEB_MAIN_JS_GZIP_BYTES = 150 * 1024;
const strictProd = process.argv.includes('--strict-prod');

interface GateCheckResult {
  id: string;
  passed: boolean;
  detail: string;
}

async function runBetaGates(): Promise<{
  status: 'PASSED' | 'FAILED';
  strictProd: boolean;
  checks: GateCheckResult[];
}> {
  const checks: GateCheckResult[] = [];

  // 1. KRV1961 Status & Golden Verification
  const statusPath = resolve(ROOT, 'data/translations/KRV1961.status.json');
  const statusJson = JSON.parse(await readFile(statusPath, 'utf8')) as {
    goldenVerified: boolean;
    publishAllowed: boolean;
    observedCounts: { books: number; chapters: number; verseEntries: number };
    errorCount: number;
  };
  const krvDataValid =
    statusJson.goldenVerified === true &&
    statusJson.observedCounts.books === 66 &&
    statusJson.observedCounts.chapters === 1189 &&
    statusJson.observedCounts.verseEntries === 31081 &&
    statusJson.errorCount === 0 &&
    (!strictProd || statusJson.publishAllowed === true);
  checks.push({
    id: 'KRV1961_GOLDEN_AND_DATA',
    passed: krvDataValid,
    detail: `goldenVerified=${String(statusJson.goldenVerified)}, publishAllowed=${String(statusJson.publishAllowed)}, chapters=${statusJson.observedCounts.chapters}, errorCount=${statusJson.errorCount}`,
  });

  // 2. Deny-all Firestore & Storage Rules + 9 Composite Indexes
  const fsRules = await readFile(resolve(ROOT, 'infra/firestore.rules'), 'utf8');
  const stRules = await readFile(resolve(ROOT, 'infra/storage.rules'), 'utf8');
  const indexesJson = JSON.parse(
    await readFile(resolve(ROOT, 'infra/firestore.indexes.json'), 'utf8'),
  ) as { indexes: unknown[] };
  checks.push({
    id: 'INFRA_RULES_AND_INDEXES',
    passed:
      fsRules.includes('allow read, write: if false;') &&
      stRules.includes('allow read, write: if false;') &&
      indexesJson.indexes.length === 9,
    detail: `denyAllRules=true, compositeIndexes=${indexesJson.indexes.length}`,
  });

  // 3. Node 24 LTS Dockerfile & Terraform IaC
  const dockerfile = await readFile(resolve(ROOT, 'apps/api/Dockerfile'), 'utf8');
  const mainTf = await readFile(resolve(ROOT, 'infra/iac/main.tf'), 'utf8');
  checks.push({
    id: 'NODE24_DOCKER_AND_IAC',
    passed:
      dockerfile.includes('FROM node:24-slim') &&
      dockerfile.includes('USER node') &&
      mainTf.includes('FIRESTORE_NATIVE') &&
      mainTf.includes('POINT_IN_TIME_RECOVERY_ENABLED') &&
      mainTf.includes('google_firestore_backup_schedule') &&
      mainTf.includes('google_billing_budget'),
    detail: 'Node 24 non-root Dockerfile + Terraform Standard Firestore/PITR/Backup/Budget verified',
  });

  // 4. Web Build, PWA Assets, Initial Entry Gzip Budget (<150 KB), and Prohibited SDK Guard
  const webDistDir = resolve(ROOT, 'apps/web/dist');
  const webDistAssetsDir = resolve(webDistDir, 'assets');
  const indexHtmlPath = resolve(webDistDir, 'index.html');
  const assetFiles = existsSync(webDistAssetsDir) ? await readdir(webDistAssetsDir) : [];
  const jsFiles = assetFiles.filter((f) => f.endsWith('.js'));

  let entryJsFile: string | null = null;
  if (existsSync(indexHtmlPath)) {
    const indexHtml = await readFile(indexHtmlPath, 'utf8');
    const match = indexHtml.match(/<script[^>]+src="\/assets\/([^"]+\.js)"[^>]*>/);
    if (match?.[1]) {
      entryJsFile = match[1];
    }
  }
  if (!entryJsFile) {
    entryJsFile = jsFiles.find((f) => f.startsWith('index-')) ?? jsFiles[0] ?? null;
  }

  let entryGzipBytes = 0;
  let entryForbiddenHits = 0;
  let globalForbiddenHits = 0;

  for (const jsFile of jsFiles) {
    const content = await readFile(resolve(webDistAssetsDir, jsFile));
    const gzipBytes = gzipSync(content).length;
    const text = content.toString('utf8');

    if (jsFile === entryJsFile) {
      entryGzipBytes = gzipBytes;
      if (/\b(webgl2|signInAnonymously|ZodError)\b/.test(text)) {
        entryForbiddenHits += 1;
      }
    }
    if (/\b(webgl2|ZodError)\b/.test(text)) {
      globalForbiddenHits += 1;
    }
  }

  const hasManifest = existsSync(resolve(webDistDir, 'manifest.webmanifest'));
  const hasSw = existsSync(resolve(webDistDir, 'sw.js'));
  const requiredIcons = [
    'icons/icon-192.png',
    'icons/icon-512.png',
    'icons/icon-512-maskable.png',
    'icons/apple-touch-icon.png',
  ];
  const hasAllIcons = requiredIcons.every((rel) => existsSync(resolve(webDistDir, rel)));
  checks.push({
    id: 'WEB_BUNDLE_PWA_AND_GUARDS',
    passed:
      entryJsFile !== null &&
      jsFiles.length > 0 &&
      entryGzipBytes > 0 &&
      entryGzipBytes <= MAX_WEB_MAIN_JS_GZIP_BYTES &&
      entryForbiddenHits === 0 &&
      globalForbiddenHits === 0 &&
      hasManifest &&
      hasSw &&
      hasAllIcons,
    detail: `entryChunk=${String(entryJsFile)}, entryGzipBytes=${entryGzipBytes}, totalJsFiles=${jsFiles.length}, entryForbiddenHits=${entryForbiddenHits}, globalForbiddenHits=${globalForbiddenHits}, manifest=${String(hasManifest)}, sw=${String(hasSw)}, icons=${String(hasAllIcons)}`,
  });

  // 5. API Server + Worker CLI Built Artifacts
  const hasApiServer = existsSync(resolve(ROOT, 'apps/api/dist/server.mjs'));
  const hasApiWorker = existsSync(resolve(ROOT, 'apps/api/dist/worker-cli.mjs'));
  checks.push({
    id: 'API_AND_WORKER_DIST',
    passed: hasApiServer && hasApiWorker,
    detail: `server.mjs=${String(hasApiServer)}, worker-cli.mjs=${String(hasApiWorker)}`,
  });

  // 6. Required Evidence, Runbook, and Release Matrix Docs
  const requiredDocs = [
    'docs/licenses/assets.md',
    'docs/licenses/KRV1961-evidence.md',
    'docs/ops/p8-operations-and-recovery-runbook.md',
    'docs/release/p9-mvp-beta-release-matrix.md',
  ];
  const missingDocs = requiredDocs.filter((rel) => !existsSync(resolve(ROOT, rel)));
  checks.push({
    id: 'RELEASE_EVIDENCE_DOCS',
    passed: missingDocs.length === 0,
    detail:
      missingDocs.length === 0
        ? `all ${requiredDocs.length} evidence & runbook docs present`
        : `missing: ${missingDocs.join(', ')}`,
  });

  const allPassed = checks.every((c) => c.passed);
  return {
    status: allPassed ? 'PASSED' : 'FAILED',
    strictProd,
    checks,
  };
}

runBetaGates()
  .then((report) => {
    console.log(JSON.stringify(report, null, 2));
    if (report.status !== 'PASSED') {
      process.exitCode = 1;
    }
  })
  .catch((err) => {
    console.error(err instanceof Error ? err.message : 'BETA_GATE_ERROR');
    process.exitCode = 1;
  });
