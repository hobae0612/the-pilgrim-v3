export interface PixelMotionGuardInput {
  prefersReducedMotion: boolean;
  calmMotion: boolean;
  isDocumentHidden: boolean;
  isInViewport: boolean;
}

export function shouldPausePixelScene(input: PixelMotionGuardInput): boolean {
  return (
    input.prefersReducedMotion ||
    input.calmMotion ||
    input.isDocumentHidden ||
    !input.isInViewport
  );
}

export function readPrefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
