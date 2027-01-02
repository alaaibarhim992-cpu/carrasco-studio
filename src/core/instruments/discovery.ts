import {
  CanonicalInstrumentId,
  InstrumentCategory,
  InstrumentControlSettings,
  InstrumentId,
  ProjectState,
} from '../types';
import {
  getInstrumentDefinition,
  INSTRUMENT_CATEGORIES,
  InstrumentCategoryMeta,
  InstrumentDefinition,
  resolveInstrumentId,
} from './registry';

const FAVORITES_STORAGE_KEY = 'carrasco-inst-favorites-v1';
const RECENT_STORAGE_KEY = 'carrasco-inst-recent-v1';
const MAX_RECENT_INSTRUMENTS = 8;

/**
 * Normalizes Arabic and Latin text for responsive instrument search:
 * - Strips Arabic harakat/tashkeel (\u064B-\u065F, \u0670, tatweel \u0640)
 * - Unifies hamza/alef forms (أ إ آ ٱ -> ا)
 * - Unifies taa marbuta (ة -> ه) and alef maqsura (ى -> ي)
 * - Collapses whitespace & lowercases ASCII
 */
export function normalizeInstrumentSearchText(input: string): string {
  return input
    .normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchesInstrumentQuery(
  inst: Pick<InstrumentDefinition, 'id' | 'nameEn' | 'nameAr' | 'category' | 'family'>,
  rawQuery: string,
  categories: InstrumentCategoryMeta[] = INSTRUMENT_CATEGORIES
): boolean {
  const q = normalizeInstrumentSearchText(rawQuery);
  if (!q) return true;

  const cat = categories.find((c) => c.id === inst.category);
  const haystack = normalizeInstrumentSearchText(
    [
      inst.nameEn,
      inst.nameAr,
      inst.id.replace(/-/g, ' '),
      inst.family,
      cat?.label ?? '',
      cat?.labelAr ?? '',
    ].join(' ')
  );

  const tokens = q.split(' ').filter(Boolean);
  return tokens.every((tok) => haystack.includes(tok));
}

export interface ResolvedInstrumentControls {
  volume: number;
  attack: number;
  release: number;
  cutoff: number;
  reverbSend: number;
  toneA: number;
  toneB: number;
  defaults: {
    volume: number;
    attack: number;
    release: number;
    cutoff: number;
    reverbSend: number;
    toneA: number;
    toneB: number;
  };
  isModified: boolean;
}

export function getInstrumentControlDefaults(id: InstrumentId | string): ResolvedInstrumentControls['defaults'] {
  const def = getInstrumentDefinition(id);
  return {
    volume: 1.0,
    attack: Math.max(0.002, Math.min(1.5, def.defaultAttack)),
    release: Math.max(0.02, Math.min(2.5, def.defaultRelease)),
    cutoff: Math.max(120, Math.min(18000, def.defaultCutoffHz)),
    reverbSend: 0,
    toneA: 0,
    toneB: 0,
  };
}

export function resolveInstrumentControls(
  project: Pick<ProjectState, 'instrumentSettings'> | undefined,
  id: InstrumentId | string
): ResolvedInstrumentControls {
  const canonical = resolveInstrumentId(id);
  const defaults = getInstrumentControlDefaults(canonical);
  const stored = project?.instrumentSettings?.[canonical];

  const volume =
    typeof stored?.volume === 'number' ? Math.max(0, Math.min(1.5, stored.volume)) : defaults.volume;
  const attack =
    typeof stored?.attack === 'number' ? Math.max(0.002, Math.min(1.5, stored.attack)) : defaults.attack;
  const release =
    typeof stored?.release === 'number' ? Math.max(0.02, Math.min(2.5, stored.release)) : defaults.release;
  const cutoff =
    typeof stored?.cutoff === 'number' ? Math.max(120, Math.min(18000, stored.cutoff)) : defaults.cutoff;
  const reverbSend =
    typeof stored?.reverbSend === 'number'
      ? Math.max(0, Math.min(1, stored.reverbSend))
      : defaults.reverbSend;

  const toneA = Math.max(-1, Math.min(1, stored?.toneA ?? 0));
  const toneB = Math.max(-1, Math.min(1, stored?.toneB ?? 0));

  const isModified =
    toneA !== 0 ||
    toneB !== 0 ||
    Math.abs(volume - defaults.volume) > 0.005 ||
    Math.abs(attack - defaults.attack) > 0.0008 ||
    Math.abs(release - defaults.release) > 0.002 ||
    Math.abs(cutoff - defaults.cutoff) > 5 ||
    Math.abs(reverbSend - defaults.reverbSend) > 0.005;

  return {
    volume,
    attack,
    release,
    cutoff,
    reverbSend,
    toneA,
    toneB,
    defaults,
    isModified,
  };
}

export function applyControlPatchToSettings(
  current: InstrumentControlSettings | undefined,
  patch: Partial<InstrumentControlSettings>,
  id: InstrumentId | string
): InstrumentControlSettings | undefined {
  const defaults = getInstrumentControlDefaults(id);
  const merged: InstrumentControlSettings = { ...current, ...patch };

  const clean: InstrumentControlSettings = {};
  if (typeof merged.volume === 'number' && Math.abs(merged.volume - defaults.volume) > 0.004) {
    clean.volume = Number(Math.max(0, Math.min(1.5, merged.volume)).toFixed(3));
  }
  if (typeof merged.attack === 'number' && Math.abs(merged.attack - defaults.attack) > 0.0005) {
    clean.attack = Number(Math.max(0.002, Math.min(1.5, merged.attack)).toFixed(4));
  }
  if (typeof merged.release === 'number' && Math.abs(merged.release - defaults.release) > 0.002) {
    clean.release = Number(Math.max(0.02, Math.min(2.5, merged.release)).toFixed(3));
  }
  if (typeof merged.cutoff === 'number' && Math.abs(merged.cutoff - defaults.cutoff) > 4) {
    clean.cutoff = Math.round(Math.max(120, Math.min(18000, merged.cutoff)));
  }
  if (typeof merged.reverbSend === 'number' && Math.abs(merged.reverbSend - defaults.reverbSend) > 0.004) {
    clean.reverbSend = Number(Math.max(0, Math.min(1, merged.reverbSend)).toFixed(3));
  }

  for (const key of ['toneA', 'toneB'] as const) {
    const v = merged[key];
    if (typeof v === 'number' && Math.abs(v) > 0.01) clean[key] = Number(Math.max(-1, Math.min(1, v)).toFixed(2));
  }

  return Object.keys(clean).length > 0 ? clean : undefined;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function getSafeStorage(storage?: StorageLike): StorageLike | null {
  if (storage) return storage;
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

export function readFavoriteInstruments(storage?: StorageLike): CanonicalInstrumentId[] {
  const st = getSafeStorage(storage);
  if (!st) return [];
  try {
    const raw = st.getItem(FAVORITES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<CanonicalInstrumentId>();
    for (const item of parsed) {
      if (typeof item === 'string') {
        seen.add(resolveInstrumentId(item));
      }
    }
    return Array.from(seen);
  } catch {
    return [];
  }
}

export function toggleFavoriteInstrument(
  list: CanonicalInstrumentId[],
  id: InstrumentId | string,
  storage?: StorageLike
): CanonicalInstrumentId[] {
  const canonical = resolveInstrumentId(id);
  const exists = list.includes(canonical);
  const next = exists ? list.filter((x) => x !== canonical) : [canonical, ...list];
  const st = getSafeStorage(storage);
  try {
    st?.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export function readRecentInstruments(storage?: StorageLike): CanonicalInstrumentId[] {
  const st = getSafeStorage(storage);
  if (!st) return [];
  try {
    const raw = st.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<CanonicalInstrumentId>();
    for (const item of parsed) {
      if (typeof item === 'string') {
        seen.add(resolveInstrumentId(item));
        if (seen.size >= MAX_RECENT_INSTRUMENTS) break;
      }
    }
    return Array.from(seen);
  } catch {
    return [];
  }
}

export function pushRecentInstrument(
  list: CanonicalInstrumentId[],
  id: InstrumentId | string,
  storage?: StorageLike
): CanonicalInstrumentId[] {
  const canonical = resolveInstrumentId(id);
  const next = [canonical, ...list.filter((x) => x !== canonical)].slice(0, MAX_RECENT_INSTRUMENTS);
  const st = getSafeStorage(storage);
  try {
    st?.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function getCategoryCssVars(category: InstrumentCategory): Record<string, string> {
  return {
    '--cat-color': `var(--inst-cat-${category})`,
    '--cat-tint': `var(--inst-cat-${category}-tint)`,
    '--cat-border': `var(--inst-cat-${category}-border)`,
    '--cat-text': `var(--inst-cat-${category}-text)`,
  };
}

const INST_FILTERS_EXPANDED_KEY = 'carrasco-inst-filters-expanded-v1';
const INST_PANEL_EXPANDED_KEY = 'carrasco-inst-panel-expanded-v1';

export function readInstrumentsFiltersExpanded(storage?: StorageLike): boolean {
  const st = getSafeStorage(storage);
  if (!st) return false;
  try {
    return st.getItem(INST_FILTERS_EXPANDED_KEY) === 'true';
  } catch {
    return false;
  }
}

export function writeInstrumentsFiltersExpanded(expanded: boolean, storage?: StorageLike): void {
  const st = getSafeStorage(storage);
  try {
    st?.setItem(INST_FILTERS_EXPANDED_KEY, expanded ? 'true' : 'false');
  } catch {
    // ignore storage errors
  }
}

export function readInstrumentsPanelExpanded(defaultExpanded: boolean, storage?: StorageLike): boolean {
  const st = getSafeStorage(storage);
  if (!st) return defaultExpanded;
  try {
    const raw = st.getItem(INST_PANEL_EXPANDED_KEY);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return defaultExpanded;
  } catch {
    return defaultExpanded;
  }
}

export function writeInstrumentsPanelExpanded(expanded: boolean, storage?: StorageLike): void {
  const st = getSafeStorage(storage);
  try {
    st?.setItem(INST_PANEL_EXPANDED_KEY, expanded ? 'true' : 'false');
  } catch {
    // ignore storage errors
  }
}

