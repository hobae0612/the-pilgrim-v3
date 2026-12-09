import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { relative, resolve } from 'node:path';
import { PROTESTANT_66_BOOKS } from '@pilgrim/bible-core';
import { KRV1961_RIGHTS_MATRIX } from '@pilgrim/config';
import { applicationDefault } from 'firebase-admin/app';
import {
  bibleCatalogResponseSchema,
  bibleManifestSchema,
  biblePreviewPointerSchema,
  bookIdSchema,
  canonMappingSchema,
  chapterDocumentSchema,
  translationStatusSchema,
} from '@pilgrim/schemas';
import type {
  BibleBookCatalogEntry,
  BibleCatalogResponse,
  BibleChapterDeliveryResult,
  BibleDeliveryMode,
  BibleDeliveryService,
  BibleManifest,
  BibleManifestFile,
  BiblePreviewPointer,
  BookId,
  CanonMapping,
  ChapterDocumentDto,
  TranslationStatus,
} from '@pilgrim/types';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

const SAFE_SEGMENT_PATTERN = /^[a-zA-Z0-9._-]+$/;

export class BibleDeliveryError extends Error {
  readonly code: string;
  readonly status: ContentfulStatusCode;
  readonly retryable: boolean;

  constructor(
    code: string,
    status: ContentfulStatusCode,
    message: string,
    retryable = false,
  ) {
    super(message);
    this.name = 'BibleDeliveryError';
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

export interface LocalReviewBibleDeliveryServiceOptions {
  environment: string;
  dataDir?: string | undefined;
}

interface LoadedBibleBundle {
  statusDoc: TranslationStatus;
  preview: BiblePreviewPointer;
  canon: CanonMapping;
  manifest: BibleManifest;
  manifestDir: string;
  fileMap: Map<string, BibleManifestFile>;
  books: BibleBookCatalogEntry[];
  totalBooks: number;
  totalChapters: number;
  effectivePublishAllowed: boolean;
  deliveryMode: BibleDeliveryMode;
}

function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function resolveSafeChild(baseDir: string, entryPath: string): string {
  const fullPath = resolve(baseDir, entryPath);
  const rel = relative(baseDir, fullPath);
  if (rel.startsWith('..') || rel.includes(':')) {
    throw new BibleDeliveryError(
      'ARTIFACT_INTEGRITY_ERROR',
      500,
      '허용되지 않은 본문 파일 경로가 감지되었습니다.',
    );
  }
  return fullPath;
}

function isEnoentError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'ENOENT'
  );
}

export function resolveDefaultDataDir(explicitDataDir?: string): string {
  if (explicitDataDir) {
    return resolve(explicitDataDir);
  }
  const envDataDir = process.env['PILGRIM_DATA_DIR'];
  if (envDataDir) {
    return resolve(envDataDir);
  }

  const candidates = [
    resolve(process.cwd(), 'data'),
    resolve(process.cwd(), '..', '..', 'data'),
    resolve(import.meta.dirname, '..', '..', '..', 'data'),
    resolve(import.meta.dirname, '..', '..', '..', '..', 'data'),
  ];

  for (const candidate of candidates) {
    if (existsSync(resolve(candidate, 'translations', 'KRV1961.preview.json'))) {
      return candidate;
    }
  }

  return candidates[0] ?? resolve(process.cwd(), 'data');
}

