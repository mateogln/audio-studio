import { useCallback, useEffect, useState } from 'react';

export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

const STORAGE_KEY = 'xm2-theme';

export interface CanvasThemeTokens {
  resolved: ResolvedTheme;
  bgCanvas: string;
  bgSurface: string;
  bgElevated: string;
  bgWell: string;
  bgInk: string;
  textOnInk: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  borderSubtle: string;
  borderStrong: string;
  accentCopper: string;
  textOnCopper: string;
  accentCopperSoft: string;
  accentSage: string;
  accentAmber: string;
  accentCrimson: string;
  chartBg: string;
  chartGridMajor: string;
  chartGridMinor: string;
  chartAxisZero: string;
  chartLabelMajor: string;
  chartLabelMinor: string;
  chartCrosshair: string;
  chartTagBg: string;
  chartTagBorder: string;
  curveTotal: string;
  curveTotalFill: string;
  curveAutoeq: string;
  curveManual: string;
  curveSelectedFill: string;
  curveBypass: string;
  fftPostStroke: string;
  fftPostFillTop: string;
  fftPostFillMid: string;
  fftPostFillBot: string;
  fftPreStroke: string;
  fftPeak: string;
  meterTrack: string;
  meterBase: string;
  meterGreen: string;
  meterAmber: string;
  meterRed: string;
  meterGr: string;
  monoFont: string;
  sansFont: string;
}

function getQueryThemeOverride(): ResolvedTheme | null {
  if (typeof window === 'undefined') return null;
  const q = new URLSearchParams(window.location.search).get('theme');
  if (q === 'light' || q === 'dark') return q;
  return null;
}

function readStoredPreference(): ThemePreference {
  if (typeof window === 'undefined') return 'system';
  try {
    const val = window.localStorage.getItem(STORAGE_KEY);
    if (val === 'light' || val === 'dark' || val === 'system') return val;
  } catch {
    // ignore storage errors
  }
  return 'system';
}

function getSystemTheme(): ResolvedTheme {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function resolveThemePreference(pref: ThemePreference): ResolvedTheme {
  const override = getQueryThemeOverride();
  if (override) return override;
  if (pref === 'light' || pref === 'dark') return pref;
  return getSystemTheme();
}

export function applyThemeToDocument(resolved: ResolvedTheme): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved;
}

