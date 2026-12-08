import type { OfflinePolicyDto } from '@pilgrim/types';
import { PilgrimOfflineStore } from './idb-store.ts';
import type {
  AccountSwitchWarning,
  EnqueueOutboxInput,
  OutboxAccountSummary,
  OutboxActionRequiredReason,
  OutboxDrainResult,
  OutboxRecord,
  OutboxSessionContext,
} from './types.ts';

const DRAIN_LOCK_NAME = 'pilgrim-outbox-drain';
const DEFAULT_LEASE_TTL_MS = 15_000;

export interface WebLocksLike {
  request<T>(
    name: string,
    options: { ifAvailable?: boolean },
    callback: (lock: unknown) => Promise<T> | T,
  ): Promise<T>;
}

export interface PilgrimOutboxEngineOptions {
  store: PilgrimOfflineStore;
  getSession: () => OutboxSessionContext | null;
  apiBaseUrl?: string | undefined;
  fetchImpl?: typeof fetch | undefined;
  locks?: WebLocksLike | null | undefined;
  now?: (() => number) | undefined;
  random?: (() => number) | undefined;
  tabId?: string | undefined;
  leaseTtlMs?: number | undefined;
  onBeforeHttpSend?: ((record: OutboxRecord) => Promise<void> | void) | undefined;
}

export function computeRetryDelayMs(
  attempts: number,
  retryAfterHeader?: string | null,
  randomFactor = 0.5,
): number {
  if (retryAfterHeader !== undefined && retryAfterHeader !== null && retryAfterHeader.trim() !== '') {
    const numericSeconds = Number(retryAfterHeader.trim());
    if (Number.isFinite(numericSeconds) && numericSeconds >= 0) {
      return Math.min(300_000, Math.max(1_000, Math.round(numericSeconds * 1_000)));
    }
    const parsedDateMs = Date.parse(retryAfterHeader);
    if (Number.isFinite(parsedDateMs)) {
      const deltaMs = parsedDateMs - Date.now();
      return Math.min(300_000, Math.max(1_000, deltaMs));
    }
  }

  const clampedAttempts = Math.max(1, attempts);
  const baseMs = Math.min(60_000, 1_000 * 2 ** (clampedAttempts - 1));
  const boundedRandom = Math.min(1, Math.max(0, randomFactor));
  const jitter = 0.8 + boundedRandom * 0.4;
  return Math.round(baseMs * jitter);
}