function parseManifestIndex(manifest: BibleManifest): {
  fileMap: Map<string, BibleManifestFile>;
  books: BibleBookCatalogEntry[];
  totalBooks: number;
  totalChapters: number;
} {
  const fileMap = new Map<string, BibleManifestFile>();
  const chapterCountByBook = new Map<BookId, number>();

  for (const file of manifest.files) {
    const normalized = file.path.replaceAll('\\', '/');
    const parts = normalized.split('/');
    if (parts.length !== 2 || !parts[1]?.endsWith('.json')) {
      throw new BibleDeliveryError(
        'ARTIFACT_INTEGRITY_ERROR',
        500,
        `올바르지 않은 manifest 장 경로입니다: ${file.path}`,
      );
    }
    const bookParsed = bookIdSchema.safeParse(parts[0]);
    const chapterNum = Number(parts[1].slice(0, -'.json'.length));
    if (!bookParsed.success || !Number.isInteger(chapterNum) || chapterNum <= 0) {
      throw new BibleDeliveryError(
        'ARTIFACT_INTEGRITY_ERROR',
        500,
        `올바르지 않은 manifest 책/장 식별자입니다: ${file.path}`,
      );
    }

    const key = `${bookParsed.data}/${chapterNum}`;
    fileMap.set(key, file);
    chapterCountByBook.set(bookParsed.data, (chapterCountByBook.get(bookParsed.data) ?? 0) + 1);
  }

  const books: BibleBookCatalogEntry[] = [];
  for (const meta of PROTESTANT_66_BOOKS) {
    const chapterCount = chapterCountByBook.get(meta.bookId) ?? 0;
    if (chapterCount > 0) {
      books.push({
        order: meta.order,
        bookId: meta.bookId,
        shortKo: meta.shortKo,
        nameKo: meta.nameKo,
        testament: meta.testament,
        chapterCount,
      });
    }
  }

  const totalChapters = books.reduce((sum, book) => sum + book.chapterCount, 0);
  return {
    fileMap,
    books,
    totalBooks: books.length,
    totalChapters,
  };
}

function buildCatalogResponsePayload(input: {
  canonId: string;
  canonVersion: string;
  deliveryMode: BibleDeliveryMode;
  manifest: BibleManifest;
  publishAllowed: boolean;
  goldenVerified: boolean;
  books: BibleBookCatalogEntry[];
  totalBooks: number;
  totalChapters: number;
}): BibleCatalogResponse {
  return bibleCatalogResponseSchema.parse({
    schemaVersion: 1,
    canonId: input.canonId,
    canonVersion: input.canonVersion,
    deliveryMode: input.deliveryMode,
    translation: {
      translationId: input.manifest.translationId,
      contentVersion: input.manifest.contentVersion,
      versificationId: input.manifest.versificationId,
      approvalStatus: input.manifest.approvalStatus,
      publishAllowed: input.publishAllowed,
      goldenVerified: input.goldenVerified,
      provider: KRV1961_RIGHTS_MATRIX.provider,
      attributionText: KRV1961_RIGHTS_MATRIX.attributionText,
      licenseEvidenceId: KRV1961_RIGHTS_MATRIX.licenseEvidenceId,
      rights: {
        readerAllowed: KRV1961_RIGHTS_MATRIX.readerAllowed,
        offlineAllowed: KRV1961_RIGHTS_MATRIX.offlineAllowed,
        searchAllowed: KRV1961_RIGHTS_MATRIX.searchAllowed,
        highlightAllowed: KRV1961_RIGHTS_MATRIX.highlightAllowed,
        quoteShareAllowed: KRV1961_RIGHTS_MATRIX.quoteShareAllowed,
        audioAllowed: KRV1961_RIGHTS_MATRIX.audioAllowed,
      },
    },
    totalBooks: input.totalBooks,
    totalChapters: input.totalChapters,
    books: input.books,
  });
}

