import { randomUUID } from 'node:crypto';
import {
  CANDIDATE_KRV1961_CONTENT_VERSION,
  PROTESTANT_66_CHAPTER_COUNTS,
  type ProgressScheme,
} from '@pilgrim/config';
import {
  completionResultSchema,
  meProgressResponseSchema,
  meResponseSchema,
  pilgrimageListResponseSchema,
} from '@pilgrim/schemas';
import type {
  AccountRepository,
  AuditLogRepository,
  ChurchAndRankingRepository,
  DeletionJobRepository,
  HighlightRepository,
  ReadingRepository,
} from '@pilgrim/types';
import { describe, expect, it } from 'vitest';
import {
  AccountDeletionService,
  type AuthAdapter,
  ChurchRankingService,
  createApp,
} from '../../apps/api/src/app.ts';

export interface RepositoryContractFixture {
  accountRepo: AccountRepository;
  deletionRepo: DeletionJobRepository;
  readingRepo: ReadingRepository;
  highlightRepo: HighlightRepository;
  churchRankingRepo: ChurchAndRankingRepository;
  auditLogRepo: AuditLogRepository;
  authAdapter: AuthAdapter;
  userToken: string;
}

const SINGLE_UNIT_CONTRACT_SCHEME: ProgressScheme = {
  id: 'CONTRACT_1_UNIT',
  canonId: 'PROTESTANT_66',
  chapterCountsByBook: PROTESTANT_66_CHAPTER_COUNTS,
  totalUnits: 1,
};

/**
 * §27.1 / §27.4 DB 비종속 저장소 계약 시험 하네스:
 * InMemory, Firestore, 향후 PostgreSQL 어댑터가 동일한 중복 완료 방지·회차 전환·낙관적 락·탈퇴 제거 계약을 만족하는지 검증한다.
 */
