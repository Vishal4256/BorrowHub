import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

let pluginsRegistered = false;

export function ensureGsapRegistered() {
  if (!pluginsRegistered && typeof window !== 'undefined') {
    gsap.registerPlugin(ScrollTrigger);
    pluginsRegistered = true;
  }
}

export function prefersReducedMotion() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return true;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function isSmallViewport() {
  if (typeof window === 'undefined') return false;
  return window.innerWidth < 768;
}

/**
 * Safely runs a GSAP context scoped to containerRef and cleans up all tweens & ScrollTriggers.
 */
export function runGsapContext(containerRef, setupFn) {
  if (!containerRef?.current || prefersReducedMotion()) {
    return () => {};
  }

  ensureGsapRegistered();

  const ctx = gsap.context(() => {
    setupFn(gsap, ScrollTrigger);
  }, containerRef);

  return () => {
    ctx.revert();
  };
}

/**
 * Animates numeric count-up inside an element using textContent without layout shift.
 */
export function animateNumberCount(el, targetValue, { duration = 0.9, prefix = '', suffix = '', decimals = 0 } = {}) {
  if (!el) return;
  const numericTarget = Number(targetValue) || 0;
  const formatValue = (value) => {
    if (prefix === '₹') {
      return new Intl.NumberFormat('en-IN', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals
      }).format(value);
    }
    return decimals > 0 ? Number(value).toFixed(decimals) : Math.round(value).toLocaleString();
  };

  if (prefersReducedMotion() || numericTarget === 0) {
    el.textContent = `${prefix}${formatValue(numericTarget)}${suffix}`;
    return;
  }

  const counter = { val: 0 };
  gsap.to(counter, {
    val: numericTarget,
    duration,
    ease: 'power2.out',
    onUpdate: () => {
      if (!el) return;
      el.textContent = `${prefix}${formatValue(counter.val)}${suffix}`;
    }
  });
}

export { gsap, ScrollTrigger };