function verifyAndBuildChapterResult(input: {
  bytes: Buffer;
  entry: BibleManifestFile;
  translationId: string;
  contentVersion: string;
  bookId: BookId;
  chapter: number;
  deliveryMode: BibleDeliveryMode;
  publishAllowed: boolean;
}): BibleChapterDeliveryResult {
  const actualSha = sha256Hex(input.bytes);
  if (input.bytes.length !== input.entry.byteLength || actualSha !== input.entry.sha256) {
    throw new BibleDeliveryError(
      'ARTIFACT_INTEGRITY_ERROR',
      500,
      '성경 장 파일의 크기 또는 SHA-256 무결성 검증에 실패했습니다.',
    );
  }

  let rawJson: unknown;
  try {
    rawJson = JSON.parse(input.bytes.toString('utf8')) as unknown;
  } catch {
    throw new BibleDeliveryError(
      'ARTIFACT_INTEGRITY_ERROR',
      500,
      '성경 장 JSON 구문 분석에 실패했습니다.',
    );
  }

  const parsedDoc = chapterDocumentSchema.safeParse(rawJson);
  if (
    !parsedDoc.success ||
    parsedDoc.data.translationId !== input.translationId ||
    parsedDoc.data.contentVersion !== input.contentVersion ||
    parsedDoc.data.bookId !== input.bookId ||
    parsedDoc.data.chapter !== input.chapter
  ) {
    throw new BibleDeliveryError(
      'ARTIFACT_INTEGRITY_ERROR',
      500,
      '성경 장 문서 메타데이터가 요청 좌표와 일치하지 않습니다.',
    );
  }

  return {
    document: parsedDoc.data,
    etag: `"sha256-${input.entry.sha256}"`,
    sha256: input.entry.sha256,
    deliveryMode: input.deliveryMode,
    publishAllowed: input.publishAllowed,
  };
}

function validateTranslationAndBookInput(input: {
  translationId: string;
  contentVersion?: string | undefined;
  bookId?: BookId | undefined;
  chapter?: number | undefined;
}): BookId | null {
  if (
    !SAFE_SEGMENT_PATTERN.test(input.translationId) ||
    (input.contentVersion !== undefined && !SAFE_SEGMENT_PATTERN.test(input.contentVersion))
  ) {
    throw new BibleDeliveryError(
      'INVALID_BIBLE_PARAMETER',
      400,
      '유효하지 않은 성경 경로 파라미터입니다.',
    );
  }

  let validatedBook: BookId | null = null;
  if (input.bookId !== undefined || input.chapter !== undefined) {
    const bookParsed = bookIdSchema.safeParse(input.bookId);
    if (
      !bookParsed.success ||
      input.chapter === undefined ||
      !Number.isInteger(input.chapter) ||
      input.chapter <= 0
    ) {
      throw new BibleDeliveryError(
        'INVALID_BIBLE_PARAMETER',
        400,
        '유효하지 않은 책 ID 또는 장 번호입니다.',
      );
    }
    validatedBook = bookParsed.data;
  }

  if (input.translationId !== 'KRV1961') {
    throw new BibleDeliveryError(
      'TRANSLATION_NOT_FOUND',
      404,
      '요청한 번역본을 찾을 수 없습니다.',
    );
  }

  return validatedBook;
}

export class LocalReviewBibleDeliveryService implements BibleDeliveryService {
  private readonly environment: string;
  private readonly dataDir: string;
  private cachedBundle: LoadedBibleBundle | null = null;
  private loadingPromise: Promise<LoadedBibleBundle> | null = null;

  constructor(options: LocalReviewBibleDeliveryServiceOptions) {
    this.environment = options.environment;
    this.dataDir = resolveDefaultDataDir(options.dataDir);
  }

  private async readJsonOrUnavailable(filePath: string): Promise<unknown> {
    try {
      const content = await readFile(filePath, 'utf8');
      return JSON.parse(content) as unknown;
    } catch (error) {
      if (isEnoentError(error)) {
        throw new BibleDeliveryError(
          'BIBLE_DATA_UNAVAILABLE',
          503,
          '로컬 성경 검수 데이터를 찾을 수 없습니다.',
          true,
        );
      }
      throw error;
    }
  }

  private async readBytesOrUnavailable(filePath: string): Promise<Buffer> {
    try {
      return await readFile(filePath);
    } catch (error) {
      if (isEnoentError(error)) {
        throw new BibleDeliveryError(
          'BIBLE_DATA_UNAVAILABLE',
          503,
          '로컬 성경 검수 데이터를 찾을 수 없습니다.',
          true,
        );
      }
      throw error;
    }
  }

