import { useEffect, useState } from 'react';

export type StudioTheme = 'dark' | 'light' | 'obsidian-orange';

export const THEME_STORAGE_KEY = 'carrasco-studio-theme';
export const THEME_CHANGE_EVENT = 'carrasco-theme-change';

export interface StudioThemeOption {
  id: StudioTheme;
  label: string;
  labelAr: string;
  subtitle: string;
  subtitleAr: string;
  preview: {
    bg: string;
    surface: string;
    border: string;
    primary: string;
    secondary: string;
    accent: string;
    text: string;
  };
}

export const STUDIO_THEME_OPTIONS: readonly StudioThemeOption[] = [
  {
    id: 'dark',
    label: 'Original Theme',
    labelAr: 'الثيم الأصلي',
    subtitle: 'Midnight Studio Navy & Electric Purple',
    subtitleAr: 'الاستوديو الأصلي الداكن',
    preview: {
      bg: '#03010C',
      surface: '#141225',
      border: '#2B254C',
      primary: '#5C11CA',
      secondary: '#3697FC',
      accent: '#993BF3',
      text: '#F1EFFA',
    },
  },
  {
    id: 'light',
    label: 'Light Theme',
    labelAr: 'الثيم الفاتح',
    subtitle: 'Daylight Clean Console',
    subtitleAr: 'كونسول نهاري واضح',
    preview: {
      bg: '#F4F5FA',
      surface: '#FFFFFF',
      border: '#D5D9E8',
      primary: '#7C3AED',
      secondary: '#3B82F6',
      accent: '#0FB5A0',
      text: '#14142B',
    },
  },
  {
    id: 'obsidian-orange',
    label: 'Obsidian Orange',
    labelAr: 'Obsidian Orange',
    subtitle: 'Hardware Obsidian, Fiery Orange & Copper',
    subtitleAr: 'أوبسيديان وبرتقالي ناري ونحاس معدني',
    preview: {
      bg: '#070709',
      surface: '#121216',
      border: '#B87333',
      primary: '#FF5A1F',
      secondary: '#C2410C',
      accent: '#D48C46',
      text: '#FAF6F0',
    },
  },
] as const;

export interface StudioCanvasPalette {
  theme: StudioTheme;
  bg: string;
  surface: string;
  elevated: string;
  border: string;
  wellBg: string;
  canvasBg: string;
  canvasGrid: string;
  canvasLabel: string;
  text: string;
  textMuted: string;
  violet: string;
  violetLight: string;
  blue: string;
  teal: string;
  copper: string;
  neonAccent: string;
  meterLow: string;
  meterMid: string;
  meterWarn: string;
  meterHigh: string;
  rec: string;
  play: string;
  playhead: string;
  knobFill: string;
  knobTrack: string;
  knobNeedle: string;
  faderCapTop: string;
  faderCapBottom: string;
  faderCapLine: string;
  trackVocal: string;
  trackAudio: string;
  trackMidi: string;
  trackDrums: string;
  trackBass: string;
}

export const DARK_CANVAS_PALETTE: StudioCanvasPalette = {
  theme: 'dark',
  bg: '#03010C',
  surface: '#141225',
  elevated: '#1C1934',
  border: '#2B254C',
  wellBg: '#0A0818',
  canvasBg: '#060412',
  canvasGrid: 'rgba(153, 59, 243, 0.14)',
  canvasLabel: '#938BB8',
  text: '#F1EFFA',
  textMuted: '#938BB8',
  violet: '#5C11CA',
  violetLight: '#993BF3',
  blue: '#3697FC',
  teal: '#01E4F2',
  copper: '#993BF3',
  neonAccent: '#EB03D5',
  meterLow: '#21ED5C',
  meterMid: '#01E4F2',
  meterWarn: '#FBBF24',
  meterHigh: '#FB4555',
  rec: '#FB4555',
  play: '#21ED5C',
  playhead: '#FFFFFF',
  knobFill: '#141225',
  knobTrack: '#2B254C',
  knobNeedle: '#F1EFFA',
  faderCapTop: '#CBD5E1',
  faderCapBottom: '#64748B',
  faderCapLine: '#F8FAFC',
  trackVocal: '#BE3AFC',
  trackAudio: '#3697FC',
  trackMidi: '#21ED5C',
  trackDrums: '#FB7628',
  trackBass: '#01E4F2',
};

