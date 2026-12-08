import type { ReadingPositionDto } from '@pilgrim/types';

const POSITION_STORAGE_KEY = 'pilgrim.reading-position.v1';
const DEVICE_ID_STORAGE_KEY = 'pilgrim.local-device-id.v1';

export type ViewportPosture = 'SINGLE' | 'FOLD_DUAL_PANE';

export function getOrCreateLocalDeviceId(): string {
  if (typeof window === 'undefined' || !window.localStorage) {
    return 'local-ssr';
  }
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing) {
      return existing;
    }
    const created =
      typeof globalThis.crypto?.randomUUID === 'function'
        ? globalThis.crypto.randomUUID()
        : `dev-${Date.now()}`;
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return 'local-volatile';
  }
}

export function loadLocalReadingPosition(): ReadingPositionDto | null {
  if (typeof window === 'undefined' || !window.localStorage) {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(POSITION_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<ReadingPositionDto>;
    if (
      typeof parsed.translationId === 'string' &&
      typeof parsed.contentVersion === 'string' &&
      typeof parsed.bookId === 'string' &&
      typeof parsed.chapter === 'number'
    ) {
      return parsed as ReadingPositionDto;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveLocalReadingPosition(position: ReadingPositionDto): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(POSITION_STORAGE_KEY, JSON.stringify(position));
  } catch {
    // ignore storage errors
  }
}

export function detectViewportPosture(): ViewportPosture {
  if (typeof window === 'undefined') {
    return 'SINGLE';
  }
  // Feature-detect CSS/DOM Window Segments API without device model sniffing (§28.1)
  const maybeViewport = (window as unknown as { viewport?: { segments?: unknown[] } }).viewport;
  if (Array.isArray(maybeViewport?.segments) && maybeViewport.segments.length > 1) {
    return 'FOLD_DUAL_PANE';
  }
  return 'SINGLE';
}
