import type { BookId, DailyActivityDto } from '@pilgrim/types';
import { create } from 'zustand';

const STORAGE_KEY = 'pilgrim.local-beta-progress.v1';

interface PersistedLocalBetaProgress {
  completedKeys: string[];
  dailyCounts: Record<string, number>;
  lastActivityDate: string | null;
}

interface LocalBetaProgressState extends PersistedLocalBetaProgress {
  recordLocalCompletion: (bookId: BookId, chapter: number, effectiveDate: string) => boolean;
  getDailyActivities: () => DailyActivityDto[];
  resetLocalProgress: () => void;
}

const DEFAULT_PERSISTED: PersistedLocalBetaProgress = {
  completedKeys: [],
  dailyCounts: {},
  lastActivityDate: null,
};

function loadInitial(): PersistedLocalBetaProgress {
  if (typeof window === 'undefined' || !window.localStorage) {
    return DEFAULT_PERSISTED;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return DEFAULT_PERSISTED;
    }
    const parsed = JSON.parse(raw) as Partial<PersistedLocalBetaProgress>;
    return {
      completedKeys: Array.isArray(parsed.completedKeys)
        ? parsed.completedKeys.filter((v): v is string => typeof v === 'string')
        : [],
      dailyCounts:
        parsed.dailyCounts && typeof parsed.dailyCounts === 'object' ? parsed.dailyCounts : {},
      lastActivityDate:
        typeof parsed.lastActivityDate === 'string' ? parsed.lastActivityDate : null,
    };
  } catch {
    return DEFAULT_PERSISTED;
  }
}

function persistState(state: PersistedLocalBetaProgress): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage limits in preview store
  }
}

const initial = loadInitial();

export const useLocalBetaProgressStore = create<LocalBetaProgressState>((set, get) => ({
  ...initial,
  recordLocalCompletion: (bookId, chapter, effectiveDate) => {
    const key = `${bookId}.${chapter}`;
    const current = get();
    if (current.completedKeys.includes(key)) {
      return false;
    }
    const nextKeys = [...current.completedKeys, key];
    const nextDailyCounts = {
      ...current.dailyCounts,
      [effectiveDate]: (current.dailyCounts[effectiveDate] ?? 0) + 1,
    };
    const nextState: PersistedLocalBetaProgress = {
      completedKeys: nextKeys,
      dailyCounts: nextDailyCounts,
      lastActivityDate: effectiveDate,
    };
    persistState(nextState);
    set(nextState);
    return true;
  },
  getDailyActivities: () => {
    const { dailyCounts } = get();
    const nowIso = new Date().toISOString();
    return Object.entries(dailyCounts)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([effectiveDate, acceptedCount]) => ({
        effectiveDate,
        acceptedCount,
        updatedAt: nowIso,
      }));
  },
  resetLocalProgress: () => {
    persistState(DEFAULT_PERSISTED);
    set(DEFAULT_PERSISTED);
  },
}));
