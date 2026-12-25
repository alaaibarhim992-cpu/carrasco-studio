import { isMidiInScale, NOTE_NAMES, ScaleId, SCALES } from '../musicTheory';
import { MidiNote } from '../types';

function seededRng(seed: number): () => number {
  let state = (seed >>> 0) || 1973;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

function getScaleIntervals(scaleId: ScaleId): number[] {
  return SCALES.find((s) => s.id === scaleId)?.intervals ?? [0, 2, 3, 5, 7, 8, 10];
}

function snapPitchToScale(pitch: number, root: number, scaleId: ScaleId): number {
  if (scaleId === 'chromatic') return Math.max(24, Math.min(108, Math.round(pitch)));
  const intervals = getScaleIntervals(scaleId);
  let best = pitch;
  let bestDist = Infinity;
  for (let delta = -6; delta <= 6; delta++) {
    const cand = Math.round(pitch) + delta;
    const pc = (((cand - root) % 12) + 12) % 12;
    if (intervals.includes(pc)) {
      const dist = Math.abs(delta);
      if (dist < bestDist) {
        bestDist = dist;
        best = cand;
      }
    }
  }
  return Math.max(24, Math.min(108, best));
}

export function getScaleMidiPool(
  root: number,
  scaleId: ScaleId,
  minMidi: number,
  maxMidi: number
): number[] {
  const intervals = getScaleIntervals(scaleId);
  const pool: number[] = [];
  for (let m = minMidi; m <= maxMidi; m++) {
    const pc = (((m - root) % 12) + 12) % 12;
    if (intervals.includes(pc)) pool.push(m);
  }
  return pool.length > 0 ? pool : [minMidi];
}

export function detectScaleFromNotes(notes: MidiNote[]): {
  detectedRoot: number;
  detectedScaleId: ScaleId;
  confidence: number;
} {
  if (!notes || notes.length === 0) {
    return { detectedRoot: 2, detectedScaleId: 'natural-minor', confidence: 0.5 };
  }

  const pcWeights = new Float32Array(12);
  let firstPc = ((notes[0].pitch % 12) + 12) % 12;
  let lowestWeightedPc = firstPc;
  let lowestPitch = notes[0].pitch;

  for (const n of notes) {
    const pc = ((Math.round(n.pitch) % 12) + 12) % 12;
    pcWeights[pc] += Math.max(0.25, n.durationBeats) * (n.velocity / 100);
    if (n.pitch < lowestPitch) {
      lowestPitch = n.pitch;
      lowestWeightedPc = pc;
    }
  }

  const totalWeight = pcWeights.reduce((a, b) => a + b, 0) || 1;
  const candidateScales = SCALES.filter((s) => s.id !== 'chromatic');

  let bestRoot = 0;
  let bestScale: ScaleId = 'natural-minor';
  let bestScore = -1;
  let bestConfidence = 0.5;

  for (let root = 0; root < 12; root++) {
    for (const sc of candidateScales) {
      let hit = 0;
      for (const iv of sc.intervals) {
        hit += pcWeights[(root + iv) % 12];
      }
      const ratio = hit / totalWeight;
      const tonicBonus = (pcWeights[root] / totalWeight) * 0.14;
      const anchorBonus = root === firstPc ? 0.04 : root === lowestWeightedPc ? 0.05 : 0;
      const parsimonyPenalty = sc.intervals.length === 5 ? -0.02 : 0;
      const score = ratio + tonicBonus + anchorBonus + parsimonyPenalty;

      if (score > bestScore) {
        bestScore = score;
        bestRoot = root;
        bestScale = sc.id;
        bestConfidence = Math.min(0.99, Math.max(0.25, ratio));
      }
    }
  }

  return {
    detectedRoot: bestRoot,
    detectedScaleId: bestScale,
    confidence: Number(bestConfidence.toFixed(2)),
  };
}

export function findOutOfScaleNotes(
  notes: MidiNote[],
  root: number,
  scaleId: ScaleId
): MidiNote[] {
  if (scaleId === 'chromatic') return [];
  return notes.filter((n) => !isMidiInScale(n.pitch, root, scaleId));
}

export function snapNotesToScale(
  notes: MidiNote[],
  root: number,
  scaleId: ScaleId
): MidiNote[] {
  return notes.map((n) => ({
    ...n,
    pitch: snapPitchToScale(n.pitch, root, scaleId),
  }));
}

export function suggestChordsForScale(
  root: number,
  scaleId: ScaleId,
  count = 4
): Array<{ roman: string; symbol: string; pitches: number[] }> {
  const intervals = getScaleIntervals(scaleId);
  const len = intervals.length;
  const baseMidi = 60 + (((root % 12) + 12) % 12);
  const majorRomans = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
  const minorRomans = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii'];

  const chords: Array<{ roman: string; symbol: string; pitches: number[] }> = [];
  for (let deg = 0; deg < Math.min(len, Math.max(4, count)); deg++) {
    const rootOffset = intervals[deg];
    const thirdOffset = intervals[(deg + 2) % len] + (deg + 2 >= len ? 12 : 0);
    const fifthOffset = intervals[(deg + 4) % len] + (deg + 4 >= len ? 12 : 0);

    const thirdInterval = thirdOffset - rootOffset;
    const fifthInterval = fifthOffset - rootOffset;
    const isMajor = thirdInterval === 4;
    const isDim = thirdInterval === 3 && fifthInterval === 6;

    const noteName = NOTE_NAMES[(root + rootOffset) % 12];
    const quality = isDim ? 'dim' : isMajor ? '' : 'm';
    const romanBase = isMajor ? majorRomans[deg % 7] : minorRomans[deg % 7];
    const roman = isDim ? `${romanBase}°` : romanBase;

    const pitches = [
      baseMidi + rootOffset,
      baseMidi + thirdOffset,
      baseMidi + fifthOffset,
    ].map((p) => (p > 74 ? p - 12 : p));

    chords.push({
      roman,
      symbol: `${noteName}${quality}`,
      pitches,
    });
  }

  return chords.slice(0, count);
}

export function generateChordProgression(
  root: number,
  scaleId: ScaleId,
  bars = 4,
  style: 'arabic' | 'sad' | 'dark' | 'uplifting' = 'dark'
): MidiNote[] {
  const palette = suggestChordsForScale(root, scaleId, 7);
  const safePalette = palette.length > 0 ? palette : suggestChordsForScale(root, 'natural-minor', 7);

  const degOrder =
    style === 'arabic'
      ? [0, 1, 6, 0]
      : style === 'sad'
      ? [0, 5, 2, 6]
      : style === 'uplifting'
      ? [0, 4, 5, 3]
      : [0, 5, 3, 4];

  const notes: MidiNote[] = [];
  const totalBars = Math.max(1, bars);
  const stamp = Date.now().toString(36);

  for (let b = 0; b < totalBars; b++) {
    const chord = safePalette[degOrder[b % degOrder.length] % safePalette.length];
    const startBeat = b * 4;
    chord.pitches.forEach((pitch, idx) => {
      notes.push({
        id: `ai-ch-${stamp}-${b}-${idx}`,
        pitch: Math.max(45, Math.min(76, pitch - 12)),
        startBeat,
        durationBeats: 3.75,
        velocity: idx === 0 ? 92 : 84,
      });
    });
  }
  return notes;
}

export function generateScaleMelody(
  root: number,
  scaleId: ScaleId,
  bars = 4,
  density: 'sparse' | 'medium' | 'dense' = 'medium',
  seed = 101
): MidiNote[] {
  const rng = seededRng(seed);
  const pool = getScaleMidiPool(root, scaleId, 60, 81);
  const notes: MidiNote[] = [];
  const stamp = Date.now().toString(36);
  const totalBeats = Math.max(1, bars) * 4;

  const stepSize = density === 'dense' ? 0.5 : density === 'sparse' ? 1 : 0.5;
  const hitProb = density === 'dense' ? 0.8 : density === 'sparse' ? 0.52 : 0.68;

  let poolIdx = Math.min(pool.length - 1, Math.floor(pool.length * 0.45));
  let beat = 0;
  let counter = 0;

  while (beat < totalBeats - 0.1) {
    const isDownbeat = Math.abs(beat % 4) < 0.01;
    if (isDownbeat || rng() < hitProb) {
      const jump = isDownbeat ? 0 : Math.round((rng() - 0.48) * 4);
      poolIdx = Math.max(0, Math.min(pool.length - 1, poolIdx + jump));
      const rawDur =
        density === 'dense'
          ? rng() > 0.65
            ? 0.5
            : 0.25
          : rng() > 0.55
          ? 1
          : 0.5;
      const dur = Math.min(rawDur, totalBeats - beat);
      notes.push({
        id: `ai-mel-${stamp}-${counter++}`,
        pitch: pool[poolIdx],
        startBeat: Number(beat.toFixed(3)),
        durationBeats: Number(Math.max(0.25, dur).toFixed(3)),
        velocity: Math.round((isDownbeat ? 108 : 88) + rng() * 14),
      });
      beat += Math.max(stepSize, dur);
    } else {
      beat += stepSize;
    }
  }

  return notes;
}

export function generateCounterMelody(
  notes: MidiNote[],
  root: number,
  scaleId: ScaleId,
  bars = 4,
  seed = 733
): MidiNote[] {
  const pool = getScaleMidiPool(root, scaleId, 58, 84);
  if (notes.length === 0) {
    return generateScaleMelody(root, scaleId, bars, 'sparse', seed);
  }

  const rng = seededRng(seed + 53);
  const stamp = Date.now().toString(36);
  const maxBeat = Math.max(4, bars * 4);
  const out: MidiNote[] = [];
  const beatShift = rng() > 0.5 ? 0.5 : 0.25;
  const preferLower = rng() > 0.65;
  const degreeStep = rng() > 0.45 ? 2 : 4;

  notes.slice(0, 32).forEach((src, idx) => {
    const offsetBeat = src.startBeat + (idx % 3 === 0 ? beatShift : 0.5);
    if (offsetBeat >= maxBeat) return;
    if (notes.length > 8 && rng() < 0.38) return;

    let nearestIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < pool.length; i++) {
      const diff = Math.abs(pool[i] - src.pitch);
      if (diff < bestDiff) {
        bestDiff = diff;
        nearestIdx = i;
      }
    }
    const upIdx = Math.min(pool.length - 1, nearestIdx + degreeStep);
    const downIdx = Math.max(0, nearestIdx - degreeStep);
    const targetIdx = preferLower
      ? nearestIdx - degreeStep >= 0
        ? downIdx
        : upIdx
      : nearestIdx + degreeStep < pool.length
      ? upIdx
      : downIdx;

    out.push({
      id: `ai-cm-${stamp}-${idx}`,
      pitch: pool[targetIdx],
      startBeat: Number(offsetBeat.toFixed(3)),
      durationBeats: Number(Math.min(1.25, Math.max(0.25, src.durationBeats * (0.75 + rng() * 0.35))).toFixed(3)),
      velocity: Math.max(60, Math.min(106, Math.round(src.velocity * (0.76 + rng() * 0.14)))),
    });
  });

  if (out.length === 0 && notes[0]) {
    const fallbackPitch = pool[Math.min(pool.length - 1, 2)] ?? notes[0].pitch;
    out.push({
      id: `ai-cm-${stamp}-0`,
      pitch: fallbackPitch,
      startBeat: Math.min(maxBeat - 0.5, notes[0].startBeat + 0.5),
      durationBeats: 0.5,
      velocity: 84,
    });
  }

  return out;
}

export function transposeNotesToScale(
  notes: MidiNote[],
  fromRoot: number,
  fromScaleId: ScaleId,
  toRoot: number,
  toScaleId: ScaleId
): MidiNote[] {
  const fromIntervals = getScaleIntervals(fromScaleId);
  const toIntervals = getScaleIntervals(toScaleId);

  return notes.map((n) => {
    const rel = n.pitch - fromRoot;
    const octave = Math.floor(rel / 12);
    const pc = ((rel % 12) + 12) % 12;

    // Find closest scale degree in source scale
    let degIdx = 0;
    let minDiff = Infinity;
    fromIntervals.forEach((iv, idx) => {
      const d = Math.abs(iv - pc);
      if (d < minDiff) {
        minDiff = d;
        degIdx = idx;
      }
    });

    const mappedInterval = toIntervals[degIdx % toIntervals.length];
    const nextPitch = Math.max(24, Math.min(108, toRoot + octave * 12 + mappedInterval));
    return {
      ...n,
      pitch: nextPitch,
    };
  });
}
