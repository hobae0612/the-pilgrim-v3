import { randomUUID } from 'node:crypto';
import { PROTESTANT_66_CHAPTER_COUNTS, buildProgressScheme } from '@pilgrim/config';
import {
  highlightListResponseSchema,
  meInventoryResponseSchema,
  meResponseSchema,
  pilgrimageListResponseSchema,
} from '@pilgrim/schemas';
import type { ItemCatalogEntry } from '@pilgrim/types';
import { describe, expect, it } from 'vitest';
import {
  AppHttpError,
  type AuthAdapter,
  InMemoryAccountAndDeletionRepository,
  InMemoryHighlightRepository,
  InMemoryReadingRepository,
  createApp,
} from '../../apps/api/src/app.ts';
import type {
  AuthProviderUserRecord,
  VerifiedAuthToken,
  VerifiedGoogleOAuthToken,
} from '../../apps/api/src/security/auth-adapter.ts';

class TestAuthAdapter implements AuthAdapter {
  private readonly tokens = new Map<string, string>();

  bindToken(token: string, uid: string) {
    this.tokens.set(token, uid);
  }

  async verifyIdToken(idToken: string): Promise<VerifiedAuthToken> {
    const uid = this.tokens.get(idToken);
    if (!uid) {
      throw new AppHttpError('INVALID_AUTH_TOKEN', 401, 'Invalid token');
    }
    return {
      uid,
      signInProvider: 'anonymous',
      authTimeSec: Math.floor(Date.now() / 1000),
      firebaseIdentities: {},
    };
  }

  async verifyAppCheckToken(): Promise<void> {}
  async verifyGoogleOAuthIdToken(): Promise<VerifiedGoogleOAuthToken> {
    throw new Error('UNUSED');
  }
  async getUserRecord(uid: string): Promise<AuthProviderUserRecord> {
    return { uid, disabled: false, providerIds: [], creationTimeMs: Date.now() };
  }
  async revokeRefreshTokens(): Promise<void> {}
  async disableUser(): Promise<void> {}
  async deleteUser(): Promise<void> {}
}