  private async loadBundle(): Promise<LoadedBibleBundle> {
    if (this.cachedBundle) {
      return this.cachedBundle;
    }
    if (this.loadingPromise) {
      return this.loadingPromise;
    }

    const promise = this.loadBundleUncached()
      .then((bundle) => {
        this.cachedBundle = bundle;
        return bundle;
      })
      .finally(() => {
        this.loadingPromise = null;
      });

    this.loadingPromise = promise;
    return promise;
  }

  private async loadBundleUncached(): Promise<LoadedBibleBundle> {
    const statusRaw = await this.readJsonOrUnavailable(
      resolve(this.dataDir, 'translations', 'KRV1961.status.json'),
    );
    const previewRaw = await this.readJsonOrUnavailable(
      resolve(this.dataDir, 'translations', 'KRV1961.preview.json'),
    );
    const canonRaw = await this.readJsonOrUnavailable(
      resolve(this.dataDir, 'canons', 'PROTESTANT_66.mapping.json'),
    );

    const statusDoc = translationStatusSchema.parse(statusRaw);
    const preview = biblePreviewPointerSchema.parse(previewRaw);
    const canon = canonMappingSchema.parse(canonRaw);

    if (!SAFE_SEGMENT_PATTERN.test(preview.contentVersion)) {
      throw new BibleDeliveryError(
        'ARTIFACT_INTEGRITY_ERROR',
        500,
        '유효하지 않은 contentVersion 포인터입니다.',
      );
    }

    const manifestDir = resolve(this.dataDir, 'generated', 'KRV1961', preview.contentVersion);
    const manifestPath = resolve(manifestDir, 'manifest.json');
    const manifestBytes = await this.readBytesOrUnavailable(manifestPath);

    if (sha256Hex(manifestBytes) !== preview.manifestHash) {
      throw new BibleDeliveryError(
        'ARTIFACT_INTEGRITY_ERROR',
        500,
        '성경 manifest 해시가 preview 포인터와 일치하지 않습니다.',
      );
    }

    const manifest = bibleManifestSchema.parse(
      JSON.parse(manifestBytes.toString('utf8')) as unknown,
    );

    const { fileMap, books, totalBooks, totalChapters } = parseManifestIndex(manifest);
    const effectivePublishAllowed =
      statusDoc.publishAllowed &&
      preview.publishAllowed &&
      manifest.publishAllowed &&
      KRV1961_RIGHTS_MATRIX.publishAllowed;
    const deliveryMode: BibleDeliveryMode = effectivePublishAllowed ? 'PUBLIC' : 'LOCAL_REVIEW';

    return {
      statusDoc,
      preview,
      canon,
      manifest,
      manifestDir,
      fileMap,
      books,
      totalBooks,
      totalChapters,
      effectivePublishAllowed,
      deliveryMode,
    };
  }

  private assertEnvironmentAllowedBeforeDiskRead(): void {
    if (this.environment === 'production' && !KRV1961_RIGHTS_MATRIX.publishAllowed) {
      throw new BibleDeliveryError(
        'BIBLE_NOT_PUBLISHED',
        403,
        '발행 승인되지 않은 성경 본문은 운영 환경에서 제공할 수 없습니다.',
      );
    }
    if (!KRV1961_RIGHTS_MATRIX.readerAllowed) {
      throw new BibleDeliveryError(
        'BIBLE_READER_DISABLED',
        403,
        '현재 번역본은 읽기 권한이 비활성화되어 있습니다.',
      );
    }
  }

  private assertAccessAllowed(bundle: LoadedBibleBundle): void {
    if (this.environment === 'production' && !bundle.effectivePublishAllowed) {
      throw new BibleDeliveryError(
        'BIBLE_NOT_PUBLISHED',
        403,
        '발행 승인되지 않은 성경 본문은 운영 환경에서 제공할 수 없습니다.',
      );
    }
    this.assertEnvironmentAllowedBeforeDiskRead();
  }