function createUuid(): string {
  if (typeof globalThis !== 'undefined' && typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `outbox-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

function emptyDrainResult(status: OutboxDrainResult['status']): OutboxDrainResult {
  return {
    status,
    processed: 0,
    acknowledged: 0,
    retried: 0,
    actionRequired: 0,
    abortedDueToAccountSwitch: 0,
    recoveredSending: 0,
  };
}

function lastSyncedMetaKey(accountId: string, firebaseUid: string): string {
  return `lastSyncedAt:${accountId}:${firebaseUid}`;
}

function isValidOfflinePolicy(value: unknown): value is OfflinePolicyDto {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate['policyVersion'] === 'number' &&
    typeof candidate['contentVersion'] === 'string' &&
    candidate['contentVersion'].length > 0 &&
    typeof candidate['contentCacheAllowed'] === 'boolean' &&
    typeof candidate['offlineCompletionAllowed'] === 'boolean'
  );
}

function isSameSession(
  session: OutboxSessionContext | null,
  accountId: string,
  firebaseUid: string,
): session is OutboxSessionContext {
  return (
    session !== null &&
    session.accountId === accountId &&
    session.firebaseUid === firebaseUid
  );
}

export class PilgrimOutboxEngine {
  private readonly store: PilgrimOfflineStore;
  private readonly getSession: () => OutboxSessionContext | null;
  private readonly apiBaseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly locks: WebLocksLike | null;
  private readonly now: () => number;
  private readonly random: () => number;
  private readonly tabId: string;
  private readonly leaseTtlMs: number;
  private readonly onBeforeHttpSend: ((record: OutboxRecord) => Promise<void> | void) | undefined;

  constructor(options: PilgrimOutboxEngineOptions) {
    this.store = options.store;
    this.getSession = options.getSession;
    this.apiBaseUrl = (options.apiBaseUrl ?? '').replace(/\/+$/, '');
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    if (options.locks !== undefined) {
      this.locks = options.locks;
    } else if (
      typeof navigator !== 'undefined' &&
      'locks' in navigator &&
      navigator.locks &&
      typeof navigator.locks.request === 'function'
    ) {
      this.locks = navigator.locks as unknown as WebLocksLike;
    } else {
      this.locks = null;
    }
    this.now = options.now ?? (() => Date.now());
    this.random = options.random ?? (() => Math.random());
    this.tabId = options.tabId ?? `tab-${createUuid()}`;
    this.leaseTtlMs = options.leaseTtlMs ?? DEFAULT_LEASE_TTL_MS;
    this.onBeforeHttpSend = options.onBeforeHttpSend;
  }

  async enqueue(input: EnqueueOutboxInput): Promise<OutboxRecord> {
    const session = input.session ?? this.getSession();
    if (!session) {
      throw new Error('활성 계정 세션이 없어 outbox 항목을 생성할 수 없습니다.');
    }

    const nowMs = this.now();
    const nowIso = new Date(nowMs).toISOString();

    let record: OutboxRecord;
    switch (input.kind) {
      case 'CHAPTER_COMPLETION': {
        record = {
          id: input.id ?? input.payload.eventId,
          kind: 'CHAPTER_COMPLETION',
          accountId: session.accountId,
          firebaseUid: session.firebaseUid,
          status: 'PENDING',
          originatedOffline: input.originatedOffline,
          policyVersion: input.policy.policyVersion,
          contentVersion: input.policy.contentVersion,
          payload: input.payload,
          attempts: 0,
          createdAt: nowIso,
          updatedAt: nowIso,
          nextRetryAtMs: nowMs,
        };
        break;
      }
      case 'READING_POSITION': {
        record = {
          id: input.id ?? createUuid(),
          kind: 'READING_POSITION',
          accountId: session.accountId,
          firebaseUid: session.firebaseUid,
          status: 'PENDING',
          originatedOffline: input.originatedOffline,
          policyVersion: input.policy.policyVersion,
          contentVersion: input.policy.contentVersion,
          payload: input.payload,
          attempts: 0,
          createdAt: nowIso,
          updatedAt: nowIso,
          nextRetryAtMs: nowMs,
        };
        break;
      }
      case 'HIGHLIGHT_UPSERT': {
        record = {
          id: input.id ?? createUuid(),
          kind: 'HIGHLIGHT_UPSERT',
          accountId: session.accountId,
          firebaseUid: session.firebaseUid,
          status: 'PENDING',
          originatedOffline: input.originatedOffline,
          policyVersion: input.policy.policyVersion,
          contentVersion: input.policy.contentVersion,
          targetResourceId: input.targetResourceId,
          payload: input.payload,
          attempts: 0,
          createdAt: nowIso,
          updatedAt: nowIso,
          nextRetryAtMs: nowMs,
        };
        break;
      }
      case 'HIGHLIGHT_DELETE': {
        record = {
          id: input.id ?? createUuid(),
          kind: 'HIGHLIGHT_DELETE',
          accountId: session.accountId,
          firebaseUid: session.firebaseUid,
          status: 'PENDING',
          originatedOffline: input.originatedOffline,
          policyVersion: input.policy.policyVersion,
          contentVersion: input.policy.contentVersion,
          targetResourceId: input.targetResourceId,
          payload: input.payload,
          attempts: 0,
          createdAt: nowIso,
          updatedAt: nowIso,
          nextRetryAtMs: nowMs,
        };
        break;
      }
    }

    await this.store.putRecord(record);
    return record;
  }

  async getAccountSummary(accountId: string, firebaseUid: string): Promise<OutboxAccountSummary> {
    const [records, lastSyncedAt] = await Promise.all([
      this.store.listByAccount(accountId, firebaseUid),
      this.store.getMeta<string>(lastSyncedMetaKey(accountId, firebaseUid)),
    ]);

    let pendingCount = 0;
    let sendingCount = 0;
    let retryCount = 0;
    let actionRequiredCount = 0;
    let acknowledgedCount = 0;

    for (const record of records) {
      switch (record.status) {
        case 'PENDING':
          pendingCount++;
          break;
        case 'SENDING':
          sendingCount++;
          break;
        case 'RETRY':
          retryCount++;
          break;
        case 'ACTION_REQUIRED':
          actionRequiredCount++;
          break;
        case 'ACKNOWLEDGED':
          acknowledgedCount++;
          break;
      }
    }

    const unsyncedCount = pendingCount + sendingCount + retryCount + actionRequiredCount;
    return {
      pendingCount,
      sendingCount,
      retryCount,
      actionRequiredCount,
      acknowledgedCount,
      unsyncedCount,
      lastSyncedAt,
    };
  }

  async checkAccountSwitchWarning(
    accountId: string,
    firebaseUid: string,
  ): Promise<AccountSwitchWarning> {
    const summary = await this.getAccountSummary(accountId, firebaseUid);
    if (summary.unsyncedCount === 0) {
      return {
        hasUnsynced: false,
        unsyncedCount: 0,
        message: null,
      };
    }
    return {
      hasUnsynced: true,
      unsyncedCount: summary.unsyncedCount,
      message: `현재 계정에 미동기화 기록 ${summary.unsyncedCount}건이 남아 있습니다. 지금 계정을 전환하거나 로그아웃하면 미전송 로컬 기록이 서버에 반영되지 않을 수 있습니다.`,
    };
  }

  async clearAccountLocalState(accountId: string, firebaseUid: string): Promise<void> {
    await this.store.deleteByAccount(accountId, firebaseUid);
    await this.store.deleteMeta(lastSyncedMetaKey(accountId, firebaseUid));
  }

  private buildEndpointUrl(path: string): string {
    if (!this.apiBaseUrl) {
      return path;
    }
    return `${this.apiBaseUrl}${path}`;
  }

  private async fetchLatestOfflinePolicy(): Promise<OfflinePolicyDto | null> {
    try {
      const response = await this.fetchImpl(this.buildEndpointUrl('/v1/offline-policy'), {
        method: 'GET',
      });
      if (!response.ok) {
        return null;
      }
      const json = (await response.json()) as unknown;
      if (!isValidOfflinePolicy(json)) {
        return null;
      }
      return json;
    } catch {
      return null;
    }
  }

  private async markAcknowledged(record: OutboxRecord, nowIso: string): Promise<void> {
    const updated: OutboxRecord = {
      ...record,
      status: 'ACKNOWLEDGED',
      updatedAt: nowIso,
      acknowledgedAt: nowIso,
    };
    await this.store.putRecord(updated);
    await this.store.setMeta(lastSyncedMetaKey(record.accountId, record.firebaseUid), nowIso);
  }

  private async markActionRequired(
    record: OutboxRecord,
    reason: OutboxActionRequiredReason,
    errorCode: string,
    errorMessage: string,
    nowIso: string,
  ): Promise<void> {
    const updated: OutboxRecord = {
      ...record,
      status: 'ACTION_REQUIRED',
      actionRequiredReason: reason,
      lastErrorCode: errorCode,
      lastErrorMessage: errorMessage,
      updatedAt: nowIso,
    };
    await this.store.putRecord(updated);
  }

  private async markRetry(
    record: OutboxRecord,
    retryAfterHeader: string | null,
    errorCode: string,
    errorMessage: string,
  ): Promise<void> {
    const nowMs = this.now();
    const nowIso = new Date(nowMs).toISOString();
    const nextAttempts = record.attempts + 1;
    const delayMs = computeRetryDelayMs(nextAttempts, retryAfterHeader, this.random());
    const updated: OutboxRecord = {
      ...record,
      status: 'RETRY',
      attempts: nextAttempts,
      nextRetryAtMs: nowMs + delayMs,
      lastErrorCode: errorCode,
      lastErrorMessage: errorMessage,
      updatedAt: nowIso,
    };
    await this.store.putRecord(updated);
  }

  private async revertSendingToPending(record: OutboxRecord): Promise<void> {
    const nowIso = new Date(this.now()).toISOString();
    const reverted: OutboxRecord = {
      ...record,
      status: 'PENDING',
      updatedAt: nowIso,
    };
    await this.store.putRecord(reverted);
  }

  private async recoverSendingRecords(
    session: OutboxSessionContext,
    result: OutboxDrainResult,
  ): Promise<boolean> {
    const records = await this.store.listByAccount(session.accountId, session.firebaseUid);
    const stuckSending = records.filter((r) => r.status === 'SENDING');

    for (const record of stuckSending) {
      const currentSession = this.getSession();
      if (!isSameSession(currentSession, record.accountId, record.firebaseUid)) {
        result.abortedDueToAccountSwitch++;
        return false;
      }

      if (record.kind !== 'CHAPTER_COMPLETION') {
        await this.revertSendingToPending(record);
        result.recoveredSending++;
        continue;
      }

      const idToken = await currentSession.getIdToken();
      if (!isSameSession(this.getSession(), record.accountId, record.firebaseUid)) {
        result.abortedDueToAccountSwitch++;
        return false;
      }
      if (!idToken) {
        await this.markActionRequired(
          record,
          'AUTH_EXPIRED',
          'AUTH_TOKEN_MISSING',
          '인증 토큰을 확인할 수 없어 다시 로그인해야 합니다.',
          new Date(this.now()).toISOString(),
        );
        result.actionRequired++;
        continue;
      }

      try {
        const receiptUrl = this.buildEndpointUrl(
          `/v1/me/chapter-completions/${encodeURIComponent(record.id)}/receipt`,
        );
        const receiptRes = await this.fetchImpl(receiptUrl, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${idToken}`,
          },
        });

        if (receiptRes.status === 200) {
          const receiptBody = (await receiptRes.json()) as { status?: string };
          if (receiptBody.status === 'ACKNOWLEDGED') {
            await this.markAcknowledged(record, new Date(this.now()).toISOString());
            result.recoveredSending++;
            result.acknowledged++;
          } else {
            await this.revertSendingToPending(record);
            result.recoveredSending++;
          }
          continue;
        }

        if (receiptRes.status === 401 || receiptRes.status === 403) {
          await this.markActionRequired(
            record,
            'AUTH_EXPIRED',
            `HTTP_${receiptRes.status}`,
            '세션 인증이 만료되어 다시 로그인 후 동기화해야 합니다.',
            new Date(this.now()).toISOString(),
          );
          result.actionRequired++;
          continue;
        }

        await this.markRetry(
          record,
          receiptRes.headers.get('Retry-After'),
          `HTTP_${receiptRes.status}`,
          '영수증 조회 중 일시적인 서버 오류가 발생했습니다.',
        );
        result.retried++;
      } catch {
        await this.markRetry(
          record,
          null,
          'NETWORK_ERROR',
          '네트워크 오류로 영수증 복구 조회에 실패했습니다.',
        );
        result.retried++;
      }
    }

    return true;
  }

  private buildMutationRequest(record: OutboxRecord): {
    path: string;
    method: 'POST' | 'PUT' | 'DELETE';
    body: string;
  } {
    switch (record.kind) {
      case 'CHAPTER_COMPLETION':
        return {
          path: '/v1/chapter-completions',
          method: 'POST',
          body: JSON.stringify(record.payload),
        };
      case 'READING_POSITION':
        return {
          path: '/v1/me/reading-position',
          method: 'PUT',
          body: JSON.stringify(record.payload),
        };
      case 'HIGHLIGHT_UPSERT': {
        const resourceId = record.targetResourceId ?? record.id;
        return {
          path: `/v1/me/highlights/${encodeURIComponent(resourceId)}`,
          method: 'PUT',
          body: JSON.stringify(record.payload),
        };
      }
      case 'HIGHLIGHT_DELETE': {
        const resourceId = record.targetResourceId ?? record.id;
        return {
          path: `/v1/me/highlights/${encodeURIComponent(resourceId)}`,
          method: 'DELETE',
          body: JSON.stringify(record.payload),
        };
      }
    }
  }

  private async runDrainCore(): Promise<OutboxDrainResult> {
    const initialSession = this.getSession();
    if (!initialSession) {
      return emptyDrainResult('NO_ACTIVE_SESSION');
    }

    // 경계 #5: 전송 시작 전 최신 /v1/offline-policy 조회. 도달 불가 시 전송 보류.
    const latestPolicy = await this.fetchLatestOfflinePolicy();
    if (!latestPolicy) {
      return emptyDrainResult('DEFERRED_POLICY_UNREACHABLE');
    }

    const result = emptyDrainResult('COMPLETED');

    // 경계 #1: 이전 실행의 SENDING 잔여 레코드 복구
    const recoveredCleanly = await this.recoverSendingRecords(initialSession, result);
    if (!recoveredCleanly) {
      return result;
    }

    const nowMs = this.now();
    const accountRecords = await this.store.listByAccount(
      initialSession.accountId,
      initialSession.firebaseUid,
    );
    const eligibleRecords = accountRecords.filter(
      (r) => r.status === 'PENDING' || (r.status === 'RETRY' && r.nextRetryAtMs <= nowMs),
    );

    for (const record of eligibleRecords) {
      const currentNowIso = new Date(this.now()).toISOString();

      // 경계 #5: policyVersion / contentVersion / 오프라인 완료 허용 범위 재검증
      if (
        record.policyVersion !== latestPolicy.policyVersion ||
        record.contentVersion !== latestPolicy.contentVersion
      ) {
        await this.markActionRequired(
          record,
          'POLICY_OR_VERSION_CHANGED',
          'POLICY_OR_VERSION_CHANGED',
          '오프라인 정책 또는 본문 버전이 변경되어 확인이 필요합니다.',
          currentNowIso,
        );
        result.processed++;
        result.actionRequired++;
        continue;
      }

      if (
        record.kind === 'CHAPTER_COMPLETION' &&
        record.originatedOffline &&
        !latestPolicy.offlineCompletionAllowed
      ) {
        await this.markActionRequired(
          record,
          'OFFLINE_COMPLETION_DISALLOWED',
          'OFFLINE_COMPLETION_DISALLOWED',
          '현재 정책상 오프라인 상태의 새 장 완료 기록은 서버 전송이 허용되지 않습니다.',
          currentNowIso,
        );
        result.processed++;
        result.actionRequired++;
        continue;
      }

      // 경계 #3a: SENDING 전이 직전 계정 일치 검증
      const preSession = this.getSession();
      if (!isSameSession(preSession, record.accountId, record.firebaseUid)) {
        result.abortedDueToAccountSwitch++;
        break;
      }

      // 경계 #2: IDBTransaction.oncomplete 기준 SENDING 전이 확정
      const sendingRecord: OutboxRecord = {
        ...record,
        status: 'SENDING',
        updatedAt: currentNowIso,
      };
      await this.store.putRecord(sendingRecord);

      if (this.onBeforeHttpSend) {
        await this.onBeforeHttpSend(sendingRecord);
      }

      // 경계 #3b: put(SENDING)과 실제 HTTP 전송 직전 Firebase UID + accountId 재검증
      const sendSession = this.getSession();
      if (!isSameSession(sendSession, record.accountId, record.firebaseUid)) {
        await this.revertSendingToPending(sendingRecord);
        result.abortedDueToAccountSwitch++;
        break;
      }

      const idToken = await sendSession.getIdToken();
      if (!isSameSession(this.getSession(), record.accountId, record.firebaseUid)) {
        await this.revertSendingToPending(sendingRecord);
        result.abortedDueToAccountSwitch++;
        break;
      }

      if (!idToken) {
        await this.markActionRequired(
          sendingRecord,
          'AUTH_EXPIRED',
          'AUTH_TOKEN_MISSING',
          '유효한 인증 토큰이 없어 다시 로그인해야 합니다.',
          new Date(this.now()).toISOString(),
        );
        result.processed++;
        result.actionRequired++;
        continue;
      }

      const reqSpec = this.buildMutationRequest(sendingRecord);
      try {
        const res = await this.fetchImpl(this.buildEndpointUrl(reqSpec.path), {
          method: reqSpec.method,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: reqSpec.body,
        });

        result.processed++;
        const settledNowIso = new Date(this.now()).toISOString();

        if (res.status === 200 || res.status === 201) {
          await this.markAcknowledged(sendingRecord, settledNowIso);
          result.acknowledged++;
          continue;
        }

        if (res.status === 401 || res.status === 403) {
          await this.markActionRequired(
            sendingRecord,
            'AUTH_EXPIRED',
            `HTTP_${res.status}`,
            '인증이 만료되었거나 권한이 변경되어 재인증이 필요합니다.',
            settledNowIso,
          );
          result.actionRequired++;
          continue;
        }

        if (res.status === 409) {
          await this.markActionRequired(
            sendingRecord,
            'CONFLICT',
            'HTTP_409',
            '서버의 최신 기록과 충돌이 발생해 확인이 필요합니다.',
            settledNowIso,
          );
          result.actionRequired++;
          continue;
        }

        if (res.status === 400 || res.status === 404 || res.status === 422) {
          await this.markActionRequired(
            sendingRecord,
            'BAD_REQUEST',
            `HTTP_${res.status}`,
            '요청 대상 또는 데이터 형식이 서버 계약과 일치하지 않습니다.',
            settledNowIso,
          );
          result.actionRequired++;
          continue;
        }

        await this.markRetry(
          sendingRecord,
          res.headers.get('Retry-After'),
          `HTTP_${res.status}`,
          '일시적인 서버 응답 지연 또는 제한으로 재시도를 예약했습니다.',
        );
        result.retried++;
      } catch {
        result.processed++;
        await this.markRetry(
          sendingRecord,
          null,
          'NETWORK_ERROR',
          '네트워크 연결 오류로 재시도를 예약했습니다.',
        );
        result.retried++;
      }
    }

    return result;
  }

  /**
   * 경계 #4: 다중 탭 동시 Drain 제어 (`navigator.locks` 우선, 미지원 시 IndexedDB lease fallback).
   */
  async drain(): Promise<OutboxDrainResult> {
    if (this.locks) {
      return this.locks.request(DRAIN_LOCK_NAME, { ifAvailable: true }, async (lock) => {
        if (!lock) {
          return emptyDrainResult('SKIPPED_LOCK_HELD');
        }
        return this.runDrainCore();
      });
    }

    const lease = await this.store.tryAcquireLease(
      DRAIN_LOCK_NAME,
      this.tabId,
      this.leaseTtlMs,
      this.now(),
    );
    if (!lease.acquired) {
      return emptyDrainResult('SKIPPED_LOCK_HELD');
    }

    try {
      return await this.runDrainCore();
    } finally {
      await this.store.releaseLease(DRAIN_LOCK_NAME, this.tabId);
    }
  }
}
