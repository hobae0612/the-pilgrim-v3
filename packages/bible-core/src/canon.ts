import type { BookId } from '@pilgrim/types';

export interface CanonBookMeta {
  order: number;
  bookId: BookId;
  shortKo: string;
  nameKo: string;
  testament: 'OT' | 'NT';
}

export const PROTESTANT_66_BOOKS: readonly CanonBookMeta[] = [
  { order: 1, bookId: 'GEN', shortKo: '창', nameKo: '창세기', testament: 'OT' },
  { order: 2, bookId: 'EXO', shortKo: '출', nameKo: '출애굽기', testament: 'OT' },
  { order: 3, bookId: 'LEV', shortKo: '레', nameKo: '레위기', testament: 'OT' },
  { order: 4, bookId: 'NUM', shortKo: '민', nameKo: '민수기', testament: 'OT' },
  { order: 5, bookId: 'DEU', shortKo: '신', nameKo: '신명기', testament: 'OT' },
  { order: 6, bookId: 'JOS', shortKo: '수', nameKo: '여호수아', testament: 'OT' },
  { order: 7, bookId: 'JDG', shortKo: '삿', nameKo: '사사기', testament: 'OT' },
  { order: 8, bookId: 'RUT', shortKo: '룻', nameKo: '룻기', testament: 'OT' },
  { order: 9, bookId: '1SA', shortKo: '삼상', nameKo: '사무엘상', testament: 'OT' },
  { order: 10, bookId: '2SA', shortKo: '삼하', nameKo: '사무엘하', testament: 'OT' },
  { order: 11, bookId: '1KI', shortKo: '왕상', nameKo: '열왕기상', testament: 'OT' },
  { order: 12, bookId: '2KI', shortKo: '왕하', nameKo: '열왕기하', testament: 'OT' },
  { order: 13, bookId: '1CH', shortKo: '대상', nameKo: '역대상', testament: 'OT' },
  { order: 14, bookId: '2CH', shortKo: '대하', nameKo: '역대하', testament: 'OT' },
  { order: 15, bookId: 'EZR', shortKo: '스', nameKo: '에스라', testament: 'OT' },
  { order: 16, bookId: 'NEH', shortKo: '느', nameKo: '느헤미야', testament: 'OT' },
  { order: 17, bookId: 'EST', shortKo: '에', nameKo: '에스더', testament: 'OT' },
  { order: 18, bookId: 'JOB', shortKo: '욥', nameKo: '욥기', testament: 'OT' },
  { order: 19, bookId: 'PSA', shortKo: '시', nameKo: '시편', testament: 'OT' },
  { order: 20, bookId: 'PRO', shortKo: '잠', nameKo: '잠언', testament: 'OT' },
  { order: 21, bookId: 'ECC', shortKo: '전', nameKo: '전도서', testament: 'OT' },
  { order: 22, bookId: 'SNG', shortKo: '아', nameKo: '아가', testament: 'OT' },
  { order: 23, bookId: 'ISA', shortKo: '사', nameKo: '이사야', testament: 'OT' },
  { order: 24, bookId: 'JER', shortKo: '렘', nameKo: '예레미야', testament: 'OT' },
  { order: 25, bookId: 'LAM', shortKo: '애', nameKo: '예레미야애가', testament: 'OT' },
  { order: 26, bookId: 'EZK', shortKo: '겔', nameKo: '에스겔', testament: 'OT' },
  { order: 27, bookId: 'DAN', shortKo: '단', nameKo: '다니엘', testament: 'OT' },
  { order: 28, bookId: 'HOS', shortKo: '호', nameKo: '호세아', testament: 'OT' },
  { order: 29, bookId: 'JOL', shortKo: '욜', nameKo: '요엘', testament: 'OT' },
  { order: 30, bookId: 'AMO', shortKo: '암', nameKo: '아모스', testament: 'OT' },
  { order: 31, bookId: 'OBA', shortKo: '옵', nameKo: '오바댜', testament: 'OT' },
  { order: 32, bookId: 'JON', shortKo: '욘', nameKo: '요나', testament: 'OT' },
  { order: 33, bookId: 'MIC', shortKo: '미', nameKo: '미가', testament: 'OT' },
  { order: 34, bookId: 'NAM', shortKo: '나', nameKo: '나훔', testament: 'OT' },
  { order: 35, bookId: 'HAB', shortKo: '합', nameKo: '하박국', testament: 'OT' },
  { order: 36, bookId: 'ZEP', shortKo: '습', nameKo: '스바냐', testament: 'OT' },
  { order: 37, bookId: 'HAG', shortKo: '학', nameKo: '학개', testament: 'OT' },
  { order: 38, bookId: 'ZEC', shortKo: '슥', nameKo: '스가랴', testament: 'OT' },
  { order: 39, bookId: 'MAL', shortKo: '말', nameKo: '말라기', testament: 'OT' },
  { order: 40, bookId: 'MAT', shortKo: '마', nameKo: '마태복음', testament: 'NT' },
  { order: 41, bookId: 'MRK', shortKo: '막', nameKo: '마가복음', testament: 'NT' },
  { order: 42, bookId: 'LUK', shortKo: '눅', nameKo: '누가복음', testament: 'NT' },
  { order: 43, bookId: 'JHN', shortKo: '요', nameKo: '요한복음', testament: 'NT' },
  { order: 44, bookId: 'ACT', shortKo: '행', nameKo: '사도행전', testament: 'NT' },
  { order: 45, bookId: 'ROM', shortKo: '롬', nameKo: '로마서', testament: 'NT' },
  { order: 46, bookId: '1CO', shortKo: '고전', nameKo: '고린도전서', testament: 'NT' },
  { order: 47, bookId: '2CO', shortKo: '고후', nameKo: '고린도후서', testament: 'NT' },
  { order: 48, bookId: 'GAL', shortKo: '갈', nameKo: '갈라디아서', testament: 'NT' },
  { order: 49, bookId: 'EPH', shortKo: '엡', nameKo: '에베소서', testament: 'NT' },
  { order: 50, bookId: 'PHP', shortKo: '빌', nameKo: '빌립보서', testament: 'NT' },
  { order: 51, bookId: 'COL', shortKo: '골', nameKo: '골로새서', testament: 'NT' },
  { order: 52, bookId: '1TH', shortKo: '살전', nameKo: '데살로니가전서', testament: 'NT' },
  { order: 53, bookId: '2TH', shortKo: '살후', nameKo: '데살로니가후서', testament: 'NT' },
  { order: 54, bookId: '1TI', shortKo: '딤전', nameKo: '디모데전서', testament: 'NT' },
  { order: 55, bookId: '2TI', shortKo: '딤후', nameKo: '디모데후서', testament: 'NT' },
  { order: 56, bookId: 'TIT', shortKo: '딛', nameKo: '디도서', testament: 'NT' },
  { order: 57, bookId: 'PHM', shortKo: '몬', nameKo: '빌레몬서', testament: 'NT' },
  { order: 58, bookId: 'HEB', shortKo: '히', nameKo: '히브리서', testament: 'NT' },
  { order: 59, bookId: 'JAS', shortKo: '약', nameKo: '야고보서', testament: 'NT' },
  { order: 60, bookId: '1PE', shortKo: '벧전', nameKo: '베드로전서', testament: 'NT' },
  { order: 61, bookId: '2PE', shortKo: '벧후', nameKo: '베드로후서', testament: 'NT' },
  { order: 62, bookId: '1JN', shortKo: '요일', nameKo: '요한일서', testament: 'NT' },
  { order: 63, bookId: '2JN', shortKo: '요이', nameKo: '요한이서', testament: 'NT' },
  { order: 64, bookId: '3JN', shortKo: '요삼', nameKo: '요한삼서', testament: 'NT' },
  { order: 65, bookId: 'JUD', shortKo: '유', nameKo: '유다서', testament: 'NT' },
  { order: 66, bookId: 'REV', shortKo: '계', nameKo: '요한계시록', testament: 'NT' },
] as const;

const BOOK_BY_ID = new Map<BookId, CanonBookMeta>(
  PROTESTANT_66_BOOKS.map((book) => [book.bookId, book]),
);

export function getBookMeta(bookId: BookId): CanonBookMeta {
  const meta = BOOK_BY_ID.get(bookId);
  if (!meta) {
    throw new Error(`UNKNOWN_BOOK_ID: ${bookId}`);
  }
  return meta;
}

export function getBookOrder(bookId: BookId): number {
  return getBookMeta(bookId).order;
}

export function isValidBookId(value: string): value is BookId {
  return BOOK_BY_ID.has(value as BookId);
}

export function buildContentKey(parts: {
  translationId: string;
  contentVersion: string;
  versificationId: string;
  bookId: BookId;
  chapter: number;
  verseId?: string | undefined;
}): string {
  const base = `${parts.translationId}:${parts.contentVersion}:${parts.versificationId}:${parts.bookId}.${parts.chapter}`;
  return parts.verseId ? `${base}.${parts.verseId}` : base;
}