async function onboardUser(app: ReturnType<typeof createApp>, token: string) {
  const res = await app.request('/v1/me', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ageBand: 'AGE_14_PLUS',
      nickname: '바나바',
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
  expect(res.status).toBe(201);
  return meResponseSchema.parse(await res.json()).user;
}

describe('P6 highlights sync, sort/pagination, multi-round pilgrimages, equip & backfill', () => {
  it('supports highlight CRUD with revision conflict, tombstone anti-resurrection, sorting & cursor pagination', async () => {
    let clockMs = Date.parse('2026-12-08T05:00:00.000Z');
    const authAdapter = new TestAuthAdapter();
    authAdapter.bindToken('tok-hl', 'fb-hl');
    const accountRepo = new InMemoryAccountAndDeletionRepository();
    const readingRepo = new InMemoryReadingRepository(accountRepo);
    const highlightRepo = new InMemoryHighlightRepository();

    const app = createApp({
      environment: 'test',
      authAdapter,
      accountRepository: accountRepo,
      deletionJobRepository: accountRepo,
      readingRepository: readingRepo,
      highlightRepository: highlightRepo,
      now: () => new Date(clockMs),
    });

    const user = await onboardUser(app, 'tok-hl');

    const createHighlight = (
      id: string,
      opts: {
        bookId: 'GEN' | 'JON' | 'REV';
        chapter: number;
        color: 'OCHRE' | 'LEAF' | 'SKY' | 'STONE';
        expectedRevision?: number | null;
      },
    ) => {
      clockMs += 1000;
      return app.request(`/v1/me/highlights/${id}`, {
        method: 'PUT',
        headers: { Authorization: 'Bearer tok-hl', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expectedRevision: opts.expectedRevision ?? null,
          payload: {
            translationId: 'KRV1961',
            contentVersion: 'candidate-1',
            versificationId: 'obs-1',
            bookId: opts.bookId,
            chapter: opts.chapter,
            verseStartId: '1',
            verseEndId: '1',
            startOffset: 0,
            endOffset: 10,
            offsetUnit: 'UTF16_CODE_UNIT',
            selectedTextHash: 'a'.repeat(64),
            color: opts.color,
            sourcePilgrimageId: user.currentPilgrimageId,
          },
        }),
      });
    };

    expect((await createHighlight('hl-rev', { bookId: 'REV', chapter: 1, color: 'SKY' })).status).toBe(200);
    expect((await createHighlight('hl-gen', { bookId: 'GEN', chapter: 1, color: 'OCHRE' })).status).toBe(200);
    expect((await createHighlight('hl-jon', { bookId: 'JON', chapter: 2, color: 'OCHRE' })).status).toBe(200);

    // Update hl-gen with correct revision 1 -> revision 2
    const updateOk = await createHighlight('hl-gen', {
      bookId: 'GEN',
      chapter: 1,
      color: 'LEAF',
      expectedRevision: 1,
    });
    expect(updateOk.status).toBe(200);

    // Stale expectedRevision 1 -> 409 SYNC_CONFLICT
    const staleUpdate = await createHighlight('hl-gen', {
      bookId: 'GEN',
      chapter: 1,
      color: 'STONE',
      expectedRevision: 1,
    });
    expect(staleUpdate.status).toBe(409);

    // Soft-delete hl-jon at revision 1 -> tombstone blocks resurrection even with expectedRevision: null!
    const delRes = await app.request('/v1/me/highlights/hl-jon', {
      method: 'DELETE',
      headers: { Authorization: 'Bearer tok-hl', 'Content-Type': 'application/json' },
      body: JSON.stringify({ expectedRevision: 1 }),
    });
    expect(delRes.status).toBe(200);

    const resurrectAttempt = await createHighlight('hl-jon', {
      bookId: 'JON',
      chapter: 2,
      color: 'OCHRE',
      expectedRevision: null,
    });
    expect(resurrectAttempt.status).toBe(409);

    // RECENT pagination limit=1 -> page 1 returns hl-gen (latest created? hl-gen was created 2nd, createdAt stays 2nd; hl-rev 1st)
    const page1Res = await app.request('/v1/me/highlights?sort=RECENT&limit=1', {
      headers: { Authorization: 'Bearer tok-hl' },
    });
    const page1 = highlightListResponseSchema.parse(await page1Res.json());
    expect(page1.items.map((i) => i.id)).toEqual(['hl-gen']);
    expect(page1.nextCursor).toBeTruthy();

    const page2Res = await app.request(
      `/v1/me/highlights?sort=RECENT&limit=1&cursor=${encodeURIComponent(page1.nextCursor ?? '')}`,
      { headers: { Authorization: 'Bearer tok-hl' } },
    );
    const page2 = highlightListResponseSchema.parse(await page2Res.json());
    expect(page2.items.map((i) => i.id)).toEqual(['hl-rev']);
    expect(page2.nextCursor).toBeNull(); // no empty trailing page + nextCursor!

    // CANONICAL order: GEN (bookOrder 1) before REV (bookOrder 66)
    const canonRes = await app.request('/v1/me/highlights?sort=CANONICAL', {
      headers: { Authorization: 'Bearer tok-hl' },
    });
    const canon = highlightListResponseSchema.parse(await canonRes.json());
    expect(canon.items.map((i) => i.id)).toEqual(['hl-gen', 'hl-rev']);

    // Filter combination (CANONICAL + filter rejected; RECENT + single filter works)
    const filteredRes = await app.request('/v1/me/highlights?sort=RECENT&color=LEAF', {
      headers: { Authorization: 'Bearer tok-hl' },
    });
    const filtered = highlightListResponseSchema.parse(await filteredRes.json());
    expect(filtered.items.map((i) => i.id)).toEqual(['hl-gen']);

    const badCombo = await app.request('/v1/me/highlights?sort=CANONICAL&color=LEAF', {
      headers: { Authorization: 'Bearer tok-hl' },
    });
    expect(badCombo.status).toBe(400);
  });

  it('completes pilgrimage, starts round 2 with TRIMMED item upgrade, swaps equipped slots, and idempotently backfills', async () => {
    const fixedDate = new Date('2026-12-08T06:00:00.000Z');
    const authAdapter = new TestAuthAdapter();
    authAdapter.bindToken('tok-pilg', 'fb-pilg');
    const accountRepo = new InMemoryAccountAndDeletionRepository();
    const readingRepo = new InMemoryReadingRepository(accountRepo);

    // Mini 2-chapter scheme (OBA=1, PHM=1 -> totalUnits=2) + later JON-like test via OBA + JON?
    // Wait: let's use OBA: 1, EXO: 1 (totalUnits=2) in test scheme so EXO gives MOSES_STAFF and OBA gives seal!
    const miniScheme = buildProgressScheme('MINI_TEST', 'PROTESTANT_66', {
      ...PROTESTANT_66_CHAPTER_COUNTS,
      OBA: 1,
      EXO: 1,
    });
    // Set totalUnits = 2 manually on scheme copy for rapid full-pilgrimage completion test
    const testScheme = { ...miniScheme, totalUnits: 2 };

    const app = createApp({
      environment: 'test',
      authAdapter,
      accountRepository: accountRepo,
      deletionJobRepository: accountRepo,
      readingRepository: readingRepo,
      progressScheme: testScheme,
      now: () => fixedDate,
    });

    const user = await onboardUser(app, 'tok-pilg');
    const p1Id = user.currentPilgrimageId;

    // Cannot start round 2 while round 1 is still ACTIVE
    const earlyNext = await app.request('/v1/me/pilgrimages/start-next', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-pilg' },
    });
    expect(earlyNext.status).toBe(409);

    // Complete OBA 1 & EXO 1 in round 1
    for (const bookId of ['OBA', 'EXO'] as const) {
      const res = await app.request('/v1/chapter-completions', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok-pilg', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventId: randomUUID(),
          pilgrimageId: p1Id,
          translationId: 'KRV1961',
          contentVersion: 'candidate-1',
          bookId,
          chapter: 1,
          clientOccurredAt: fixedDate.toISOString(),
          evidence: { activeSeconds: 10, endReached: true },
        }),
      });
      expect(res.status).toBe(201);
    }

    // Now start round 2!
    const nextRes = await app.request('/v1/me/pilgrimages/start-next', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-pilg' },
    });
    expect(nextRes.status).toBe(201);

    const listRes = await app.request('/v1/me/pilgrimages', {
      headers: { Authorization: 'Bearer tok-pilg' },
    });
    const pilgList = pilgrimageListResponseSchema.parse(await listRes.json());
    expect(pilgList.pilgrimages).toHaveLength(2);
    expect(pilgList.pilgrimages[0]?.status).toBe('COMPLETED');
    expect(pilgList.pilgrimages[1]?.status).toBe('ACTIVE');
    const p2Id = pilgList.currentPilgrimageId;

    // Equip MOSES_STAFF (STAFF slot) -> level stays 1, equippedSlot = 'STAFF'
    const equipRes = await app.request('/v1/me/inventory/MOSES_STAFF/equip', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer tok-pilg', 'Content-Type': 'application/json' },
      body: JSON.stringify({ equipped: true }),
    });
    expect(equipRes.status).toBe(200);

    // Unowned item MAT_MOUNTAIN_STAFF -> 404 ITEM_NOT_OWNED
    const unownedEquip = await app.request('/v1/me/inventory/MAT_MOUNTAIN_STAFF/equip', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer tok-pilg', 'Content-Type': 'application/json' },
      body: JSON.stringify({ equipped: true }),
    });
    expect(unownedEquip.status).toBe(404);

    // Complete EXO 1 again in round 2 -> MOSES_STAFF upgrades to level 2 / TRIMMED while staying equipped!
    const exoRound2 = await app.request('/v1/chapter-completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-pilg', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId: randomUUID(),
        pilgrimageId: p2Id,
        translationId: 'KRV1961',
        contentVersion: 'candidate-1',
        bookId: 'EXO',
        chapter: 1,
        clientOccurredAt: fixedDate.toISOString(),
        evidence: { activeSeconds: 10, endReached: true },
      }),
    });
    expect(exoRound2.status).toBe(201);

    const invAfterR2 = meInventoryResponseSchema.parse(
      await (await app.request('/v1/me/inventory', { headers: { Authorization: 'Bearer tok-pilg' } })).json(),
    );
    const staff = invAfterR2.items.find((i) => i.itemId === 'MOSES_STAFF');
    expect(staff?.level).toBe(2);
    expect(staff?.cosmeticVariant).toBe('TRIMMED');
    expect(staff?.equippedSlot).toBe('STAFF');

    // Simulate adding a new catalog item for OBA -> idempotent backfill grants once, 0 duplicates on retry
    const expandedCatalog: ItemCatalogEntry[] = [
      {
        id: 'OBA_WATCH_CLOAK',
        sourceBookId: 'OBA',
        slot: 'CLOAK_BAG',
        nameKo: '오바댜 파수 망토',
        descriptionKo: '소급 지급 테스트 장비',
      },
    ];
    const bf1 = await readingRepo.backfillRewardsFromLedger({
      userId: user.id,
      catalog: expandedCatalog,
      nowIso: fixedDate.toISOString(),
    });
    expect(bf1.granted).toHaveLength(1);
    expect(bf1.granted[0]?.itemId).toBe('OBA_WATCH_CLOAK');

    const bf2 = await readingRepo.backfillRewardsFromLedger({
      userId: user.id,
      catalog: expandedCatalog,
      nowIso: fixedDate.toISOString(),
    });
    expect(bf2.granted).toHaveLength(0);
    expect(bf2.skippedExisting).toBe(1);
  });
});