export function runRepositoryContractSuite(
  suiteName: string,
  createFixture: () => Promise<RepositoryContractFixture>,
  options?: { skip?: boolean | undefined },
): void {
  const targetDescribe = options?.skip ? describe.skip : describe;
  targetDescribe(suiteName, () => {
    it('enforces dual idempotency, multi-round pilgrimage transition, optimistic locks, tombstone anti-resurrection, and verified deletion with ranking purge', async () => {
      const fixture = await createFixture();
      const churchRankingService = new ChurchRankingService({
        churchRankingRepo: fixture.churchRankingRepo,
        auditLogRepo: fixture.auditLogRepo,
      });

      const app = createApp({
        environment: 'test',
        authAdapter: fixture.authAdapter,
        accountRepository: fixture.accountRepo,
        deletionJobRepository: fixture.deletionRepo,
        readingRepository: fixture.readingRepo,
        highlightRepository: fixture.highlightRepo,
        churchRankingRepository: fixture.churchRankingRepo,
        auditLogRepository: fixture.auditLogRepo,
        progressScheme: SINGLE_UNIT_CONTRACT_SCHEME,
        pepperKeyRing: { activeVersion: 'v1', keys: { v1: 'contract-pepper-v1' } },
      });

      const authHeaders = {
        Authorization: `Bearer ${fixture.userToken}`,
        'Content-Type': 'application/json',
      };

      // 1. Onboard user
      const meRes = await app.request('/v1/me', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          ageBand: 'AGE_14_PLUS',
          nickname: '계약시험순례자',
          locale: 'ko-KR',
          timezone: 'Asia/Seoul',
          consent: {
            policyVersion: '2026-12-08-v1',
            noticeRef: 'docs/policies/privacy-v1',
            items: {
              serviceTerms: true,
              privacyPolicy: true,
              sensitiveFaithData: true,
              churchRankingOptIn: false,
            },
          },
        }),
      });
      expect(meRes.status).toBe(201);
      const user = meResponseSchema.parse(await meRes.json()).user;
      const round1Id = user.currentPilgrimageId;

      // 2. Dual Idempotency + Round 1 completion (OBA 1 completes 1-unit pilgrimage)
      const event1 = randomUUID();
      const completionBody = {
        eventId: event1,
        pilgrimageId: round1Id,
        translationId: 'KRV1961',
        contentVersion: CANDIDATE_KRV1961_CONTENT_VERSION,
        bookId: 'OBA',
        chapter: 1,
        clientOccurredAt: '2026-12-08T12:00:00.000Z',
        evidence: { activeSeconds: 15, endReached: true },
      };

      const comp1 = await app.request('/v1/chapter-completions', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(completionBody),
      });
      expect(comp1.status).toBe(201);
      expect(completionResultSchema.parse(await comp1.json()).progress.completedCount).toBe(1);

      // Same eventId + same payload -> 200 idempotent replay
      const replaySame = await app.request('/v1/chapter-completions', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(completionBody),
      });
      expect(replaySame.status).toBe(200);
      expect(completionResultSchema.parse(await replaySame.json()).progress.completedCount).toBe(1);

      // Same eventId + different payload -> 409 IDEMPOTENCY_CONFLICT
      const conflictEvent = await app.request('/v1/chapter-completions', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ ...completionBody, bookId: 'JON', chapter: 1 }),
      });
      expect(conflictEvent.status).toBe(409);

      // Different eventId + same unit -> ALREADY_COMPLETED with completedCount unchanged
      const dupChapter = await app.request('/v1/chapter-completions', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ ...completionBody, eventId: randomUUID() }),
      });
      expect(dupChapter.status).toBe(200);
      const dupBody = completionResultSchema.parse(await dupChapter.json());
      expect(dupBody.status).toBe('ALREADY_COMPLETED');
      expect(dupBody.progress.completedCount).toBe(1);

      // 3. Round 1 -> Round 2 transition (Round 2 starts at 0 while Round 1 remains COMPLETED)
      const nextRoundRes = await app.request('/v1/me/pilgrimages/start-next', {
        method: 'POST',
        headers: authHeaders,
      });
      expect(nextRoundRes.status).toBe(201);

      const listPilgRes = await app.request('/v1/me/pilgrimages', { headers: authHeaders });
      const pilgList = pilgrimageListResponseSchema.parse(await listPilgRes.json());
      expect(pilgList.pilgrimages).toHaveLength(2);
      expect(pilgList.currentPilgrimageId).not.toBe(round1Id);

      const round2Progress = meProgressResponseSchema.parse(
        await (await app.request('/v1/me/progress', { headers: authHeaders })).json(),
      );
      expect(round2Progress.progress.completedCount).toBe(0);

      // 4. Optimistic highlight lock + tombstone anti-resurrection
      const hlPayload = {
        translationId: 'KRV1961',
        contentVersion: CANDIDATE_KRV1961_CONTENT_VERSION,
        versificationId: 'KRV1961',
        bookId: 'GEN',
        chapter: 1,
        verseStartId: '1',
        verseEndId: '1',
        startOffset: 0,
        endOffset: 4,
        offsetUnit: 'UTF16_CODE_UNIT',
        selectedTextHash: 'd'.repeat(64),
        color: 'OCHRE',
      };
      const putHl = await app.request('/v1/me/highlights/hl-contract-1', {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ expectedRevision: null, payload: hlPayload }),
      });
      expect(putHl.status).toBe(200);

      // Stale revision PUT -> 409
      const staleHl = await app.request('/v1/me/highlights/hl-contract-1', {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ expectedRevision: 0, payload: hlPayload }),
      });
      expect(staleHl.status).toBe(409);

      // Soft delete -> subsequent stale update cannot resurrect tombstone
      const delHl = await app.request('/v1/me/highlights/hl-contract-1', {
        method: 'DELETE',
        headers: authHeaders,
        body: JSON.stringify({ expectedRevision: 1 }),
      });
      expect(delHl.status).toBe(200);

      const resurrectTry = await app.request('/v1/me/highlights/hl-contract-1', {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ expectedRevision: 1, payload: hlPayload }),
      });
      expect(resurrectTry.status).toBe(409);

      // 5. Church link & deletion purge contract
      await app.request('/v1/me/church', {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ churchId: 'seoul-dawn-gate', rankingOptIn: true }),
      });
      expect((await fixture.churchRankingRepo.getMembership(user.id))?.churchId).toBe(
        'seoul-dawn-gate',
      );

      const delReq = await app.request('/v1/me/deletion-requests', {
        method: 'POST',
        headers: authHeaders,
      });
      expect(delReq.status).toBe(202);

      const deletionService = new AccountDeletionService({
        deletionRepo: fixture.deletionRepo,
        authAdapter: fixture.authAdapter,
        auditLogRepo: fixture.auditLogRepo,
        purgeRankingLinks: (targetUserId) => churchRankingService.purgeUserRankingLinks(targetUserId),
      });
      const batch = await deletionService.runDueBatch('contract-worker', 'req-contract', 20);
      expect(batch.find((r) => r.userId === user.id)?.finalStatus).toBe('COMPLETE');

      expect(await fixture.deletionRepo.verifyUserPurged(user.id)).toEqual({
        clean: true,
        remainingPaths: [],
      });
      expect(await fixture.churchRankingRepo.getMembership(user.id)).toBeNull();
    });
  });
}
