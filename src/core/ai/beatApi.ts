import { applyMoodToNotes, getMood, isBeatMood } from './beatMoods';
import { applyQuarterTones } from './quarterTones';
import { clampMidiToInstrumentRange } from '../instruments/registry';
import {
  clampMidiToInstrumentRange,
  INSTRUMENT_REGISTRY,
} from '../instruments/registry';
import { ScaleId, SCALES } from '../musicTheory';
import { CanonicalInstrumentId, Language, MidiNote } from '../types';
import {
  COPYRIGHT_GUARDRAIL_TEXT,
  formatAiErrorMessage,
  getAiClientSnapshot,
  OFFLINE_GENERATOR_LABEL_AR,
  OFFLINE_GENERATOR_LABEL_EN,
  requestStructuredAi,
  resolveAiLanguage,
} from './aiClient';
import {
  applySeededVariationToBeat,
  BeatAntiRepetitionSignature,
  buildDrumPatternFromStepMap,
  computeBeatSignature,
  computeBeatSimilarity,
  generateBeatArrangement,
  makeFreshBeatSeed,
} from './beatGenerator';
import {
  BEAT_GENRE_PROFILES,
  buildCompactGenreBlueprint,
  parsePromptToBeatSpec,
  ParsedPromptBeatSpec,
} from './beatGenres';
import {
  AIProviderId,
  BeatGenConfig,
  BeatGenre,
  BeatMood,
  BeatRhythmStyle,
  GeneratedBeatResult,
  ValidationResult,
} from '../types';

const CANONICAL_IDS_SET = new Set<string>(INSTRUMENT_REGISTRY.map((d) => d.id));
const VALID_SCALES_SET = new Set<string>(SCALES.map((s) => s.id));
const MAX_RECENT_SIGNATURES = 5;
const recentBeatSignatures: BeatAntiRepetitionSignature[] = [];

export function resetBeatHistoryForTests(): void {
  recentBeatSignatures.length = 0;
}

function recordBeatSignature(sig: BeatAntiRepetitionSignature): void {
  recentBeatSignatures.push(sig);
  if (recentBeatSignatures.length > MAX_RECENT_SIGNATURES) {
    recentBeatSignatures.shift();
  }
}

export { parsePromptToBeatSpec };

export function parsePromptHints(prompt: string, current: BeatGenConfig): BeatGenConfig {
  return parsePromptToBeatSpec(prompt, current).config;
}

export function formatBeatErrorMessage(err: unknown, lang: Language): string {
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return lang === 'ar'
    ? 'تعذر توليد البيت حالياً. حاول مرة أخرى.'
    : 'Unable to generate beat right now. Please try again.';
}

function snapAndClampNotes(
  raw: unknown,
  instrument: CanonicalInstrumentId,
  maxBeat: number,
  prefix: string,
  stamp: string
): MidiNote[] {
  if (!Array.isArray(raw)) return [];
  const out: MidiNote[] = [];
  raw.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const obj = item as Record<string, unknown>;
    const rawPitch = Number(obj.pitch);
    const rawStart = Number(obj.startBeat);
    const rawDur = Number(obj.durationBeats);
    const rawVel = Number(obj.velocity);
    if (!Number.isFinite(rawPitch) || !Number.isFinite(rawStart)) return;

    const snappedStart = Math.max(
      0,
      Math.min(maxBeat - 0.25, Math.round(rawStart * 4) / 4)
    );
    const durBase = Number.isFinite(rawDur) && rawDur > 0 ? Math.round(rawDur * 4) / 4 : 0.5;
    const clampedDur = Math.max(0.25, Math.min(8, Math.min(maxBeat - snappedStart, durBase)));
    const clampedPitch = clampMidiToInstrumentRange(instrument, rawPitch);
    const velocity = Math.max(35, Math.min(127, Math.round(Number.isFinite(rawVel) ? rawVel : 98)));

    out.push({
      id: `${prefix}-${stamp}-${idx}`,
      pitch: clampedPitch,
      startBeat: Number(snappedStart.toFixed(3)),
      durationBeats: Number(clampedDur.toFixed(3)),
      velocity,
    });
  });
  return out;
}

interface ValidatedBeatPayload {
  patternName: string;
  genre: BeatGenre;
  bpm: number;
  keyRoot: number;
  scaleId: ScaleId;
  mood: BeatMood;
  energy: number;
  swing: number;
  rhythmStyle: BeatRhythmStyle;
  bars: number;
  instruments: {
    melody: CanonicalInstrumentId;
    chords: CanonicalInstrumentId;
    bass: CanonicalInstrumentId;
    counter: CanonicalInstrumentId;
    arp: CanonicalInstrumentId;
  };
  drums: {
    kick: number[];
    snare: number[];
    clap: number[];
    hihat: number[];
    openhat: number[];
    tom: number[];
    rim: number[];
    crash: number[];
  };
  bassNotes: MidiNote[];
  melodyNotes: MidiNote[];
  chordNotes: MidiNote[];
  counterMelodyNotes: MidiNote[];
  arpeggioNotes: MidiNote[];
}

