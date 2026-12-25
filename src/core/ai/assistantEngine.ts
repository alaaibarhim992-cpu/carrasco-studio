import {
  clampMidiToInstrumentRange,
  getInstrumentDefinition,
  INSTRUMENT_REGISTRY,
} from '../instruments/registry';
import { createEffectInstance, EFFECT_CATALOG } from '../presets';
import { NOTE_NAMES, ScaleId, SCALES } from '../musicTheory';
import {
  BusId,
  CanonicalInstrumentId,
  EffectInstance,
  EffectType,
  Language,
  MidiNote,
  ProjectState,
} from '../types';
import {
  COPYRIGHT_GUARDRAIL_TEXT,
  formatAiErrorMessage,
  getAiClientSnapshot,
  requestStructuredAi,
  resolveAiLanguage,
  streamAiAssistantChat,
} from './aiClient';
import { BEAT_GENRE_DEFAULTS, generateBeatArrangement, makeFreshBeatSeed } from './beatGenerator';
import { BEAT_GENRE_PROFILES, parsePromptToBeatSpec } from './beatGenres';
import { generateChordProgression, generateCounterMelody, generateScaleMelody } from './musicTheoryAi';
import {
  AIChatMessage,
  AIProjectContextSnapshot,
  AIProposal,
  AIProposalAction,
  AIProviderId,
  AIProviderInfo,
  BeatGenConfig,
  BeatGenre,
  BeatMood,
  ValidationResult,
} from '../types';

export const OFFLINE_RULES_LABEL_EN = 'Offline rules (not AI)';
export const OFFLINE_RULES_LABEL_AR = 'قواعد محلية بدون إنترنت (ليس ذكاءً اصطناعياً)';

const CANONICAL_IDS_SET = new Set<string>(INSTRUMENT_REGISTRY.map((d) => d.id));
const VALID_SCALE_SET = new Set<string>(SCALES.map((s) => s.id));
const VALID_EFFECT_MAP = new Map(EFFECT_CATALOG.map((e) => [e.type, e]));

export const AI_PROVIDERS: AIProviderInfo[] = [
  {
    id: 'local-engine',
    name: 'Offline Rules Engine',
    nameAr: 'محرك القواعد المحلي',
    modelLabel: OFFLINE_RULES_LABEL_EN,
    costBadge: 'Offline · Not AI',
    costBadgeAr: 'محلي · ليس ذكاءً اصطناعياً',
    description: 'Deterministic music theory, maqam beat composer, & mix advisor running locally without network.',
    descriptionAr: 'قواعد تأليف موسيقي ومقامات عربية ونصائح مكس محلياً بدون إنترنت.',
    offlineCapable: true,
  },
  {
    id: 'gemini-free',
    name: 'Gemini Cloud Producer',
    nameAr: 'Gemini السحابي',
    modelLabel: 'gemini-3.5-flash-lite (Server Proxy)',
    costBadge: 'Cloud AI · Auto/Online',
    costBadgeAr: 'سحابي · عبر الخادم',
    description: 'Streams real bilingual coaching & structured DAW proposals via secure server routes.',
    descriptionAr: 'يبث استشارات موسيقية مباشرة واقتراحات تعديل فعلية عبر مسار الخادم الآمن.',
    offlineCapable: false,
  },
];

export function shouldAttachStructuredProposal(prompt: string): boolean {
  const low = prompt.toLowerCase();
  return /(beat|bpm|tempo|melody|bass|808|chord|progression|counter|mix|master|clarity|eq|reverb|delay|comp|limiter|saturat|chorus|flanger|phaser|widener|pan|volume|mute|solo|track|add|create|make|set|change|apply|fix|propose|بيت|توزيع|سرعة|لحن|مقام|كورد|بيس|باس|كونتر|مكس|ماستر|ريفيرب|ديلي|ايكو|ضاغط|ليمت|تراك|أضف|اضف|اعمل|اصنع|صنع|عدل|غيّر|غير|طبق)/i.test(
    low
  );
}

export function clampEffectParam(
  effectType: EffectType,
  key: string,
  value: number
): { key: string; value: number } | null {
  const spec = VALID_EFFECT_MAP.get(effectType);
  if (!spec || !Number.isFinite(value)) return null;
  const paramMeta = spec.params.find((p) => p.key === key);
  if (!paramMeta) return null;
  const clamped = Math.max(paramMeta.min, Math.min(paramMeta.max, value));
  return { key, value: Number(clamped.toFixed(3)) };
}

