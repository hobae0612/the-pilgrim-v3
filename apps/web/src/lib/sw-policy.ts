export const APP_SHELL_CACHE_NAME = 'pilgrim-app-shell-v1';

export const APP_SHELL_PRECACHE_URLS = [
  '/',
  '/manifest.webmanifest',
  '/art/home-landscape/dawn.png',
  '/art/home-landscape/night.png',
] as const;

const SPA_SHELL_ROUTES = new Set<string>(['/', '/journey', '/word', '/bag', '/me']);
const STATIC_ASSET_EXTENSIONS = ['.js', '.css', '.png', '.svg', '.woff2', '.webmanifest'];

export interface SwCachePolicyInput {
  url: string;
  method: string;
  hasAuthHeader: boolean;
  origin: string;
}

/**
 * Service Worker Cache Storage 허용 여부를 판별한다.
 * 개인 데이터(`/v1/*`, `Authorization`), 비-GET, 교차 출처, 인증 엔드포인트는 절대 캐시하지 않는다.
 */
export function isCacheableAppShellRequest(input: SwCachePolicyInput): boolean {
  if (input.method.toUpperCase() !== 'GET') {
    return false;
  }
  if (input.hasAuthHeader) {
    return false;
  }

  let parsed: URL;
  try {
    parsed = new URL(input.url, input.origin);
  } catch {
    return false;
  }

  if (parsed.origin !== input.origin) {
    return false;
  }

  const pathname = parsed.pathname;
  if (
    pathname === '/v1' ||
    pathname.startsWith('/v1/') ||
    pathname === '/healthz' ||
    pathname === '/readyz' ||
    pathname === '/__/auth' ||
    pathname.startsWith('/__/auth/')
  ) {
    return false;
  }

  if (
    SPA_SHELL_ROUTES.has(pathname) ||
    pathname === '/manifest.webmanifest' ||
    pathname.startsWith('/art/') ||
    pathname.startsWith('/assets/')
  ) {
    return true;
  }

  return STATIC_ASSET_EXTENSIONS.some((ext) => pathname.endsWith(ext));
}