  async getCatalog(input?: { translationId?: string | undefined }): Promise<BibleCatalogResponse> {
    if (input?.translationId !== undefined) {
      if (!SAFE_SEGMENT_PATTERN.test(input.translationId)) {
        throw new BibleDeliveryError(
          'INVALID_BIBLE_PARAMETER',
          400,
          '유효하지 않은 번역본 식별자 형식입니다.',
        );
      }
      if (input.translationId !== 'KRV1961') {
        throw new BibleDeliveryError(
          'TRANSLATION_NOT_FOUND',
          404,
          '요청한 번역본을 찾을 수 없습니다.',
        );
      }
    }

    this.assertEnvironmentAllowedBeforeDiskRead();
    const bundle = await this.loadBundle();
    this.assertAccessAllowed(bundle);

    return buildCatalogResponsePayload({
      canonId: bundle.canon.id,
      canonVersion: bundle.canon.version,
      deliveryMode: bundle.deliveryMode,
      manifest: bundle.manifest,
      publishAllowed: bundle.effectivePublishAllowed,
      goldenVerified: bundle.statusDoc.goldenVerified,
      books: bundle.books,
      totalBooks: bundle.totalBooks,
      totalChapters: bundle.totalChapters,
    });
  }

  async getChapterWithMeta(input: {
    translationId: string;
    contentVersion: string;
    bookId: BookId;
    chapter: number;
    requesterUserId?: string | undefined;
  }): Promise<BibleChapterDeliveryResult> {
    if (
      !SAFE_SEGMENT_PATTERN.test(input.translationId) ||
      !SAFE_SEGMENT_PATTERN.test(input.contentVersion)
    ) {
      throw new BibleDeliveryError(
        'INVALID_BIBLE_PARAMETER',
        400,
        '유효하지 않은 성경 경로 파라미터입니다.',
      );
    }

    const bookParsed = bookIdSchema.safeParse(input.bookId);
    if (!bookParsed.success || !Number.isInteger(input.chapter) || input.chapter <= 0) {
      throw new BibleDeliveryError(
        'INVALID_BIBLE_PARAMETER',
        400,
        '유효하지 않은 책 ID 또는 장 번호입니다.',
      );
    }

    if (input.translationId !== 'KRV1961') {
      throw new BibleDeliveryError(
        'TRANSLATION_NOT_FOUND',
        404,
        '요청한 번역본을 찾을 수 없습니다.',
      );
    }

    this.assertEnvironmentAllowedBeforeDiskRead();
    const bundle = await this.loadBundle();
    this.assertAccessAllowed(bundle);

    if (input.contentVersion !== bundle.manifest.contentVersion) {
      throw new BibleDeliveryError(
        'CONTENT_VERSION_NOT_FOUND',
        404,
        '요청한 본문 버전을 찾을 수 없습니다.',
      );
    }

    const entry = bundle.fileMap.get(`${bookParsed.data}/${input.chapter}`);
    if (!entry) {
      throw new BibleDeliveryError(
        'CHAPTER_NOT_FOUND',
        404,
        `요청한 성경 장을 찾을 수 없습니다 (${bookParsed.data} ${input.chapter}장).`,
      );
    }

    const fullPath = resolveSafeChild(bundle.manifestDir, entry.path);
    let bytes: Buffer;
    try {
      bytes = await readFile(fullPath);
    } catch (error) {
      if (isEnoentError(error)) {
        throw new BibleDeliveryError(
          'ARTIFACT_INTEGRITY_ERROR',
          500,
          'manifest에 등록된 성경 장 파일을 찾을 수 없습니다.',
        );
      }
      throw error;
    }

    return verifyAndBuildChapterResult({
      bytes,
      entry,
      translationId: input.translationId,
      contentVersion: input.contentVersion,
      bookId: bookParsed.data,
      chapter: input.chapter,
      deliveryMode: bundle.deliveryMode,
      publishAllowed: bundle.effectivePublishAllowed,
    });
  }

