import { useEffect, useLayoutEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { ScrollTrigger } from '../utils/gsapAnimations';

function forceScrollTop() {
  if (typeof window === 'undefined') return;
  window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  if (document.documentElement) document.documentElement.scrollTop = 0;
  if (document.body) document.body.scrollTop = 0;
}

/**
 * Globally resets window scroll position to top (0, 0) on route changes
 * and refreshes GSAP ScrollTrigger geometry after destination mount.
 */
export default function ScrollToTop() {
  const { pathname, hash } = useLocation();

  useLayoutEffect(() => {
    if (typeof window !== 'undefined' && 'scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
    if (!hash) {
      if (
        typeof document !== 'undefined' &&
        document.activeElement instanceof HTMLElement &&
        document.activeElement !== document.body
      ) {
        document.activeElement.blur();
      }
      try {
        ScrollTrigger.clearScrollMemory?.();
      } catch {
        // Safe no-op in non-browser test environments
      }
      forceScrollTop();
    }
  }, [pathname, hash]);

  useEffect(() => {
    if (!hash) {
      forceScrollTop();
    } else if (typeof document !== 'undefined') {
      const id = hash.replace('#', '');
      const el = document.getElementById(id);
      if (el) {
        el.scrollIntoView({ behavior: 'auto', block: 'start' });
      } else {
        forceScrollTop();
      }
    }

    let userScrolled = false;
    const markUserScrolled = () => {
      userScrolled = true;
    };
    window.addEventListener('wheel', markUserScrolled, { passive: true, once: true });
    window.addEventListener('touchstart', markUserScrolled, { passive: true, once: true });

    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      if (!hash && !userScrolled) forceScrollTop();
      raf2 = window.requestAnimationFrame(() => {
        try {
          ScrollTrigger.refresh();
        } catch {
          // Safe no-op in non-browser test environments
        }
        if (!hash && !userScrolled) forceScrollTop();
      });
    });

    const timer50 = window.setTimeout(() => {
      if (!hash && !userScrolled) forceScrollTop();
    }, 50);
    const timer180 = window.setTimeout(() => {
      if (!hash && !userScrolled) forceScrollTop();
    }, 180);

    return () => {
      window.removeEventListener('wheel', markUserScrolled);
      window.removeEventListener('touchstart', markUserScrolled);
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
      window.clearTimeout(timer50);
      window.clearTimeout(timer180);
    };
  }, [pathname, hash]);

  return null;
}
