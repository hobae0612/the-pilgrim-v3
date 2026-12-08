import {
  type VerseHighlightSpan,
  computeSpreadEligible,
  findPageIndexForVerse,
  paginateChapterVerses,
  resolveReadingAnchor,
} from '@pilgrim/bible-core';
import { CANDIDATE_KRV1961_CONTENT_VERSION, KRV1961_RIGHTS_MATRIX } from '@pilgrim/config';
import { formatEffectiveDateSeoul } from '@pilgrim/game-core';
import type { BookId, ChapterVerse, HighlightDto } from '@pilgrim/types';
import { PilgrimButton, PilgrimCard } from '@pilgrim/ui';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookChapterNavigator } from '../components/reader/BookChapterNavigator.tsx';
import { HighlightActionBar } from '../components/reader/HighlightActionBar.tsx';
import { MyWordsPanel } from '../components/reader/MyWordsPanel.tsx';
import { type ReaderSubTab, ReaderToolbar } from '../components/reader/ReaderToolbar.tsx';
import { VerseParagraph } from '../components/reader/VerseParagraph.tsx';
import { fetchBibleCatalog, fetchBibleChapter } from '../lib/bible-api.ts';
import { type DomSelectionResult, extractSelectionAnchorFromDom } from '../lib/dom-selection.ts';
import {
  detectViewportPosture,
  getOrCreateLocalDeviceId,
  loadLocalReadingPosition,
  saveLocalReadingPosition,
} from '../lib/reader-position.ts';
import { useLocalBetaProgressStore } from '../stores/local-beta-progress.ts';
import { useAuthSessionStore } from '../stores/auth-session.ts';
import { useLocalHighlightsStore } from '../stores/local-highlights.ts';
import { useUiPreferencesStore } from '../stores/ui-preferences.ts';

const PREVIEW_FIXTURE_VERSES: readonly ChapterVerse[] = [
  {
    verseId: '1',
    text: '[테스트 문장 — API 미연결 시 대체 프리뷰] 본문 데이터는 로컬 API 검수 서버 연결 또는 P2 발행 검수 승인 이후 전달됩니다.',
  },
  {
    verseId: '18-19',
    text: '[테스트 문장 — 공식 병합 절(18-19) 표기 보존 확인용] 병합 절 ID를 임의로 분리하지 않고 단일 절 ID로 표시합니다.',
  },
  {
    verseId: '20',
    text: '(없음)',
  },
];

function collectSpansForVerse(
  verse: ChapterVerse,
  verseIndex: number,
  verses: readonly ChapterVerse[],
  chapterHighlights: readonly HighlightDto[],
): VerseHighlightSpan[] {
  const spans: VerseHighlightSpan[] = [];

  for (const hl of chapterHighlights) {
    const startIdx = verses.findIndex((v) => v.verseId === hl.verseStartId);
    const endIdx = verses.findIndex((v) => v.verseId === hl.verseEndId);
    if (startIdx < 0 || endIdx < 0 || verseIndex < startIdx || verseIndex > endIdx) {
      continue;
    }

    const start = verseIndex === startIdx ? hl.startOffset : 0;
    const end = verseIndex === endIdx ? hl.endOffset : verse.text.length;
    if (end > start) {
      spans.push({ id: hl.id, color: hl.color, start, end });
    }
  }

  return spans;
}