  async getChapter(input: {
    translationId: string;
    contentVersion: string;
    bookId: BookId;
    chapter: number;
    requesterUserId?: string | undefined;
  }): Promise<ChapterDocumentDto> {
    const result = await this.getChapterWithMeta(input);
    return result.document;
  }
}

export interface CdnBibleDeliveryServiceOptions {
  baseUrl: string;
  contentVersion?: string | undefined;
  publishAllowed?: boolean | undefined;
  manifestHash?: string | undefined;
  fetchImpl?: typeof fetch | undefined;
  getAuthHeaders?: (() => Promise<Record<string, string> | undefined>) | undefined;
}

function createGoogleCloudStorageAuthHeaderProvider(): () => Promise<Record<string, string> | undefined> {
  const credential = applicationDefault();
  let cachedToken: { headerValue: string; expiresAtMs: number } | null = null;
  let inFlightPromise: Promise<Record<string, string> | undefined> | null = null;

  return async () => {
    const nowMs = Date.now();
    if (cachedToken && nowMs < cachedToken.expiresAtMs - 60_000) {
      return { Authorization: cachedToken.headerValue };
    }
    if (inFlightPromise) {
      return inFlightPromise;
    }

    inFlightPromise = credential
      .getAccessToken()
      .then((tokenResult) => {
        if (!tokenResult.access_token) {
          return undefined;
        }
        const expiresInMs = Math.max(60, tokenResult.expires_in ?? 300) * 1000;
        const headerValue = `Bearer ${tokenResult.access_token}`;
        cachedToken = {
          headerValue,
          expiresAtMs: Date.now() + expiresInMs,
        };
        return { Authorization: headerValue };
      })
      .finally(() => {
        inFlightPromise = null;
      });

    return inFlightPromise;
  };
}

interface LoadedCdnBundle {
  manifest: BibleManifest;
  fileMap: Map<string, BibleManifestFile>;
  books: BibleBookCatalogEntry[];
  totalBooks: number;
  totalChapters: number;
  goldenVerified: boolean;
}

function normalizeCdnBaseUrl(rawBaseUrl: string): string {
  const trimmed = rawBaseUrl.trim().replace(/\/+$/, '');
  const parsed = new URL(trimmed);
  const isLoopback = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
    throw new BibleDeliveryError(
      'BIBLE_DATA_UNAVAILABLE',
      503,
      '안전한 HTTPS 성경 CDN URL이 설정되지 않았습니다.',
      true,
    );
  }
  return trimmed;
}

/**
 * 운영 Immutable CDN 배포용 BibleDeliveryService.
 * - publishAllowed === false 이거나 승인되지 않은 manifest는 네트워크 호출 없이 403으로 차단한다.
 * - 모든 장 문서는 manifest SHA-256 및 byteLength 검증을 통과해야 반환한다.
 */
export class CdnBibleDeliveryService implements BibleDeliveryService {
  private readonly baseUrl: string;
  private readonly pinnedContentVersion: string | undefined;
  private readonly publishAllowed: boolean;
  private readonly expectedManifestHash: string | undefined;
  private readonly fetchImpl: typeof fetch;
  private readonly getAuthHeaders: (() => Promise<Record<string, string> | undefined>) | undefined;
  private cachedBundle: LoadedCdnBundle | null = null;
  private loadingPromise: Promise<LoadedCdnBundle> | null = null;
  private readonly chapterCache = new Map<string, BibleChapterDeliveryResult>();

