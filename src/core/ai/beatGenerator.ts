import { applyQuarterTones } from './quarterTones';
import { applyMoodToNotes, getMood } from './beatMoods';
import { clampMidiToInstrumentRange, DRUM_SAMPLER_PADS } from '../instruments/registry';
import { NOTE_NAMES, ScaleId, SCALES } from '../musicTheory';
import {
  CanonicalInstrumentId,
  DrumLane,
  DrumSampleType,
  MidiNote,
  Pattern,
  StepCell,
} from '../types';
import { OFFLINE_GENERATOR_LABEL_EN } from './aiClient';
import {
  BEAT_GENRE_DEFAULTS,
  BEAT_GENRE_PROFILES,
  BeatGenreProfile,
  getGenreProfile,
  SELECTABLE_BEAT_GENRES,
} from './beatGenres';
import {
  generateCounterMelody,
  generateScaleMelody,
  getScaleMidiPool,
  suggestChordsForScale,
} from './musicTheoryAi';
import {
  BeatGenConfig,
  BeatLayerKind,
  GeneratedBeatResult,
} from '../types';

export { BEAT_GENRE_DEFAULTS, BEAT_GENRE_PROFILES, getGenreProfile, SELECTABLE_BEAT_GENRES };

export function describeBeatScaleLabel(keyRoot: number, scaleId: ScaleId): string {
  const note = NOTE_NAMES[((keyRoot % 12) + 12) % 12];
  const scaleName = SCALES.find((s) => s.id === scaleId)?.name ?? scaleId;
  return `${note} ${scaleName}`;
}

