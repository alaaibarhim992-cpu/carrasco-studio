import { InstrumentControlSettings, InstrumentId } from '../types';
import { getInstrumentControlDefaults } from './discovery';
import { getInstrumentDefinition } from './registry';

// [English, Arabic, cutoff multiplier, attack multiplier, release multiplier, reverb send]
type Row = [string, string, number, number, number, number];

const ORIGINAL: Row = ['Original', 'الأصلي', 1, 1, 1, 0];

const BY_CATEGORY: Record<string, Row[]> = {
  keys: [['Soft', 'ناعم', 0.5, 3, 1.6, 0.2], ['Bright', 'لامع', 1.9, 1, 1, 0.1], ['Hall', 'قاعة', 1, 1, 2.5, 0.55]],
  strings: [['Warm', 'دافي', 0.55, 1.5, 1.4, 0.2], ['Cinematic', 'سينمائي', 1, 12, 3, 0.6], ['Short', 'قصير', 1.4, 1, 0.3, 0.1]],
  eastern: [['Warm', 'دافي', 0.55, 1, 1.2, 0.15], ['Sharp', 'حاد', 2, 1, 0.7, 0.08], ['Tarab Hall', 'طرب', 0.9, 1, 2.6, 0.5]],
  winds: [['Breathy Soft', 'هادي', 0.55, 4, 1.5, 0.25], ['Solo', 'صولو', 1.6, 1, 1, 0.15], ['Valley', 'صدى واسع', 1, 2, 2.5, 0.6]],
  brass: [['Mellow', 'مكتوم', 0.45, 2, 1.2, 0.2], ['Stab', 'ضربة', 1.8, 0.4, 0.3, 0.1], ['Fanfare', 'احتفالي', 1.4, 1, 1.8, 0.45]],
  mallets: [['Felt', 'مضرب ناعم', 0.45, 3, 1, 0.2], ['Crystal', 'كريستال', 2.2, 1, 2, 0.35], ['Dry', 'جاف', 1, 1, 0.35, 0]],
  percussion: [['Dry', 'جاف', 1, 1, 0.4, 0], ['Deep', 'عميق', 0.45, 1, 1.3, 0.15], ['Arena', 'مسرح', 1.3, 1, 2, 0.5]],
  synths: [['Dark', 'غامق', 0.35, 1, 1.3, 0.2], ['Pad', 'باد', 0.8, 25, 4, 0.5], ['Pluck', 'نقرة', 1.5, 1, 0.25, 0.15]],
};

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export interface InstrumentPreset {
  nameEn: string;
  nameAr: string;
  settings: Required<Omit<InstrumentControlSettings, 'volume' | 'toneA' | 'toneB'>>;
}

/** Ready sounds for one instrument, built on top of its own defaults. Volume is left to the user. */
export function getInstrumentPresets(id: InstrumentId | string): InstrumentPreset[] {
  const d = getInstrumentControlDefaults(id);
  const rows = [ORIGINAL, ...(BY_CATEGORY[getInstrumentDefinition(id).category] ?? [])];
  return rows.map(([nameEn, nameAr, cut, atk, rel, reverbSend]) => ({
    nameEn,
    nameAr,
    settings: {
      cutoff: Math.round(clamp(d.cutoff * cut, 150, 16000)),
      attack: clamp(d.attack * atk, 0.002, 0.8),
      release: clamp(d.release * rel, 0.02, 2),
      reverbSend,
    },
  }));
}
