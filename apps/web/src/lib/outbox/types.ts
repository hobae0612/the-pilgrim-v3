import type {
  CompletionRequest,
  DeleteHighlightRequest,
  OfflinePolicyDto,
  UpsertHighlightRequest,
  UpsertReadingPositionRequest,
} from '@pilgrim/types';

export type OutboxStatus =
  | 'PENDING'
  | 'SENDING'
  | 'RETRY'
  | 'ACKNOWLEDGED'
  | 'ACTION_REQUIRED';

export type OutboxKind =
  | 'CHAPTER_COMPLETION'
  | 'READING_POSITION'
  | 'HIGHLIGHT_UPSERT'
  | 'HIGHLIGHT_DELETE';

export type OutboxActionRequiredReason =
  | 'AUTH_EXPIRED'
  | 'CONFLICT'
  | 'POLICY_OR_VERSION_CHANGED'
  | 'OFFLINE_COMPLETION_DISALLOWED'
  | 'BAD_REQUEST';

export interface OutboxPayloadByKind {
  CHAPTER_COMPLETION: CompletionRequest;
  READING_POSITION: UpsertReadingPositionRequest;
  HIGHLIGHT_UPSERT: UpsertHighlightRequest;
  HIGHLIGHT_DELETE: DeleteHighlightRequest;
}

export interface OutboxRecordBase<K extends OutboxKind = OutboxKind> {
  id: string;
  kind: K;
  accountId: string;
  firebaseUid: string;
  status: OutboxStatus;
  originatedOffline: boolean;
  policyVersion: number;
  contentVersion: string;
  targetResourceId?: string | undefined;
  payload: OutboxPayloadByKind[K];
  attempts: number;
  createdAt: string;
  updatedAt: string;
  nextRetryAtMs: number;
  lastErrorCode?: string | undefined;
  lastErrorMessage?: string | undefined;
  actionRequiredReason?: OutboxActionRequiredReason | undefined;
  acknowledgedAt?: string | undefined;
}

export type OutboxRecord =
  | OutboxRecordBase<'CHAPTER_COMPLETION'>
  | OutboxRecordBase<'READING_POSITION'>
  | OutboxRecordBase<'HIGHLIGHT_UPSERT'>
  | OutboxRecordBase<'HIGHLIGHT_DELETE'>;

export type EnqueueOutboxInput =
  | {
      kind: 'CHAPTER_COMPLETION';
      id?: string | undefined;
      originatedOffline: boolean;
      policy: Pick<OfflinePolicyDto, 'policyVersion' | 'contentVersion'>;
      payload: CompletionRequest;
      session?: OutboxSessionContext | undefined;
    }
  | {
      kind: 'READING_POSITION';
      id?: string | undefined;
      originatedOffline: boolean;
      policy: Pick<OfflinePolicyDto, 'policyVersion' | 'contentVersion'>;
      payload: UpsertReadingPositionRequest;
      session?: OutboxSessionContext | undefined;
    }
  | {
      kind: 'HIGHLIGHT_UPSERT';
      id?: string | undefined;
      targetResourceId: string;
      originatedOffline: boolean;
      policy: Pick<OfflinePolicyDto, 'policyVersion' | 'contentVersion'>;
      payload: UpsertHighlightRequest;
      session?: OutboxSessionContext | undefined;
    }
  | {
      kind: 'HIGHLIGHT_DELETE';
      id?: string | undefined;
      targetResourceId: string;
      originatedOffline: boolean;
      policy: Pick<OfflinePolicyDto, 'policyVersion' | 'contentVersion'>;
      payload: DeleteHighlightRequest;
      session?: OutboxSessionContext | undefined;
    };

export interface OutboxSessionContext {
  accountId: string;
  firebaseUid: string;
  getIdToken: () => Promise<string | null>;
}

export interface OutboxAccountSummary {
  pendingCount: number;
  sendingCount: number;
  retryCount: number;
  actionRequiredCount: number;
  acknowledgedCount: number;
  unsyncedCount: number;
  lastSyncedAt: string | null;
}

export type OutboxDrainStatus =
  | 'COMPLETED'
  | 'SKIPPED_LOCK_HELD'
  | 'DEFERRED_POLICY_UNREACHABLE'
  | 'NO_ACTIVE_SESSION';

export interface OutboxDrainResult {
  status: OutboxDrainStatus;
  processed: number;
  acknowledged: number;
  retried: number;
  actionRequired: number;
  abortedDueToAccountSwitch: number;
  recoveredSending: number;
}

export interface OutboxLeaseRecord {
  name: string;
  ownerId: string;
  expiresAtMs: number;
  fencingToken: number;
}

export interface AccountSwitchWarning {
  hasUnsynced: boolean;
  unsyncedCount: number;
  message: string | null;
}