function snapAndClampMidiLayerNotes(
  rawNotes: unknown,
  instrument: CanonicalInstrumentId,
  bars = 4
): MidiNote[] {
  if (!Array.isArray(rawNotes)) return [];
  const maxBeat = Math.max(4, Math.min(128, bars * 4));
  const out: MidiNote[] = [];
  rawNotes.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') return;
    const item = raw as Record<string, unknown>;
    const rawPitch = Number(item.pitch);
    const rawStart = Number(item.startBeat);
    const rawDur = Number(item.durationBeats);
    const rawVel = Number(item.velocity);
    if (!Number.isFinite(rawPitch) || !Number.isFinite(rawStart)) return;
    const startBeat = Math.max(0, Math.min(maxBeat - 0.25, Math.round(rawStart * 4) / 4));
    const durBase = Number.isFinite(rawDur) && rawDur > 0 ? Math.round(rawDur * 4) / 4 : 0.5;
    const durationBeats = Math.max(0.25, Math.min(8, Math.min(maxBeat - startBeat, durBase)));
    const pitch = clampMidiToInstrumentRange(instrument, rawPitch);
    const velocity = Math.max(35, Math.min(127, Math.round(Number.isFinite(rawVel) ? rawVel : 98)));
    out.push({
      id: `ai-lay-${Date.now().toString(36)}-${idx}`,
      pitch,
      startBeat: Number(startBeat.toFixed(3)),
      durationBeats: Number(durationBeats.toFixed(3)),
      velocity,
    });
  });
  return out;
}

