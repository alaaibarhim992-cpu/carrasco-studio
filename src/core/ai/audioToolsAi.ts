import { detectTempoFromAudio } from '../audio/tempoDetector';
import { detectPitchHz, gainToDb } from '../dsp';
import { NOTE_NAMES, ScaleId, SCALES } from '../musicTheory';
import { MidiNote, TempoDetectionResult } from '../types';
import { measureStereoMetrics } from './mixAndMasterAi';
import { detectScaleFromNotes } from './musicTheoryAi';
import { AIAudioAnalysisResult, AIChordSegment } from '../types';
// Legacy 20 ms / 65-185 / 120-fallback estimator replaced by ../audio/tempoDetector.ts.

function goertzelPower(samples: Float32Array, sampleRate: number, freqHz: number): number {
  const n = samples.length;
  if (n === 0 || freqHz <= 0 || freqHz >= sampleRate * 0.48) return 0;
  const k = Math.round((n * freqHz) / sampleRate);
  const w = (2 * Math.PI * k) / n;
  const coeff = 2 * Math.cos(w);
  let q0 = 0;
  let q1 = 0;
  let q2 = 0;
  for (let i = 0; i < n; i++) {
    q0 = coeff * q1 - q2 + samples[i];
    q2 = q1;
    q1 = q0;
  }
  return Math.max(0, q1 * q1 + q2 * q2 - q1 * q2 * coeff);
}

function computeChromagram(samples: Float32Array, sampleRate: number): Float32Array {
  const chroma = new Float32Array(12);
  // Cover octaves 3..5 (C3..B5)
  for (let midi = 48; midi < 84; midi++) {
    const freq = 440 * Math.pow(2, (midi - 69) / 12);
    const pwr = goertzelPower(samples, sampleRate, freq);
    chroma[midi % 12] += pwr;
  }
  return chroma;
}

