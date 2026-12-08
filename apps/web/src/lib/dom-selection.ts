import {
  MAX_HIGHLIGHT_UTF16_LENGTH,
  computeSelectedTextHash,
  extractAnchoredText,
  snapOffsetToValidUtf16Boundary,
} from '@pilgrim/bible-core';
import type { ChapterVerse } from '@pilgrim/types';

export type DomSelectionResult =
  | {
      ok: true;
      verseStartId: string;
      verseEndId: string;
      startOffset: number;
      endOffset: number;
      selectedText: string;
      selectedTextHash: string;
    }
  | {
      ok: false;
      reason: 'EMPTY' | 'OMISSION_EXCLUDED' | 'TOO_LONG' | 'OUTSIDE_READER';
      message: string;
    };

function resolveOffsetInsideBody(
  bodyEl: HTMLElement,
  targetNode: Node,
  targetOffset: number,
  boundary: 'start' | 'end',
): number {
  const fullLength = (bodyEl.textContent ?? '').length;
  const rel = bodyEl.compareDocumentPosition(targetNode);

  if (targetNode !== bodyEl && !bodyEl.contains(targetNode)) {
    // If targetNode is before bodyEl (e.g. verse number label), start at 0; if after, clamp appropriately.
    if (rel & Node.DOCUMENT_POSITION_PRECEDING) {
      return boundary === 'start' ? 0 : 0;
    }
    return fullLength;
  }

  let accumulated = 0;
  const walker = document.createTreeWalker(bodyEl, NodeFilter.SHOW_TEXT);
  let current = walker.nextNode();

  while (current) {
    const len = (current.textContent ?? '').length;
    if (current === targetNode) {
      return Math.min(fullLength, Math.max(0, accumulated + targetOffset));
    }
    accumulated += len;
    current = walker.nextNode();
  }

  // Element container fallback when targetNode is an element wrapping child nodes
  if (targetNode.nodeType === Node.ELEMENT_NODE) {
    const children = Array.from(targetNode.childNodes);
    const boundedIdx = Math.min(targetOffset, children.length);
    const prefixRange = document.createRange();
    prefixRange.setStart(bodyEl, 0);
    if (boundedIdx > 0 && children[boundedIdx - 1]) {
      prefixRange.setEndAfter(children[boundedIdx - 1] as Node);
    } else {
      prefixRange.setEnd(targetNode, 0);
    }
    return prefixRange.toString().length;
  }

  return boundary === 'start' ? 0 : fullLength;
}

export async function extractSelectionAnchorFromDom(
  selection: Selection | null,
  containerEl: HTMLElement | null,
  verses: readonly ChapterVerse[],
): Promise<DomSelectionResult> {
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed || !containerEl) {
    return { ok: false, reason: 'EMPTY', message: '선택된 말씀 구간이 없습니다.' };
  }

  const range = selection.getRangeAt(0);
  if (
    !containerEl.contains(range.startContainer) ||
    !containerEl.contains(range.endContainer)
  ) {
    return {
      ok: false,
      reason: 'OUTSIDE_READER',
      message: '본문 영역 안의 말씀만 하이라이트할 수 있습니다.',
    };
  }

  const verseElements = Array.from(
    containerEl.querySelectorAll<HTMLElement>('[data-verse]'),
  ).filter((el) => range.intersectsNode(el));

  if (verseElements.length === 0) {
    return { ok: false, reason: 'EMPTY', message: '절 본문을 선택해 주세요.' };
  }

  for (const el of verseElements) {
    if (el.dataset['highlightable'] === 'false') {
      return {
        ok: false,
        reason: 'OMISSION_EXCLUDED',
        message: '생략 절 "(없음)"은 하이라이트 대상에서 제외됩니다.',
      };
    }
  }

  const firstEl = verseElements[0];
  const lastEl = verseElements[verseElements.length - 1];
  const verseStartId = firstEl?.dataset['verse'];
  const verseEndId = lastEl?.dataset['verse'];

  if (!firstEl || !lastEl || !verseStartId || !verseEndId) {
    return { ok: false, reason: 'EMPTY', message: '선택한 절 식별자를 찾지 못했습니다.' };
  }

  const startVerse = verses.find((v) => v.verseId === verseStartId);
  const endVerse = verses.find((v) => v.verseId === verseEndId);
  const startBody = firstEl.querySelector<HTMLElement>('[data-verse-body="true"]');
  const endBody = lastEl.querySelector<HTMLElement>('[data-verse-body="true"]');

  if (!startVerse || !endVerse || !startBody || !endBody) {
    return { ok: false, reason: 'EMPTY', message: '절 본문 요소를 찾지 못했습니다.' };
  }

  const rawStart = resolveOffsetInsideBody(
    startBody,
    range.startContainer,
    range.startOffset,
    'start',
  );
  const rawEnd = resolveOffsetInsideBody(
    endBody,
    range.endContainer,
    range.endOffset,
    'end',
  );

  const startOffset = snapOffsetToValidUtf16Boundary(startVerse.text, rawStart);
  const endOffset = snapOffsetToValidUtf16Boundary(endVerse.text, rawEnd);

  try {
    const selectedText = extractAnchoredText(
      verses,
      verseStartId,
      verseEndId,
      startOffset,
      endOffset,
    );
    const selectedTextHash = await computeSelectedTextHash(selectedText);
    return {
      ok: true,
      verseStartId,
      verseEndId,
      startOffset,
      endOffset,
      selectedText,
      selectedTextHash,
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : '';
    if (msg.includes('HIGHLIGHT_TOO_LONG')) {
      return {
        ok: false,
        reason: 'TOO_LONG',
        message: `하이라이트는 최대 ${MAX_HIGHLIGHT_UTF16_LENGTH}자까지 선택할 수 있습니다.`,
      };
    }
    if (msg.includes('OMISSION_VERSE_NOT_HIGHLIGHTABLE')) {
      return {
        ok: false,
        reason: 'OMISSION_EXCLUDED',
        message: '생략 절 "(없음)"은 하이라이트 대상에서 제외됩니다.',
      };
    }
    return { ok: false, reason: 'EMPTY', message: '유효한 말씀 구간을 다시 선택해 주세요.' };
  }
}
