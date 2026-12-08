import { create } from 'zustand';
import { applyServiceWorkerUpdate, type SwUpdateSafetySummary } from '../lib/pwa-register.ts';

interface PwaSyncState {
  swRegistration: ServiceWorkerRegistration | null;
  updateAvailable: boolean;
  updateWarning: string | null;
  lastManualSyncMessage: string | null;
  storageQuotaWarning: string | null;
  setUpdateAvailable: (registration: ServiceWorkerRegistration) => void;
  triggerSafeUpdate: (summary: SwUpdateSafetySummary) => void;
  setLastManualSyncMessage: (message: string | null) => void;
  setStorageQuotaWarning: (warning: string | null) => void;
}

export const usePwaSyncStore = create<PwaSyncState>((set, get) => ({
  swRegistration: null,
  updateAvailable: false,
  updateWarning: null,
  lastManualSyncMessage: null,
  storageQuotaWarning: null,
  setUpdateAvailable: (registration) =>
    set({
      swRegistration: registration,
      updateAvailable: true,
    }),
  triggerSafeUpdate: (summary) => {
    const { swRegistration } = get();
    const result = applyServiceWorkerUpdate(swRegistration, summary);
    set({
      updateWarning:
        result.warning ??
        (result.applied
          ? '새 버전을 활성화하는 중입니다. 잠시 후 화면이 최신 상태로 전환됩니다.'
          : '대기 중인 Service Worker 업데이트가 없습니다.'),
    });
  },
  setLastManualSyncMessage: (message) => set({ lastManualSyncMessage: message }),
  setStorageQuotaWarning: (warning) => set({ storageQuotaWarning: warning }),
}));