export function makeFreshBeatSeed(): number {
  return (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
}

function seededRand(seed: number): () => number {
  let state = (seed >>> 0) || 4099;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickFromPool<T>(arr: T[], rng: () => number, fallback: T): T {
  if (!arr || arr.length === 0) return fallback;
  const idx = Math.floor(rng() * arr.length) % arr.length;
  return arr[idx] ?? fallback;
}

export interface DrumStepMapInput {
  kick?: number[];
  snare?: number[];
  clap?: number[];
  hihat?: number[];
  openhat?: number[];
  tom?: number[];
  rim?: number[];
  crash?: number[];
  // legacy optional keys
  bass808?: number[];
  perc?: number[];
}

function buildStepsFromHitMap(
  hits: Map<number, { velocity: number; rollCount?: number; flam?: boolean }>,
  stepsCount: number,
  _swing: number,
  rng: () => number
): StepCell[] {
  return Array.from({ length: stepsCount }, (_, idx) => {
    const info = hits.get(idx);
    const isDownbeat = idx % 4 === 0;
    const jitter = Math.round((rng() - 0.5) * 10);
    const baseVel = info ? info.velocity : isDownbeat ? 104 : 92;
    return {
      active: Boolean(info),
      velocity: Math.max(28, Math.min(127, baseVel + jitter)),
      pitchOffset: 0,
      panOffset: 0,
      probability: 100,
      flam: Boolean(info?.flam),
      rollCount: (info?.rollCount === 2 || info?.rollCount === 3 || info?.rollCount === 4 ? info.rollCount : 1) as 1 | 2 | 3 | 4,
    };
  });
}

export function buildDrumPatternFromStepMap(
  name: string,
  stepMap: DrumStepMapInput,
  energy = 75,
  stepsCount: 16 | 32 | 64 = 16,
  seed = 101
): Pattern {
  const rng = seededRand(seed + 19);
  const baseVel = Math.round(78 + (Math.max(15, Math.min(100, energy)) / 100) * 38);

  const normalizedMap: Record<DrumSampleType, number[]> = {
    kick: stepMap.kick ?? [],
    snare: stepMap.snare ?? [],
    clap: stepMap.clap ?? [],
    hihat: stepMap.hihat ?? [],
    openhat: stepMap.openhat ?? [],
    tom: stepMap.tom ?? stepMap.bass808 ?? [],
    rim: stepMap.rim ?? stepMap.perc ?? [],
    crash: stepMap.crash ?? [],
    '808': [],
    perc: [],
    custom: [],
  };

  const panMap: Partial<Record<DrumSampleType, number>> = {
    kick: 0,
    snare: 0.03,
    clap: -0.06,
    hihat: -0.15,
    openhat: 0.17,
    tom: -0.12,
    rim: 0.14,
    crash: 0.2,
  };

  const volMap: Partial<Record<DrumSampleType, number>> = {
    kick: 0.94,
    snare: 0.86,
    clap: 0.84,
    hihat: 0.72,
    openhat: 0.68,
    tom: 0.78,
    rim: 0.74,
    crash: 0.64,
  };

  const lanes: DrumLane[] = DRUM_SAMPLER_PADS.map((pad) => {
    const indices = normalizedMap[pad.sampleType] ?? [];
    const hitMap = new Map<number, { velocity: number }>();
    for (const rawIdx of indices) {
      const idx = ((Math.round(rawIdx) % stepsCount) + stepsCount) % stepsCount;
      hitMap.set(idx, {
        velocity: idx % 4 === 0 ? Math.min(127, baseVel + 9) : baseVel,
      });
    }
    return {
      id: `ai-lane-${pad.sampleType}`,
      name: pad.label,
      sampleType: pad.sampleType,
      mute: false,
      solo: false,
      volume: volMap[pad.sampleType] ?? 0.8,
      pan: panMap[pad.sampleType] ?? 0,
      pitch: 0,
      steps: buildStepsFromHitMap(hitMap, stepsCount, 0.2, rng),
    };
  });

  return {
    id: `pat-ai-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    name,
    stepsCount,
    lanes,
  };
}

function populateBarDrums(
  hitsByPad: Record<string, Map<number, { velocity: number; rollCount?: number; flam?: boolean }>>,
  barOffset: number,
  isFillBar: boolean,
  profile: BeatGenreProfile,
  energy: number,
  complexity: number,
  rng: () => number
) {
  const g = profile.drumGrammar;
  const energyScale = 0.75 + (energy / 100) * 0.45;
  const baseVel = Math.round(78 + (energy / 100) * 38);

  // Kick
  g.kickAnchor.forEach((s) => {
    hitsByPad.kick.set(barOffset + s, { velocity: Math.min(127, baseVel + 10) });
  });
  g.kickOptional.forEach(([s, p]) => {
    if (rng() < p * energyScale * (0.7 + complexity * 0.6)) {
      hitsByPad.kick.set(barOffset + s, { velocity: Math.min(125, baseVel) });
    }
  });

  // Snare + Ghost notes
  g.snareAnchor.forEach((s) => {
    hitsByPad.snare.set(barOffset + s, { velocity: Math.min(127, baseVel + 6) });
  });
  g.snareOptional.forEach(([s, p]) => {
    if (rng() < p * energyScale) {
      hitsByPad.snare.set(barOffset + s, { velocity: Math.max(68, baseVel - 10) });
    }
  });
  g.snareGhost.forEach(([s, p]) => {
    if (!hitsByPad.snare.has(barOffset + s) && rng() < p * (0.5 + complexity * 0.8)) {
      hitsByPad.snare.set(barOffset + s, { velocity: Math.round(42 + rng() * 24) });
    }
  });

  // Clap
  g.clapAnchor.forEach((s) => {
    hitsByPad.clap.set(barOffset + s, { velocity: Math.min(122, baseVel + 4) });
  });
  g.clapOptional.forEach(([s, p]) => {
    if (rng() < p * energyScale) {
      hitsByPad.clap.set(barOffset + s, { velocity: baseVel - 6 });
    }
  });

  // Hi-hat grammar
  for (let s = 0; s < 16; s++) {
    let active = false;
    let rollCount = 1;
    let vel = Math.round(62 + (s % 4 === 0 ? 18 : s % 2 === 0 ? 8 : -4) + (energy - 60) * 0.2);

    switch (g.hihatMode) {
      case 'boom-swing':
        active = s % 2 === 0 || (rng() < 0.14 * complexity && s > 6);
        break;
      case 'eighths':
        active = s % 2 === 0 || rng() < 0.18 * energyScale;
        break;
      case 'offbeat':
        active = s % 4 === 2 || (s % 2 === 0 && rng() < 0.25);
        break;
      case 'sixteenths':
        active = s % 2 === 0 || rng() < 0.62 * energyScale;
        break;
      case 'trap-roll':
        active = s % 2 === 0 || rng() < 0.28 + complexity * 0.3;
        if (active && s >= 6 && rng() < g.hatRollChance * (0.5 + complexity)) {
          rollCount = rng() > 0.6 ? 3 : 2;
        }
        break;
      case 'drill-skip':
        active = [0, 3, 6, 8, 11, 14].includes(s) || rng() < 0.22 * complexity;
        if (active && rng() < g.hatRollChance * 0.65) rollCount = 2;
        break;
      case 'dembow':
        active = s % 2 === 0 || [3, 11].includes(s);
        break;
      case 'afro-shaker':
        active = s % 2 === 0 || [3, 7, 11, 15].includes(s);
        if (s % 2 === 1) vel -= 14;
        break;
    }

    if (active) {
      hitsByPad.hihat.set(barOffset + s, { velocity: Math.max(36, Math.min(118, vel)), rollCount });
    }
  }

  // Open Hat
  g.openhatAnchor.forEach((s) => {
    hitsByPad.openhat.set(barOffset + s, { velocity: Math.min(115, baseVel - 8) });
  });
  g.openhatOptional.forEach(([s, p]) => {
    if (rng() < p * energyScale) {
      hitsByPad.openhat.set(barOffset + s, { velocity: Math.min(110, baseVel - 12) });
    }
  });

  // Rim
  g.rimAnchor.forEach((s) => {
    hitsByPad.rim.set(barOffset + s, { velocity: Math.min(116, baseVel - 4) });
  });
  g.rimOptional.forEach(([s, p]) => {
    if (rng() < p * (0.5 + complexity * 0.7)) {
      hitsByPad.rim.set(barOffset + s, { velocity: Math.max(48, baseVel - 14) });
    }
  });

  // Tom & end-of-phrase fill
  g.tomAnchor.forEach((s) => {
    hitsByPad.tom.set(barOffset + s, { velocity: Math.min(118, baseVel) });
  });
  g.tomOptional.forEach(([s, p]) => {
    if (rng() < (isFillBar ? Math.min(0.95, p + 0.35) : p * complexity)) {
      hitsByPad.tom.set(barOffset + s, { velocity: Math.min(118, baseVel - 2) });
    }
  });
  if (isFillBar && rng() < 0.75) {
    hitsByPad.tom.set(barOffset + 13, { velocity: baseVel - 8 });
    hitsByPad.tom.set(barOffset + 14, { velocity: baseVel });
    hitsByPad.snare.set(barOffset + 15, { velocity: baseVel - 4, flam: true });
  }

  // Crash on bar 1 beat 1
  if (barOffset === 0 && (g.crashDownbeat || rng() < 0.25)) {
    hitsByPad.crash.set(0, { velocity: Math.round(78 + (energy / 100) * 26) });
  }
}

function generateGrammarDrumPattern(
  name: string,
  config: BeatGenConfig,
  profile: BeatGenreProfile,
  seed: number
): Pattern {
  const rng = seededRand(seed + 13);
  const stepsCount: 16 | 32 = config.bars >= 2 ? 32 : 16;
  const swing = config.swing ?? profile.defaultSwing;
  const complexity = config.complexity ?? profile.defaultComplexity;

  const hitsByPad: Record<string, Map<number, { velocity: number; rollCount?: number; flam?: boolean }>> = {
    kick: new Map(),
    snare: new Map(),
    clap: new Map(),
    hihat: new Map(),
    openhat: new Map(),
    tom: new Map(),
    rim: new Map(),
    crash: new Map(),
  };

  if (config.layers.drums) {
    populateBarDrums(hitsByPad, 0, stepsCount === 16, profile, config.energy, complexity, rng);
    if (stepsCount === 32) {
      populateBarDrums(hitsByPad, 16, true, profile, config.energy, complexity, rng);
    }
  }

  const panMap: Partial<Record<DrumSampleType, number>> = {
    kick: 0,
    snare: 0.03,
    clap: -0.06,
    hihat: -0.15,
    openhat: 0.17,
    tom: -0.12,
    rim: 0.14,
    crash: 0.22,
  };
  const volMap: Partial<Record<DrumSampleType, number>> = {
    kick: 0.94,
    snare: 0.86,
    clap: 0.84,
    hihat: 0.72,
    openhat: 0.68,
    tom: 0.78,
    rim: 0.74,
    crash: 0.62,
  };

  const lanes: DrumLane[] = DRUM_SAMPLER_PADS.map((pad) => ({
    id: `ai-lane-${pad.sampleType}`,
    name: pad.label,
    sampleType: pad.sampleType,
    mute: false,
    solo: false,
    volume: volMap[pad.sampleType] ?? 0.8,
    pan: panMap[pad.sampleType] ?? 0,
    pitch: 0,
    steps: buildStepsFromHitMap(hitsByPad[pad.sampleType], stepsCount, swing, rng),
  }));

  return {
    id: `pat-ai-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    name,
    stepsCount,
    lanes,
  };
}

function generateGenreChords(
  config: BeatGenConfig,
  profile: BeatGenreProfile,
  instrument: CanonicalInstrumentId,
  seed: number
): { notes: MidiNote[]; rootByBar: number[] } {
  const rng = seededRand(seed + 41);
  const palette = suggestChordsForScale(config.keyRoot, config.scaleId, 7);
  const safePalette = palette.length > 0 ? palette : suggestChordsForScale(config.keyRoot, 'natural-minor', 7);
  const scalePool = getScaleMidiPool(config.keyRoot, config.scaleId, 48, 79);

  const prog = pickFromPool(profile.chordProgressions, rng, [0, 3, 5, 4]);
  const totalBars = Math.max(1, config.bars);
  const stamp = Date.now().toString(36);
  const notes: MidiNote[] = [];
  const rootByBar: number[] = [];
  let counter = 0;

  for (let b = 0; b < totalBars; b++) {
    const deg = prog[b % prog.length] % safePalette.length;
    const chord = safePalette[deg];
    const basePitches = chord.pitches.map((p) => p - 12);
    rootByBar.push(basePitches[0] % 12);

    // Extend voicing based on genre
    const voicing = [...basePitches];
    if (profile.chordVoicing === 'seventh' || profile.chordVoicing === 'ninth') {
      const rootIdx = scalePool.findIndex((p) => p >= basePitches[0] + 10);
      if (rootIdx >= 0 && scalePool[rootIdx]) voicing.push(scalePool[rootIdx]);
      if (profile.chordVoicing === 'ninth' && scalePool[rootIdx + 2]) {
        voicing.push(scalePool[rootIdx + 2]);
      }
    } else if (profile.chordVoicing === 'power') {
      voicing.splice(1, 1); // root + 5th + octave
      voicing.push(basePitches[0] + 12);
    }

    const barStart = b * 4;
    const emitHit = (beatOffset: number, dur: number, vel: number, strumStep = 0) => {
      if (barStart + beatOffset >= totalBars * 4) return;
      voicing.forEach((rawP, idx) => {
        const pitch = clampMidiToInstrumentRange(instrument, rawP);
        const startBeat = Number((barStart + beatOffset + idx * strumStep).toFixed(3));
        if (startBeat >= totalBars * 4) return;
        notes.push({
          id: `ai-ch-${stamp}-${counter++}`,
          pitch,
          startBeat,
          durationBeats: Math.max(0.25, Math.min(dur, totalBars * 4 - startBeat)),
          velocity: Math.max(48, Math.min(115, Math.round(vel + (rng() - 0.5) * 10))),
        });
      });
    };

    switch (profile.chordRhythm) {
      case 'stab-offbeat':
        emitHit(0.5, 0.75, 88);
        emitHit(2.5, 0.75, 84);
        if (rng() < 0.45) emitHit(3.5, 0.4, 78);
        break;
      case 'syncopated':
        emitHit(0, 1.25, 92);
        emitHit(1.5, 1.0, 82);
        emitHit(3, 0.75, 86);
        break;
      case 'half':
        emitHit(0, 1.85, 88);
        emitHit(2, 1.85, 84);
        break;
      case 'strum':
        emitHit(0, 3.5, 86, 0.04);
        if (rng() < 0.5) emitHit(2.5, 1.25, 76, 0.03);
        break;
      case 'whole':
      default:
        emitHit(0, 3.75, 84);
        break;
    }
  }

  return { notes, rootByBar };
}

function generateBassLine(
  config: BeatGenConfig,
  profile: BeatGenreProfile,
  instrument: CanonicalInstrumentId,
  pattern: Pattern,
  rootByBar: number[],
  seed: number
): MidiNote[] {
  const rng = seededRand(seed + 17);
  const pool = getScaleMidiPool(config.keyRoot, config.scaleId, 28, 52);
  const stamp = Date.now().toString(36);
  const totalBeats = config.bars * 4;
  const swing = config.swing ?? profile.defaultSwing;
  const kickLane = pattern.lanes.find((l) => l.sampleType === 'kick');

  const notes: MidiNote[] = [];
  let idx = 0;

  for (let bar = 0; bar < config.bars; bar++) {
    const barBeat = bar * 4;
    const barRootPc = rootByBar[bar] ?? config.keyRoot % 12;
    const rootMidi =
      pool.find((p) => p % 12 === barRootPc && p >= 31 && p <= 44) ?? pool[0] ?? 36;
    const fifthMidi = pool.find((p) => p >= rootMidi + 6 && p <= rootMidi + 8) ?? rootMidi + 7;

    if (profile.bassStyle === 'house-pump') {
      [0.5, 1.5, 2.5, 3.5].forEach((hb, pos) => {
        const pitch = clampMidiToInstrumentRange(instrument, pos === 3 && rng() > 0.5 ? fifthMidi : rootMidi);
        notes.push({
          id: `ai-bass-${stamp}-${idx++}`,
          pitch,
          startBeat: barBeat + hb,
          durationBeats: 0.5,
          velocity: 108,
        });
      });
    } else if (profile.bassStyle === 'dembow-sub') {
      [0, 0.75, 2, 2.75].forEach((hb, pos) => {
        const pitch = clampMidiToInstrumentRange(instrument, pos % 2 === 1 ? fifthMidi : rootMidi);
        notes.push({
          id: `ai-bass-${stamp}-${idx++}`,
          pitch,
          startBeat: barBeat + hb,
          durationBeats: pos % 2 === 0 ? 0.65 : 0.75,
          velocity: pos === 0 ? 118 : 106,
        });
      });
    } else if (profile.bassStyle === 'afro-log') {
      [0, 1.5, 2.75, 3.5].forEach((hb, pos) => {
        if (pos > 0 && rng() < 0.2) return;
        const p = pos === 2 ? fifthMidi : pos === 3 ? rootMidi + 12 : rootMidi;
        notes.push({
          id: `ai-bass-${stamp}-${idx++}`,
          pitch: clampMidiToInstrumentRange(instrument, p),
          startBeat: barBeat + hb,
          durationBeats: pos === 0 ? 1.0 : 0.5,
          velocity: pos === 0 ? 116 : 102,
        });
      });
    } else {
      // Derive hits directly from active kick drum pattern + tasteful syncopation
      const kickBarOffset = (bar % 2 === 1 && pattern.stepsCount >= 32) ? 16 : 0;
      const kickSteps: number[] = [];
      for (let s = 0; s < 16; s++) {
        if (kickLane?.steps[kickBarOffset + s]?.active) {
          kickSteps.push(s);
        }
      }
      if (kickSteps.length === 0) kickSteps.push(0, 10);

      kickSteps.forEach((st, kIdx) => {
        const swingShift = st % 2 === 1 ? swing * 0.08 : 0;
        const startBeat = Number((barBeat + st * 0.25 + swingShift).toFixed(3));
        if (startBeat >= totalBeats) return;
        const nextSt = kickSteps[kIdx + 1] ?? 16;
        const rawDur = Math.max(0.25, Math.min(2.0, (nextSt - st) * 0.25 - 0.1));
        const octaveJump = kIdx > 0 && rng() < 0.25 ? 12 : 0;
        const rawPitch = kIdx === 0 ? rootMidi : kIdx % 2 === 1 && rng() < 0.45 ? fifthMidi : rootMidi + octaveJump;
        notes.push({
          id: `ai-bass-${stamp}-${idx++}`,
          pitch: clampMidiToInstrumentRange(instrument, rawPitch),
          startBeat,
          durationBeats: Number(Math.min(rawDur, totalBeats - startBeat).toFixed(3)),
          velocity: Math.max(82, Math.min(124, Math.round((kIdx === 0 ? 118 : 104) + (rng() - 0.5) * 12))),
        });
      });
    }
  }
  return notes;
}

function generateArpeggio(
  config: BeatGenConfig,
  instrument: CanonicalInstrumentId,
  seed: number
): MidiNote[] {
  const rng = seededRand(seed + 83);
  const pool = getScaleMidiPool(config.keyRoot, config.scaleId, 58, 86);
  const notes: MidiNote[] = [];
  const totalBeats = config.bars * 4;
  const stamp = Date.now().toString(36);
  const stepBeats = config.energy > 80 ? 0.25 : 0.5;
  let i = 0;
  for (let beat = 0; beat < totalBeats; beat += stepBeats) {
    if (rng() < 0.14) {
      i++;
      continue;
    }
    const rawPitch = pool[(i + Math.floor(beat / 4)) % Math.min(pool.length, 6)];
    notes.push({
      id: `ai-arp-${stamp}-${i++}`,
      pitch: clampMidiToInstrumentRange(instrument, rawPitch),
      startBeat: Number(beat.toFixed(3)),
      durationBeats: stepBeats * 0.75,
      velocity: Math.round((i % 2 === 0 ? 92 : 76) + (rng() - 0.5) * 10),
    });
  }
  return notes;
}

export function generateBeatArrangement(
  config: BeatGenConfig,
  seed: number = config.seed ?? makeFreshBeatSeed(),
  opts?: {
    previousBeat?: GeneratedBeatResult;
    preferredInstruments?: Partial<Record<'melody' | 'chords' | 'bass' | 'counter' | 'arp', CanonicalInstrumentId>>;
    matchStatus?: 'exact' | 'inferred' | 'fallback-closest';
    interpretedSpec?: string;
  }
): GeneratedBeatResult {
  const profile = getGenreProfile(config.genre);
  const rng = seededRand(seed);
  const bars = Math.max(1, Math.min(32, Math.round(config.bars || 4)));
  const normalizedCfg: BeatGenConfig = {
    ...config,
    bars,
    swing: config.swing ?? profile.defaultSwing,
    complexity: config.complexity ?? profile.defaultComplexity,
    seed,
  };

  const prev = opts?.previousBeat;
  const locked = normalizedCfg.lockedParts ?? {};

  const instruments = {
    melody:
      locked.melody && prev
        ? (prev.instruments.melody as CanonicalInstrumentId)
        : opts?.preferredInstruments?.melody ?? pickFromPool(profile.melodyPool, rng, profile.melodyInst),
    chords:
      locked.chords && prev
        ? (prev.instruments.chords as CanonicalInstrumentId)
        : opts?.preferredInstruments?.chords ?? pickFromPool(profile.chordPool, rng, profile.chordInst),
    bass:
      locked.bass && prev
        ? (prev.instruments.bass as CanonicalInstrumentId)
        : opts?.preferredInstruments?.bass ?? pickFromPool(profile.bassPool, rng, profile.bassInst),
    counter:
      locked.counterMelody && prev
        ? (prev.instruments.counter as CanonicalInstrumentId)
        : opts?.preferredInstruments?.counter ?? pickFromPool(profile.counterPool, rng, profile.counterInst),
    arp:
      locked.arpeggio && prev
        ? (prev.instruments.arp as CanonicalInstrumentId)
        : opts?.preferredInstruments?.arp ?? pickFromPool(profile.arpPool, rng, profile.arpInst),
  };

  const patternName = `${profile.label} · ${describeBeatScaleLabel(normalizedCfg.keyRoot, normalizedCfg.scaleId)}`;
  const mood = getMood(normalizedCfg.mood);
  const energy = Math.max(10, Math.min(100, (normalizedCfg.energy ?? 70) + mood.energy));
  const moodCfg: BeatGenConfig = { ...normalizedCfg, energy };

  const pattern =
    locked.drums && prev
      ? prev.pattern
      : generateGrammarDrumPattern(patternName, moodCfg, profile, seed);

  const density =
    energy >= 78 ? 'dense' : energy <= 48 ? 'sparse' : 'medium';

  const chordResult =
    locked.chords && prev
      ? { notes: prev.tracks.chordNotes, rootByBar: [normalizedCfg.keyRoot % 12] }
      : normalizedCfg.layers.chords
      ? generateGenreChords(normalizedCfg, profile, instruments.chords, seed)
      : { notes: [], rootByBar: [normalizedCfg.keyRoot % 12] };

  const melodyNotes =
    locked.melody && prev
      ? prev.tracks.melodyNotes
      : normalizedCfg.layers.melody
      ? generateScaleMelody(
          normalizedCfg.keyRoot,
          normalizedCfg.scaleId,
          bars,
          density,
          seed + 29
        ).map((n) => ({
          ...n,
          pitch: clampMidiToInstrumentRange(instruments.melody, n.pitch),
        }))
      : [];

  const bassNotes =
    locked.bass && prev
      ? prev.tracks.bassNotes
      : normalizedCfg.layers.bass
      ? generateBassLine(normalizedCfg, profile, instruments.bass, pattern, chordResult.rootByBar, seed)
      : [];

  const counterMelodyNotes =
    locked.counterMelody && prev
      ? prev.tracks.counterMelodyNotes
      : normalizedCfg.layers.counterMelody
      ? generateCounterMelody(
          melodyNotes,
          normalizedCfg.keyRoot,
          normalizedCfg.scaleId,
          bars,
          seed + 53
        ).map((n) => ({
          ...n,
          pitch: clampMidiToInstrumentRange(instruments.counter, n.pitch),
        }))
      : [];

  const arpeggioNotes =
    locked.arpeggio && prev
      ? prev.tracks.arpeggioNotes
      : normalizedCfg.layers.arpeggio
      ? generateArpeggio(moodCfg, instruments.arp, seed)
      : [];

  // Locked parts stay exactly as they were.
  const total = bars * 4;
  const chordNotes = locked.chords && prev ? chordResult.notes : applyMoodToNotes(chordResult.notes, mood, total);
  const shape = (notes: MidiNote[], isLocked: boolean | undefined, instrument?: CanonicalInstrumentId) =>
    isLocked && prev
      ? notes
      : applyMoodToNotes(notes, mood, total, {
          lead: Boolean(instrument),
          clamp: instrument ? (p) => clampMidiToInstrumentRange(instrument, p) : undefined,
        });

  const tune = (notes: MidiNote[], isLocked: boolean | undefined) =>
    isLocked && prev ? notes : applyQuarterTones(notes, normalizedCfg.keyRoot, normalizedCfg.scaleId);

  return {
    config: normalizedCfg,
    pattern,
    tracks: {
      bassNotes: tune(shape(bassNotes, locked.bass), locked.bass),
      melodyNotes: tune(shape(melodyNotes, locked.melody, instruments.melody), locked.melody),
      chordNotes: tune(chordNotes, locked.chords),
      counterMelodyNotes: tune(shape(counterMelodyNotes, locked.counterMelody), locked.counterMelody),
      arpeggioNotes: tune(shape(arpeggioNotes, locked.arpeggio), locked.arpeggio),
    },
    instruments,
    seed,
    source: 'offline-generator',
    sourceLabel: OFFLINE_GENERATOR_LABEL_EN,
    promptMatchStatus: opts?.matchStatus,
    interpretedSpec: opts?.interpretedSpec,
  };
}

export interface BeatAntiRepetitionSignature {
  kickSteps: number[];
  snareSteps: number[];
  drumHash: string;
  melodyTokens: string[];
  melodyHash: string;
}

export function extractPatternLaneSteps(pattern: Pattern, sampleType: DrumSampleType): number[] {
  const lane = pattern.lanes.find((l) => l.sampleType === sampleType);
  if (!lane) return [];
  const out: number[] = [];
  lane.steps.forEach((st, idx) => {
    if (st.active) out.push(idx);
  });
  return out;
}

export function computeBeatSignature(
  pattern: Pattern,
  melodyNotes: MidiNote[]
): BeatAntiRepetitionSignature {
  const kickSteps = extractPatternLaneSteps(pattern, 'kick');
  const snareSteps = extractPatternLaneSteps(pattern, 'snare');
  const hatSteps = extractPatternLaneSteps(pattern, 'hihat');
  const drumHash = `k[${kickSteps.join(',')}]|s[${snareSteps.join(',')}]|h[${hatSteps.join(',')}]`;
  const melodyTokens = melodyNotes.slice(0, 16).map((n) => `${n.pitch}@${n.startBeat}`);
  const melodyHash = melodyTokens.join(';');
  return {
    kickSteps,
    snareSteps,
    drumHash,
    melodyTokens,
    melodyHash,
  };
}

function jaccardOverlap(a: Array<string | number>, b: Array<string | number>): number {
  if (a.length === 0 && b.length === 0) return 1;
  const setA = new Set(a);
  const setB = new Set(b);
  let inter = 0;
  setA.forEach((v) => {
    if (setB.has(v)) inter += 1;
  });
  const union = setA.size + setB.size - inter;
  return union > 0 ? inter / union : 0;
}

export function computeBeatSimilarity(
  a: BeatAntiRepetitionSignature,
  b: BeatAntiRepetitionSignature
): { kickExact: boolean; drumSimilarity: number; melodySimilarity: number; overallSimilarity: number } {
  const kickExact =
    a.kickSteps.length > 0 &&
    a.kickSteps.length === b.kickSteps.length &&
    a.kickSteps.every((v, idx) => v === b.kickSteps[idx]);
  const kickSim = jaccardOverlap(a.kickSteps, b.kickSteps);
  const snareSim = jaccardOverlap(a.snareSteps, b.snareSteps);
  const drumSimilarity = kickSim * 0.7 + snareSim * 0.3;
  const melodySimilarity = jaccardOverlap(a.melodyTokens, b.melodyTokens);
  const overallSimilarity = drumSimilarity * 0.65 + melodySimilarity * 0.35;
  return { kickExact, drumSimilarity, melodySimilarity, overallSimilarity };
}

export function applySeededVariationToBeat(
  beat: GeneratedBeatResult,
  config: BeatGenConfig,
  seed: number,
  avoidSignatures: BeatAntiRepetitionSignature[]
): GeneratedBeatResult {
  const locked = config.lockedParts ?? {};
  // Generate up to 5 seeded attempts until drum & melody signatures break away from recent history
  for (let attempt = 0; attempt < 5; attempt++) {
    const attemptSeed = (seed + attempt * 997 + 131) >>> 0;
    const fresh = generateBeatArrangement(
      { ...config, seed: attemptSeed },
      attemptSeed,
      {
        previousBeat: beat,
        preferredInstruments: beat.instruments as Partial<Record<'melody' | 'chords' | 'bass' | 'counter' | 'arp', CanonicalInstrumentId>>,
        matchStatus: beat.promptMatchStatus,
        interpretedSpec: beat.interpretedSpec,
      }
    );

    const candidatePattern = locked.drums ? beat.pattern : fresh.pattern;
    const candidateMelody = locked.melody ? beat.tracks.melodyNotes : fresh.tracks.melodyNotes;
    const candidateSig = computeBeatSignature(candidatePattern, candidateMelody);

    const collides = avoidSignatures.some((prev) => {
      const sim = computeBeatSimilarity(candidateSig, prev);
      return sim.kickExact || sim.overallSimilarity >= 0.9;
    });

    if (!collides || attempt === 4) {
      return {
        ...beat,
        pattern: candidatePattern,
        tracks: {
          bassNotes: locked.bass ? beat.tracks.bassNotes : fresh.tracks.bassNotes,
          melodyNotes: candidateMelody,
          chordNotes: locked.chords ? beat.tracks.chordNotes : fresh.tracks.chordNotes,
          counterMelodyNotes: locked.counterMelody
            ? beat.tracks.counterMelodyNotes
            : fresh.tracks.counterMelodyNotes,
          arpeggioNotes: locked.arpeggio ? beat.tracks.arpeggioNotes : fresh.tracks.arpeggioNotes,
        },
        seed: attemptSeed,
      };
    }
  }
  return beat;
}

export function generatePatternVariation(pattern: Pattern, energy: number): Pattern {
  const rng = seededRand(makeFreshBeatSeed());
  return {
    ...pattern,
    id: `${pattern.id}-var-${Math.random().toString(36).slice(2, 5)}`,
    name: pattern.name.includes('(Var)') ? pattern.name : `${pattern.name} (Var)`,
    lanes: pattern.lanes.map((lane) => {
      const steps = lane.steps.map((st, idx) => {
        if (lane.sampleType === 'kick' && idx === 0) return { ...st, active: true };
        if (lane.sampleType === 'hihat' || lane.sampleType === 'rim' || lane.sampleType === 'tom') {
          const flip = rng() < (energy > 70 ? 0.24 : 0.15);
          return {
            ...st,
            active: flip ? !st.active : st.active,
            velocity: Math.max(48, Math.min(124, Math.round(st.velocity + (rng() - 0.5) * 18))),
          };
        }
        return { ...st };
      });
      return { ...lane, steps };
    }),
  };
}

export function regenerateBeatPart(
  prev: GeneratedBeatResult,
  part: BeatLayerKind,
  config: BeatGenConfig
): GeneratedBeatResult {
  const freshSeed = makeFreshBeatSeed();
  const lockedAllExceptOne: Partial<Record<BeatLayerKind, boolean>> = {
    drums: part !== 'drums',
    bass: part !== 'bass',
    melody: part !== 'melody',
    chords: part !== 'chords',
    counterMelody: part !== 'counterMelody',
    arpeggio: part !== 'arpeggio',
  };
  const next = generateBeatArrangement(
    { ...config, lockedParts: lockedAllExceptOne, seed: freshSeed },
    freshSeed,
    { previousBeat: prev }
  );
  return {
    ...prev,
    ...next,
    source: prev.source ?? 'offline-generator',
    sourceLabel: prev.sourceLabel ?? OFFLINE_GENERATOR_LABEL_EN,
  };
}
