import { DEFAULT_OFFLINE_POLICY } from '@pilgrim/config';
import { PilgrimButton, PilgrimCard, StatusBadge } from '@pilgrim/ui';
import { AlertTriangle, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  type OutboxAccountSummary,
  OutboxStorageError,
  PilgrimOfflineStore,
  PilgrimOutboxEngine,
} from '../lib/outbox/index.ts';
import { useAuthSessionStore } from '../stores/auth-session.ts';
import { usePwaSyncStore } from '../stores/pwa-sync.ts';

export interface SyncStatusBarProps {
  compact?: boolean | undefined;
  accountId?: string | undefined;
  firebaseUid?: string | undefined;
}

const EMPTY_SUMMARY: OutboxAccountSummary = {
  pendingCount: 0,
  sendingCount: 0,
  retryCount: 0,
  actionRequiredCount: 0,
  acknowledgedCount: 0,
  unsyncedCount: 0,
  lastSyncedAt: null,
};

export function SyncStatusBar({
  compact = false,
  accountId,
  firebaseUid,
}: SyncStatusBarProps) {
  const authMode = useAuthSessionStore((s) => s.mode);
  const authMe = useAuthSessionStore((s) => s.me);
  const authFirebaseUser = useAuthSessionStore((s) => s.firebaseUser);
  const authOfflinePolicy = useAuthSessionStore((s) => s.offlinePolicy);
  const authOutboxSummary = useAuthSessionStore((s) => s.outboxSummary);
  const authSyncNow = useAuthSessionStore((s) => s.syncNow);
  const authRefreshOutboxSummary = useAuthSessionStore((s) => s.refreshOutboxSummary);
  const authRefreshOfflinePolicy = useAuthSessionStore((s) => s.refreshOfflinePolicy);

  const effectiveAccountId = accountId ?? authMe?.user.id ?? 'local-guest';
  const effectiveFirebaseUid = firebaseUid ?? authFirebaseUser?.uid ?? 'local-guest';
  const isLiveAuthenticated = authMode === 'AUTHENTICATED' && Boolean(authMe && authFirebaseUser);

  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [localSummary, setLocalSummary] = useState<OutboxAccountSummary>(EMPTY_SUMMARY);
  const [syncing, setSyncing] = useState(false);

  const summary = isLiveAuthenticated ? authOutboxSummary : localSummary;
  const effectivePolicy = authOfflinePolicy ?? DEFAULT_OFFLINE_POLICY;

  const updateAvailable = usePwaSyncStore((s) => s.updateAvailable);
  const updateWarning = usePwaSyncStore((s) => s.updateWarning);
  const lastManualSyncMessage = usePwaSyncStore((s) => s.lastManualSyncMessage);
  const storageQuotaWarning = usePwaSyncStore((s) => s.storageQuotaWarning);
  const triggerSafeUpdate = usePwaSyncStore((s) => s.triggerSafeUpdate);
  const setLastManualSyncMessage = usePwaSyncStore((s) => s.setLastManualSyncMessage);
  const setStorageQuotaWarning = usePwaSyncStore((s) => s.setStorageQuotaWarning);

  const refreshSummary = useCallback(async () => {
    if (isLiveAuthenticated) {
      await authRefreshOutboxSummary();
      return;
    }
    if (typeof globalThis === 'undefined' || !('indexedDB' in globalThis)) {
      return;
    }
    const store = new PilgrimOfflineStore();
    try {
      const engine = new PilgrimOutboxEngine({
        store,
        getSession: () => null,
      });
      const nextSummary = await engine.getAccountSummary(
        effectiveAccountId,
        effectiveFirebaseUid,
      );
      setLocalSummary(nextSummary);
      setStorageQuotaWarning(null);
    } catch (err) {
      if (err instanceof OutboxStorageError && err.code === 'STORAGE_QUOTA_EXCEEDED') {
        setStorageQuotaWarning(
          '브라우저 오프라인 저장 공간이 부족합니다. 기기 용량을 확보한 뒤 다시 동기화해 주세요.',
        );
      } else {
        setStorageQuotaWarning('로컬 IndexedDB 상태를 확인하는 중 일시적 오류가 발생했습니다.');
      }
    } finally {
      store.close();
    }
  }, [
    authRefreshOutboxSummary,
    effectiveAccountId,
    effectiveFirebaseUid,
    isLiveAuthenticated,
    setStorageQuotaWarning,
  ]);

  useEffect(() => {
    void refreshSummary();
  }, [refreshSummary]);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const handleOnline = () => {
      setIsOnline(true);
      void refreshSummary();
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [refreshSummary]);

  const handleManualSync = async () => {
    setSyncing(true);
    try {
      if (isLiveAuthenticated) {
        await authRefreshOfflinePolicy();
        await authSyncNow();
      } else {
        const response = await fetch('/v1/offline-policy', { method: 'GET' });
        if (!response.ok) {
          setLastManualSyncMessage('오프라인 정책 재확인에 실패하여 전송을 보류했습니다.');
        } else {
          await refreshSummary();
          setLastManualSyncMessage(
            summary.unsyncedCount > 0
              ? '최신 오프라인 정책을 확인했습니다. 인증 세션이 연결되면 대기 기록을 서버에서 확정합니다.'
              : '온라인 정책(v1) 확인 완료 — 대기 중인 미전송 기록이 없습니다.',
          );
        }
      }
    } catch {
      setLastManualSyncMessage(
        '네트워크에 연결할 수 없어 오프라인 대기 상태를 유지합니다. 연결되면 다시 시도해 주세요.',
      );
    } finally {
      setSyncing(false);
    }
  };

  if (
    compact &&
    isOnline &&
    summary.unsyncedCount === 0 &&
    !storageQuotaWarning &&
    !updateAvailable
  ) {
    return null;
  }

  return (
    <PilgrimCard>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {isOnline ? (
            <Wifi className="h-4 w-4" style={{ color: 'var(--accent)' }} aria-hidden="true" />
          ) : (
            <WifiOff className="h-4 w-4" style={{ color: 'var(--ochre)' }} aria-hidden="true" />
          )}
          <h2 className="text-base font-semibold">오프라인 동기화 및 PWA 상태</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge
            label={isOnline ? '온라인 연결됨' : '오프라인 모드'}
            tone={isOnline ? 'accent' : 'ochre'}
          />
          {summary.actionRequiredCount > 0 ? (
            <StatusBadge label={`확인 필요 ${summary.actionRequiredCount}건`} tone="danger" />
          ) : summary.unsyncedCount > 0 ? (
            <StatusBadge label={`대기 중 ${summary.unsyncedCount}건`} tone="ochre" />
          ) : (
            <StatusBadge label="동기화 대기 없음" tone="neutral" />
          )}
        </div>
      </div>

      <p className="mt-2 text-xs" style={{ color: 'var(--muted)' }}>
        {summary.unsyncedCount > 0
          ? `오프라인 대기 중 ${summary.unsyncedCount}건 — 연결되면 서버에서 확정됩니다. (로컬 저장소는 영구 백업이 아니므로 중요 기록은 온라인 동기화를 권장합니다.)`
          : `정책 v${effectivePolicy.policyVersion}: 성경 본문 전체 캐시(${effectivePolicy.contentCacheAllowed ? '허용' : '비활성'}) · 오프라인 신규 완료(${effectivePolicy.offlineCompletionAllowed ? '허용' : '비활성'}).`}
      </p>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs" style={{ color: 'var(--muted)' }}>
        <span>
          마지막 동기화 확정:{' '}
          {summary.lastSyncedAt ? new Date(summary.lastSyncedAt).toLocaleString('ko-KR') : '기록 없음'}
        </span>
        <div className="flex flex-wrap gap-2">
          <PilgrimButton
            variant="secondary"
            disabled={syncing}
            onClick={() => {
              void handleManualSync();
            }}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            {syncing ? '확인 중...' : '지금 다시 동기화'}
          </PilgrimButton>
          {updateAvailable ? (
            <PilgrimButton
              onClick={() =>
                triggerSafeUpdate({
                  sendingCount: summary.sendingCount,
                  pendingCount: summary.pendingCount + summary.retryCount,
                })
              }
            >
              새 앱 버전 안전 적용
            </PilgrimButton>
          ) : null}
        </div>
      </div>

      {storageQuotaWarning ? (
        <p
          className="mt-2 flex items-center gap-1.5 text-xs"
          style={{ color: 'var(--danger)' }}
          role="alert"
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{storageQuotaWarning}</span>
        </p>
      ) : null}

      {updateWarning ? (
        <p className="mt-2 text-xs" style={{ color: 'var(--ochre)' }}>
          {updateWarning}
        </p>
      ) : null}

      {lastManualSyncMessage ? (
        <p className="mt-2 text-xs" style={{ color: 'var(--accent)' }}>
          {lastManualSyncMessage}
        </p>
      ) : null}
    </PilgrimCard>
  );
}
