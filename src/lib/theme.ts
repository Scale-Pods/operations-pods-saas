import { useLayoutEffect, useState } from 'react';
import { flushSync } from 'react-dom';

export type Theme = 'light' | 'dark';

const STORAGE_KEY = 'crr_theme';
const FADE_MS = 350;

function initialTheme(): Theme {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === 'light' || saved === 'dark') return saved;
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

let fadeTimer: number | undefined;

/** Applies a theme change as one soft cross-fade of the whole page. */
function withFade(apply: () => void) {
  const root = document.documentElement;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    apply();
    return;
  }

  const doc = document as Document & {
    startViewTransition?: (update: () => void) => { finished: Promise<void> };
  };
  if (doc.startViewTransition) {
    // Per-element transitions are paused so everything changes together under the cross-fade
    root.classList.add('theme-switching');
    const done = () => root.classList.remove('theme-switching');
    doc.startViewTransition(() => flushSync(apply)).finished.then(done, done);
    return;
  }

  // Older browsers: fade the colours of every element for a moment
  root.classList.add('theme-fading');
  apply();
  window.clearTimeout(fadeTimer);
  fadeTimer = window.setTimeout(() => root.classList.remove('theme-fading'), FADE_MS);
}

/** Light/dark theme for the CRR app. Removed on unmount so the admin panel is unaffected. */
export function useCrrTheme() {
  const [theme, setTheme] = useState<Theme>(initialTheme);

  useLayoutEffect(() => {
    document.documentElement.setAttribute('data-crr-theme', theme);
    localStorage.setItem(STORAGE_KEY, theme);
    return () => document.documentElement.removeAttribute('data-crr-theme');
  }, [theme]);

  return { theme, toggleTheme: () => withFade(() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))) };
}
