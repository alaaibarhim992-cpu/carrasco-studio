export type DetectTempoOnImportMode = 'off' | 'ask' | 'auto';

const STORAGE_KEY = 'carrasco_detect_tempo_mode_v1';

export function getDetectTempoOnImportMode(): DetectTempoOnImportMode {
  if (typeof localStorage === 'undefined') return 'auto';
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === 'off' || raw === 'ask' || raw === 'auto') {
      return raw;
    }
    return 'auto';
  } catch {
    return 'auto';
  }
}

export function setDetectTempoOnImportMode(mode: DetectTempoOnImportMode): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // ignore storage errors
  }
}
