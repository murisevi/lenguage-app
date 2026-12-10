export type TextScale = 100 | 115 | 130;
export type TextSpacing = 'normal' | 'wide';
export type CorrectionMode = 'auto' | 'local_only';

export interface DisplayPreferences {
  textScale: TextScale;
  spacing: TextSpacing;
  correctionMode: CorrectionMode;
}

const DISPLAY_PREFS_KEY = 'klang.displayPrefs.v1';

export const DEFAULT_DISPLAY_PREFS: DisplayPreferences = {
  textScale: 100,
  spacing: 'normal',
  correctionMode: 'auto',
};

export function readDisplayPrefs(): DisplayPreferences {
  if (typeof window === 'undefined' || !window.localStorage) return DEFAULT_DISPLAY_PREFS;
  try {
    const raw = window.localStorage.getItem(DISPLAY_PREFS_KEY);
    if (!raw) return DEFAULT_DISPLAY_PREFS;
    const parsed = JSON.parse(raw) as Partial<DisplayPreferences>;
    const textScale: TextScale = parsed.textScale === 115 || parsed.textScale === 130 ? parsed.textScale : 100;
    const spacing: TextSpacing = parsed.spacing === 'wide' ? 'wide' : 'normal';
    const correctionMode: CorrectionMode = parsed.correctionMode === 'local_only' ? 'local_only' : 'auto';
    return { textScale, spacing, correctionMode };
  } catch {
    return DEFAULT_DISPLAY_PREFS;
  }
}

export function applyDisplayPrefs(prefs: DisplayPreferences): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.textScale = String(prefs.textScale);
  root.dataset.spacing = prefs.spacing;
}

export function saveDisplayPrefs(prefs: DisplayPreferences): void {
  applyDisplayPrefs(prefs);
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(DISPLAY_PREFS_KEY, JSON.stringify(prefs));
    window.dispatchEvent(new CustomEvent('klang:display-prefs', { detail: prefs }));
  } catch {
    // ignore storage errors
  }
}