export function WordPage() {
  const fontSizePx = useUiPreferencesStore((s) => s.fontSizePx);
  const lineHeight = useUiPreferencesStore((s) => s.lineHeight);
  const fontWeight = useUiPreferencesStore((s) => s.fontWeight);
  const readerViewMode = useUiPreferencesStore((s) => s.readerViewMode);
  const twoPageSpread = useUiPreferencesStore((s) => s.twoPageSpread);

  const highlights = useLocalHighlightsStore((s) => s.items);
  const addHighlight = useLocalHighlightsStore((s) => s.addHighlight);
  const softDeleteHighlight = useLocalHighlightsStore((s) => s.softDeleteHighlight);
  const completedKeys = useLocalBetaProgressStore((s) => s.completedKeys);
  const recordLocalCompletion = useLocalBetaProgressStore((s) => s.recordLocalCompletion);

  const authMode = useAuthSessionStore((s) => s.mode);
  const authMe = useAuthSessionStore((s) => s.me);
  const serverHighlights = useAuthSessionStore((s) => s.serverHighlights);
  const recordChapterCompletionLive = useAuthSessionStore((s) => s.recordChapterCompletionLive);
  const saveHighlightLive = useAuthSessionStore((s) => s.saveHighlightLive);
  const deleteHighlightLive = useAuthSessionStore((s) => s.deleteHighlightLive);
  const saveReadingPositionLive = useAuthSessionStore((s) => s.saveReadingPositionLive);

  const initialPos = useMemo(() => loadLocalReadingPosition(), []);
  const [selectedBookId, setSelectedBookId] = useState<BookId>(initialPos?.bookId ?? 'GEN');
  const [selectedChapter, setSelectedChapter] = useState<number>(initialPos?.chapter ?? 1);
  const [anchorVerseId, setAnchorVerseId] = useState<string | null>(initialPos?.verseId ?? null);
  const [anchorOffset, setAnchorOffset] = useState<number>(initialPos?.offset ?? 0);

  const [activeTab, setActiveTab] = useState<ReaderSubTab>('read');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);
  const [scrollEndReached, setScrollEndReached] = useState(false);
  const [completionNotice, setCompletionNotice] = useState<string | null>(null);

  const [pendingSelection, setPendingSelection] = useState<
    Extract<DomSelectionResult, { ok: true }> | null
  >(null);
  const [selectionNotice, setSelectionNotice] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const articleRef = useRef<HTMLElement | null>(null);
  const chapterOpenedAtRef = useRef<number>(Date.now());
  const [stageSize, setStageSize] = useState({ width: 720, height: 560 });

  const catalogQuery = useQuery({
    queryKey: ['bible-catalog'],
    queryFn: ({ signal }) => fetchBibleCatalog(signal),
    retry: false,
  });

  const catalog = catalogQuery.data;

  const selectedBook = useMemo(() => {
    if (!catalog) {
      return null;
    }
    return catalog.books.find((book) => book.bookId === selectedBookId) ?? catalog.books[0] ?? null;
  }, [catalog, selectedBookId]);

  const effectiveBookId: BookId = selectedBook?.bookId ?? selectedBookId;
  const maxChapterForBook = selectedBook?.chapterCount ?? 1;
  const effectiveChapter = Math.min(Math.max(1, selectedChapter), maxChapterForBook);

  useEffect(() => {
    chapterOpenedAtRef.current = Date.now();
  }, [effectiveBookId, effectiveChapter]);

  const chapterQuery = useQuery({
    queryKey: [
      'bible-chapter',
      catalog?.translation.translationId ?? '',
      catalog?.translation.contentVersion ?? '',
      effectiveBookId,
      effectiveChapter,
    ],
    enabled: Boolean(catalog && selectedBook),
    queryFn: ({ signal }) => {
      if (!catalog) {
        throw new Error('CATALOG_NOT_READY');
      }
      return fetchBibleChapter(
        {
          translationId: catalog.translation.translationId,
          contentVersion: catalog.translation.contentVersion,
          bookId: effectiveBookId,
          chapter: effectiveChapter,
        },
        signal,
      );
    },
    retry: false,
  });

  const versesToRender: readonly ChapterVerse[] =
    chapterQuery.data?.verses ?? PREVIEW_FIXTURE_VERSES;
  const isShowingFallback = !chapterQuery.data;

  const activeTranslationId =
    chapterQuery.data?.translationId ??
    catalog?.translation.translationId ??
    KRV1961_RIGHTS_MATRIX.translationId;
  const activeContentVersion =
    chapterQuery.data?.contentVersion ??
    catalog?.translation.contentVersion ??
    CANDIDATE_KRV1961_CONTENT_VERSION;
  const activeVersificationId =
    chapterQuery.data?.versificationId ??
    catalog?.translation.versificationId ??
    'local-preview';

  const resolvedAnchor = useMemo(
    () => resolveReadingAnchor(versesToRender, anchorVerseId, anchorOffset),
    [versesToRender, anchorVerseId, anchorOffset],
  );

  // Measure Reader container via ResizeObserver for anchor-preserving pagination
  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') {
      return undefined;
    }

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) {
        return;
      }
      const nextWidth = Math.round(entry.contentRect.width);
      const nextHeight = Math.round(entry.contentRect.height);
      setStageSize((prev) =>
        prev.width === nextWidth && prev.height === nextHeight
          ? prev
          : { width: nextWidth, height: nextHeight },
      );
    });

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const viewportPosture = detectViewportPosture();
  const spreadActive =
    readerViewMode === 'page' &&
    (twoPageSpread || viewportPosture === 'FOLD_DUAL_PANE') &&
    computeSpreadEligible(stageSize.width, fontSizePx);

  const columnWidthPx = spreadActive ? Math.floor((stageSize.width - 32) / 2) : stageSize.width;

  const pages = useMemo(() => {
    if (readerViewMode !== 'page') {
      return [];
    }
    return paginateChapterVerses(versesToRender, {
      columnWidthPx,
      viewportHeightPx: stageSize.height,
      fontSizePx,
      lineHeight,
    });
  }, [readerViewMode, versesToRender, columnWidthPx, stageSize.height, fontSizePx, lineHeight]);

  // Preserve current verse anchor whenever layout, fontSize, or orientation changes
  useEffect(() => {
    if (readerViewMode !== 'page' || pages.length === 0) {
      return;
    }
    const targetIdx = findPageIndexForVerse(pages, resolvedAnchor.verseId);
    const alignedIdx = spreadActive ? targetIdx - (targetIdx % 2) : targetIdx;
    setPageIndex(Math.min(alignedIdx, Math.max(0, pages.length - 1)));
  }, [readerViewMode, pages, resolvedAnchor.verseId, spreadActive]);

  const persistCurrentPosition = useCallback(
    (verseId: string | null, offset = 0) => {
      const deviceId = getOrCreateLocalDeviceId();
      saveLocalReadingPosition({
        translationId: activeTranslationId,
        contentVersion: activeContentVersion,
        versificationId: activeVersificationId,
        bookId: effectiveBookId,
        chapter: effectiveChapter,
        verseId,
        offset,
        offsetUnit: 'UTF16_CODE_UNIT',
        updatedAt: new Date().toISOString(),
        revision: 1,
        deviceId,
      });
      if (authMode === 'AUTHENTICATED') {
        void saveReadingPositionLive({
          translationId: activeTranslationId,
          contentVersion: activeContentVersion,
          versificationId: activeVersificationId,
          bookId: effectiveBookId,
          chapter: effectiveChapter,
          verseId,
          offset,
          deviceId,
        });
      }
    },
    [
      activeTranslationId,
      activeContentVersion,
      activeVersificationId,
      authMode,
      effectiveBookId,
      effectiveChapter,
      saveReadingPositionLive,
    ],
  );

  // Scroll to target anchor verse on chapter/highlight jump in scroll mode
  useEffect(() => {
    if (readerViewMode !== 'scroll' || !resolvedAnchor.verseId || typeof document === 'undefined') {
      return;
    }
    const el = document.getElementById(`verse-${resolvedAnchor.verseId}`);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [readerViewMode, effectiveBookId, effectiveChapter, resolvedAnchor.verseId]);

  // Debounced scroll position save + bottom-of-chapter detection + visibilitychange flush
  useEffect(() => {
    if (typeof window === 'undefined' || readerViewMode !== 'scroll') {
      return undefined;
    }

    let timerId: number | null = null;
    const captureTopAnchor = () => {
      const container = articleRef.current;
      if (!container) {
        return;
      }
      const verseNodes = Array.from(container.querySelectorAll<HTMLElement>('[data-verse]'));
      const viewportTop = 96;
      let currentVerseId: string | null = verseNodes[0]?.dataset['verse'] ?? null;

      for (const node of verseNodes) {
        const rect = node.getBoundingClientRect();
        if (rect.top <= viewportTop && rect.bottom > viewportTop) {
          currentVerseId = node.dataset['verse'] ?? currentVerseId;
          break;
        }
        if (rect.top > viewportTop) {
          currentVerseId = node.dataset['verse'] ?? currentVerseId;
          break;
        }
      }

      const lastNode = verseNodes[verseNodes.length - 1];
      if (lastNode) {
        const lastRect = lastNode.getBoundingClientRect();
        if (lastRect.bottom <= window.innerHeight + 60) {
          setScrollEndReached(true);
        }
      }

      if (currentVerseId) {
        setAnchorVerseId(currentVerseId);
        setAnchorOffset(0);
        persistCurrentPosition(currentVerseId, 0);
      }
    };

    const handleScroll = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
      timerId = window.setTimeout(captureTopAnchor, 350);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        captureTopAnchor();
      }
    };

    const timerInitial = window.setTimeout(() => {
      const container = articleRef.current;
      const lastNode = container?.querySelector<HTMLElement>('[data-verse]:last-of-type');
      if (lastNode && lastNode.getBoundingClientRect().bottom <= window.innerHeight + 60) {
        setScrollEndReached(true);
      }
    }, 100);

    window.addEventListener('scroll', handleScroll, { passive: true });
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.clearTimeout(timerInitial);
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
      window.removeEventListener('scroll', handleScroll);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [readerViewMode, persistCurrentPosition, effectiveBookId, effectiveChapter, versesToRender.length]);

  const handleBookChange = (nextBookId: BookId) => {
    setSelectedBookId(nextBookId);
    setSelectedChapter(1);
    setAnchorVerseId(null);
    setAnchorOffset(0);
    setPageIndex(0);
    setScrollEndReached(false);
    setPendingSelection(null);
  };

  const handleChapterChange = (nextChapter: number) => {
    setSelectedChapter(nextChapter);
    setAnchorVerseId(null);
    setAnchorOffset(0);
    setPageIndex(0);
    setScrollEndReached(false);
    setPendingSelection(null);
  };

  const selectedBookIndex = useMemo(() => {
    if (!catalog || !selectedBook) {
      return -1;
    }
    return catalog.books.findIndex((b) => b.bookId === selectedBook.bookId);
  }, [catalog, selectedBook]);

  const canGoPrevChapter = Boolean(
    catalog && selectedBook && (effectiveChapter > 1 || selectedBookIndex > 0),
  );
  const canGoNextChapter = Boolean(
    catalog &&
      selectedBook &&
      (effectiveChapter < maxChapterForBook ||
        (selectedBookIndex >= 0 && selectedBookIndex < catalog.books.length - 1)),
  );

  const handlePrevChapter = () => {
    if (!catalog || !selectedBook) {
      return;
    }
    if (effectiveChapter > 1) {
      handleChapterChange(effectiveChapter - 1);
      return;
    }
    const prevBook = selectedBookIndex > 0 ? catalog.books[selectedBookIndex - 1] : undefined;
    if (prevBook) {
      setSelectedBookId(prevBook.bookId);
      setSelectedChapter(prevBook.chapterCount);
      setAnchorVerseId(null);
      setAnchorOffset(0);
      setPageIndex(0);
      setScrollEndReached(false);
    }
  };

  const handleNextChapter = () => {
    if (!catalog || !selectedBook) {
      return;
    }
    if (effectiveChapter < maxChapterForBook) {
      handleChapterChange(effectiveChapter + 1);
      return;
    }
    const nextBook =
      selectedBookIndex >= 0 && selectedBookIndex < catalog.books.length - 1
        ? catalog.books[selectedBookIndex + 1]
        : undefined;
    if (nextBook) {
      setSelectedBookId(nextBook.bookId);
      setSelectedChapter(1);
      setAnchorVerseId(null);
      setAnchorOffset(0);
      setPageIndex(0);
      setScrollEndReached(false);
    }
  };

  const pageStep = spreadActive ? 2 : 1;
  const visiblePages = useMemo(() => {
    if (readerViewMode !== 'page') {
      return [];
    }
    return pages.slice(pageIndex, pageIndex + pageStep);
  }, [readerViewMode, pages, pageIndex, pageStep]);

  const hasPrevPage = readerViewMode === 'page' && pageIndex > 0;
  const hasNextPage = readerViewMode === 'page' && pageIndex + pageStep < pages.length;

  const movePage = useCallback(
    (deltaPages: number) => {
      if (readerViewMode !== 'page' || pages.length === 0) {
        return;
      }
      const nextIdx = Math.max(0, Math.min(pages.length - 1, pageIndex + deltaPages));
      const aligned = spreadActive ? nextIdx - (nextIdx % 2) : nextIdx;
      setPageIndex(aligned);
      const targetVerseId = pages[aligned]?.verses[0]?.verseId ?? null;
      setAnchorVerseId(targetVerseId);
      setAnchorOffset(0);
      persistCurrentPosition(targetVerseId, 0);
    },
    [readerViewMode, pages, pageIndex, spreadActive, persistCurrentPosition],
  );

  // Keyboard navigation in page mode
  useEffect(() => {
    if (typeof window === 'undefined' || readerViewMode !== 'page') {
      return undefined;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      const targetTag = (event.target as HTMLElement | null)?.tagName;
      if (targetTag === 'INPUT' || targetTag === 'SELECT' || targetTag === 'TEXTAREA') {
        return;
      }
      if (event.key === 'ArrowRight' || event.key === 'PageDown') {
        if (hasNextPage) {
          event.preventDefault();
          movePage(pageStep);
        }
      } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
        if (hasPrevPage) {
          event.preventDefault();
          movePage(-pageStep);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [readerViewMode, hasNextPage, hasPrevPage, movePage, pageStep]);

  const handleCaptureDomSelection = async () => {
    if (typeof window === 'undefined') {
      return;
    }
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) {
      return;
    }
    const result = await extractSelectionAnchorFromDom(
      selection,
      articleRef.current,
      versesToRender,
    );
    if (result.ok) {
      setPendingSelection(result);
      setSelectionNotice(null);
    } else if (result.reason === 'OMISSION_EXCLUDED' || result.reason === 'TOO_LONG') {
      setPendingSelection(null);
      setSelectionNotice(result.message);
    }
  };

  const handleSaveHighlight = (color: HighlightDto['color']) => {
    if (!pendingSelection) {
      return;
    }
    const savedLocal = addHighlight({
      translationId: activeTranslationId,
      contentVersion: activeContentVersion,
      versificationId: activeVersificationId,
      bookId: effectiveBookId,
      chapter: effectiveChapter,
      verseStartId: pendingSelection.verseStartId,
      verseEndId: pendingSelection.verseEndId,
      startOffset: pendingSelection.startOffset,
      endOffset: pendingSelection.endOffset,
      selectedTextHash: pendingSelection.selectedTextHash,
      color,
    });
    if (authMode === 'AUTHENTICATED') {
      void saveHighlightLive({
        highlightId: savedLocal.id,
        expectedRevision: null,
        payload: {
          translationId: activeTranslationId,
          contentVersion: activeContentVersion,
          versificationId: activeVersificationId,
          bookId: effectiveBookId,
          chapter: effectiveChapter,
          verseStartId: pendingSelection.verseStartId,
          verseEndId: pendingSelection.verseEndId,
          startOffset: pendingSelection.startOffset,
          endOffset: pendingSelection.endOffset,
          offsetUnit: 'UTF16_CODE_UNIT',
          selectedTextHash: pendingSelection.selectedTextHash,
          color,
          ...(authMe?.user.currentPilgrimageId
            ? { sourcePilgrimageId: authMe.user.currentPilgrimageId }
            : {}),
        },
      });
    }
    setPendingSelection(null);
    setSelectionNotice('선택한 말씀이 하이라이트에 저장되었습니다.');
    if (typeof window !== 'undefined') {
      window.getSelection()?.removeAllRanges();
    }
  };

  const mergedHighlights = useMemo(() => {
    if (authMode !== 'AUTHENTICATED' || serverHighlights.length === 0) {
      return highlights;
    }
    const byId = new Map<string, HighlightDto>();
    for (const item of serverHighlights) {
      byId.set(item.id, item);
    }
    for (const localItem of highlights) {
      const existing = byId.get(localItem.id);
      if (!existing || localItem.deletedAt != null || localItem.revision > existing.revision) {
        byId.set(localItem.id, localItem);
      }
    }
    return Array.from(byId.values());
  }, [authMode, highlights, serverHighlights]);

  const activeHighlightsForChapter = useMemo(
    () =>
      mergedHighlights.filter(
        (hl) =>
          hl.deletedAt == null &&
          hl.bookId === effectiveBookId &&
          hl.chapter === effectiveChapter &&
          hl.translationId === activeTranslationId &&
          hl.contentVersion === activeContentVersion,
      ),
    [
      mergedHighlights,
      effectiveBookId,
      effectiveChapter,
      activeTranslationId,
      activeContentVersion,
    ],
  );

  const activeHighlightCount = useMemo(
    () => mergedHighlights.filter((hl) => hl.deletedAt == null).length,
    [mergedHighlights],
  );

  const handleNavigateToHighlight = (
    bookId: BookId,
    chapter: number,
    verseStartId: string,
    startOffset: number,
  ) => {
    setSelectedBookId(bookId);
    setSelectedChapter(chapter);
    setAnchorVerseId(verseStartId);
    setAnchorOffset(startOffset);
    setActiveTab('read');
    setScrollEndReached(false);
  };

  const publishAllowed = catalog?.translation.publishAllowed ?? KRV1961_RIGHTS_MATRIX.publishAllowed;
  const approvalStatus = catalog?.translation.approvalStatus ?? 'REVIEW_REQUIRED';
  const deliveryMode = catalog?.deliveryMode ?? 'LOCAL_REVIEW';
  const isAtChapterEnd =
    readerViewMode === 'page'
      ? pages.length > 0 && pageIndex + pageStep >= pages.length
      : scrollEndReached;

  const verseIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    versesToRender.forEach((v, idx) => map.set(v.verseId, idx));
    return map;
  }, [versesToRender]);

  return (
    <div className="reader-shell space-y-4">
      <PilgrimCard>
        <ReaderToolbar
          translationLabel={catalog?.translation.translationId ?? KRV1961_RIGHTS_MATRIX.translationId}
          providerLabel={catalog?.translation.provider ?? KRV1961_RIGHTS_MATRIX.provider}
          deliveryMode={deliveryMode}
          publishAllowed={publishAllowed}
          approvalStatus={approvalStatus}
          activeTab={activeTab}
          onChangeTab={setActiveTab}
          settingsOpen={settingsOpen}
          onToggleSettings={() => setSettingsOpen((prev) => !prev)}
          highlightCount={activeHighlightCount}
        />

        {catalog ? (
          <BookChapterNavigator
            books={catalog.books}
            totalBooks={catalog.totalBooks}
            totalChapters={catalog.totalChapters}
            selectedBookId={effectiveBookId}
            selectedChapter={effectiveChapter}
            onSelectBook={handleBookChange}
            onSelectChapter={handleChapterChange}
            onPrevChapter={handlePrevChapter}
            onNextChapter={handleNextChapter}
            canGoPrev={canGoPrevChapter}
            canGoNext={canGoNextChapter}
            variant="compact"
          />
        ) : (
          <p className="mt-3 text-xs" style={{ color: 'var(--muted)' }}>
            {catalogQuery.isLoading
              ? '로컬 검수 API(/v1/bible/catalog)에서 성경 목록을 불러오는 중입니다...'
              : '로컬 검수 API 서버에 연결되지 않아 합성 테스트 문장 프리뷰를 표시합니다.'}
          </p>
        )}
      </PilgrimCard>

      <div className={`reader-grid ${activeTab === 'highlights' ? 'reader-grid--with-panel' : ''}`}>
        {catalog ? (
          <BookChapterNavigator
            books={catalog.books}
            totalBooks={catalog.totalBooks}
            totalChapters={catalog.totalChapters}
            selectedBookId={effectiveBookId}
            selectedChapter={effectiveChapter}
            onSelectBook={handleBookChange}
            onSelectChapter={handleChapterChange}
            onPrevChapter={handlePrevChapter}
            onNextChapter={handleNextChapter}
            canGoPrev={canGoPrevChapter}
            canGoNext={canGoNextChapter}
            variant="sidebar"
          />
        ) : null}

        <div className="space-y-3" ref={stageRef}>
          {pendingSelection ? (
            <HighlightActionBar
              selectedVerseRangeLabel={
                pendingSelection.verseStartId === pendingSelection.verseEndId
                  ? `${pendingSelection.verseStartId}절`
                  : `${pendingSelection.verseStartId}~${pendingSelection.verseEndId}절`
              }
              previewText={pendingSelection.selectedText}
              onSaveColor={handleSaveHighlight}
              onDismiss={() => setPendingSelection(null)}
            />
          ) : null}

          {selectionNotice ? (
            <p
              className="rounded-xl border px-3 py-2 text-xs"
              style={{ borderColor: 'var(--border)', color: 'var(--ochre)' }}
              role="status"
            >
              {selectionNotice}
            </p>
          ) : null}

          <PilgrimCard>
            <div className="reader-stage">
              {chapterQuery.isLoading && !isShowingFallback ? (
                <p className="py-8 text-center text-sm" style={{ color: 'var(--muted)' }}>
                  말씀을 불러오는 중입니다...
                </p>
              ) : null}

              {chapterQuery.isError ? (
                <p
                  className="mb-4 rounded-lg border px-3 py-2 text-xs"
                  style={{ borderColor: 'var(--border)', color: 'var(--ochre)' }}
                >
                  장 본문을 불러오지 못해 대체 프리뷰를 표시합니다.
                </p>
              ) : null}

              <article
                ref={articleRef}
                onMouseUp={handleCaptureDomSelection}
                onTouchEnd={handleCaptureDomSelection}
                className="mx-auto"
                style={{
                  fontSize: `${fontSizePx}px`,
                  lineHeight,
                  fontWeight,
                }}
              >
                {selectedBook && chapterQuery.data ? (
                  <header
                    className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b pb-2"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <h2 className="font-sans text-base font-semibold">
                      {selectedBook.nameKo} {chapterQuery.data.chapter}장
                    </h2>
                    {resolvedAnchor.status === 'ADJUSTED_FROM_OMISSION' && resolvedAnchor.verseId ? (
                      <span className="font-sans text-xs" style={{ color: 'var(--muted)' }}>
                        생략 절 위치가 인접 유효 절({resolvedAnchor.verseId}절)로 안전 해석됨
                      </span>
                    ) : null}
                  </header>
                ) : null}

                {readerViewMode === 'scroll' ? (
                  <div className="reader-prose mx-auto space-y-3">
                    {versesToRender.map((verse, idx) => (
                      <VerseParagraph
                        key={verse.verseId}
                        verse={verse}
                        spans={collectSpansForVerse(
                          verse,
                          idx,
                          versesToRender,
                          activeHighlightsForChapter,
                        )}
                        isAnchorFocused={resolvedAnchor.verseId === verse.verseId}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div
                      className={
                        spreadActive ? 'grid gap-8 md:grid-cols-2' : 'reader-prose mx-auto'
                      }
                    >
                      {visiblePages.map((page) => (
                        <div key={page.pageNumber} className="reader-prose space-y-3">
                          {page.verses.map((verse) => (
                            <VerseParagraph
                              key={verse.verseId}
                              verse={verse}
                              spans={collectSpansForVerse(
                                verse,
                                verseIndexMap.get(verse.verseId) ?? 0,
                                versesToRender,
                                activeHighlightsForChapter,
                              )}
                              isAnchorFocused={resolvedAnchor.verseId === verse.verseId}
                            />
                          ))}
                        </div>
                      ))}
                    </div>

                    <div
                      className="flex items-center justify-between border-t pt-3 font-sans text-xs"
                      style={{ borderColor: 'var(--border)' }}
                    >
                      <PilgrimButton
                        variant="secondary"
                        disabled={!hasPrevPage}
                        onClick={() => movePage(-pageStep)}
                      >
                        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                        이전 쪽
                      </PilgrimButton>
                      <span aria-live="polite" style={{ color: 'var(--muted)' }}>
                        {pages.length > 0
                          ? spreadActive && visiblePages.length === 2
                            ? `${visiblePages[0]?.pageNumber ?? 1}-${visiblePages[1]?.pageNumber ?? 1} / ${pages.length}쪽 (표시 기준)`
                            : `${pageIndex + 1} / ${pages.length}쪽 (표시 기준)`
                          : '1 / 1쪽'}
                      </span>
                      <PilgrimButton
                        variant="secondary"
                        disabled={!hasNextPage}
                        onClick={() => movePage(pageStep)}
                      >
                        다음 쪽
                        <ChevronRight className="h-4 w-4" aria-hidden="true" />
                      </PilgrimButton>
                    </div>
                  </div>
                )}
              </article>

              {isAtChapterEnd ? (
                <div
                  className="mt-6 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-xs"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}
                  role="status"
                >
                  <span>
                    {completionNotice ??
                      (completedKeys.includes(`${effectiveBookId}.${effectiveChapter}`)
                        ? '이 장은 이미 완료 기록에 반영되었습니다.'
                        : '이 장의 마지막 구간에 도달했습니다.')}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <PilgrimButton
                      variant="primary"
                      onClick={() => {
                        const created = recordLocalCompletion(
                          effectiveBookId,
                          effectiveChapter,
                          formatEffectiveDateSeoul(new Date()),
                        );
                        persistCurrentPosition(resolvedAnchor.verseId, resolvedAnchor.offset);
                        if (authMode === 'AUTHENTICATED') {
                          const activeSeconds = Math.max(
                            10,
                            Math.round((Date.now() - chapterOpenedAtRef.current) / 1000),
                          );
                          setCompletionNotice('서버 원장에 장 완료를 기록하는 중...');
                          void recordChapterCompletionLive({
                            translationId: activeTranslationId,
                            contentVersion: activeContentVersion,
                            bookId: effectiveBookId,
                            chapter: effectiveChapter,
                            activeSeconds,
                            endReached: true,
                          }).then((res) => {
                            if (res.syncedImmediately) {
                              setCompletionNotice('서버 순례 원장에 이 장의 완료가 확정되었습니다.');
                            } else if (res.queuedOffline) {
                              setCompletionNotice(
                                '오프라인 대기열에 저장되었습니다. 온라인 복구 시 자동 전송됩니다.',
                              );
                            } else {
                              setCompletionNotice(
                                '완료 기록 반영을 확인해 주세요(중복 완료 또는 오프라인 제한 정책).',
                              );
                            }
                          });
                        } else {
                          setCompletionNotice(
                            created
                              ? '로컬 프리뷰에 완료가 기록되었습니다(인증 세션 연결 시 서버 원장에서 확정).'
                              : '이미 완료로 기록된 장입니다(회차 내 중복 합산 없음).',
                          );
                        }
                      }}
                    >
                      이 장 완료 기록
                    </PilgrimButton>
                    {canGoNextChapter ? (
                      <PilgrimButton variant="secondary" onClick={handleNextChapter}>
                        다음 장으로
                      </PilgrimButton>
                    ) : null}
                  </div>
                </div>
              ) : null}

              <footer
                className="mt-6 border-t pt-3 text-xs"
                style={{ borderColor: 'var(--border)', color: 'var(--muted)' }}
              >
                {catalog?.translation.attributionText ?? KRV1961_RIGHTS_MATRIX.attributionText} · 증빙{' '}
                {catalog?.translation.licenseEvidenceId ?? KRV1961_RIGHTS_MATRIX.licenseEvidenceId}
              </footer>
            </div>
          </PilgrimCard>
        </div>

        {activeTab === 'highlights' ? (
          <MyWordsPanel
            items={mergedHighlights}
            currentContentVersion={activeContentVersion}
            onNavigateToHighlight={handleNavigateToHighlight}
            onDeleteHighlight={(id) => {
              const target = mergedHighlights.find((h) => h.id === id);
              softDeleteHighlight(id);
              if (authMode === 'AUTHENTICATED' && target) {
                void deleteHighlightLive(id, target.revision);
              }
            }}
          />
        ) : null}
      </div>
    </div>
  );
}
