export interface SwUpdateSafetySummary {
  sendingCount: number;
  pendingCount: number;
}

export interface SwUpdateSafetyResult {
  allowed: boolean;
  warning?: string;
}

export interface SwUpdateApplyResult {
  applied: boolean;
  warning?: string;
}

/**
 * Service Worker 업데이트 적용 전에 로컬 Outbox 상태를 검사한다.
 * `SENDING` 상태가 진행 중이면 무차별 새로고침/활성화를 차단한다.
 */
export function canSafelyActivateSwUpdate(summary: SwUpdateSafetySummary): SwUpdateSafetyResult {
  if (summary.sendingCount > 0) {
    return {
      allowed: false,
      warning: '동기화 전송 중인 기록이 있어 완료 후 앱을 갱신할 수 있습니다.',
    };
  }
  if (summary.pendingCount > 0) {
    return {
      allowed: true,
      warning: `미전송 기록 ${summary.pendingCount}건이 로컬 저장소에 남아 있습니다. 갱신 후 자동으로 다시 동기화됩니다.`,
    };
  }
  return { allowed: true };
}

export function applyServiceWorkerUpdate(
  registration: ServiceWorkerRegistration | null,
  summary: SwUpdateSafetySummary,
): SwUpdateApplyResult {
  const check = canSafelyActivateSwUpdate(summary);
  if (!check.allowed || !registration?.waiting) {
    return {
      applied: false,
      ...(check.warning ? { warning: check.warning } : {}),
    };
  }

  registration.waiting.postMessage({ type: 'SKIP_WAITING' });
  return {
    applied: true,
    ...(check.warning ? { warning: check.warning } : {}),
  };
}

export interface RegisterSwOptions {
  onUpdateAvailable?: ((registration: ServiceWorkerRegistration) => void) | undefined;
  forceInDev?: boolean | undefined;
}

export async function registerPilgrimServiceWorker(
  options: RegisterSwOptions = {},
): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }

  const isDev = Boolean((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV);
  if (isDev && !options.forceInDev) {
    return null;
  }

  try {
    const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });

    if (registration.waiting) {
      options.onUpdateAvailable?.(registration);
    }

    registration.addEventListener('updatefound', () => {
      const installing = registration.installing;
      if (!installing) {
        return;
      }
      installing.addEventListener('statechange', () => {
        if (installing.state === 'installed' && navigator.serviceWorker.controller) {
          options.onUpdateAvailable?.(registration);
        }
      });
    });

    return registration;
  } catch {
    return null;
  }
}
