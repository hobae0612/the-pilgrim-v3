import { DEFAULT_OFFLINE_POLICY, DEFAULT_ONBOARDING_POLICY } from '@pilgrim/config';
import type {
  BookId,
  CompletionRequest,
  DeletionJobDto,
  DeletionStatusResponse,
  HighlightDto,
  MeInventoryResponse,
  MeProgressResponse,
  MeResponseDto,
  OfflinePolicyDto,
  PilgrimageListResponse,
  ReadingPositionDto,
  RotateRecoveryKeyResponse,
  UpdateMyChurchRequest,
  UpsertHighlightRequest,
  UserExportResponse,
} from '@pilgrim/types';
import { create } from 'zustand';
import {
  createPilgrimApiClient,
  PilgrimApiError,
  type MyChurchResponse,
} from '../lib/api-client.ts';
import type { FirebaseAuthUserSnapshot } from '../lib/firebase-auth-lazy.ts';
import { isFirebaseClientConfigured } from '../lib/firebase-config.ts';
import {
  drainOutboxSafe,
  EMPTY_OUTBOX_SUMMARY,
  enqueueOutboxMutationSafe,
  getOutboxAccountSummarySafe,
  getOutboxEngine,
  setOutboxSessionResolver,
} from '../lib/outbox-runtime.ts';
import type { OutboxAccountSummary, OutboxSessionContext } from '../lib/outbox/index.ts';
import { usePwaSyncStore } from './pwa-sync.ts';

export type AuthSessionMode =
  | 'LOCAL_PREVIEW'
  | 'AUTHENTICATING'
  | 'NEEDS_ONBOARDING'
  | 'AUTHENTICATED';

interface AuthSessionState {
  mode: AuthSessionMode;
  firebaseConfigured: boolean;
  firebaseUser: FirebaseAuthUserSnapshot | null;
  me: MeResponseDto | null;
  offlinePolicy: OfflinePolicyDto;
  outboxSummary: OutboxAccountSummary;
  lastIssuedRecoveryKey: RotateRecoveryKeyResponse | null;
  deletionJob: DeletionJobDto | null;
  deletionReceiptToken: string | null;
  deletionStatus: DeletionStatusResponse | null;
  serverProgress: MeProgressResponse | null;
  serverInventory: MeInventoryResponse | null;
  serverPilgrimages: PilgrimageListResponse | null;
  serverHighlights: HighlightDto[];
  serverMyChurch: MyChurchResponse | null;
  serverReadingPosition: ReadingPositionDto | null;
  busyAction: string | null;
  notice: string | null;
  errorMessage: string | null;
  unsyncedSignOutWarning: string | null;

  clearMessages: () => void;
  dismissRecoveryKey: () => void;
  initializeSession: () => Promise<void>;
  refreshOfflinePolicy: () => Promise<void>;
  refreshOutboxSummary: () => Promise<OutboxAccountSummary>;
  refreshServerSnapshot: () => Promise<void>;
  startPilgrimAccount: (input: {
    ageBand: 'AGE_14_PLUS';
    serviceTerms: true;
    privacyPolicy: true;
    sensitiveFaithData: true;
    churchRankingOptIn: boolean;
    nickname?: string | undefined;
  }) => Promise<boolean>;
  linkGoogleAccount: () => Promise<boolean>;
  signInExistingGoogle: () => Promise<boolean>;
  rotateRecoveryKey: () => Promise<boolean>;
  recoverWithKey: (input: {
    recoveryKey: string;
    proofChallenge: string;
    proofVerifier: string;
  }) => Promise<boolean>;
  exportMyDataAsJson: () => Promise<UserExportResponse | null>;
  requestAccountDeletion: () => Promise<boolean>;
  lookupDeletionStatus: (receiptToken?: string) => Promise<DeletionStatusResponse | null>;
  safeSignOut: (forceDiscardUnsynced?: boolean) => Promise<{
    blockedByUnsynced: boolean;
    unsyncedCount: number;
  }>;
  syncNow: () => Promise<void>;
  recordChapterCompletionLive: (input: {
    translationId: string;
    contentVersion: string;
    bookId: BookId;
    chapter: number;
    activeSeconds: number;
    endReached: boolean;
  }) => Promise<{ ok: boolean; syncedImmediately: boolean; queuedOffline: boolean }>;
  saveHighlightLive: (input: {
    highlightId: string;
    expectedRevision: number | null;
    payload: UpsertHighlightRequest['payload'];
  }) => Promise<HighlightDto | null>;
  deleteHighlightLive: (highlightId: string, expectedRevision: number) => Promise<boolean>;
  saveReadingPositionLive: (input: {
    translationId: string;
    contentVersion: string;
    versificationId: string;
    bookId: BookId;
    chapter: number;
    verseId: string | null;
    offset: number;
    deviceId: string;
  }) => Promise<void>;
  equipInventoryItemLive: (itemId: string, equipped: boolean) => Promise<boolean>;
  startNextPilgrimageLive: () => Promise<boolean>;
  updateMyChurchLive: (payload: UpdateMyChurchRequest) => Promise<MyChurchResponse | null>;
}

