import { InstrumentId } from '../types';
import { getInstrumentDefinition } from './registry';
import type { InstrumentPatch } from './registry';

// Two extra controls per instrument, chosen by how its sound is made. 0 = the original sound.
type Knob = 'pick' | 'sustain' | 'vibrato' | 'air' | 'strike' | 'ring' | 'bite' | 'width' | 'reso' | 'glide';

const BY_METHOD: Record<string, [Knob, Knob]> = {
  karplus: ['pick', 'sustain'],
  'bowed-strings': ['vibrato', 'air'],
  'formant-wind': ['vibrato', 'air'],
  'formant-brass': ['vibrato', 'air'],
  'choir-formant': ['vibrato', 'air'],
  'piano-inharmonic': ['strike', 'ring'],
  'organ-additive': ['vibrato', 'strike'],
  fm: ['bite', 'ring'],
  'subtractive-synth': ['width', 'reso'],
  theremin: ['vibrato', 'glide'],
  'percussion-membrane': ['strike', 'ring'],
  'percussion-metal': ['strike', 'ring'],
};

const LABELS: Record<Knob, [string, string]> = {
  pick: ['Pick Position', 'مكان الريشة'],
  sustain: ['String Sustain', 'رنين الوتر'],
  vibrato: ['Vibrato', 'الاهتزاز'],
  air: ['Bow / Breath', 'القوس / النفَس'],
  strike: ['Strike', 'صوت الضربة'],
  ring: ['Ring', 'طول الرنين'],
  bite: ['Bite', 'حدة الصوت'],
  width: ['Width', 'اتساع الصوت'],
  reso: ['Resonance', 'رنين الفلتر'],
  glide: ['Glide', 'الانزلاق'],
};

/** True when the instrument already has some of this quality, so it can also be turned down. */
function canLower(knob: Knob, p: InstrumentPatch): boolean {
  if (knob === 'pick') return (p.karplusPickPos ?? 0.25) < 0.4;
  if (knob === 'air' && p.method === 'choir-formant') return false;
  if (knob === 'vibrato') return !!(p.vibratoRateHz && p.vibratoDepthCents);
  if (knob === 'air' || knob === 'strike') return (p.noiseAmount ?? 0) > 0.005;
  if (knob === 'width') return (p.detuneSpreadCents?.length ?? 0) > 1;
  return true;
}

export function getFamilyControls(id: InstrumentId | string) {
  const def = getInstrumentDefinition(id);
  const patch = def.createPatch();
  return (BY_METHOD[def.synthMethod] ?? []).map((knob, i) => ({
    key: i === 0 ? ('toneA' as const) : ('toneB' as const),
    labelEn: LABELS[knob][0],
    labelAr: LABELS[knob][1],
    min: canLower(knob, patch) ? -1 : 0,
  }));
}

/** Changes a freshly created patch in place. */
export function applyFamilyControls(patch: InstrumentPatch, toneA = 0, toneB = 0): InstrumentPatch {
  (BY_METHOD[patch.method] ?? []).forEach((knob, i) => {
    const v = Math.max(-1, Math.min(1, i === 0 ? toneA : toneB));
    if (!v) return;
    const scale = (base: number, up: number) => (v > 0 ? base + v * up : base * (1 + v));
    switch (knob) {
      case 'pick': {
        // + moves the pick toward the bridge (sharper), - toward the middle of the string (rounder).
        const pos = patch.karplusPickPos ?? 0.25;
        patch.karplusPickPos = pos + Math.abs(v) * ((v > 0 ? 0.06 : 0.47) - pos);
        break;
      }
      case 'sustain':
        patch.decaySec *= Math.pow(2, v);
        patch.karplusDamping = 1 - (1 - (patch.karplusDamping ?? 0.99)) * Math.pow(2.5, -v);
        break;
      case 'vibrato':
        patch.vibratoRateHz = patch.vibratoRateHz || 5.5;
        patch.vibratoDepthCents = scale(patch.vibratoDepthCents ?? 0, 30);
        break;
      case 'air':
      case 'strike':
        patch.noiseAmount = scale(patch.noiseAmount ?? 0, 0.2);
        patch.noiseDecaySec = (patch.noiseDecaySec ?? 0.04) * (1 + Math.max(0, v) * (knob === 'air' ? 8 : 2));
        break;
      case 'ring':
        patch.decaySec *= Math.pow(3, v);
        patch.sustainLevel = Math.min(1, patch.sustainLevel * Math.pow(1.6, v));
        break;
      case 'bite':
        patch.fmModIndex = (patch.fmModIndex ?? 1.5) * Math.pow(2.5, v);
        break;
      case 'width': {
        const spread = (patch.detuneSpreadCents?.length ?? 0) > 1 ? patch.detuneSpreadCents! : [-9, 9];
        patch.detuneSpreadCents = spread.map((c) => c * (1 + v));
        break;
      }
      case 'reso':
        patch.filterQ = (patch.filterQ || 0.7) * Math.pow(4, v);
        break;
      case 'glide':
        patch.glideSec = (patch.glideSec || 0.05) * Math.pow(4, v);
        break;
    }
  });
  return patch;
}
