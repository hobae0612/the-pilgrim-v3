import type {
  ApiErrorResponse,
  ApproveIdentityResponse,
  BookId,
  ChurchDto,
  ChurchMembershipDto,
  CompletionReceiptResponse,
  CompletionRequest,
  CompletionResultDto,
  CreateMeRequest,
  CreateReadingSessionRequest,
  DeletionRequestResponse,
  DeletionStatusResponse,
  HighlightDto,
  HighlightListResponse,
  InventoryItemDto,
  MeInventoryResponse,
  MeProgressResponse,
  MeResponseDto,
  OfflinePolicyDto,
  OnboardingPolicyDto,
  PilgrimageDto,
  PilgrimageListResponse,
  PublicRankingListResponse,
  ReadingPositionDto,
  ReadingSessionResponse,
  RecoveryCompleteRequest,
  RecoveryCompleteResponse,
  RecoveryRedeemRequest,
  RecoveryRedeemResponse,
  RotateRecoveryKeyResponse,
  UpdateMyChurchRequest,
  UpsertHighlightRequest,
  UpsertReadingPositionRequest,
  UserExportResponse,
} from '@pilgrim/types';

export interface PilgrimApiClientOptions {
  baseUrl?: string | undefined;
  fetchImpl?: typeof fetch | undefined;
  getIdToken?: (() => Promise<string | null>) | undefined;
  getAppCheckToken?: (() => Promise<string | null>) | undefined;
}

export class PilgrimApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryable: boolean;
  readonly requestId: string | undefined;

  constructor(
    status: number,
    code: string,
    message: string,
    retryable = false,
    requestId?: string,
  ) {
    super(message);
    this.name = 'PilgrimApiError';
    this.status = status;
    this.code = code;
    this.retryable = retryable;
    this.requestId = requestId;
  }
}

export interface MyChurchResponse {
  membership: ChurchMembershipDto | null;
  church: ChurchDto | null;
}

export interface ReleaseStatusResponse {
  schemaVersion: number;
  env: string;
  krv1961: {
    translationId: string;
    publishAllowed: boolean;
    readerAllowed: boolean;
    offlineAllowed: boolean;
  };
  decisions: {
    d01: string;
    d03: string;
    d04: string;
  };
}

export function resolveConfiguredApiBaseUrl(explicitBaseUrl?: string): string {
  if (explicitBaseUrl !== undefined) {
    return explicitBaseUrl.replace(/\/+$/, '');
  }
  const configured =
    typeof import.meta !== 'undefined' && typeof import.meta.env !== 'undefined'
      ? import.meta.env.VITE_API_BASE_URL
      : undefined;
  if (!configured) {
    return '';
  }
  return configured.replace(/\/+$/, '');
}

