import type {
  ApiErrorResponse,
  BibleCatalogResponse,
  BookId,
  ChapterDocumentDto,
} from '@pilgrim/types';

function resolveApiBaseUrl(): string {
  const configured =
    typeof import.meta !== 'undefined' && typeof import.meta.env !== 'undefined'
      ? import.meta.env.VITE_API_BASE_URL
      : undefined;
  if (!configured) {
    return '';
  }
  return configured.replace(/\/+$/, '');
}

async function fetchJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const url = `${resolveApiBaseUrl()}${path}`;
  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
    ...(signal ? { signal } : {}),
  });

  if (!response.ok) {
    let errorMessage = `HTTP ${response.status}`;
    try {
      const errBody = (await response.json()) as Partial<ApiErrorResponse>;
      if (errBody.error?.message) {
        errorMessage = `${errBody.error.code}: ${errBody.error.message}`;
      }
    } catch {
      // keep HTTP status fallback
    }
    throw new Error(errorMessage);
  }

  return (await response.json()) as T;
}

export function fetchBibleCatalog(signal?: AbortSignal): Promise<BibleCatalogResponse> {
  return fetchJson<BibleCatalogResponse>('/v1/bible/catalog', signal);
}

export function fetchBibleChapter(
  params: {
    translationId: string;
    contentVersion: string;
    bookId: BookId;
    chapter: number;
  },
  signal?: AbortSignal,
): Promise<ChapterDocumentDto> {
  const path = `/v1/bible/${encodeURIComponent(params.translationId)}/${encodeURIComponent(
    params.contentVersion,
  )}/${encodeURIComponent(params.bookId)}/${params.chapter}`;
  return fetchJson<ChapterDocumentDto>(path, signal);
}