const loadFirebaseAuthModule = () => import('../lib/firebase-auth-lazy.ts');

const getTokenLazyIfConfigured = async () => {
  if (!isFirebaseClientConfigured()) {
    return null;
  }
  const mod = await loadFirebaseAuthModule();
  return mod.getFreshIdTokenLazy(false);
};

const api = createPilgrimApiClient({
  getIdToken: getTokenLazyIfConfigured,
  getAppCheckToken: async () => {
    if (!isFirebaseClientConfigured()) {
      return null;
    }
    const mod = await loadFirebaseAuthModule();
    return mod.getAppCheckTokenLazy();
  },
});

function toErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof PilgrimApiError) {
    return error.message;
  }
  if (error instanceof Error && error.message.trim() !== '') {
    return error.message;
  }
  return fallback;
}

function downloadJsonFile(filename: string, payload: unknown): void {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return;
  }
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
}

export const useAuthSessionStore = create<AuthSessionState>((set, get) => {
  setOutboxSessionResolver((): OutboxSessionContext | null => {
    const state = get();
    if (!state.me || !state.firebaseUser) {
      return null;
    }
    return {
      accountId: state.me.user.id,
      firebaseUid: state.firebaseUser.uid,
      getIdToken: getTokenLazyIfConfigured,
    };
  });

  return {
    mode: 'LOCAL_PREVIEW',
    firebaseConfigured: isFirebaseClientConfigured(),
    firebaseUser: null,
    me: null,
    offlinePolicy: DEFAULT_OFFLINE_POLICY,
    outboxSummary: EMPTY_OUTBOX_SUMMARY,
    lastIssuedRecoveryKey: null,
    deletionJob: null,
    deletionReceiptToken: null,
    deletionStatus: null,
    serverProgress: null,
    serverInventory: null,
    serverPilgrimages: null,
    serverHighlights: [],
    serverMyChurch: null,
    serverReadingPosition: null,
    busyAction: null,
    notice: null,
    errorMessage: null,
    unsyncedSignOutWarning: null,

    clearMessages: () => set({ notice: null, errorMessage: null, unsyncedSignOutWarning: null }),

    dismissRecoveryKey: () => set({ lastIssuedRecoveryKey: null }),

    refreshOfflinePolicy: async () => {
      try {
        const policy = await api.getOfflinePolicy();
        set({ offlinePolicy: policy });
      } catch {
        // Keep current policy when backend or network is unreachable.
      }
    },

    refreshOutboxSummary: async () => {
      const { me, firebaseUser } = get();
      if (!me || !firebaseUser) {
        set({ outboxSummary: EMPTY_OUTBOX_SUMMARY });
        return EMPTY_OUTBOX_SUMMARY;
      }
      const summary = await getOutboxAccountSummarySafe(me.user.id, firebaseUser.uid);
      set({ outboxSummary: summary });
      return summary;
    },

    refreshServerSnapshot: async () => {
      const { me } = get();
      if (!me) {
        return;
      }
      try {
        const [
          freshMe,
          progress,
          inventory,
          pilgrimages,
          highlightsRes,
          myChurch,
          readingPosRes,
        ] = await Promise.all([
          api.getMe(),
          api.getMyProgress(),
          api.getMyInventory(),
          api.listPilgrimages(),
          api.listHighlights({ sort: 'RECENT', limit: 50 }),
          api.getMyChurch(),
          api.getReadingPosition(),
        ]);

        set({
          me: freshMe,
          serverProgress: progress,
          serverInventory: inventory,
          serverPilgrimages: pilgrimages,
          serverHighlights: highlightsRes.items,
          serverMyChurch: myChurch,
          serverReadingPosition: readingPosRes.position,
        });
      } catch {
        // Keep existing cached server snapshot on transient errors.
      }
    },

    initializeSession: async () => {
      const configured = isFirebaseClientConfigured();
      set({ firebaseConfigured: configured });
      void get().refreshOfflinePolicy();

      if (!configured) {
        set({ mode: 'LOCAL_PREVIEW' });
        return;
      }

      set({ mode: 'AUTHENTICATING', errorMessage: null });
      try {
        const authMod = await loadFirebaseAuthModule();
        const existingUser = await authMod.restoreExistingUserLazy();
        if (!existingUser) {
          set({ mode: 'LOCAL_PREVIEW', firebaseUser: null, me: null });
          return;
        }
        set({ firebaseUser: existingUser });

        try {
          const me = await api.getMe();
          set({ mode: 'AUTHENTICATED', me });
          await Promise.all([get().refreshOutboxSummary(), get().refreshServerSnapshot()]);
          await get().syncNow();
        } catch (error) {
          if (error instanceof PilgrimApiError && error.status === 404) {
            set({ mode: 'NEEDS_ONBOARDING', me: null });
            return;
          }
          if (
            error instanceof PilgrimApiError &&
            (error.code === 'IDENTITY_NOT_APPROVED' || error.status === 401)
          ) {
            set({
              mode: 'LOCAL_PREVIEW',
              errorMessage: error.message,
            });
            return;
          }
          set({
            mode: 'LOCAL_PREVIEW',
            notice: '오프라인 또는 API 대기 상태로 전환되어 로컬 프리뷰로 계속합니다.',
          });
        }
      } catch {
        set({ mode: 'LOCAL_PREVIEW' });
      }
    },

    startPilgrimAccount: async (input) => {
      if (!isFirebaseClientConfigured()) {
        set({
          notice:
            '현재 환경에는 Firebase 웹 설정이 연결되지 않아 로컬 베타 프리뷰 모드로 진행합니다.',
        });
        return false;
      }
      set({ busyAction: 'ONBOARDING', errorMessage: null, notice: null });
      try {
        const authMod = await loadFirebaseAuthModule();
        const fbUser = await authMod.signInAnonymousLazy();
        set({ firebaseUser: fbUser });
        const me = await api.createOrGetMe({
          ageBand: input.ageBand,
          nickname: input.nickname?.trim() || '순례자',
          locale: 'ko-KR',
          timezone: 'Asia/Seoul',
          consent: {
            policyVersion: String(DEFAULT_ONBOARDING_POLICY.policyVersion),
            noticeRef: 'pilgrim-onboarding-v1',
            items: {
              serviceTerms: input.serviceTerms,
              privacyPolicy: input.privacyPolicy,
              sensitiveFaithData: input.sensitiveFaithData,
              churchRankingOptIn: input.churchRankingOptIn,
            },
          },
        });
        set({ mode: 'AUTHENTICATED', me });

        if (!me.security.hasActiveRecoveryKey) {
          const key = await api.rotateRecoveryKey();
          const refreshed = await api.getMe();
          set({
            me: refreshed,
            lastIssuedRecoveryKey: key,
            notice: '순례자 계정이 생성되고 D3 복구키가 발급되었습니다. 안전한 곳에 보관해 주세요.',
          });
        } else {
          set({ notice: '순례자 계정이 연결되었습니다.' });
        }

        await Promise.all([get().refreshOutboxSummary(), get().refreshServerSnapshot()]);
        return true;
      } catch (error) {
        set({ errorMessage: toErrorMessage(error, '계정 생성에 실패했습니다.') });
        return false;
      } finally {
        set({ busyAction: null });
      }
    },

    linkGoogleAccount: async () => {
      if (!isFirebaseClientConfigured()) {
        set({ notice: 'Firebase 웹 설정이 필요합니다.' });
        return false;
      }
      set({ busyAction: 'GOOGLE_LINK', errorMessage: null, notice: null });
      try {
        const authMod = await loadFirebaseAuthModule();
        const linked = await authMod.linkWithGooglePopupLazy();
        set({ firebaseUser: linked.user });
        if (!linked.googleIdToken) {
          throw new Error(
            'Google OAuth ID 토큰을 확인하지 못했습니다. 팝업 로그인 설정을 확인해 주세요.',
          );
        }
        await api.approveGoogleIdentity(linked.googleIdToken);
        await get().refreshServerSnapshot();
        set({ notice: 'Google 계정이 서버에 승인 연결되었습니다.' });
        return true;
      } catch (error) {
        set({ errorMessage: toErrorMessage(error, 'Google 계정 연결에 실패했습니다.') });
        return false;
      } finally {
        set({ busyAction: null });
      }
    },

    signInExistingGoogle: async () => {
      if (!isFirebaseClientConfigured()) {
        set({ notice: 'Firebase 웹 설정이 필요합니다.' });
        return false;
      }
      set({ busyAction: 'GOOGLE_SIGNIN', errorMessage: null, notice: null });
      try {
        const authMod = await loadFirebaseAuthModule();
        const signed = await authMod.signInWithGooglePopupLazy();
        set({ firebaseUser: signed.user });
        const me = await api.getMe();
        set({
          mode: 'AUTHENTICATED',
          me,
          notice: '승인된 Google 계정으로 순례자 기록을 불러왔습니다.',
        });
        await Promise.all([get().refreshOutboxSummary(), get().refreshServerSnapshot()]);
        await get().syncNow();
        return true;
      } catch (error) {
        set({ errorMessage: toErrorMessage(error, 'Google 계정 로그인에 실패했습니다.') });
        return false;
      } finally {
        set({ busyAction: null });
      }
    },

    rotateRecoveryKey: async () => {
      set({ busyAction: 'ROTATE_KEY', errorMessage: null, notice: null });
      try {
        const key = await api.rotateRecoveryKey();
        const me = await api.getMe();
        set({
          me,
          lastIssuedRecoveryKey: key,
          notice: '새 복구키가 발급되었습니다. 이전 복구키는 즉시 무효화되었습니다.',
        });
        return true;
      } catch (error) {
        set({ errorMessage: toErrorMessage(error, '복구키 재발급에 실패했습니다.') });
        return false;
      } finally {
        set({ busyAction: null });
      }
    },

    recoverWithKey: async (input) => {
      if (!isFirebaseClientConfigured()) {
        set({ notice: 'Firebase 웹 설정이 필요합니다.' });
        return false;
      }
      set({ busyAction: 'RECOVER_D3', errorMessage: null, notice: null });
      try {
        const redeemed = await api.redeemRecoveryKey({
          recoveryKey: input.recoveryKey.trim(),
          proofChallenge: input.proofChallenge,
        });
        const authMod = await loadFirebaseAuthModule();
        const newAnon = await authMod.signInAnonymousLazy();
        set({ firebaseUser: newAnon });
        const completed = await api.completeRecoveryD3({
          sessionToken: redeemed.sessionToken,
          proofVerifier: input.proofVerifier,
        });
        const me = await api.getMe();
        set({ mode: 'AUTHENTICATED', me });

        if (completed.requiresRecoveryKeyRotation) {
          const rotated = await api.rotateRecoveryKey();
          const latestMe = await api.getMe();
          set({
            me: latestMe,
            lastIssuedRecoveryKey: rotated,
            notice: 'D3 계정 복구가 완료되어 새 복구키가 즉시 발급되었습니다.',
          });
        } else {
          set({ notice: '계정 복구가 완료되었습니다.' });
        }
        await Promise.all([get().refreshOutboxSummary(), get().refreshServerSnapshot()]);
        return true;
      } catch (error) {
        set({ errorMessage: toErrorMessage(error, '복구키 인증에 실패했습니다.') });
        return false;
      } finally {
        set({ busyAction: null });
      }
    },

    exportMyDataAsJson: async () => {
      set({ busyAction: 'EXPORT', errorMessage: null, notice: null });
      try {
        const data = await api.exportMyData();
        downloadJsonFile(`the-pilgrim-export-${data.exportedAt.slice(0, 10)}.json`, data);
        set({ notice: '내 기록 JSON 내보내기 파일을 다운로드했습니다.' });
        return data;
      } catch (error) {
        set({ errorMessage: toErrorMessage(error, '내 데이터 내보내기에 실패했습니다.') });
        return null;
      } finally {
        set({ busyAction: null });
      }
    },

    requestAccountDeletion: async () => {
      set({ busyAction: 'DELETE_REQUEST', errorMessage: null, notice: null });
      try {
        const res = await api.requestDeletion();
        set({
          deletionJob: res.job,
          deletionReceiptToken: res.statusReceiptToken ?? null,
          notice:
            '탈퇴 및 익명화 파기 요청이 접수되었습니다. 상태 영수증 토큰으로 진행 상태를 조회할 수 있습니다.',
        });
        const { me, firebaseUser } = get();
        if (me && firebaseUser) {
          const engine = getOutboxEngine();
          if (engine) {
            await engine.clearAccountLocalState(me.user.id, firebaseUser.uid);
          }
        }
        const authMod = await loadFirebaseAuthModule();
        await authMod.signOutLazy();
        set({
          mode: 'LOCAL_PREVIEW',
          firebaseUser: null,
          me: null,
          outboxSummary: EMPTY_OUTBOX_SUMMARY,
          serverProgress: null,
          serverInventory: null,
          serverPilgrimages: null,
          serverHighlights: [],
          serverMyChurch: null,
          serverReadingPosition: null,
        });
        return true;
      } catch (error) {
        set({ errorMessage: toErrorMessage(error, '탈퇴 요청 처리에 실패했습니다.') });
        return false;
      } finally {
        set({ busyAction: null });
      }
    },

    lookupDeletionStatus: async (receiptToken) => {
      const tokenToUse = (receiptToken ?? get().deletionReceiptToken ?? '').trim();
      if (!tokenToUse) {
        set({ errorMessage: '삭제 상태 영수증 토큰을 입력해 주세요.' });
        return null;
      }
      set({ busyAction: 'DELETION_STATUS', errorMessage: null });
      try {
        const status = await api.getDeletionStatus(tokenToUse);
        set({ deletionStatus: status });
        return status;
      } catch (error) {
        set({ errorMessage: toErrorMessage(error, '탈퇴 처리 상태를 조회하지 못했습니다.') });
        return null;
      } finally {
        set({ busyAction: null });
      }
    },

    safeSignOut: async (forceDiscardUnsynced = false) => {
      const { me, firebaseUser } = get();
      if (me && firebaseUser) {
        const engine = getOutboxEngine();
        if (engine) {
          const warning = await engine.checkAccountSwitchWarning(me.user.id, firebaseUser.uid);
          if (warning.hasUnsynced && !forceDiscardUnsynced) {
            set({
              unsyncedSignOutWarning: warning.message,
            });
            return { blockedByUnsynced: true, unsyncedCount: warning.unsyncedCount };
          }
          if (forceDiscardUnsynced) {
            await engine.clearAccountLocalState(me.user.id, firebaseUser.uid);
          }
        }
      }

      if (isFirebaseClientConfigured()) {
        const authMod = await loadFirebaseAuthModule();
        await authMod.signOutLazy();
      }
      set({
        mode: 'LOCAL_PREVIEW',
        firebaseUser: null,
        me: null,
        outboxSummary: EMPTY_OUTBOX_SUMMARY,
        lastIssuedRecoveryKey: null,
        serverProgress: null,
        serverInventory: null,
        serverPilgrimages: null,
        serverHighlights: [],
        serverMyChurch: null,
        serverReadingPosition: null,
        unsyncedSignOutWarning: null,
        notice: '로그아웃되었습니다. 로컬 프리뷰 모드로 전환합니다.',
      });
      return { blockedByUnsynced: false, unsyncedCount: 0 };
    },

    syncNow: async () => {
      const { mode, me } = get();
      if (mode !== 'AUTHENTICATED' || !me) {
        usePwaSyncStore
          .getState()
          .setLastManualSyncMessage(
            '게스트/프리뷰 상태입니다. 서버 계정 연결 후 오프라인 대기열이 동기화됩니다.',
          );
        return;
      }

      const drainResult = await drainOutboxSafe();
      const summary = await get().refreshOutboxSummary();
      await get().refreshServerSnapshot();

      if (drainResult?.status === 'COMPLETED') {
        usePwaSyncStore
          .getState()
          .setLastManualSyncMessage(
            `동기화 완료: 반영 ${drainResult.acknowledged}건 · 대기 ${summary.unsyncedCount}건`,
          );
      } else if (drainResult?.status === 'DEFERRED_POLICY_UNREACHABLE') {
        usePwaSyncStore
          .getState()
          .setLastManualSyncMessage('오프라인 정책을 확인할 수 없어 동기화를 잠시 보류했습니다.');
      } else if (drainResult?.status === 'SKIPPED_LOCK_HELD') {
        usePwaSyncStore
          .getState()
          .setLastManualSyncMessage('다른 탭에서 동기화가 진행 중입니다.');
      }
    },

    recordChapterCompletionLive: async (input) => {
      const { mode, me, offlinePolicy } = get();
      if (mode !== 'AUTHENTICATED' || !me) {
        return { ok: false, syncedImmediately: false, queuedOffline: false };
      }

      const eventId =
        typeof globalThis.crypto?.randomUUID === 'function'
          ? globalThis.crypto.randomUUID()
          : `${Date.now()}-0000-4000-8000-000000000000`;

      const payload: CompletionRequest = {
        eventId,
        pilgrimageId: me.user.currentPilgrimageId,
        translationId: input.translationId,
        contentVersion: input.contentVersion,
        bookId: input.bookId,
        chapter: input.chapter,
        clientOccurredAt: new Date().toISOString(),
        evidence: {
          activeSeconds: Math.max(10, Math.round(input.activeSeconds)),
          endReached: input.endReached,
        },
      };

      const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
      if (isOnline) {
        try {
          await api.submitChapterCompletion(payload);
          await get().refreshServerSnapshot();
          return { ok: true, syncedImmediately: true, queuedOffline: false };
        } catch (error) {
          if (error instanceof PilgrimApiError && !error.retryable && error.status < 500) {
            set({ errorMessage: error.message });
            return { ok: false, syncedImmediately: false, queuedOffline: false };
          }
        }
      }

      const enqueued = await enqueueOutboxMutationSafe(
        {
          kind: 'CHAPTER_COMPLETION',
          originatedOffline: !isOnline,
          policy: {
            policyVersion: offlinePolicy.policyVersion,
            contentVersion: offlinePolicy.contentVersion,
          },
          payload,
        },
        {
          onQuotaExceeded: (msg) => usePwaSyncStore.getState().setStorageQuotaWarning(msg),
        },
      );
      await get().refreshOutboxSummary();
      if (enqueued.drainResult && enqueued.drainResult.acknowledged > 0) {
        await get().refreshServerSnapshot();
      }
      return {
        ok: enqueued.enqueued,
        syncedImmediately: Boolean(enqueued.drainResult?.acknowledged),
        queuedOffline: enqueued.enqueued && !enqueued.drainResult?.acknowledged,
      };
    },

    saveHighlightLive: async (input) => {
      const { mode, me, offlinePolicy } = get();
      if (mode !== 'AUTHENTICATED' || !me) {
        return null;
      }

      const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
      if (isOnline) {
        try {
          const { item } = await api.upsertHighlight(input.highlightId, {
            expectedRevision: input.expectedRevision,
            payload: input.payload,
          });
          await get().refreshServerSnapshot();
          return item;
        } catch (error) {
          if (error instanceof PilgrimApiError && !error.retryable && error.status < 500) {
            set({ errorMessage: error.message });
            return null;
          }
        }
      }

      await enqueueOutboxMutationSafe(
        {
          kind: 'HIGHLIGHT_UPSERT',
          targetResourceId: input.highlightId,
          originatedOffline: !isOnline,
          policy: {
            policyVersion: offlinePolicy.policyVersion,
            contentVersion: offlinePolicy.contentVersion,
          },
          payload: {
            expectedRevision: input.expectedRevision,
            payload: input.payload,
          },
        },
        {
          onQuotaExceeded: (msg) => usePwaSyncStore.getState().setStorageQuotaWarning(msg),
        },
      );
      await get().refreshOutboxSummary();
      return null;
    },

    deleteHighlightLive: async (highlightId, expectedRevision) => {
      const { mode, me, offlinePolicy } = get();
      if (mode !== 'AUTHENTICATED' || !me) {
        return false;
      }

      const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
      if (isOnline) {
        try {
          await api.deleteHighlight(highlightId, expectedRevision);
          await get().refreshServerSnapshot();
          return true;
        } catch (error) {
          if (error instanceof PilgrimApiError && !error.retryable && error.status < 500) {
            set({ errorMessage: error.message });
            return false;
          }
        }
      }

      await enqueueOutboxMutationSafe(
        {
          kind: 'HIGHLIGHT_DELETE',
          targetResourceId: highlightId,
          originatedOffline: !isOnline,
          policy: {
            policyVersion: offlinePolicy.policyVersion,
            contentVersion: offlinePolicy.contentVersion,
          },
          payload: { expectedRevision },
        },
        {
          onQuotaExceeded: (msg) => usePwaSyncStore.getState().setStorageQuotaWarning(msg),
        },
      );
      await get().refreshOutboxSummary();
      return true;
    },

    saveReadingPositionLive: async (input) => {
      const { mode, me, offlinePolicy, serverReadingPosition } = get();
      if (mode !== 'AUTHENTICATED' || !me) {
        return;
      }
      const payload = {
        expectedRevision: serverReadingPosition?.revision ?? 0,
        position: {
          translationId: input.translationId,
          contentVersion: input.contentVersion,
          versificationId: input.versificationId,
          bookId: input.bookId,
          chapter: input.chapter,
          verseId: input.verseId,
          offset: input.offset,
          offsetUnit: 'UTF16_CODE_UNIT' as const,
          deviceId: input.deviceId,
        },
      };
      const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
      if (isOnline) {
        try {
          const { position } = await api.upsertReadingPosition(payload);
          set({ serverReadingPosition: position });
          return;
        } catch {
          // fall through to offline outbox queue
        }
      }

      await enqueueOutboxMutationSafe({
        kind: 'READING_POSITION',
        originatedOffline: !isOnline,
        policy: {
          policyVersion: offlinePolicy.policyVersion,
          contentVersion: offlinePolicy.contentVersion,
        },
        payload,
      });
      await get().refreshOutboxSummary();
    },

    equipInventoryItemLive: async (itemId, equipped) => {
      const { mode, me } = get();
      if (mode !== 'AUTHENTICATED' || !me) {
        return false;
      }
      try {
        await api.equipInventoryItem(itemId, equipped);
        await get().refreshServerSnapshot();
        return true;
      } catch (error) {
        set({ errorMessage: toErrorMessage(error, '장비 장착 변경에 실패했습니다.') });
        return false;
      }
    },

    startNextPilgrimageLive: async () => {
      const { mode, me } = get();
      if (mode !== 'AUTHENTICATED' || !me) {
        return false;
      }
      try {
        await api.startNextPilgrimage();
        await get().refreshServerSnapshot();
        return true;
      } catch (error) {
        set({ errorMessage: toErrorMessage(error, '다음 회독 순례 시작에 실패했습니다.') });
        return false;
      }
    },

    updateMyChurchLive: async (payload) => {
      const { mode, me } = get();
      if (mode !== 'AUTHENTICATED' || !me) {
        return null;
      }
      try {
        const updated = await api.updateMyChurch(payload);
        set({ serverMyChurch: updated });
        return updated;
      } catch (error) {
        set({ errorMessage: toErrorMessage(error, '교회 설정 변경에 실패했습니다.') });
        return null;
      }
    },
  };
});