export function readCanvasThemeTokens(): CanvasThemeTokens {
  if (typeof document === 'undefined') {
    return {
      resolved: 'light',
      bgCanvas: '#F5F4F0',
      bgSurface: '#FAF9F6',
      bgElevated: '#FFFFFF',
      bgWell: '#ECEAE3',
      bgInk: '#181A1F',
      textOnInk: '#FAF9F6',
      textPrimary: '#181A1F',
      textSecondary: '#525660',
      textMuted: '#656973',
      borderSubtle: '#DFDCD3',
      borderStrong: '#C6C2B7',
      accentCopper: '#AD531F',
      textOnCopper: '#FFFFFF',
      accentCopperSoft: '#F9EFE8',
      accentSage: '#246D48',
      accentAmber: '#A6650A',
      accentCrimson: '#B42B2B',
      chartBg: '#FAF9F6',
      chartGridMajor: 'rgba(24, 26, 31, 0.11)',
      chartGridMinor: 'rgba(24, 26, 31, 0.045)',
      chartAxisZero: 'rgba(24, 26, 31, 0.24)',
      chartLabelMajor: '#4E525C',
      chartLabelMinor: '#6A6E78',
      chartCrosshair: 'rgba(24, 26, 31, 0.12)',
      chartTagBg: 'rgba(255, 255, 255, 0.94)',
      chartTagBorder: 'rgba(24, 26, 31, 0.14)',
      curveTotal: '#AD531F',
      curveTotalFill: 'rgba(173, 83, 31, 0.075)',
      curveAutoeq: 'rgba(24, 26, 31, 0.52)',
      curveManual: '#2B6CB0',
      curveSelectedFill: 'rgba(173, 83, 31, 0.12)',
      curveBypass: '#7E838D',
      fftPostStroke: 'rgba(24, 26, 31, 0.46)',
      fftPostFillTop: 'rgba(24, 26, 31, 0.14)',
      fftPostFillMid: 'rgba(24, 26, 31, 0.055)',
      fftPostFillBot: 'rgba(24, 26, 31, 0.01)',
      fftPreStroke: 'rgba(24, 26, 31, 0.24)',
      fftPeak: 'rgba(173, 83, 31, 0.48)',
      meterTrack: '#E6E3DB',
      meterBase: '#3F444D',
      meterGreen: '#246D48',
      meterAmber: '#C47A12',
      meterRed: '#B42B2B',
      meterGr: '#AD531F',
      monoFont: 'ui-monospace, monospace',
      sansFont: 'system-ui, sans-serif',
    };
  }
  const s = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => s.getPropertyValue(name).trim() || fallback;
  const resolved: ResolvedTheme =
    document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';

  return {
    resolved,
    bgCanvas: v('--bg-canvas', '#F5F4F0'),
    bgSurface: v('--bg-surface', '#FAF9F6'),
    bgElevated: v('--bg-elevated', '#FFFFFF'),
    bgWell: v('--bg-well', '#ECEAE3'),
    bgInk: v('--bg-ink', '#181A1F'),
    textOnInk: v('--text-on-ink', '#FAF9F6'),
    textPrimary: v('--text-primary', '#181A1F'),
    textSecondary: v('--text-secondary', '#525660'),
    textMuted: v('--text-muted', '#656973'),
    borderSubtle: v('--border-subtle', '#DFDCD3'),
    borderStrong: v('--border-strong', '#C6C2B7'),
    accentCopper: v('--accent-copper', '#AD531F'),
    textOnCopper: v('--text-on-copper', '#FFFFFF'),
    accentCopperSoft: v('--accent-copper-soft', '#F9EFE8'),
    accentSage: v('--accent-sage', '#246D48'),
    accentAmber: v('--accent-amber', '#A6650A'),
    accentCrimson: v('--accent-crimson', '#B42B2B'),
    chartBg: v('--chart-bg', '#FAF9F6'),
    chartGridMajor: v('--chart-grid-major', 'rgba(24, 26, 31, 0.11)'),
    chartGridMinor: v('--chart-grid-minor', 'rgba(24, 26, 31, 0.045)'),
    chartAxisZero: v('--chart-axis-zero', 'rgba(24, 26, 31, 0.24)'),
    chartLabelMajor: v('--chart-label-major', '#4E525C'),
    chartLabelMinor: v('--chart-label-minor', '#6A6E78'),
    chartCrosshair: v('--chart-crosshair', 'rgba(24, 26, 31, 0.12)'),
    chartTagBg: v('--chart-tag-bg', 'rgba(255, 255, 255, 0.94)'),
    chartTagBorder: v('--chart-tag-border', 'rgba(24, 26, 31, 0.14)'),
    curveTotal: v('--curve-total', '#AD531F'),
    curveTotalFill: v('--curve-total-fill', 'rgba(173, 83, 31, 0.075)'),
    curveAutoeq: v('--curve-autoeq', 'rgba(24, 26, 31, 0.52)'),
    curveManual: v('--curve-manual', '#2B6CB0'),
    curveSelectedFill: v('--curve-selected-fill', 'rgba(173, 83, 31, 0.12)'),
    curveBypass: v('--curve-bypass', '#7E838D'),
    fftPostStroke: v('--fft-post-stroke', 'rgba(24, 26, 31, 0.46)'),
    fftPostFillTop: v('--fft-post-fill-top', 'rgba(24, 26, 31, 0.14)'),
    fftPostFillMid: v('--fft-post-fill-mid', 'rgba(24, 26, 31, 0.055)'),
    fftPostFillBot: v('--fft-post-fill-bot', 'rgba(24, 26, 31, 0.01)'),
    fftPreStroke: v('--fft-pre-stroke', 'rgba(24, 26, 31, 0.24)'),
    fftPeak: v('--fft-peak', 'rgba(173, 83, 31, 0.48)'),
    meterTrack: v('--meter-track', '#E6E3DB'),
    meterBase: v('--meter-base', '#3F444D'),
    meterGreen: v('--meter-green', '#246D48'),
    meterAmber: v('--meter-amber', '#C47A12'),
    meterRed: v('--meter-red', '#B42B2B'),
    meterGr: v('--meter-gr', '#AD531F'),
    monoFont: v('--font-mono', 'ui-monospace, monospace'),
    sansFont: v('--font-sans', 'system-ui, sans-serif'),
  };
}

export function useTheme() {
  const [preference, setPreferenceState] = useState<ThemePreference>(readStoredPreference);
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(() =>
    resolveThemePreference(readStoredPreference())
  );

  const setPreference = useCallback((next: ThemePreference) => {
    setPreferenceState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
    const resolved = next === 'system' ? getSystemTheme() : next;
    applyThemeToDocument(resolved);
    setResolvedTheme(resolved);
  }, []);

  useEffect(() => {
    const resolved = resolveThemePreference(preference);
    applyThemeToDocument(resolved);
    setResolvedTheme(resolved);

    if (preference !== 'system' || typeof window === 'undefined' || !window.matchMedia) {
      return;
    }
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      if (getQueryThemeOverride()) return;
      const nextResolved = mql.matches ? 'dark' : 'light';
      applyThemeToDocument(nextResolved);
      setResolvedTheme(nextResolved);
    };
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [preference]);

  return {
    themePreference: preference,
    resolvedTheme,
    setThemePreference: setPreference,
  };
}