export function createPilgrimApiClient(options: PilgrimApiClientOptions = {}) {
  const baseUrl = resolveConfiguredApiBaseUrl(options.baseUrl);
  const fetchFn = options.fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args));

  async function requestJson<T>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    config: {
      body?: unknown;
      auth?: boolean | undefined;
      appCheck?: boolean | undefined;
      extraHeaders?: Record<string, string> | undefined;
      signal?: AbortSignal | undefined;
    } = {},
  ): Promise<T> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(config.extraHeaders ?? {}),
    };

    if (config.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    if (config.auth) {
      const token = options.getIdToken ? await options.getIdToken() : null;
      if (!token) {
        throw new PilgrimApiError(401, 'AUTH_REQUIRED', '인증 토큰이 필요합니다.');
      }
      headers['Authorization'] = `Bearer ${token}`;
    }

    if (config.appCheck && options.getAppCheckToken) {
      const appCheckToken = await options.getAppCheckToken();
      if (appCheckToken) {
        headers['X-Firebase-AppCheck'] = appCheckToken;
      }
    }

    const response = await fetchFn(`${baseUrl}${path}`, {
      method,
      headers,
      ...(config.body !== undefined ? { body: JSON.stringify(config.body) } : {}),
      ...(config.signal ? { signal: config.signal } : {}),
    });

    if (!response.ok) {
      let code = `HTTP_${response.status}`;
      let message = `요청에 실패했습니다 (HTTP ${response.status}).`;
      let retryable = response.status >= 500 || response.status === 429;
      let requestId: string | undefined;
      try {
        const parsed = (await response.json()) as Partial<ApiErrorResponse>;
        if (parsed.error) {
          code = parsed.error.code || code;
          message = parsed.error.message || message;
          retryable = Boolean(parsed.error.retryable);
          requestId = parsed.error.requestId;
        }
      } catch {
        // Keep HTTP fallback details when server body is empty or non-JSON.
      }
      throw new PilgrimApiError(response.status, code, message, retryable, requestId);
    }

    return (await response.json()) as T;
  }

  return {
    getReleaseStatus(signal?: AbortSignal): Promise<ReleaseStatusResponse> {
      return requestJson('GET', '/v1/release-status', { signal });
    },

    getOnboardingPolicy(signal?: AbortSignal): Promise<OnboardingPolicyDto> {
      return requestJson('GET', '/v1/onboarding-policy', { signal });
    },

    getOfflinePolicy(signal?: AbortSignal): Promise<OfflinePolicyDto> {
      return requestJson('GET', '/v1/offline-policy', { signal });
    },

    createOrGetMe(payload: CreateMeRequest): Promise<MeResponseDto> {
      return requestJson('POST', '/v1/me', { auth: true, appCheck: true, body: payload });
    },

    getMe(signal?: AbortSignal): Promise<MeResponseDto> {
      return requestJson('GET', '/v1/me', { auth: true, signal });
    },

    approveGoogleIdentity(googleIdToken: string): Promise<ApproveIdentityResponse> {
      return requestJson('POST', '/v1/me/identity/approve', {
        auth: true,
        appCheck: true,
        body: { googleIdToken },
      });
    },

    rotateRecoveryKey(): Promise<RotateRecoveryKeyResponse> {
      return requestJson('POST', '/v1/me/recovery-key/rotate', {
        auth: true,
        appCheck: true,
      });
    },

    redeemRecoveryKey(payload: RecoveryRedeemRequest): Promise<RecoveryRedeemResponse> {
      return requestJson('POST', '/v1/recovery/redeem', {
        appCheck: true,
        body: payload,
      });
    },

    completeRecoveryD3(payload: RecoveryCompleteRequest): Promise<RecoveryCompleteResponse> {
      return requestJson('POST', '/v1/recovery/complete', {
        auth: true,
        appCheck: true,
        body: payload,
      });
    },

    exportMyData(): Promise<UserExportResponse> {
      return requestJson('GET', '/v1/me/export', { auth: true });
    },

    requestDeletion(): Promise<DeletionRequestResponse> {
      return requestJson('POST', '/v1/me/deletion-requests', {
        auth: true,
        appCheck: true,
      });
    },

    getDeletionStatus(statusReceiptToken: string): Promise<DeletionStatusResponse> {
      return requestJson('GET', '/v1/deletion-status', {
        extraHeaders: {
          'X-Deletion-Status-Token': statusReceiptToken,
        },
      });
    },

    createReadingSession(payload: CreateReadingSessionRequest): Promise<ReadingSessionResponse> {
      return requestJson('POST', '/v1/reading-sessions', {
        auth: true,
        body: payload,
      });
    },

    submitChapterCompletion(payload: CompletionRequest): Promise<CompletionResultDto> {
      return requestJson('POST', '/v1/chapter-completions', {
        auth: true,
        appCheck: true,
        body: payload,
      });
    },

    getCompletionReceipt(eventId: string): Promise<CompletionReceiptResponse> {
      return requestJson(
        'GET',
        `/v1/me/chapter-completions/${encodeURIComponent(eventId)}/receipt`,
        { auth: true },
      );
    },

    getMyProgress(pilgrimageId?: string): Promise<MeProgressResponse> {
      const query = pilgrimageId
        ? `?pilgrimageId=${encodeURIComponent(pilgrimageId)}`
        : '';
      return requestJson('GET', `/v1/me/progress${query}`, { auth: true });
    },

    getMyInventory(): Promise<MeInventoryResponse> {
      return requestJson('GET', '/v1/me/inventory', { auth: true });
    },

    equipInventoryItem(
      itemId: string,
      equipped: boolean,
    ): Promise<{ item: InventoryItemDto }> {
      return requestJson(
        'PATCH',
        `/v1/me/inventory/${encodeURIComponent(itemId)}/equip`,
        { auth: true, body: { equipped } },
      );
    },

    getReadingPosition(): Promise<{ position: ReadingPositionDto | null }> {
      return requestJson('GET', '/v1/me/reading-position', { auth: true });
    },

    upsertReadingPosition(
      payload: UpsertReadingPositionRequest,
    ): Promise<{ position: ReadingPositionDto }> {
      return requestJson('PUT', '/v1/me/reading-position', {
        auth: true,
        body: payload,
      });
    },

    listPilgrimages(): Promise<PilgrimageListResponse> {
      return requestJson('GET', '/v1/me/pilgrimages', { auth: true });
    },

    startNextPilgrimage(): Promise<{ pilgrimage: PilgrimageDto }> {
      return requestJson('POST', '/v1/me/pilgrimages/start-next', { auth: true });
    },

    listHighlights(filters?: {
      sort?: 'RECENT' | 'CANONICAL';
      bookId?: BookId;
      color?: HighlightDto['color'];
      translationId?: string;
      sourcePilgrimageId?: string;
      limit?: number;
      cursor?: string;
    }): Promise<HighlightListResponse> {
      const params = new URLSearchParams();
      if (filters?.sort) params.set('sort', filters.sort);
      if (filters?.bookId) params.set('bookId', filters.bookId);
      if (filters?.color) params.set('color', filters.color);
      if (filters?.translationId) params.set('translationId', filters.translationId);
      if (filters?.sourcePilgrimageId) {
        params.set('sourcePilgrimageId', filters.sourcePilgrimageId);
      }
      if (filters?.limit !== undefined) params.set('limit', String(filters.limit));
      if (filters?.cursor) params.set('cursor', filters.cursor);
      const qs = params.toString();
      return requestJson('GET', `/v1/me/highlights${qs ? `?${qs}` : ''}`, { auth: true });
    },

    upsertHighlight(
      highlightId: string,
      payload: UpsertHighlightRequest,
    ): Promise<{ item: HighlightDto }> {
      return requestJson(
        'PUT',
        `/v1/me/highlights/${encodeURIComponent(highlightId)}`,
        { auth: true, body: payload },
      );
    },

    deleteHighlight(
      highlightId: string,
      expectedRevision: number,
    ): Promise<{ status: 'DELETED'; revision: number }> {
      return requestJson(
        'DELETE',
        `/v1/me/highlights/${encodeURIComponent(highlightId)}`,
        { auth: true, body: { expectedRevision } },
      );
    },

    searchChurches(params?: {
      query?: string;
      regionCode?: string;
      limit?: number;
    }): Promise<{ items: ChurchDto[] }> {
      const qs = new URLSearchParams();
      if (params?.query) qs.set('q', params.query);
      if (params?.regionCode) qs.set('regionCode', params.regionCode);
      if (params?.limit !== undefined) qs.set('limit', String(params.limit));
      const str = qs.toString();
      return requestJson('GET', `/v1/churches${str ? `?${str}` : ''}`);
    },

    getMyChurch(): Promise<MyChurchResponse> {
      return requestJson('GET', '/v1/me/church', { auth: true });
    },

    updateMyChurch(payload: UpdateMyChurchRequest): Promise<MyChurchResponse> {
      return requestJson('PATCH', '/v1/me/church', { auth: true, body: payload });
    },

    getPublicRankings(
      seasonId: string,
      optionsParam?: { limit?: number; cursor?: string },
    ): Promise<PublicRankingListResponse> {
      const qs = new URLSearchParams();
      if (optionsParam?.limit !== undefined) qs.set('limit', String(optionsParam.limit));
      if (optionsParam?.cursor) qs.set('cursor', optionsParam.cursor);
      const str = qs.toString();
      return requestJson(
        'GET',
        `/v1/rankings/${encodeURIComponent(seasonId)}${str ? `?${str}` : ''}`,
      );
    },
  };
}
