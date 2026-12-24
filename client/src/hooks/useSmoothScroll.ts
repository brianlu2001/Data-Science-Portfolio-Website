import { useEffect } from 'react';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';

let lenis: Lenis | null = null;

/** Turns stepped mouse-wheel input into a continuous glide. Touch and trackpads keep their native feel. */
export function useSmoothScroll(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const instance = (lenis = new Lenis({ lerp: 0.095, wheelMultiplier: 0.95, autoRaf: true }));
    return () => { instance.destroy(); if (lenis === instance) lenis = null; };
  }, [enabled]);
}

export function scrollToY(top: number, immediate = false, duration = 1.4) {
  if (lenis) lenis.scrollTo(top, immediate ? { immediate: true, force: true } : { duration });
  else window.scrollTo({ top, behavior: 'auto' });
}
