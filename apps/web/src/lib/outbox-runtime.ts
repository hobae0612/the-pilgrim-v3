import { resolveConfiguredApiBaseUrl } from './api-client.ts';
import { isFirebaseClientConfigured } from './firebase-config.ts';
import {
  OutboxStorageError,
  PilgrimOfflineStore,
  PilgrimOutboxEngine,
  type EnqueueOutboxInput,
  type OutboxAccountSummary,
  type OutboxDrainResult,
  type OutboxSessionContext,
} from './outbox/index.ts';

export const EMPTY_OUTBOX_SUMMARY: OutboxAccountSummary = {
  pendingCount: 0,
  sendingCount: 0,
  retryCount: 0,
  actionRequiredCount: 0,
  acknowledgedCount: 0,
  unsyncedCount: 0,
  lastSyncedAt: null,
};

let storeSingleton: PilgrimOfflineStore | null = null;
let engineSingleton: PilgrimOutboxEngine | null = null;
let sessionResolver: () => OutboxSessionContext | null = () => null;

function createAppCheckFetch(): typeof fetch {
  return async (input, init) => {
    if (!isFirebaseClientConfigured()) {
      return fetch(input, init);
    }
    const { getAppCheckTokenLazy } = await import('./firebase-auth-lazy.ts');
    const appCheckToken = await getAppCheckTokenLazy();
    if (!appCheckToken) {
      return fetch(input, init);
    }
    const headers = new Headers(init?.headers);
    if (!headers.has('X-Firebase-AppCheck')) {
      headers.set('X-Firebase-AppCheck', appCheckToken);
    }
    return fetch(input, {
      ...init,
      headers,
    });
  };
}

export function setOutboxSessionResolver(resolver: () => OutboxSessionContext | null): void {
  sessionResolver = resolver;
}

export function getOutboxEngine(): PilgrimOutboxEngine | null {
  if (typeof globalThis === 'undefined' || !('indexedDB' in globalThis)) {
    return null;
  }
  if (!engineSingleton) {
    storeSingleton = new PilgrimOfflineStore({
      indexedDB: globalThis.indexedDB,
    });
    engineSingleton = new PilgrimOutboxEngine({
      store: storeSingleton,
      getSession: () => sessionResolver(),
      apiBaseUrl: resolveConfiguredApiBaseUrl(),
      fetchImpl: createAppCheckFetch(),
      locks: typeof navigator !== 'undefined' && 'locks' in navigator ? navigator.locks : null,
    });
  }
  return engineSingleton;
}

export async function getOutboxAccountSummarySafe(
  accountId: string,
  firebaseUid: string,
): Promise<OutboxAccountSummary> {
  const engine = getOutboxEngine();
  if (!engine) {
    return EMPTY_OUTBOX_SUMMARY;
  }
  try {
    return await engine.getAccountSummary(accountId, firebaseUid);
  } catch {
    return EMPTY_OUTBOX_SUMMARY;
  }
}

export async function enqueueOutboxMutationSafe(
  input: EnqueueOutboxInput,
  callbacks?: {
    onQuotaExceeded?: (message: string) => void;
  },
): Promise<{ enqueued: boolean; drainResult: OutboxDrainResult | null }> {
  const engine = getOutboxEngine();
  if (!engine) {
    return { enqueued: false, drainResult: null };
  }
  try {
    await engine.enqueue(input);
  } catch (error) {
    if (error instanceof OutboxStorageError && error.code === 'STORAGE_QUOTA_EXCEEDED') {
      callbacks?.onQuotaExceeded?.(
        '기기 저장 공간이 부족해 오프라인 대기열에 저장하지 못했습니다.',
      );
      return { enqueued: false, drainResult: null };
    }
    throw error;
  }

  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
  if (!isOnline) {
    return { enqueued: true, drainResult: null };
  }

  const drainResult = await drainOutboxSafe();
  return { enqueued: true, drainResult };
}

export async function drainOutboxSafe(): Promise<OutboxDrainResult | null> {
  const engine = getOutboxEngine();
  if (!engine) {
    return null;
  }
  try {
    return await engine.drain();
  } catch {
    return null;
  }
}
