import type { ArchiveEventRecordDto, ArchiveManifestDto } from '@pilgrim/types';
import { sha256Hex } from '../security/recovery-crypto.ts';

export interface ArchiveBundle {
  manifest: ArchiveManifestDto;
  events: ArchiveEventRecordDto[];
}

export interface BuildArchiveBundleInput {
  archiveId: string;
  periodStartIso: string;
  periodEndIso: string;
  events: readonly ArchiveEventRecordDto[];
  restorePath: string;
  deletedTombstoneUserIds?: ReadonlySet<string> | undefined;
  nowIso?: string | undefined;
}

/**
 * §27.3 비공개 장기 Archive 매니페스트 및 삭제 정책 준수 계층:
 * - `userId`, 기간, `schemaVersion`, 이벤트 수, 해시, 생성 시각, 복원 경로를 기록한다.
 * - Archive는 삭제 정책의 예외가 아니며 탈퇴 사용자 이벤트는 즉시 제외·정리한다.
 */
export class ArchiveService {
  buildArchiveBundle(input: BuildArchiveBundleInput): ArchiveBundle {
    const tombstoneSet = input.deletedTombstoneUserIds ?? new Set<string>();
    const excludedUsers = new Set<string>();
    const retained: ArchiveEventRecordDto[] = [];

    for (const ev of input.events) {
      if (tombstoneSet.has(ev.userId)) {
        excludedUsers.add(ev.userId);
        continue;
      }
      retained.push({ ...ev });
    }

    retained.sort(
      (a, b) =>
        a.userId.localeCompare(b.userId) ||
        a.acceptedAt.localeCompare(b.acceptedAt) ||
        a.eventId.localeCompare(b.eventId),
    );

    const first = retained[0];
    const last = retained[retained.length - 1];
    const contentSha256 = sha256Hex(JSON.stringify(retained));
    const createdAt = input.nowIso ?? new Date().toISOString();

    const manifest: ArchiveManifestDto = {
      schemaVersion: 1,
      archiveId: input.archiveId,
      userIdRange: {
        fromUserId: first ? first.userId : null,
        toUserId: last ? last.userId : null,
      },
      periodStartIso: input.periodStartIso,
      periodEndIso: input.periodEndIso,
      eventCount: retained.length,
      contentSha256,
      createdAt,
      restorePath: input.restorePath,
      excludedDeletedUsersCount: excludedUsers.size,
    };

    return { manifest, events: retained };
  }

  verifyArchiveBundleIntegrity(bundle: ArchiveBundle): { valid: boolean; reason?: string } {
    if (bundle.events.length !== bundle.manifest.eventCount) {
      return {
        valid: false,
        reason: `EVENT_COUNT_MISMATCH: expected ${bundle.manifest.eventCount}, got ${bundle.events.length}`,
      };
    }
    const actualSha256 = sha256Hex(JSON.stringify(bundle.events));
    if (actualSha256 !== bundle.manifest.contentSha256) {
      return {
        valid: false,
        reason: 'CONTENT_HASH_MISMATCH',
      };
    }
    return { valid: true };
  }

  purgeUserFromArchiveBundle(
    bundle: ArchiveBundle,
    userId: string,
    nowIso: string,
  ): { bundle: ArchiveBundle; removedCount: number } {
    const kept = bundle.events.filter((ev) => ev.userId !== userId);
    const removedCount = bundle.events.length - kept.length;
    if (removedCount === 0) {
      return { bundle, removedCount: 0 };
    }

    const first = kept[0];
    const last = kept[kept.length - 1];
    const updatedManifest: ArchiveManifestDto = {
      ...bundle.manifest,
      userIdRange: {
        fromUserId: first ? first.userId : null,
        toUserId: last ? last.userId : null,
      },
      eventCount: kept.length,
      contentSha256: sha256Hex(JSON.stringify(kept)),
      createdAt: nowIso,
      excludedDeletedUsersCount: bundle.manifest.excludedDeletedUsersCount + 1,
    };

    return {
      bundle: {
        manifest: updatedManifest,
        events: kept,
      },
      removedCount,
    };
  }
}