export function buildOfflineProposal(
  prompt: string,
  context: AIProjectContextSnapshot,
  lang: Language,
  source: 'offline-generator' | 'offline-fallback' = 'offline-generator'
): AIProposal {
  const uiLang = resolveAiLanguage(lang);
  const low = prompt.toLowerCase();
  const baseCfg: BeatGenConfig = {
    genre:
      context.genre && context.genre in BEAT_GENRE_PROFILES
        ? (context.genre as BeatGenre)
        : 'old-school-boombap',
    bpm: context.bpm || 120,
    keyRoot: context.estimatedRoot ?? 2,
    scaleId: context.estimatedScaleId ?? 'natural-minor',
    mood: 'dark',
    energy: 75,
    swing: 0.24,
    complexity: 0.55,
    rhythmStyle: 'bounce',
    bars: 4,
    layers: {
      drums: true,
      bass: true,
      melody: true,
      chords: true,
      counterMelody: true,
      arpeggio: false,
    },
  };

  const parsedSpec = parsePromptToBeatSpec(prompt, baseCfg);
  const parsedCfg = parsedSpec.config;
  const actions: AIProposalAction[] = [];
  let editableConfig: BeatGenConfig | undefined;

  let title = 'Studio Production Proposal';
  let titleAr = 'مقترح تعديل على المشروع';
  let summary = `Prepared rule-based edits in ${NOTE_NAMES[parsedCfg.keyRoot]} (${parsedCfg.scaleId}) at ${parsedCfg.bpm} BPM.`;
  let summaryAr = `تم تجهيز تعديلات بالقواعد المحلية على مقام ${NOTE_NAMES[parsedCfg.keyRoot]} (${parsedCfg.scaleId}) بسرعة ${parsedCfg.bpm} BPM.`;
  let tips = [
    'Review or adjust the actions below before clicking Approve & Apply.',
    'Every applied edit can be undone cleanly with Undo.',
  ];
  let tipsAr = [
    'راجع أو عدّل العناصر أدناه قبل الضغط على موافقة وتطبيق.',
    'يمكن التراجع عن أي تعديل بسهولة عبر زر Undo.',
  ];

  // 1. Explicit BPM request
  const bpmMatch = prompt.match(/\b(\d{2,3})\s*bpm\b/i) ?? prompt.match(/\bbpm\s*(?:to|=|:)?\s*(\d{2,3})\b/i);
  if (bpmMatch && !/(beat|trap|drill|hip\s*hop|boombap|house|بيت|توزيع)/i.test(low)) {
    const targetBpm = Math.max(55, Math.min(220, Number(bpmMatch[1])));
    title = `Set Project Tempo to ${targetBpm} BPM`;
    titleAr = `ضبط سرعة المشروع على ${targetBpm} BPM`;
    summary = `Updates project tempo cleanly to ${targetBpm} BPM.`;
    summaryAr = `يضبط سرعة المشروع إلى ${targetBpm} BPM.`;
    actions.push({ kind: 'set-bpm', bpm: targetBpm });
  } else if (/(reverb|delay|saturat|comp|limiter|eq|ريفيرب|ديلي|ضاغط|ليمت|تشبع)/i.test(low) && !/(master|ماستر)/i.test(low)) {
    const fxType: EffectType = /(reverb|ريفيرب)/i.test(low)
      ? 'reverb'
      : /(delay|ديلي)/i.test(low)
      ? 'delay'
      : /(saturat|تشبع)/i.test(low)
      ? 'saturation'
      : /(comp|ضاغط)/i.test(low)
      ? 'compressor'
      : /(lim|ليمت)/i.test(low)
      ? 'limiter'
      : 'parametric-eq';
    const targetTrack =
      (context.tracks ?? []).find((t) => low.includes(t.name.toLowerCase())) ??
      (context.tracks ?? []).find((t) => t.type !== 'drum') ??
      (context.tracks ?? [])[0];
    const fx = createEffectInstance(fxType, `ai-${fxType}-${Date.now().toString(36)}`);
    if (targetTrack) {
      title = `Add ${fx.name} to ${targetTrack.name}`;
      titleAr = `إضافة ${fx.name} إلى ${targetTrack.name}`;
      summary = `Inserts a calibrated ${fx.name} on "${targetTrack.name}".`;
      summaryAr = `يضيف مؤثر ${fx.name} مضبوطاً على مسار "${targetTrack.name}".`;
      actions.push({
        kind: 'update-track-effects',
        trackId: targetTrack.id,
        trackName: targetTrack.name,
        effects: [fx],
      });
    } else {
      title = `Add ${fx.name} to Master`;
      titleAr = `إضافة ${fx.name} إلى الماستر`;
      actions.push({ kind: 'update-master-effects', effects: [fx] });
    }
  } else if (/(mix|master|clarity|مكس|ماستر|تحسين\s*الصوت)/i.test(low)) {
    title = 'Mix Clarity & Master Headroom Chain';
    titleAr = 'سلسلة تحسين وضوح المكس والماستر';
    summary = 'Adds Parametric EQ mud-cut, gentle glue compression, and a -0.5 dB true-peak limiter to Master.';
    summaryAr = 'يضيف معادل ترددات وضغط تماسك ومحدّد قمم -0.5 dB لقناة الماستر.';
    const eq = createEffectInstance('parametric-eq', 'ai-mix-eq');
    eq.params = { ...eq.params, b1Freq: 32, b4Freq: 280, b4Gain: -2.0, b7Gain: 1.5 };
    const comp = createEffectInstance('compressor', 'ai-mix-comp');
    comp.params = { ...comp.params, threshold: -16, ratio: 2.5, attack: 20, release: 140, makeup: 1.5 };
    const lim = createEffectInstance('limiter', 'ai-mix-lim');
    lim.params = { ...lim.params, inputGain: 2.0, threshold: -2.0, ceiling: -0.5, truePeak: 1 };
    actions.push({ kind: 'update-master-effects', effects: [eq, comp, lim], masterVolume: 0.94 });
  } else if (/(counter\s*melody|كونتر|لحن\s*مضاد)/i.test(low)) {
    title = 'Harmonic Counter-Melody Layer';
    titleAr = 'طبقة لحن مضاد (Counter Melody)';
    summary = `Generates a complementary counter-melody locked to ${NOTE_NAMES[parsedCfg.keyRoot]} ${parsedCfg.scaleId}.`;
    summaryAr = `يولّد طبقة لحن مضاد متناغمة مع سلم ${NOTE_NAMES[parsedCfg.keyRoot]} (${parsedCfg.scaleId}).`;
    const inst: CanonicalInstrumentId = 'fm-bell';
    const notes = generateCounterMelody([], parsedCfg.keyRoot, parsedCfg.scaleId, 4).map((n) => ({
      ...n,
      pitch: clampMidiToInstrumentRange(inst, n.pitch),
    }));
    actions.push({
      kind: 'add-midi-layer',
      trackName: 'AI Counter Bells',
      instrument: inst,
      busTarget: 'music',
      notes,
      color: '#38BDF8',
    });
  } else if (/(chord|progression|كورد|تآلف)/i.test(low)) {
    title = `Chord Progression (${NOTE_NAMES[parsedCfg.keyRoot]} ${parsedCfg.scaleId})`;
    titleAr = `تتابع كوردات (${NOTE_NAMES[parsedCfg.keyRoot]} ${parsedCfg.scaleId})`;
    summary = 'Inserts a 4-bar harmonic chord progression tuned to your project key.';
    summaryAr = 'يضيف تتابع كوردات من 4 موازير متناسق مع مقام المشروع الحالي.';
    const inst: CanonicalInstrumentId = parsedSpec.preferredInstruments?.chords ?? 'velvet-pad';
    const notes = generateChordProgression(parsedCfg.keyRoot, parsedCfg.scaleId, 4, 'arabic').map((n) => ({
      ...n,
      pitch: clampMidiToInstrumentRange(inst, n.pitch),
    }));
    actions.push({
      kind: 'add-midi-layer',
      trackName: 'AI Chords',
      instrument: inst,
      busTarget: 'music',
      notes,
      color: '#A78BFA',
    });
  } else if (/(808|bass|بيس|باس)/i.test(low) && !/(beat|بيت|trap|تراب)/i.test(low)) {
    title = 'Root-Locked Bassline';
    titleAr = 'خط بيس متناسق مع السلم';
    summary = `Builds a bass pattern anchored to ${NOTE_NAMES[parsedCfg.keyRoot]} at ${parsedCfg.bpm} BPM.`;
    summaryAr = `ينشئ خط بيس مرتبطاً بنغمة الأساس ${NOTE_NAMES[parsedCfg.keyRoot]} بسرعة ${parsedCfg.bpm} BPM.`;
    const inst: CanonicalInstrumentId = parsedSpec.preferredInstruments?.bass ?? BEAT_GENRE_DEFAULTS[parsedCfg.genre].bassInst;
    const beat = generateBeatArrangement(
      {
        ...parsedCfg,
        layers: { drums: false, bass: true, melody: false, chords: false, counterMelody: false, arpeggio: false },
      },
      makeFreshBeatSeed(),
      { preferredInstruments: { ...parsedSpec.preferredInstruments, bass: inst } }
    );
    actions.push({
      kind: 'add-midi-layer',
      trackName: 'AI Bassline',
      instrument: inst,
      busTarget: 'drums',
      notes: beat.tracks.bassNotes,
      color: '#FF6B2B',
    });
  } else if (/(melody|لحن|مقام|kurd|كرد|hijaz|حجاز)/i.test(low) && !/(beat|بيت)/i.test(low)) {
    title = `Scale-Locked Melody (${NOTE_NAMES[parsedCfg.keyRoot]} ${parsedCfg.scaleId})`;
    titleAr = `لحن على مقام ${NOTE_NAMES[parsedCfg.keyRoot]} (${parsedCfg.scaleId})`;
    summary = 'Composes a 4-bar expressive lead melody ready for Piano Roll editing.';
    summaryAr = 'يؤلف لحناً تعبيرياً من 4 موازير جاهزاً للتعديل داخل Piano Roll.';
    const inst: CanonicalInstrumentId = parsedSpec.preferredInstruments?.melody ?? BEAT_GENRE_DEFAULTS[parsedCfg.genre].melodyInst;
    const notes = generateScaleMelody(parsedCfg.keyRoot, parsedCfg.scaleId, 4, 'medium', makeFreshBeatSeed()).map((n) => ({
      ...n,
      pitch: clampMidiToInstrumentRange(inst, n.pitch),
    }));
    actions.push({
      kind: 'add-midi-layer',
      trackName: 'AI Lead Melody',
      instrument: inst,
      busTarget: 'music',
      notes,
      color: '#14D8C0',
    });
  } else {
    const seed = makeFreshBeatSeed();
    const beat = generateBeatArrangement(parsedCfg, seed, {
      preferredInstruments: parsedSpec.preferredInstruments,
      matchStatus: parsedSpec.matchStatus,
      interpretedSpec: parsedSpec.interpretedSpec,
    });
    editableConfig = parsedCfg;
    title = `${BEAT_GENRE_DEFAULTS[parsedCfg.genre].label} Arrangement (${parsedCfg.bpm} BPM)`;
    titleAr = `توزيع ${BEAT_GENRE_DEFAULTS[parsedCfg.genre].labelAr} (${parsedCfg.bpm} BPM)`;
    summary = `Complete multi-track Drums, Bass, Melody & Chords in ${NOTE_NAMES[parsedCfg.keyRoot]} ${parsedCfg.scaleId}.`;
    summaryAr = `توزيع متكامل يشمل الدرامز والبيس واللحن والكوردات على مقام ${NOTE_NAMES[parsedCfg.keyRoot]} (${parsedCfg.scaleId}).`;
    actions.push(
      { kind: 'set-bpm', bpm: parsedCfg.bpm },
      { kind: 'add-beat-arrangement', beat, replaceExistingPattern: false }
    );
  }

  return {
    id: `prop-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    status: 'pending',
    provider: 'local-engine',
    source,
    modelLabel: uiLang === 'ar' ? OFFLINE_RULES_LABEL_AR : OFFLINE_RULES_LABEL_EN,
    title,
    titleAr,
    summary,
    summaryAr,
    tips,
    tipsAr,
    actions,
    editableConfig,
  };
}

interface RawAssistPlanPayload {
  intent?: string;
  genre?: string;
  bpm?: number;
  keyRoot?: number;
  scaleId?: string;
  mood?: string;
  bars?: number;
  title?: string;
  titleAr?: string;
  summary?: string;
  summaryAr?: string;
  tips?: string[];
  tipsAr?: string[];
  midiLayer?: {
    trackName?: string;
    instrument?: string;
    busTarget?: string;
    notes?: unknown[];
  };
  effectChange?: {
    target?: string;
    trackName?: string;
    effectType?: string;
    paramPairs?: Array<{ key?: string; value?: number }>;
  };
  mixerChanges?: Array<{
    trackName?: string;
    volume?: number;
    pan?: number;
    mute?: boolean;
    solo?: boolean;
  }>;
}

export function validateAssistPlanPayload(
  raw: unknown,
  context: AIProjectContextSnapshot
): ValidationResult<{
  plan: RawAssistPlanPayload;
  actions: AIProposalAction[];
  editableConfig?: BeatGenConfig;
}> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, errors: ['Assistant response must be a JSON object'] };
  }
  const p = raw as RawAssistPlanPayload;
  const errors: string[] = [];

  if (typeof p.title !== 'string' || !p.title.trim()) {
    errors.push('Missing proposal title');
  }
  if (typeof p.summary !== 'string' || !p.summary.trim()) {
    errors.push('Missing proposal summary');
  }

  const bpm =
    typeof p.bpm === 'number' && Number.isFinite(p.bpm)
      ? Math.max(55, Math.min(220, Math.round(p.bpm)))
      : context.bpm || 120;
  const keyRoot =
    typeof p.keyRoot === 'number' && Number.isFinite(p.keyRoot)
      ? ((Math.round(p.keyRoot) % 12) + 12) % 12
      : context.estimatedRoot ?? 0;
  const scaleId: ScaleId =
    typeof p.scaleId === 'string' && VALID_SCALE_SET.has(p.scaleId)
      ? (p.scaleId as ScaleId)
      : context.estimatedScaleId ?? 'natural-minor';
  const genre: BeatGenre =
    typeof p.genre === 'string' && p.genre in BEAT_GENRE_PROFILES
      ? (p.genre as BeatGenre)
      : 'old-school-boombap';
  const mood: BeatMood =
    p.mood === 'dark' || p.mood === 'sad' || p.mood === 'energetic' || p.mood === 'chill' || p.mood === 'epic'
      ? p.mood
      : 'dark';
  const bars =
    typeof p.bars === 'number' && Number.isFinite(p.bars)
      ? Math.max(1, Math.min(32, Math.round(p.bars)))
      : 4;

  const actions: AIProposalAction[] = [];
  let editableConfig: BeatGenConfig | undefined;

  if (p.intent === 'set-bpm') {
    actions.push({ kind: 'set-bpm', bpm });
  } else if (p.intent === 'full-beat') {
    const profile = BEAT_GENRE_PROFILES[genre];
    const cfg: BeatGenConfig = {
      genre,
      bpm,
      keyRoot,
      scaleId,
      mood,
      energy: profile.defaultEnergy,
      swing: profile.defaultSwing,
      complexity: profile.defaultComplexity,
      rhythmStyle: profile.rhythmStyle,
      bars,
      layers: {
        drums: true,
        bass: true,
        melody: true,
        chords: true,
        counterMelody: true,
        arpeggio: false,
      },
    };
    const beat = generateBeatArrangement(cfg, makeFreshBeatSeed());
    editableConfig = cfg;
    actions.push(
      { kind: 'set-bpm', bpm: cfg.bpm },
      { kind: 'add-beat-arrangement', beat, replaceExistingPattern: false }
    );
  }

  // Validate structured midiLayer if returned
  if (p.midiLayer) {
    const rawInst = typeof p.midiLayer.instrument === 'string' ? p.midiLayer.instrument.trim() : '';
    if (!CANONICAL_IDS_SET.has(rawInst)) {
      errors.push(`Invalid canonical instrument id "${rawInst}" in midiLayer`);
    } else {
      const canonicalInst = rawInst as CanonicalInstrumentId;
      let notes = snapAndClampMidiLayerNotes(p.midiLayer.notes, canonicalInst, bars);
      if (notes.length === 0) {
        if (p.intent === 'chords') {
          notes = generateChordProgression(keyRoot, scaleId, bars, 'arabic').map((n) => ({
            ...n,
            pitch: clampMidiToInstrumentRange(canonicalInst, n.pitch),
          }));
        } else if (p.intent === 'melody' || p.intent === 'counter-melody') {
          notes = generateScaleMelody(keyRoot, scaleId, bars, 'medium', makeFreshBeatSeed()).map((n) => ({
            ...n,
            pitch: clampMidiToInstrumentRange(canonicalInst, n.pitch),
          }));
        }
      }
      if (notes.length > 0) {
        const busTarget: BusId =
          p.midiLayer.busTarget === 'drums' ||
          p.midiLayer.busTarget === 'vocals' ||
          p.midiLayer.busTarget === 'fx'
            ? p.midiLayer.busTarget
            : 'music';
        const def = getInstrumentDefinition(canonicalInst);
        actions.push({
          kind: 'add-midi-layer',
          trackName: p.midiLayer.trackName?.trim() || `AI ${def.nameEn}`,
          instrument: canonicalInst,
          busTarget,
          notes,
          color: busTarget === 'drums' ? '#FF6B2B' : '#14D8C0',
        });
      }
    }
  } else if (
    p.intent === 'melody' ||
    p.intent === 'bass' ||
    p.intent === 'chords' ||
    p.intent === 'counter-melody'
  ) {
    const prof = BEAT_GENRE_PROFILES[genre];
    const inst: CanonicalInstrumentId =
      p.intent === 'bass'
        ? prof.bassInst
        : p.intent === 'chords'
        ? prof.chordInst
        : p.intent === 'counter-melody'
        ? prof.counterInst
        : prof.melodyInst;
    const notes =
      p.intent === 'chords'
        ? generateChordProgression(keyRoot, scaleId, bars, 'arabic')
        : p.intent === 'counter-melody'
        ? generateCounterMelody([], keyRoot, scaleId, bars)
        : generateScaleMelody(keyRoot, scaleId, bars, p.intent === 'bass' ? 'sparse' : 'medium', makeFreshBeatSeed());
    actions.push({
      kind: 'add-midi-layer',
      trackName: `AI ${p.intent}`,
      instrument: inst,
      busTarget: p.intent === 'bass' ? 'drums' : 'music',
      notes: notes.map((n) => ({ ...n, pitch: clampMidiToInstrumentRange(inst, n.pitch) })),
      color: p.intent === 'bass' ? '#FF6B2B' : '#38BDF8',
    });
  }

  // Validate effectChange against EFFECT_CATALOG + clamp param bounds
  if (p.effectChange) {
    const rawFxType = typeof p.effectChange.effectType === 'string' ? p.effectChange.effectType.trim() : '';
    const spec = VALID_EFFECT_MAP.get(rawFxType as EffectType);
    if (!spec) {
      errors.push(`Unknown effectType "${rawFxType}"`);
    } else {
      const fx: EffectInstance = createEffectInstance(spec.type, `ai-${spec.type}-${Date.now().toString(36)}`);
      if (Array.isArray(p.effectChange.paramPairs)) {
        for (const pair of p.effectChange.paramPairs) {
          if (!pair || typeof pair.key !== 'string') continue;
          const clamped = clampEffectParam(spec.type, pair.key, Number(pair.value));
          if (clamped) {
            fx.params[clamped.key] = clamped.value;
          }
        }
      }
      if (p.effectChange.target === 'master') {
        actions.push({ kind: 'update-master-effects', effects: [fx] });
      } else {
        const requestedName = (p.effectChange.trackName ?? '').trim().toLowerCase();
        const matchedTrack =
          (context.tracks ?? []).find((t) => t.name.toLowerCase() === requestedName) ??
          (context.tracks ?? []).find((t) => t.type !== 'drum') ??
          (context.tracks ?? [])[0];
        if (matchedTrack) {
          actions.push({
            kind: 'update-track-effects',
            trackId: matchedTrack.id,
            trackName: matchedTrack.name,
            effects: [fx],
          });
        } else {
          actions.push({ kind: 'update-master-effects', effects: [fx] });
        }
      }
    }
  } else if (p.intent === 'mix-master') {
    const eq = createEffectInstance('parametric-eq', 'ai-mix-eq');
    eq.params = { ...eq.params, b1Freq: 32, b4Freq: 280, b4Gain: -2.0, b7Gain: 1.5 };
    const comp = createEffectInstance('compressor', 'ai-mix-comp');
    comp.params = { ...comp.params, threshold: -16, ratio: 2.5, attack: 20, release: 140, makeup: 1.5 };
    const lim = createEffectInstance('limiter', 'ai-mix-lim');
    lim.params = { ...lim.params, inputGain: 2.0, threshold: -2.0, ceiling: -0.5, truePeak: 1 };
    actions.push({ kind: 'update-master-effects', effects: [eq, comp, lim], masterVolume: 0.94 });
  }

  // Validate mixerChanges
  if (Array.isArray(p.mixerChanges) && p.mixerChanges.length > 0) {
    const changes: Array<{
      trackId?: string;
      trackName: string;
      volume?: number;
      pan?: number;
      mute?: boolean;
      solo?: boolean;
    }> = [];
    for (const mc of p.mixerChanges) {
      if (!mc || typeof mc.trackName !== 'string' || !mc.trackName.trim()) continue;
      const needle = mc.trackName.trim().toLowerCase();
      const matched = (context.tracks ?? []).find((t) => t.name.toLowerCase() === needle);
      changes.push({
        trackId: matched?.id,
        trackName: matched?.name ?? mc.trackName.trim(),
        ...(typeof mc.volume === 'number' && Number.isFinite(mc.volume)
          ? { volume: Math.max(0, Math.min(1.25, Number(mc.volume.toFixed(2)))) }
          : {}),
        ...(typeof mc.pan === 'number' && Number.isFinite(mc.pan)
          ? { pan: Math.max(-1, Math.min(1, Number(mc.pan.toFixed(2)))) }
          : {}),
        ...(typeof mc.mute === 'boolean' ? { mute: mc.mute } : {}),
        ...(typeof mc.solo === 'boolean' ? { solo: mc.solo } : {}),
      });
    }
    if (changes.length > 0) {
      actions.push({ kind: 'update-mixer', changes });
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, data: { plan: p, actions, editableConfig } };
}

export async function requestStudioAssistantProposal(opts: {
  prompt: string;
  messages?: Pick<AIChatMessage, 'role' | 'text'>[];
  provider?: AIProviderId;
  project: ProjectState;
  context: AIProjectContextSnapshot;
  lang: Language;
  signal?: AbortSignal;
}): Promise<AIProposal> {
  const { prompt, messages, provider, context, lang, signal } = opts;
  const uiLang = resolveAiLanguage(lang);
  const snap = getAiClientSnapshot();
  const forceOffline = provider === 'local-engine' || snap.settings.mode === 'offline';

  if (forceOffline) {
    return buildOfflineProposal(prompt, context, uiLang, 'offline-generator');
  }

  const outcome = await requestStructuredAi<{
    plan: RawAssistPlanPayload;
    actions: AIProposalAction[];
    editableConfig?: BeatGenConfig;
  }>({
    tool: 'assistant',
    endpoint: '/api/ai/assist',
    body: {
      prompt,
      messages: (messages ?? []).slice(-10),
      context,
      copyrightRule: COPYRIGHT_GUARDRAIL_TEXT,
    },
    extractPayload: (resp) => resp.plan ?? resp,
    validate: (raw) => validateAssistPlanPayload(raw, context),
    lang,
    signal,
  });

  if (outcome.ok === false) {
    if (outcome.shouldFallback) {
      return buildOfflineProposal(prompt, context, uiLang, 'offline-fallback');
    }
    throw new Error(outcome.error || formatAiErrorMessage(outcome.code, undefined, uiLang));
  }

  const { plan, actions, editableConfig } = outcome.data;
  const fallbackMeta = buildOfflineProposal(prompt, context, uiLang, 'offline-fallback');

  return {
    id: `prop-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    status: 'pending',
    provider: 'gemini-free',
    source: 'online-ai',
    modelLabel: `Gemini (${outcome.modelId})`,
    title: plan.title?.trim() || fallbackMeta.title,
    titleAr: plan.titleAr?.trim() || fallbackMeta.titleAr,
    summary: plan.summary?.trim() || fallbackMeta.summary,
    summaryAr: plan.summaryAr?.trim() || fallbackMeta.summaryAr,
    tips: Array.isArray(plan.tips) && plan.tips.length > 0 ? plan.tips : fallbackMeta.tips,
    tipsAr: Array.isArray(plan.tipsAr) && plan.tipsAr.length > 0 ? plan.tipsAr : fallbackMeta.tipsAr,
    actions: actions.length > 0 ? actions : fallbackMeta.actions,
    editableConfig: editableConfig ?? fallbackMeta.editableConfig,
  };
}