export function analyzeAudioAssetFull(
  chL: Float32Array,
  chR: Float32Array,
  sampleRate: number,
  precomputedTempo?: TempoDetectionResult
): AIAudioAnalysisResult {
  const sr = Math.max(8000, sampleRate || 44100);
  const len = Math.min(chL.length, chR.length || chL.length);
  const mono = new Float32Array(len);

  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < len; i++) {
    const s = 0.5 * (chL[i] + (chR[i] ?? chL[i]));
    mono[i] = s;
    const a = Math.abs(s);
    if (a > peak) peak = a;
    sumSq += s * s;
  }

  const rms = len > 0 ? Math.sqrt(sumSq / len) : 0;
  const peakDb = Number(Math.max(-60, gainToDb(peak)).toFixed(1));
  const rmsDb = Number(Math.max(-60, gainToDb(rms)).toFixed(1));
  const dynamicRangeDb = Number(Math.max(0, peakDb - rmsDb).toFixed(1));

  const tempo = precomputedTempo ?? detectTempoFromAudio(chL, chR, sr);
  const bpm = tempo.bpm;
  const gridBpm = bpm ?? 120;

  // Audio-to-MIDI monophonic pitch extraction across 16th-note windows (cap first 60s)
  const analyzeLen = Math.min(len, sr * 60);
  const sixteenthSec = 60 / gridBpm / 4;
  const stepSamples = Math.max(512, Math.round(sr * sixteenthSec));
  const transcribedNotes: MidiNote[] = [];
  const stamp = Date.now().toString(36);

  let activeNote: { pitch: number; startBeat: number; endBeat: number; vel: number } | null = null;
  let noteIdx = 0;

  for (let pos = 0; pos + 1024 <= analyzeLen; pos += stepSamples) {
    const win = mono.subarray(pos, Math.min(analyzeLen, pos + Math.max(1024, stepSamples)));
    const hz = detectPitchHz(win, sr);
    const beat = (pos / stepSamples) * 0.25;

    let frameRms = 0;
    for (let j = 0; j < win.length; j++) frameRms += win[j] * win[j];
    frameRms = Math.sqrt(frameRms / win.length);
    const vel = Math.max(48, Math.min(122, Math.round(62 + frameRms * 180)));

    if (hz && hz >= 55 && hz <= 1200) {
      const pitch = Math.max(28, Math.min(100, Math.round(69 + 12 * Math.log2(hz / 440))));
      if (activeNote && activeNote.pitch === pitch) {
        activeNote.endBeat = beat + 0.25;
      } else {
        if (activeNote) {
          transcribedNotes.push({
            id: `a2m-${stamp}-${noteIdx++}`,
            pitch: activeNote.pitch,
            startBeat: Number(activeNote.startBeat.toFixed(2)),
            durationBeats: Number(Math.max(0.25, activeNote.endBeat - activeNote.startBeat).toFixed(2)),
            velocity: activeNote.vel,
          });
        }
        activeNote = { pitch, startBeat: beat, endBeat: beat + 0.25, vel };
      }
    } else if (activeNote) {
      transcribedNotes.push({
        id: `a2m-${stamp}-${noteIdx++}`,
        pitch: activeNote.pitch,
        startBeat: Number(activeNote.startBeat.toFixed(2)),
        durationBeats: Number(Math.max(0.25, activeNote.endBeat - activeNote.startBeat).toFixed(2)),
        velocity: activeNote.vel,
      });
      activeNote = null;
    }
  }
  if (activeNote) {
    transcribedNotes.push({
      id: `a2m-${stamp}-${noteIdx++}`,
      pitch: activeNote.pitch,
      startBeat: Number(activeNote.startBeat.toFixed(2)),
      durationBeats: Number(Math.max(0.25, activeNote.endBeat - activeNote.startBeat).toFixed(2)),
      velocity: activeNote.vel,
    });
  }

  // Goertzel Chromagram for Key & Chord detection
  const totalChroma = computeChromagram(mono.subarray(0, Math.min(len, sr * 12)), sr);
  const scaleDet =
    transcribedNotes.length >= 4
      ? detectScaleFromNotes(transcribedNotes)
      : (() => {
          const sumC = totalChroma.reduce((a, b) => a + b, 0) || 1;
          let bestRoot = 0;
          let bestScale: ScaleId = 'natural-minor';
          let bestScore = -1;
          for (let r = 0; r < 12; r++) {
            for (const sc of SCALES.filter((s) => s.id !== 'chromatic')) {
              const score = sc.intervals.reduce((acc, iv) => acc + totalChroma[(r + iv) % 12], 0) / sumC;
              if (score > bestScore) {
                bestScore = score;
                bestRoot = r;
                bestScale = sc.id;
              }
            }
          }
          return {
            detectedRoot: bestRoot,
            detectedScaleId: bestScale,
            confidence: Number(Math.min(0.98, Math.max(0.35, bestScore)).toFixed(2)),
          };
        })();

  const scaleName = SCALES.find((s) => s.id === scaleDet.detectedScaleId)?.name ?? scaleDet.detectedScaleId;
  const keyLabel = `${NOTE_NAMES[scaleDet.detectedRoot]} ${scaleName}`;

  // Segment chord progression over ~1.5-second windows
  const segSamples = Math.max(2048, Math.round(sr * 1.5));
  const chords: AIChordSegment[] = [];
  const maxSegments = Math.min(12, Math.max(1, Math.floor(analyzeLen / segSamples)));

  for (let s = 0; s < maxSegments; s++) {
    const slice = mono.subarray(s * segSamples, Math.min(analyzeLen, (s + 1) * segSamples));
    const segChroma = computeChromagram(slice.subarray(0, Math.min(slice.length, 8192)), sr);
    let bestChordRoot = scaleDet.detectedRoot;
    let bestQuality: '' | 'm' = 'm';
    let bestVal = -1;
    for (let r = 0; r < 12; r++) {
      const majScore = segChroma[r] + segChroma[(r + 4) % 12] + segChroma[(r + 7) % 12];
      const minScore = segChroma[r] + segChroma[(r + 3) % 12] + segChroma[(r + 7) % 12];
      if (majScore > bestVal) {
        bestVal = majScore;
        bestChordRoot = r;
        bestQuality = '';
      }
      if (minScore > bestVal) {
        bestVal = minScore;
        bestChordRoot = r;
        bestQuality = 'm';
      }
    }
    chords.push({
      symbol: `${NOTE_NAMES[bestChordRoot]}${bestQuality}`,
      root: bestChordRoot,
      startSec: Number(((s * segSamples) / sr).toFixed(1)),
      endSec: Number((Math.min(analyzeLen, (s + 1) * segSamples) / sr).toFixed(1)),
    });
  }

  const stereoMetrics = measureStereoMetrics(chL, chR, sr);

  return {
    bpm,
    tempo,
    keyRoot: scaleDet.detectedRoot,
    keyScaleId: scaleDet.detectedScaleId,
    keyLabel,
    keyConfidence: scaleDet.confidence,
    dynamicRangeDb,
    peakDb,
    lufs: stereoMetrics.lufs,
    shortTermLufs: stereoMetrics.shortTermLufs,
    truePeakDb: stereoMetrics.truePeakDb,
    dcOffset: stereoMetrics.dcOffset,
    clippedSamples: stereoMetrics.clippedSamples,
    chords,
    transcribedNotes,
  };
}

