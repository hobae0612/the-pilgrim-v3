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
  FirebaseAdminAuthAdapter,
  FirestoreAccountAndDeletionRepository,
  FirestoreHighlightRepository,
  FirestoreReadingRepository,
  createApp,
} from '../../apps/api/src/app.ts';

const AUTH_EMULATOR = process.env['FIREBASE_AUTH_EMULATOR_HOST'];
const FIRESTORE_EMULATOR = process.env['FIRESTORE_EMULATOR_HOST'];
const HAS_EMULATORS = Boolean(AUTH_EMULATOR && FIRESTORE_EMULATOR);

async function signUpAnonymousInEmulator(): Promise<{ uid: string; idToken: string }> {
  const res = await fetch(
    `http://${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-api-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ returnSecureToken: true }),
    },
  );
  if (!res.ok) {
    throw new Error(`EMULATOR_ANON_SIGNUP_FAILED: ${res.status}`);
  }
  const json = (await res.json()) as { localId: string; idToken: string };
  return { uid: json.localId, idToken: json.idToken };
}

describe.runIf(HAS_EMULATORS)('P6 Firestore Emulator composite highlight indexes & multi-round rewards', () => {
  it('queries all 6 composite highlight indexes cleanly and blocks tombstone resurrection', async () => {
    let clockMs = Date.parse('2026-12-08T05:00:00.000Z');
    const authAdapter = new FirebaseAdminAuthAdapter({
      environment: 'test',
      enforceAppCheck: false,
    });
    const accountRepo = new FirestoreAccountAndDeletionRepository({ environment: 'test' });
    const readingRepo = new FirestoreReadingRepository({ environment: 'test' });
    const highlightRepo = new FirestoreHighlightRepository({ environment: 'test' });

    const app = createApp({
      environment: 'test',
      authAdapter,
      accountRepository: accountRepo,
      deletionJobRepository: accountRepo,
      readingRepository: readingRepo,
      highlightRepository: highlightRepo,
      now: () => new Date(clockMs),
    });

    const userAuth = await signUpAnonymousInEmulator();
    const createMe = await app.request('/v1/me', {
      method: 'POST',
      headers: { Authorization: `Bearer ${userAuth.idToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ageBand: 'AGE_14_PLUS',
        nickname: '하이라이트순례자',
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
    const me = meResponseSchema.parse(await createMe.json());

    const upsert = (id: string, bookId: 'GEN' | 'JON' | 'REV', color: 'OCHRE' | 'LEAF' | 'SKY') => {
      clockMs += 1000;
      return app.request(`/v1/me/highlights/${id}`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${userAuth.idToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expectedRevision: null,
          payload: {
            translationId: 'KRV1961',
            contentVersion: 'candidate-f732',
            versificationId: 'obs-1',
            bookId,
            chapter: 1,
            verseStartId: '1',
            verseEndId: '1',
            startOffset: 0,
            endOffset: 5,
            offsetUnit: 'UTF16_CODE_UNIT',
            selectedTextHash: 'b'.repeat(64),
            color,
            sourcePilgrimageId: me.user.currentPilgrimageId,
          },
        }),
      });
    };

    expect((await upsert('emu-rev', 'REV', 'SKY')).status).toBe(200);
    expect((await upsert('emu-gen', 'GEN', 'OCHRE')).status).toBe(200);
    expect((await upsert('emu-jon', 'JON', 'LEAF')).status).toBe(200);

    // Delete emu-jon and confirm tombstone prevents re-creation
    expect(
      (
        await app.request('/v1/me/highlights/emu-jon', {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${userAuth.idToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ expectedRevision: 1 }),
        })
      ).status,
    ).toBe(200);

    expect((await upsert('emu-jon', 'JON', 'LEAF')).status).toBe(409);

    // Test all 6 composite index query variants
    const recentPage1 = highlightListResponseSchema.parse(
      await (
        await app.request('/v1/me/highlights?sort=RECENT&limit=1', {
          headers: { Authorization: `Bearer ${userAuth.idToken}` },
        })
      ).json(),
    );
    expect(recentPage1.items.map((i) => i.id)).toEqual(['emu-gen']);
    expect(recentPage1.nextCursor).toBe('emu-gen');

    const recentPage2 = highlightListResponseSchema.parse(
      await (
        await app.request(`/v1/me/highlights?sort=RECENT&limit=1&cursor=emu-gen`, {
          headers: { Authorization: `Bearer ${userAuth.idToken}` },
        })
      ).json(),
    );
    expect(recentPage2.items.map((i) => i.id)).toEqual(['emu-rev']);
    expect(recentPage2.nextCursor).toBeNull();

    const canonical = highlightListResponseSchema.parse(
      await (
        await app.request('/v1/me/highlights?sort=CANONICAL', {
          headers: { Authorization: `Bearer ${userAuth.idToken}` },
        })
      ).json(),
    );
    expect(canonical.items.map((i) => i.id)).toEqual(['emu-gen', 'emu-rev']);

    const byBook = highlightListResponseSchema.parse(
      await (
        await app.request('/v1/me/highlights?sort=RECENT&bookId=REV', {
          headers: { Authorization: `Bearer ${userAuth.idToken}` },
        })
      ).json(),
    );
    expect(byBook.items.map((i) => i.id)).toEqual(['emu-rev']);

    const byColor = highlightListResponseSchema.parse(
      await (
        await app.request('/v1/me/highlights?sort=RECENT&color=OCHRE', {
          headers: { Authorization: `Bearer ${userAuth.idToken}` },
        })
      ).json(),
    );
    expect(byColor.items.map((i) => i.id)).toEqual(['emu-gen']);

    const byTrans = highlightListResponseSchema.parse(
      await (
        await app.request('/v1/me/highlights?sort=RECENT&translationId=KRV1961', {
          headers: { Authorization: `Bearer ${userAuth.idToken}` },
        })
      ).json(),
    );
    expect(byTrans.items).toHaveLength(2);

    const byPilg = highlightListResponseSchema.parse(
      await (
        await app.request(
          `/v1/me/highlights?sort=RECENT&sourcePilgrimageId=${encodeURIComponent(me.user.currentPilgrimageId)}`,
          { headers: { Authorization: `Bearer ${userAuth.idToken}` } },
        )
      ).json(),
    );
    expect(byPilg.items).toHaveLength(2);
  });

  it('transitions pilgrimages, upgrades equipped gear on round 2, and executes idempotent backfill in Firestore', async () => {
    const fixedDate = new Date('2026-12-08T07:00:00.000Z');
    const authAdapter = new FirebaseAdminAuthAdapter({
      environment: 'test',
      enforceAppCheck: false,
    });
    const accountRepo = new FirestoreAccountAndDeletionRepository({ environment: 'test' });
    const readingRepo = new FirestoreReadingRepository({ environment: 'test' });
    const highlightRepo = new FirestoreHighlightRepository({ environment: 'test' });

    const testScheme = {
      ...buildProgressScheme('MINI_EMU', 'PROTESTANT_66', {
        ...PROTESTANT_66_CHAPTER_COUNTS,
        OBA: 1,
        EXO: 1,
      }),
      totalUnits: 2,
    };

    const app = createApp({
      environment: 'test',
      authAdapter,
      accountRepository: accountRepo,
      deletionJobRepository: accountRepo,
      readingRepository: readingRepo,
      highlightRepository: highlightRepo,
      progressScheme: testScheme,
      now: () => fixedDate,
    });

    const userAuth = await signUpAnonymousInEmulator();
    const me = meResponseSchema.parse(
      await (
        await app.request('/v1/me', {
          method: 'POST',
          headers: { Authorization: `Bearer ${userAuth.idToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ageBand: 'AGE_14_PLUS',
            nickname: '계승순례자',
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
        })
      ).json(),
    );

    const p1 = me.user.currentPilgrimageId;
    for (const bookId of ['OBA', 'EXO'] as const) {
      expect(
        (
          await app.request('/v1/chapter-completions', {
            method: 'POST',
            headers: { Authorization: `Bearer ${userAuth.idToken}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              eventId: randomUUID(),
              pilgrimageId: p1,
              translationId: 'KRV1961',
              contentVersion: 'candidate-f732',
              bookId,
              chapter: 1,
              clientOccurredAt: fixedDate.toISOString(),
              evidence: { activeSeconds: 10, endReached: true },
            }),
          })
        ).status,
      ).toBe(201);
    }

    expect(
      (
        await app.request('/v1/me/inventory/MOSES_STAFF/equip', {
          method: 'PATCH',
          headers: { Authorization: `Bearer ${userAuth.idToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ equipped: true }),
        })
      ).status,
    ).toBe(200);

    expect(
      (
        await app.request('/v1/me/pilgrimages/start-next', {
          method: 'POST',
          headers: { Authorization: `Bearer ${userAuth.idToken}` },
        })
      ).status,
    ).toBe(201);

    const pilgList = pilgrimageListResponseSchema.parse(
      await (
        await app.request('/v1/me/pilgrimages', {
          headers: { Authorization: `Bearer ${userAuth.idToken}` },
        })
      ).json(),
    );
    expect(pilgList.pilgrimages).toHaveLength(2);
    const p2 = pilgList.currentPilgrimageId;

    expect(
      (
        await app.request('/v1/chapter-completions', {
          method: 'POST',
          headers: { Authorization: `Bearer ${userAuth.idToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            eventId: randomUUID(),
            pilgrimageId: p2,
            translationId: 'KRV1961',
            contentVersion: 'candidate-f732',
            bookId: 'EXO',
            chapter: 1,
            clientOccurredAt: fixedDate.toISOString(),
            evidence: { activeSeconds: 10, endReached: true },
          }),
        })
      ).status,
    ).toBe(201);

    const inv = meInventoryResponseSchema.parse(
      await (
        await app.request('/v1/me/inventory', {
          headers: { Authorization: `Bearer ${userAuth.idToken}` },
        })
      ).json(),
    );
    const staff = inv.items.find((i) => i.itemId === 'MOSES_STAFF');
    expect(staff?.level).toBe(2);
    expect(staff?.cosmeticVariant).toBe('TRIMMED');
    expect(staff?.equippedSlot).toBe('STAFF');

    const newCatalog: ItemCatalogEntry[] = [
      {
        id: 'OBA_WATCH_CLOAK',
        sourceBookId: 'OBA',
        slot: 'CLOAK_BAG',
        nameKo: '오바댜 파수 망토',
        descriptionKo: '소급 지급 테스트 장비',
      },
    ];
    const bf1 = await readingRepo.backfillRewardsFromLedger({
      userId: me.user.id,
      catalog: newCatalog,
      nowIso: fixedDate.toISOString(),
    });
    expect(bf1.granted).toHaveLength(1);
    const bf2 = await readingRepo.backfillRewardsFromLedger({
      userId: me.user.id,
      catalog: newCatalog,
      nowIso: fixedDate.toISOString(),
    });
    expect(bf2.granted).toHaveLength(0);
    expect(bf2.skippedExisting).toBe(1);
  });
});