export function buildOfflineChatReply(
  prompt: string,
  context: AIProjectContextSnapshot,
  lang: Language
): string {
  const uiLang = resolveAiLanguage(lang);
  const scaleName = SCALES.find((s) => s.id === context.estimatedScaleId)?.name ?? context.estimatedScaleId;
  const rootName = NOTE_NAMES[((context.estimatedRoot % 12) + 12) % 12];
  const low = prompt.toLowerCase();

  if (uiLang === 'ar') {
    if (/(mix|master|clash|eq|reverb|مكس|ماستر|تضارب|ريفيرب)/i.test(low)) {
      return `بناءً على القواعد المحلية (بدون إنترنت): مشروعك على سرعة ${context.bpm} BPM بمقام ${rootName} (${scaleName}) ويحتوي ${context.trackCount} مسارات. أنصح بقص الترددات المنخفضة الزائدة تحت 35 Hz، وخفض التراكم حول 250–300 Hz، وإبقاء هامش الماستر عند -0.5 dBTP.`;
    }
    return `بناءً على القواعد المحلية (بدون إنترنت): جلستك الحالية على ${context.bpm} BPM ومقام ${rootName} (${scaleName}) مع ${context.totalMidiNotes} نوتة MIDI. تم تجهيز اقتراح عملي أدناه يمكنك مراجعته والموافقة عليه.`;
  }

  if (/(mix|master|clash|eq|reverb)/i.test(low)) {
    return `Based on local rules (not AI): Your session is at ${context.bpm} BPM in ${rootName} ${scaleName} with ${context.trackCount} tracks (${context.trackNames.slice(0, 5).join(', ')}). Clean out sub rumble below 35 Hz, carve mud around 250–300 Hz on midrange layers, and keep your master limiter ceiling near -0.5 dBTP.`;
  }
  return `Based on local rules (not AI): Your session sits at ${context.bpm} BPM in ${rootName} ${scaleName} (${context.totalMidiNotes} MIDI notes across ${context.trackCount} tracks). You can apply or adjust the generated proposal card below.`;
}

