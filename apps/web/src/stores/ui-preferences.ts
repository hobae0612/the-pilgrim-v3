import { create } from 'zustand';

export type ThemeMode = 'light' | 'dark';
export type ReaderViewMode = 'scroll' | 'page';
export type ReaderFontWeight = 400 | 500 | 600;

interface PersistedUiPrefs {
  theme: ThemeMode;
  highContrast: boolean;
  calmMotion: boolean;
  fontSizePx: number;
  lineHeight: number;
  fontWeight: ReaderFontWeight;
  readerViewMode: ReaderViewMode;
  twoPageSpread: boolean;
}

const STORAGE_KEY = 'pilgrim.ui-preferences.v1';

const DEFAULT_PREFS: PersistedUiPrefs = {
  theme: 'light',
  highContrast: false,
  calmMotion: false,
  fontSizePx: 20,
  lineHeight: 1.95,
  fontWeight: 400,
  readerViewMode: 'scroll',
  twoPageSpread: true,
};

function clampFontSize(size: number): number {
  return Math.min(34, Math.max(18, Math.round(size)));
}

function clampLineHeight(lh: number): number {
  return Math.round(Math.min(2.25, Math.max(1.65, lh)) * 100) / 100;
}

function loadPersistedPrefs(): PersistedUiPrefs {
  if (typeof window === 'undefined' || !window.localStorage) {
    return DEFAULT_PREFS;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return DEFAULT_PREFS;
    }
    const parsed = JSON.parse(raw) as Partial<PersistedUiPrefs>;
    return {
      theme: parsed.theme === 'dark' ? 'dark' : 'light',
      highContrast: Boolean(parsed.highContrast),
      calmMotion: Boolean(parsed.calmMotion),
      fontSizePx:
        typeof parsed.fontSizePx === 'number' ? clampFontSize(parsed.fontSizePx) : DEFAULT_PREFS.fontSizePx,
      lineHeight:
        typeof parsed.lineHeight === 'number' ? clampLineHeight(parsed.lineHeight) : DEFAULT_PREFS.lineHeight,
      fontWeight:
        parsed.fontWeight === 500 || parsed.fontWeight === 600 ? parsed.fontWeight : 400,
      readerViewMode: parsed.readerViewMode === 'page' ? 'page' : 'scroll',
      twoPageSpread: parsed.twoPageSpread !== undefined ? Boolean(parsed.twoPageSpread) : true,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function savePersistedPrefs(next: PersistedUiPrefs): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors on UI preferences
  }
}

export interface UiPreferencesState extends PersistedUiPrefs {
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  toggleHighContrast: () => void;
  toggleCalmMotion: () => void;
  setFontSizePx: (size: number) => void;
  setLineHeight: (lineHeight: number) => void;
  setFontWeight: (fontWeight: ReaderFontWeight) => void;
  setReaderViewMode: (mode: ReaderViewMode) => void;
  toggleTwoPageSpread: () => void;
}

function extractPrefs(state: UiPreferencesState): PersistedUiPrefs {
  return {
    theme: state.theme,
    highContrast: state.highContrast,
    calmMotion: state.calmMotion,
    fontSizePx: state.fontSizePx,
    lineHeight: state.lineHeight,
    fontWeight: state.fontWeight,
    readerViewMode: state.readerViewMode,
    twoPageSpread: state.twoPageSpread,
  };
}

export const useUiPreferencesStore = create<UiPreferencesState>((set) => ({
  ...loadPersistedPrefs(),
  setTheme: (theme) =>
    set((state) => {
      const next = { ...extractPrefs(state), theme };
      savePersistedPrefs(next);
      return { theme };
    }),
  toggleTheme: () =>
    set((state) => {
      const theme: ThemeMode = state.theme === 'light' ? 'dark' : 'light';
      savePersistedPrefs({ ...extractPrefs(state), theme });
      return { theme };
    }),
  toggleHighContrast: () =>
    set((state) => {
      const highContrast = !state.highContrast;
      savePersistedPrefs({ ...extractPrefs(state), highContrast });
      return { highContrast };
    }),
  toggleCalmMotion: () =>
    set((state) => {
      const calmMotion = !state.calmMotion;
      savePersistedPrefs({ ...extractPrefs(state), calmMotion });
      return { calmMotion };
    }),
  setFontSizePx: (size) =>
    set((state) => {
      const fontSizePx = clampFontSize(size);
      savePersistedPrefs({ ...extractPrefs(state), fontSizePx });
      return { fontSizePx };
    }),
  setLineHeight: (lh) =>
    set((state) => {
      const lineHeight = clampLineHeight(lh);
      savePersistedPrefs({ ...extractPrefs(state), lineHeight });
      return { lineHeight };
    }),
  setFontWeight: (fontWeight) =>
    set((state) => {
      savePersistedPrefs({ ...extractPrefs(state), fontWeight });
      return { fontWeight };
    }),
  setReaderViewMode: (readerViewMode) =>
    set((state) => {
      savePersistedPrefs({ ...extractPrefs(state), readerViewMode });
      return { readerViewMode };
    }),
  toggleTwoPageSpread: () =>
    set((state) => {
      const twoPageSpread = !state.twoPageSpread;
      savePersistedPrefs({ ...extractPrefs(state), twoPageSpread });
      return { twoPageSpread };
    }),
}));
