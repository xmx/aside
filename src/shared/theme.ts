import { getSettings, watchSettings } from './storage';
import type { Settings, ThemeMode } from './types';

const darkQuery = () => window.matchMedia('(prefers-color-scheme: dark)');

export function resolveTheme(mode: ThemeMode): 'light' | 'dark' {
  if (mode === 'system') return darkQuery().matches ? 'dark' : 'light';
  return mode;
}

/**
 * Applies the resolved theme and the accent colour to the document.
 * `--accent` drives every accent surface through color-mix() in the CSS tokens,
 * so a single custom property is enough to re-skin the whole UI.
 */
export function applyTheme(
  settings: Pick<Settings, 'themeMode' | 'accent' | 'glassAlpha' | 'glassBlur'>,
): void {
  const root = document.documentElement;
  root.dataset.theme = resolveTheme(settings.themeMode);
  root.style.setProperty('--accent', settings.accent);

  // Frosted surfaces are opt-in: at 100% / 0px the CSS branches are skipped,
  // so the default look stays byte-identical.
  const alpha = Math.min(100, Math.max(50, Number(settings.glassAlpha) || 100));
  const blur = Math.min(24, Math.max(0, Number(settings.glassBlur) || 0));
  root.style.setProperty('--glass-alpha', `${alpha}%`);
  root.style.setProperty('--glass-blur', `${blur}px`);
  root.dataset.glass = alpha < 100 || blur > 0 ? 'true' : 'false';
}

/**
 * Keeps the document in sync with the settings and with the browser/OS colour
 * scheme. Returns a disposer.
 */
export function initTheme(): () => void {
  let disposed = false;

  const sync = () => {
    void getSettings().then((settings) => {
      if (!disposed) applyTheme(settings);
    });
  };

  sync();
  const unwatch = watchSettings(applyTheme);

  const query = darkQuery();
  query.addEventListener('change', sync);

  return () => {
    disposed = true;
    unwatch();
    query.removeEventListener('change', sync);
  };
}