export async function streamStudioAssistantChatTurn(opts: {
  messages: Array<Pick<AIChatMessage, 'role' | 'text'>>;
  context: AIProjectContextSnapshot;
  lang: Language;
  signal?: AbortSignal;
  onToken: (token: string) => void;
}): Promise<{
  text: string;
  source: 'online-ai' | 'offline-generator' | 'offline-fallback';
  sourceLabel: string;
  modelId?: string;
  cancelled?: boolean;
}> {
  const uiLang = resolveAiLanguage(opts.lang);
  const snap = getAiClientSnapshot();
  const lastUserMsg = [...opts.messages].reverse().find((m) => m.role === 'user')?.text ?? '';

  if (snap.settings.mode === 'offline') {
    const offlineText = buildOfflineChatReply(lastUserMsg, opts.context, uiLang);
    opts.onToken(offlineText);
    return {
      text: offlineText,
      source: 'offline-generator',
      sourceLabel: uiLang === 'ar' ? OFFLINE_RULES_LABEL_AR : OFFLINE_RULES_LABEL_EN,
    };
  }

  const streamOutcome = await streamAiAssistantChat({
    endpoint: '/api/ai/assist/stream',
    body: {
      messages: opts.messages.slice(-16),
      context: opts.context,
      copyrightRule: COPYRIGHT_GUARDRAIL_TEXT,
    },
    lang: opts.lang,
    signal: opts.signal,
    onToken: opts.onToken,
  });

  if (streamOutcome.ok) {
    return {
      text: streamOutcome.text,
      source: 'online-ai',
      sourceLabel: `Gemini (${streamOutcome.modelId})`,
      modelId: streamOutcome.modelId,
    };
  }

  if (streamOutcome.code === 'cancelled') {
    return {
      text: '',
      source: 'online-ai',
      sourceLabel: `Gemini (${snap.health.modelId})`,
      modelId: snap.health.modelId,
      cancelled: true,
    };
  }

  if (streamOutcome.shouldFallback) {
    const fallbackText = buildOfflineChatReply(lastUserMsg, opts.context, uiLang);
    opts.onToken(fallbackText);
    const label = uiLang === 'ar' ? OFFLINE_RULES_LABEL_AR : OFFLINE_RULES_LABEL_EN;
    return {
      text: fallbackText,
      source: 'offline-fallback',
      sourceLabel: `${label} · ${streamOutcome.error}`,
    };
  }

  throw new Error(streamOutcome.error);
}