export function validateBeatPayload(
  raw: unknown,
  requestedConfig: BeatGenConfig
): ValidationResult<ValidatedBeatPayload> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, errors: ['Beat payload must be a JSON object'] };
  }
  const b = raw as Record<string, unknown>;
  const errors: string[] = [];

  const bpm = Number(b.bpm);
  if (!Number.isFinite(bpm) || bpm < 40 || bpm > 240) {
    errors.push(`Invalid bpm: ${String(b.bpm)} (must be 40..240)`);
  }

  const keyRoot = Number(b.keyRoot);
  if (!Number.isFinite(keyRoot) || keyRoot < 0 || keyRoot > 11) {
    errors.push(`Invalid keyRoot: ${String(b.keyRoot)} (must be 0..11)`);
  }

  const rawGenre = typeof b.genre === 'string' ? b.genre.trim() : requestedConfig.genre;
  const genre: BeatGenre =
    rawGenre in BEAT_GENRE_PROFILES ? (rawGenre as BeatGenre) : requestedConfig.genre;

  const rawScale = typeof b.scaleId === 'string' ? b.scaleId.trim() : requestedConfig.scaleId;
  const scaleId: ScaleId = VALID_SCALES_SET.has(rawScale)
    ? (rawScale as ScaleId)
    : requestedConfig.scaleId;

  const barsRaw = Number(b.bars ?? requestedConfig.bars);
  const bars = Number.isFinite(barsRaw)
    ? Math.max(1, Math.min(32, Math.round(barsRaw)))
    : requestedConfig.bars;
  const maxBeat = bars * 4;

  // Validate canonical instruments from the 66-instrument registry
  const instRaw = (b.instruments ?? {}) as Record<string, unknown>;
  const slots = ['melody', 'chords', 'bass', 'counter', 'arp'] as const;
  const resolvedInstruments: Record<(typeof slots)[number], CanonicalInstrumentId> = {
    melody: BEAT_GENRE_PROFILES[genre].melodyInst,
    chords: BEAT_GENRE_PROFILES[genre].chordInst,
    bass: BEAT_GENRE_PROFILES[genre].bassInst,
    counter: BEAT_GENRE_PROFILES[genre].counterInst,
    arp: BEAT_GENRE_PROFILES[genre].arpInst,
  };

  for (const slot of slots) {
    const val = instRaw[slot];
    if (typeof val !== 'string' || !CANONICAL_IDS_SET.has(val.trim())) {
      errors.push(
        `instruments.${slot} "${String(val)}" is not a valid canonical instrument id`
      );
    } else {
      resolvedInstruments[slot] = val.trim() as CanonicalInstrumentId;
    }
  }

  const drumsRaw = (b.drums ?? {}) as Record<string, unknown>;
  const stepsCount = bars >= 2 ? 32 : 16;
  const parseStepArr = (arr: unknown): number[] => {
    if (!Array.isArray(arr)) return [];
    return arr
      .map((n) => Number(n))
      .filter((n) => Number.isFinite(n) && n >= 0 && n < stepsCount * 2)
      .map((n) => ((Math.round(n) % stepsCount) + stepsCount) % stepsCount);
  };

  const drums = {
    kick: parseStepArr(drumsRaw.kick),
    snare: parseStepArr(drumsRaw.snare),
    clap: parseStepArr(drumsRaw.clap),
    hihat: parseStepArr(drumsRaw.hihat),
    openhat: parseStepArr(drumsRaw.openhat),
    tom: parseStepArr(drumsRaw.tom ?? drumsRaw.bass808),
    rim: parseStepArr(drumsRaw.rim ?? drumsRaw.perc),
    crash: parseStepArr(drumsRaw.crash),
  };

  if (
    requestedConfig.layers.drums &&
    !requestedConfig.lockedParts?.drums &&
    drums.kick.length === 0 &&
    drums.snare.length === 0 &&
    drums.clap.length === 0
  ) {
    errors.push('drums must include active kick/snare/clap steps when drums layer is enabled');
  }

  const stamp = Date.now().toString(36);
  const bassNotes = snapAndClampNotes(
    b.bassNotes,
    resolvedInstruments.bass,
    maxBeat,
    'srv-bass',
    stamp
  );
  const melodyNotes = snapAndClampNotes(
    b.melodyNotes,
    resolvedInstruments.melody,
    maxBeat,
    'srv-mel',
    stamp
  );
  const chordNotes = snapAndClampNotes(
    b.chordNotes,
    resolvedInstruments.chords,
    maxBeat,
    'srv-ch',
    stamp
  );
  const counterMelodyNotes = snapAndClampNotes(
    b.counterMelodyNotes,
    resolvedInstruments.counter,
    maxBeat,
    'srv-cm',
    stamp
  );
  const arpeggioNotes = snapAndClampNotes(
    b.arpeggioNotes,
    resolvedInstruments.arp,
    maxBeat,
    'srv-arp',
    stamp
  );

  if (requestedConfig.layers.bass && !requestedConfig.lockedParts?.bass && bassNotes.length === 0) {
    errors.push('bassNotes must contain valid notes when bass layer is enabled');
  }
  if (requestedConfig.layers.melody && !requestedConfig.lockedParts?.melody && melodyNotes.length === 0) {
    errors.push('melodyNotes must contain valid notes when melody layer is enabled');
  }
  if (requestedConfig.layers.chords && !requestedConfig.lockedParts?.chords && chordNotes.length === 0) {
    errors.push('chordNotes must contain valid notes when chords layer is enabled');
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const moodRaw = typeof b.mood === 'string' ? b.mood : requestedConfig.mood;
  const mood: BeatMood =
    isBeatMood(moodRaw)
      ? moodRaw
      : requestedConfig.mood;

  const rhythmRaw = typeof b.rhythmStyle === 'string' ? b.rhythmStyle : requestedConfig.rhythmStyle;
  const rhythmStyle: BeatRhythmStyle =
    rhythmRaw === 'straight' ||
    rhythmRaw === 'bounce' ||
    rhythmRaw === 'syncopated' ||
    rhythmRaw === 'maqsoum' ||
    rhythmRaw === 'halftime'
      ? rhythmRaw
      : requestedConfig.rhythmStyle;

  const swingRaw = Number(b.swing ?? requestedConfig.swing ?? 0.2);
  const swing = Number.isFinite(swingRaw) ? Math.max(0, Math.min(1, swingRaw)) : 0.2;
  const energyRaw = Number(b.energy ?? requestedConfig.energy);
  const energy = Number.isFinite(energyRaw) ? Math.max(15, Math.min(100, Math.round(energyRaw))) : requestedConfig.energy;

  return {
    ok: true,
    data: {
      patternName:
        typeof b.patternName === 'string' && b.patternName.trim()
          ? b.patternName.trim()
          : `${BEAT_GENRE_PROFILES[genre].label} AI Beat`,
      genre,
      bpm: Math.max(40, Math.min(240, Math.round(bpm))),
      keyRoot: ((Math.round(keyRoot) % 12) + 12) % 12,
      scaleId,
      mood,
      energy,
      swing,
      rhythmStyle,
      bars,
      instruments: resolvedInstruments,
      drums,
      bassNotes,
      melodyNotes,
      chordNotes,
      counterMelodyNotes,
      arpeggioNotes,
    },
  };
}