export function separateStemsDsp(
  chL: Float32Array,
  chR: Float32Array,
  sampleRate: number
): {
  vocalsL: Float32Array;
  vocalsR: Float32Array;
  instrumentalL: Float32Array;
  instrumentalR: Float32Array;
  drumsL: Float32Array;
  drumsR: Float32Array;
} {
  const sr = Math.max(8000, sampleRate || 44100);
  const len = Math.min(chL.length, chR.length || chL.length);

  const vocalsL = new Float32Array(len);
  const vocalsR = new Float32Array(len);
  const instrumentalL = new Float32Array(len);
  const instrumentalR = new Float32Array(len);
  const drumsL = new Float32Array(len);
  const drumsR = new Float32Array(len);

  const dt = 1 / sr;
  const aLow = dt / (1 / (2 * Math.PI * 190) + dt);
  const aHigh = dt / (1 / (2 * Math.PI * 4200) + dt);
  const aFast = Math.exp(-1 / (0.002 * sr));
  const aSlow = Math.exp(-1 / (0.045 * sr));

  let lpLow = 0;
  let lpHigh = 0;
  let fastEnv = 0;
  let slowEnv = 0;

  for (let i = 0; i < len; i++) {
    const l = chL[i];
    const r = chR[i] ?? l;
    const mid = 0.5 * (l + r);
    const side = 0.5 * (l - r);

    lpLow += aLow * (mid - lpLow);
    lpHigh += aHigh * (mid - lpHigh);
    const vocalBand = lpHigh - lpLow;

    const absMid = Math.abs(mid);
    fastEnv = aFast * fastEnv + (1 - aFast) * absMid;
    slowEnv = aSlow * slowEnv + (1 - aSlow) * absMid;
    const isTransient = fastEnv > slowEnv * 1.45 ? 1 : 0.2;

    // Vocals: Mid-frequency center energy (suppressed during heavy drum hits)
    const v = vocalBand * (1 - isTransient * 0.35);
    vocalsL[i] = v;
    vocalsR[i] = v;

    // Drums: Sub/low kick + high-hat transients
    const drumSig = lpLow * 0.85 + (mid - lpHigh) * isTransient + vocalBand * isTransient * 0.25;
    drumsL[i] = drumSig + side * 0.2;
    drumsR[i] = drumSig - side * 0.2;

    // Instrumental: Stereo sides + warm harmonic bed minus extracted center vocal
    instrumentalL[i] = l - v * 0.72;
    instrumentalR[i] = r - v * 0.72;
  }

  return {
    vocalsL,
    vocalsR,
    instrumentalL,
    instrumentalR,
    drumsL,
    drumsR,
  };
}