export const LIGHT_CANVAS_PALETTE: StudioCanvasPalette = {
  theme: 'light',
  bg: '#F4F5FA',
  surface: '#FFFFFF',
  elevated: '#ECEEF6',
  border: '#D5D9E8',
  wellBg: '#E6E9F4',
  canvasBg: '#F8F9FD',
  canvasGrid: 'rgba(20, 20, 43, 0.11)',
  canvasLabel: '#5B6078',
  text: '#14142B',
  textMuted: '#5B6078',
  violet: '#7C3AED',
  violetLight: '#6D28D9',
  blue: '#3B82F6',
  teal: '#0FB5A0',
  copper: '#6D28D9',
  neonAccent: '#7C3AED',
  meterLow: '#22C55E',
  meterMid: '#0FB5A0',
  meterWarn: '#D97706',
  meterHigh: '#EF4444',
  rec: '#EF4444',
  play: '#22C55E',
  playhead: '#14142B',
  knobFill: '#FFFFFF',
  knobTrack: '#D5D9E8',
  knobNeedle: '#14142B',
  faderCapTop: '#FFFFFF',
  faderCapBottom: '#D5D9E8',
  faderCapLine: '#14142B',
  trackVocal: '#9333EA',
  trackAudio: '#2563EB',
  trackMidi: '#16A34A',
  trackDrums: '#EA580C',
  trackBass: '#0891B2',
};

export const OBSIDIAN_ORANGE_CANVAS_PALETTE: StudioCanvasPalette = {
  theme: 'obsidian-orange',
  bg: '#070709',
  surface: '#121216',
  elevated: '#1B1920',
  border: '#32251D',
  wellBg: '#0A090C',
  canvasBg: '#08070A',
  canvasGrid: 'rgba(184, 115, 51, 0.16)',
  canvasLabel: '#968778',
  text: '#FAF6F0',
  textMuted: '#968778',
  violet: '#FF5A1F',
  violetLight: '#F49752',
  blue: '#B87333',
  teal: '#FF7A3D',
  copper: '#D48C46',
  neonAccent: '#FF5A1F',
  meterLow: '#D48C46',
  meterMid: '#FF5A1F',
  meterWarn: '#FBBF24',
  meterHigh: '#EF4444',
  rec: '#EF4444',
  play: '#22C55E',
  playhead: '#FAF6F0',
  knobFill: '#181619',
  knobTrack: '#4A3323',
  knobNeedle: '#FAF6F0',
  faderCapTop: '#3A302B',
  faderCapBottom: '#181412',
  faderCapLine: '#FF5A1F',
  trackVocal: '#F49752',
  trackAudio: '#D48C46',
  trackMidi: '#FF7A3D',
  trackDrums: '#FF5A1F',
  trackBass: '#B87333',
};

export function hexToRgba(color: string, alpha: number): string {
  const clean = color.trim().replace('#', '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return color;
}

export function normalizeStudioTheme(value: unknown): StudioTheme {
  if (value === 'light') return 'light';
  if (value === 'obsidian-orange') return 'obsidian-orange';
  return 'dark';
}

export function toggleStudioTheme(current: StudioTheme): StudioTheme {
  return current === 'dark' ? 'light' : 'dark';
}

export function cycleStudioTheme(current: StudioTheme): StudioTheme {
  if (current === 'dark') return 'light';
  if (current === 'light') return 'obsidian-orange';
  return 'dark';
}

export function getThemeMetaColor(theme: StudioTheme): string {
  if (theme === 'light') return '#F4F5FA';
  if (theme === 'obsidian-orange') return '#070709';
  return '#03010C';
}

export function getThemeDisplayLabel(theme: StudioTheme, lang: 'en' | 'ar' = 'en'): string {
  const found = STUDIO_THEME_OPTIONS.find((opt) => opt.id === theme) ?? STUDIO_THEME_OPTIONS[0];
  return lang === 'ar' ? found.labelAr : found.label;
}

export function readStoredTheme(storage?: Pick<Storage, 'getItem'> | null): StudioTheme {
  try {
    const s = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!s) return 'dark';
    return normalizeStudioTheme(s.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'dark';
  }
}

export function persistStudioTheme(
  theme: StudioTheme,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  try {
    const s = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    s?.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // ignore storage quota/privacy failures
  }
}

export function applyStudioThemeToDocument(theme: StudioTheme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', theme);
  if (theme !== 'light') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', getThemeMetaColor(theme));
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<StudioTheme>(THEME_CHANGE_EVENT, { detail: theme }));
  }
}

