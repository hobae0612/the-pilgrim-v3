import type {
  HighlightDto,
  HighlightFilter,
  HighlightMutationInput,
  HighlightRepository,
  PageRequest,
  PageResult,
} from '@pilgrim/types';
import { getFirestore, type Firestore, type Query } from 'firebase-admin/firestore';
import { AppHttpError } from '../errors.ts';
import { getOrInitFirebaseAdminApp } from '../security/auth-adapter.ts';

export class FirestoreHighlightRepository implements HighlightRepository {
  private readonly db: Firestore;

  constructor(options: { environment: string; firestore?: Firestore | undefined }) {
    if (options.firestore) {
      this.db = options.firestore;
    } else {
      const app = getOrInitFirebaseAdminApp(options.environment);
      this.db = getFirestore(app);
    }
  }

  private col(userId: string) {
    return this.db.collection('users').doc(userId).collection('highlights');
  }

  async list(input: {
    userId: string;
    sort: 'RECENT' | 'CANONICAL';
    filters: HighlightFilter;
    page: PageRequest;
  }): Promise<PageResult<HighlightDto>> {
    const colRef = this.col(input.userId);
    let query: Query = colRef.where('deletedAt', '==', null);

    if (input.filters.bookId) {
      query = query.where('bookId', '==', input.filters.bookId);
    } else if (input.filters.color) {
      query = query.where('color', '==', input.filters.color);
    } else if (input.filters.translationId) {
      query = query.where('translationId', '==', input.filters.translationId);
    } else if (input.filters.sourcePilgrimageId) {
      query = query.where('sourcePilgrimageId', '==', input.filters.sourcePilgrimageId);
    }

    if (input.sort === 'CANONICAL') {
      query = query
        .orderBy('bookOrder', 'asc')
        .orderBy('chapter', 'asc')
        .orderBy('verseOrder', 'asc')
        .orderBy('startOffset', 'asc')
        .orderBy('__name__', 'asc');
    } else {
      query = query.orderBy('createdAt', 'desc').orderBy('__name__', 'desc');
    }

    if (input.page.cursor) {
      const cursorSnap = await colRef.doc(input.page.cursor).get();
      if (cursorSnap.exists) {
        query = query.startAfter(cursorSnap);
      }
    }

    const snap = await query.limit(input.page.limit + 1).get();
    const hasMore = snap.docs.length > input.page.limit;
    const pageDocs = snap.docs.slice(0, input.page.limit);
    const items = pageDocs.map((doc) => doc.data() as HighlightDto);
    const lastDoc = pageDocs[pageDocs.length - 1];

    return {
      items,
      nextCursor: hasMore && lastDoc ? lastDoc.id : null,
    };
  }

  async upsertWithRevision(input: {
    userId: string;
    highlightId: string;
    expectedRevision: number | null;
    payload: HighlightMutationInput;
    nowIso: string;
  }): Promise<{ status: 'OK'; item: HighlightDto } | { status: 'CONFLICT'; current: HighlightDto }> {
    const docRef = this.col(input.userId).doc(input.highlightId);

    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      const current = snap.exists ? (snap.data() as HighlightDto) : null;

      if (input.expectedRevision === null) {
        if (current) {
          return { status: 'CONFLICT', current };
        }
        const created: HighlightDto = {
          id: input.highlightId,
          schemaVersion: 1,
          userId: input.userId,
          translationId: input.payload.translationId,
          contentVersion: input.payload.contentVersion,
          versificationId: input.payload.versificationId,
          bookId: input.payload.bookId,
          bookOrder: input.payload.bookOrder,
          chapter: input.payload.chapter,
          verseStartId: input.payload.verseStartId,
          verseEndId: input.payload.verseEndId,
          verseOrder: input.payload.verseOrder,
          startOffset: input.payload.startOffset,
          endOffset: input.payload.endOffset,
          offsetUnit: input.payload.offsetUnit,
          selectedTextHash: input.payload.selectedTextHash,
          color: input.payload.color,
          ...(input.payload.sourcePilgrimageId !== undefined
            ? { sourcePilgrimageId: input.payload.sourcePilgrimageId }
            : {}),
          createdAt: input.nowIso,
          updatedAt: input.nowIso,
          revision: 1,
          deletedAt: null,
        };
        tx.set(docRef, created);
        return { status: 'OK', item: created };
      }

      if (!current) {
        throw new AppHttpError('HIGHLIGHT_NOT_FOUND', 404, '수정할 하이라이트를 찾을 수 없습니다.');
      }
      if (current.deletedAt != null || current.revision !== input.expectedRevision) {
        return { status: 'CONFLICT', current };
      }

      const updated: HighlightDto = {
        ...current,
        translationId: input.payload.translationId,
        contentVersion: input.payload.contentVersion,
        versificationId: input.payload.versificationId,
        bookId: input.payload.bookId,
        bookOrder: input.payload.bookOrder,
        chapter: input.payload.chapter,
        verseStartId: input.payload.verseStartId,
        verseEndId: input.payload.verseEndId,
        verseOrder: input.payload.verseOrder,
        startOffset: input.payload.startOffset,
        endOffset: input.payload.endOffset,
        offsetUnit: input.payload.offsetUnit,
        selectedTextHash: input.payload.selectedTextHash,
        color: input.payload.color,
        ...(input.payload.sourcePilgrimageId !== undefined
          ? { sourcePilgrimageId: input.payload.sourcePilgrimageId }
          : {}),
        updatedAt: input.nowIso,
        revision: current.revision + 1,
        deletedAt: null,
      };
      tx.set(docRef, updated);
      return { status: 'OK', item: updated };
    });
  }

  async softDelete(input: {
    userId: string;
    highlightId: string;
    expectedRevision: number;
    deletedAt: string;
  }): Promise<{ status: 'DELETED'; revision: number } | { status: 'CONFLICT'; current: HighlightDto }> {
    const docRef = this.col(input.userId).doc(input.highlightId);

    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      if (!snap.exists) {
        throw new AppHttpError('HIGHLIGHT_NOT_FOUND', 404, '삭제할 하이라이트를 찾을 수 없습니다.');
      }
      const current = snap.data() as HighlightDto;
      if (current.deletedAt != null || current.revision !== input.expectedRevision) {
        return { status: 'CONFLICT', current };
      }

      const nextRevision = current.revision + 1;
      tx.update(docRef, {
        deletedAt: input.deletedAt,
        updatedAt: input.deletedAt,
        revision: nextRevision,
      });

      return { status: 'DELETED', revision: nextRevision };
    });
  }
}
