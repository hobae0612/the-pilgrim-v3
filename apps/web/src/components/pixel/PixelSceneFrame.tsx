import { StatusBadge } from '@pilgrim/ui';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { readPrefersReducedMotion, shouldPausePixelScene } from '../../lib/pixel-guard.ts';
import { useUiPreferencesStore } from '../../stores/ui-preferences.ts';

interface PixelSceneFrameProps {
  title: string;
  children: (state: { paused: boolean }) => ReactNode;
}

export function PixelSceneFrame({ title, children }: PixelSceneFrameProps) {
  const calmMotion = useUiPreferencesStore((s) => s.calmMotion);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() =>
    readPrefersReducedMotion(),
  );
  const [isDocumentHidden, setIsDocumentHidden] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.visibilityState === 'hidden' : false,
  );
  const [isInViewport, setIsInViewport] = useState<boolean>(true);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return undefined;
    }
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handleChange = () => setPrefersReducedMotion(media.matches);
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') {
      return undefined;
    }
    const handleVisibility = () => {
      setIsDocumentHidden(document.visibilityState === 'hidden');
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          setIsInViewport(entry.isIntersecting);
        }
      },
      { threshold: 0.05 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const paused = shouldPausePixelScene({
    prefersReducedMotion,
    calmMotion,
    isDocumentHidden,
    isInViewport,
  });

  return (
    <div ref={containerRef} className="relative">
      {children({ paused })}
      <div className="pointer-events-none absolute right-2 top-2">
        <StatusBadge
          label={paused ? `${title} · 정적 폴백` : `${title} · 절제 연출`}
          tone={paused ? 'neutral' : 'accent'}
        />
      </div>
    </div>
  );
}