export function readCurrentDocumentTheme(): StudioTheme {
  if (typeof document === 'undefined') return 'dark';
  return normalizeStudioTheme(document.documentElement.getAttribute('data-theme'));
}

export function getBaseCanvasPalette(theme: StudioTheme): StudioCanvasPalette {
  if (theme === 'light') return LIGHT_CANVAS_PALETTE;
  if (theme === 'obsidian-orange') return OBSIDIAN_ORANGE_CANVAS_PALETTE;
  return DARK_CANVAS_PALETTE;
}

export function readStudioCanvasPalette(): StudioCanvasPalette {
  const theme = readCurrentDocumentTheme();
  const fallback = getBaseCanvasPalette(theme);
  if (typeof document === 'undefined' || typeof getComputedStyle === 'undefined') {
    return fallback;
  }
  const cs = getComputedStyle(document.documentElement);
  const pick = (name: string, fb: string): string => {
    const v = cs.getPropertyValue(name).trim();
    return v || fb;
  };
  return {
    theme,
    bg: pick('--studio-bg', fallback.bg),
    surface: pick('--studio-surface', fallback.surface),
    elevated: pick('--studio-elevated', fallback.elevated),
    border: pick('--studio-border', fallback.border),
    wellBg: pick('--studio-well-bg', fallback.wellBg),
    canvasBg: pick('--studio-canvas-bg', fallback.canvasBg),
    canvasGrid: pick('--studio-canvas-grid', fallback.canvasGrid),
    canvasLabel: pick('--studio-canvas-label', fallback.canvasLabel),
    text: pick('--studio-text', fallback.text),
    textMuted: pick('--studio-text-muted', fallback.textMuted),
    violet: pick('--studio-violet', fallback.violet),
    violetLight: pick('--studio-violet-light', fallback.violetLight),
    blue: pick('--studio-blue', fallback.blue),
    teal: pick('--studio-teal', fallback.teal),
    copper: pick('--studio-copper', fallback.copper),
    neonAccent: pick('--studio-neon-accent', fallback.neonAccent),
    meterLow: pick('--studio-meter-low', fallback.meterLow),
    meterMid: pick('--studio-meter-mid', fallback.meterMid),
    meterWarn: pick('--studio-meter-warn', fallback.meterWarn),
    meterHigh: pick('--studio-meter-high', fallback.meterHigh),
    rec: pick('--studio-rec', fallback.rec),
    play: pick('--studio-play', fallback.play),
    playhead: pick('--studio-playhead', fallback.playhead),
    knobFill: fallback.knobFill,
    knobTrack: pick('--studio-knob-track', fallback.knobTrack),
    knobNeedle: pick('--studio-knob-needle', fallback.knobNeedle),
    faderCapTop: pick('--studio-fader-cap-top', fallback.faderCapTop),
    faderCapBottom: pick('--studio-fader-cap-bottom', fallback.faderCapBottom),
    faderCapLine: pick('--studio-fader-cap-line', fallback.faderCapLine),
    trackVocal: pick('--studio-track-vocal', fallback.trackVocal),
    trackAudio: pick('--studio-track-audio', fallback.trackAudio),
    trackMidi: pick('--studio-track-midi', fallback.trackMidi),
    trackDrums: pick('--studio-track-drums', fallback.trackDrums),
    trackBass: pick('--studio-track-bass', fallback.trackBass),
  };
}

export function useStudioThemeSignal(): StudioTheme {
  const [theme, setTheme] = useState<StudioTheme>(() => readCurrentDocumentTheme());

  useEffect(() => {
    const onThemeChange = (ev: Event) => {
      const detail = (ev as CustomEvent<StudioTheme>).detail;
      setTheme(normalizeStudioTheme(detail ?? readCurrentDocumentTheme()));
    };
    window.addEventListener(THEME_CHANGE_EVENT, onThemeChange);
    return () => window.removeEventListener(THEME_CHANGE_EVENT, onThemeChange);
  }, []);

  return theme;
}