export async function requestAiGeneratedBeat(opts: {
  prompt: string;
  config: BeatGenConfig;
  lang: Language;
  provider?: AIProviderId;
  previousBeat?: GeneratedBeatResult | null;
  parsedSpec?: ParsedPromptBeatSpec;
  explicitSeed?: number;
  bypassDebounce?: boolean;
  signal?: AbortSignal;
}): Promise<GeneratedBeatResult> {
  const {
    prompt,
    config,
    lang,
    provider,
    previousBeat,
    parsedSpec,
    explicitSeed,
    bypassDebounce,
    signal,
  } = opts;
  const uiLang = resolveAiLanguage(lang);
  const snap = getAiClientSnapshot();
  const forceOffline = provider === 'local-engine' || snap.settings.mode === 'offline';
  const freshSeed = explicitSeed !== undefined ? explicitSeed >>> 0 : makeFreshBeatSeed();
  const requestId = `beat-${Date.now().toString(36)}-${freshSeed.toString(36)}`;
  const cfgWithSeed: BeatGenConfig = { ...config, seed: freshSeed };

  const buildOffline = (
    source: 'offline-generator' | 'offline-fallback',
    fallbackReason?: string
  ): GeneratedBeatResult => {
    const beat = generateBeatArrangement(cfgWithSeed, freshSeed, {
      previousBeat: previousBeat ?? undefined,
      preferredInstruments: parsedSpec?.preferredInstruments,
      matchStatus: parsedSpec?.matchStatus,
      interpretedSpec: parsedSpec?.interpretedSpec,
    });
    const offlineLabel = uiLang === 'ar' ? OFFLINE_GENERATOR_LABEL_AR : OFFLINE_GENERATOR_LABEL_EN;
    const sig = computeBeatSignature(beat.pattern, beat.tracks.melodyNotes);
    recordBeatSignature(sig);
    return {
      ...beat,
      requestId,
      source,
      sourceLabel: fallbackReason ? `${offlineLabel} · ${fallbackReason}` : offlineLabel,
      fallbackReason,
      unmatchedNotice: parsedSpec?.unmatchedNotice,
      conflictNote: parsedSpec?.conflictNote,
    };
  };

  if (forceOffline) {
    return buildOffline('offline-generator');
  }

  const genreBlueprint = buildCompactGenreBlueprint(cfgWithSeed.genre);
  const avoidKickPatterns = recentBeatSignatures.slice(-3).map((s) => s.kickSteps);

  const runOnlineRequest = (attemptSeed: number, antiRepetitionFeedback?: string) =>
    requestStructuredAi<ValidatedBeatPayload>({
      tool: 'beat',
      endpoint: '/api/ai/beat',
      body: {
        prompt,
        config: { ...cfgWithSeed, seed: attemptSeed },
        seed: attemptSeed,
        requestId: `${requestId}-${attemptSeed.toString(36)}`,
        genreBlueprint,
        avoidKickPatterns,
        ...(antiRepetitionFeedback ? { antiRepetitionFeedback } : {}),
        copyrightRule: COPYRIGHT_GUARDRAIL_TEXT,
      },
      extractPayload: (resp) => resp.beat ?? resp,
      validate: (raw) => validateBeatPayload(raw, cfgWithSeed),
      lang,
      signal,
      bypassDebounce: bypassDebounce || Boolean(antiRepetitionFeedback),
    });

  let outcome = await runOnlineRequest(freshSeed);
  if (outcome.ok === false) {
    if (outcome.shouldFallback) {
      return buildOffline('offline-fallback', outcome.error);
    }
    throw new Error(outcome.error || formatAiErrorMessage(outcome.code, undefined, uiLang));
  }

  let data = outcome.data;
  const locked = cfgWithSeed.lockedParts ?? {};
  const stepsCount: 16 | 32 = cfgWithSeed.bars >= 2 ? 32 : 16;

  // Enforce requested/resolved user spec in code — never allow model drift to overwrite user BPM/genre/scale/bars
  const enforcedConfig: BeatGenConfig = {
    ...cfgWithSeed,
    genre: cfgWithSeed.genre,
    bpm: cfgWithSeed.bpm,
    keyRoot: cfgWithSeed.keyRoot,
    scaleId: cfgWithSeed.scaleId,
    mood: cfgWithSeed.mood,
    bars: cfgWithSeed.bars,
    rhythmStyle: cfgWithSeed.rhythmStyle,
    energy: cfgWithSeed.energy,
    swing: cfgWithSeed.swing,
  };

  const disagreements: string[] = [];
  if (data.bpm !== enforcedConfig.bpm) {
    disagreements.push(`BPM (model ${data.bpm} -> ${enforcedConfig.bpm})`);
  }
  if (data.genre !== enforcedConfig.genre) {
    disagreements.push(`genre (${data.genre} -> ${enforcedConfig.genre})`);
  }
  if (data.bars !== enforcedConfig.bars) {
    disagreements.push(`bars (${data.bars} -> ${enforcedConfig.bars})`);
  }
  if (data.scaleId !== enforcedConfig.scaleId) {
    disagreements.push(`scale (${data.scaleId} -> ${enforcedConfig.scaleId})`);
  }
  if (data.keyRoot !== enforcedConfig.keyRoot) {
    disagreements.push(`key (${data.keyRoot} -> ${enforcedConfig.keyRoot})`);
  }
  const modelDisagreementNote =
    disagreements.length > 0
      ? `Enforced user spec over model drift: ${disagreements.join(', ')}.`
      : undefined;

  const assembleResult = (payload: ValidatedBeatPayload, usedSeed: number, modelId: string): GeneratedBeatResult => {
    const pattern =
      locked.drums && previousBeat
        ? previousBeat.pattern
        : buildDrumPatternFromStepMap(
            `${BEAT_GENRE_PROFILES[enforcedConfig.genre].label} · ${enforcedConfig.bpm} BPM`,
            payload.drums,
            enforcedConfig.energy,
            stepsCount,
            usedSeed
          );

    const instruments = {
      melody: locked.melody && previousBeat ? previousBeat.instruments.melody : payload.instruments.melody,
      chords: locked.chords && previousBeat ? previousBeat.instruments.chords : payload.instruments.chords,
      bass: locked.bass && previousBeat ? previousBeat.instruments.bass : payload.instruments.bass,
      counter: locked.counterMelody && previousBeat ? previousBeat.instruments.counter : payload.instruments.counter,
      arp: locked.arpeggio && previousBeat ? previousBeat.instruments.arp : payload.instruments.arp,
    };

    // Give Gemini's notes the same mood shaping and maqam tuning as the local generator.
    const mood = getMood(enforcedConfig.mood);
    const totalBeats = enforcedConfig.bars * 4;
    const finish = (notes: MidiNote[], lead?: string) =>
      applyQuarterTones(
        applyMoodToNotes(notes, mood, totalBeats, {
          lead: Boolean(lead),
          clamp: lead ? (p) => clampMidiToInstrumentRange(lead, p) : undefined,
        }),
        enforcedConfig.keyRoot,
        enforcedConfig.scaleId
      );

    return {
      config: { ...enforcedConfig, seed: usedSeed },
      pattern,
      tracks: {
        bassNotes:
          locked.bass && previousBeat
            ? previousBeat.tracks.bassNotes
            : enforcedConfig.layers.bass
            ? finish(payload.bassNotes)
            : [],
        melodyNotes:
          locked.melody && previousBeat
            ? previousBeat.tracks.melodyNotes
            : enforcedConfig.layers.melody
            ? finish(payload.melodyNotes, instruments.melody)
            : [],
        chordNotes:
          locked.chords && previousBeat
            ? previousBeat.tracks.chordNotes
            : enforcedConfig.layers.chords
            ? finish(payload.chordNotes)
            : [],
        counterMelodyNotes:
          locked.counterMelody && previousBeat
            ? previousBeat.tracks.counterMelodyNotes
            : enforcedConfig.layers.counterMelody
            ? finish(payload.counterMelodyNotes)
            : [],
        arpeggioNotes:
          locked.arpeggio && previousBeat
            ? previousBeat.tracks.arpeggioNotes
            : enforcedConfig.layers.arpeggio
            ? finish(payload.arpeggioNotes)
            : [],
      },
      instruments,
      seed: usedSeed,
      requestId,
      source: 'online-ai',
      sourceLabel: `Gemini (${modelId})`,
      modelId,
      promptMatchStatus: parsedSpec?.matchStatus ?? 'exact',
      interpretedSpec: parsedSpec?.interpretedSpec,
      unmatchedNotice: parsedSpec?.unmatchedNotice,
      conflictNote: parsedSpec?.conflictNote,
      modelDisagreementNote,
    };
  };

  let assembled = assembleResult(data, freshSeed, outcome.modelId);
  let activeSig = computeBeatSignature(assembled.pattern, assembled.tracks.melodyNotes);

  // Anti-repetition check across recent session beats (skip if user reproduced an explicit seed)
  const isDuplicateOfRecent = (sig: BeatAntiRepetitionSignature) =>
    recentBeatSignatures.some((prev) => {
      const sim = computeBeatSimilarity(sig, prev);
      return sim.kickExact || sim.overallSimilarity >= 0.9;
    });

  if (explicitSeed === undefined && isDuplicateOfRecent(activeSig)) {
    const retrySeed = (freshSeed + 7919) >>> 0;
    const retryOutcome = await runOnlineRequest(
      retrySeed,
      `Previous output repeated kick pattern [${activeSig.kickSteps.join(',')}] or melody motif. Compose a noticeably different drum groove matching ${genreBlueprint.label} anchors [${genreBlueprint.kickAnchorSteps.join(',')}] and a fresh melody.`
    );
    if (retryOutcome.ok) {
      data = retryOutcome.data;
      assembled = assembleResult(data, retrySeed, retryOutcome.modelId);
      activeSig = computeBeatSignature(assembled.pattern, assembled.tracks.melodyNotes);
    }

    // If model STILL repeated the same drum/melody pattern, apply deterministic seeded variation in code
    if (isDuplicateOfRecent(activeSig)) {
      const varied = applySeededVariationToBeat(
        assembled,
        enforcedConfig,
        retrySeed,
        recentBeatSignatures
      );
      assembled = {
        ...varied,
        source: 'online-ai-varied',
        sourceLabel: `Gemini (${outcome.modelId}) + varied in code`,
      };
      activeSig = computeBeatSignature(assembled.pattern, assembled.tracks.melodyNotes);
    }
  }

  recordBeatSignature(activeSig);
  return assembled;
}