  constructor(options: CdnBibleDeliveryServiceOptions) {
    this.baseUrl = normalizeCdnBaseUrl(options.baseUrl);
    this.pinnedContentVersion = options.contentVersion?.trim() || undefined;
    this.publishAllowed = options.publishAllowed ?? KRV1961_RIGHTS_MATRIX.publishAllowed;
    this.expectedManifestHash = options.manifestHash?.trim() || undefined;
    this.fetchImpl = options.fetchImpl ?? fetch;
    const parsedHost = new URL(this.baseUrl).hostname;
    this.getAuthHeaders =
      options.getAuthHeaders ??
      (!options.fetchImpl && parsedHost === 'storage.googleapis.com'
        ? createGoogleCloudStorageAuthHeaderProvider()
        : undefined);
  }

  private assertPublishAllowed(): void {
    if (!this.publishAllowed) {
      throw new BibleDeliveryError(
        'BIBLE_NOT_PUBLISHED',
        403,
        '발행 승인(D-05) 전까지는 성경 CDN 배포가 비활성화됩니다.',
      );
    }
    if (!KRV1961_RIGHTS_MATRIX.readerAllowed) {
      throw new BibleDeliveryError(
        'BIBLE_READER_DISABLED',
        403,
        '현재 번역본은 읽기 권한이 비활성화되어 있습니다.',
      );
    }
  }

  private async fetchBytes(url: string, notFoundCode: string, retryable = true): Promise<Buffer> {
    let response: Response;
    try {
      const authHeaders = this.getAuthHeaders ? await this.getAuthHeaders() : undefined;
      response = await this.fetchImpl(url, {
        headers: {
          Accept: 'application/json',
          ...(authHeaders ?? {}),
        },
      });
    } catch {
      throw new BibleDeliveryError(
        'BIBLE_DATA_UNAVAILABLE',
        503,
        '성경 CDN에 연결할 수 없습니다.',
        true,
      );
    }

    if (response.status === 404) {
      throw new BibleDeliveryError(notFoundCode, 404, 'CDN에서 요청한 성경 리소스를 찾을 수 없습니다.');
    }
    if (!response.ok) {
      throw new BibleDeliveryError(
        'BIBLE_DATA_UNAVAILABLE',
        503,
        `성경 CDN 응답 오류 (HTTP ${response.status})`,
        retryable,
      );
    }

    const arrayBuffer = await response.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  private async loadBundle(): Promise<LoadedCdnBundle> {
    this.assertPublishAllowed();
    if (this.cachedBundle) {
      return this.cachedBundle;
    }
    if (this.loadingPromise) {
      return this.loadingPromise;
    }

    const promise = this.loadBundleUncached()
      .then((bundle) => {
        this.cachedBundle = bundle;
        return bundle;
      })
      .finally(() => {
        this.loadingPromise = null;
      });

    this.loadingPromise = promise;
    return promise;
  }

  private async loadBundleUncached(): Promise<LoadedCdnBundle> {
    let targetVersion = this.pinnedContentVersion;
    let expectedHash = this.expectedManifestHash;

    if (!targetVersion) {
      const previewBytes = await this.fetchBytes(
        `${this.baseUrl}/translations/KRV1961.preview.json`,
        'TRANSLATION_NOT_FOUND',
      );
      const preview = biblePreviewPointerSchema.parse(
        JSON.parse(previewBytes.toString('utf8')) as unknown,
      );
      if (!preview.publishAllowed) {
        throw new BibleDeliveryError(
          'BIBLE_NOT_PUBLISHED',
          403,
          'CDN preview 포인터가 아직 발행 승인되지 않았습니다.',
        );
      }
      targetVersion = preview.contentVersion;
      expectedHash = expectedHash ?? preview.manifestHash;
    }

    if (!SAFE_SEGMENT_PATTERN.test(targetVersion)) {
      throw new BibleDeliveryError(
        'ARTIFACT_INTEGRITY_ERROR',
        500,
        '유효하지 않은 CDN contentVersion입니다.',
      );
    }

    const manifestBytes = await this.fetchBytes(
      `${this.baseUrl}/KRV1961/${targetVersion}/manifest.json`,
      'CONTENT_VERSION_NOT_FOUND',
    );
    if (expectedHash && sha256Hex(manifestBytes) !== expectedHash) {
      throw new BibleDeliveryError(
        'ARTIFACT_INTEGRITY_ERROR',
        500,
        'CDN manifest SHA-256 해시가 일치하지 않습니다.',
      );
    }

    const manifest = bibleManifestSchema.parse(
      JSON.parse(manifestBytes.toString('utf8')) as unknown,
    );
    if (!manifest.publishAllowed || manifest.approvalStatus !== 'APPROVED') {
      throw new BibleDeliveryError(
        'BIBLE_NOT_PUBLISHED',
        403,
        '발행 승인되지 않은 CDN manifest는 제공할 수 없습니다.',
      );
    }

    const { fileMap, books, totalBooks, totalChapters } = parseManifestIndex(manifest);
    return {
      manifest,
      fileMap,
      books,
      totalBooks,
      totalChapters,
      goldenVerified: true,
    };
  }

  async getCatalog(input?: { translationId?: string | undefined }): Promise<BibleCatalogResponse> {
    this.assertPublishAllowed();
    if (input?.translationId !== undefined) {
      validateTranslationAndBookInput({ translationId: input.translationId });
    }

    const bundle = await this.loadBundle();
    return buildCatalogResponsePayload({
      canonId: 'PROTESTANT_66',
      canonVersion: bundle.manifest.versificationId,
      deliveryMode: 'PUBLIC',
      manifest: bundle.manifest,
      publishAllowed: true,
      goldenVerified: bundle.goldenVerified,
      books: bundle.books,
      totalBooks: bundle.totalBooks,
      totalChapters: bundle.totalChapters,
    });
  }

  async getChapterWithMeta(input: {
    translationId: string;
    contentVersion: string;
    bookId: BookId;
    chapter: number;
    requesterUserId?: string | undefined;
  }): Promise<BibleChapterDeliveryResult> {
    this.assertPublishAllowed();
    const bookId = validateTranslationAndBookInput(input);
    if (!bookId) {
      throw new BibleDeliveryError(
        'INVALID_BIBLE_PARAMETER',
        400,
        '유효하지 않은 책 ID입니다.',
      );
    }

    const bundle = await this.loadBundle();
    if (input.contentVersion !== bundle.manifest.contentVersion) {
      throw new BibleDeliveryError(
        'CONTENT_VERSION_NOT_FOUND',
        404,
        '요청한 본문 버전을 찾을 수 없습니다.',
      );
    }

    const cacheKey = `${input.contentVersion}/${bookId}/${input.chapter}`;
    const cached = this.chapterCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const entry = bundle.fileMap.get(`${bookId}/${input.chapter}`);
    if (!entry) {
      throw new BibleDeliveryError(
        'CHAPTER_NOT_FOUND',
        404,
        `요청한 성경 장을 찾을 수 없습니다 (${bookId} ${input.chapter}장).`,
      );
    }

    const safeRel = entry.path.replaceAll('\\', '/');
    const bytes = await this.fetchBytes(
      `${this.baseUrl}/KRV1961/${bundle.manifest.contentVersion}/${safeRel}`,
      'CHAPTER_NOT_FOUND',
    );

    const verified = verifyAndBuildChapterResult({
      bytes,
      entry,
      translationId: input.translationId,
      contentVersion: input.contentVersion,
      bookId,
      chapter: input.chapter,
      deliveryMode: 'PUBLIC',
      publishAllowed: true,
    });

    this.chapterCache.set(cacheKey, verified);
    return verified;
  }

  async getChapter(input: {
    translationId: string;
    contentVersion: string;
    bookId: BookId;
    chapter: number;
    requesterUserId?: string | undefined;
  }): Promise<ChapterDocumentDto> {
    const result = await this.getChapterWithMeta(input);
    return result.document;
  }
}
