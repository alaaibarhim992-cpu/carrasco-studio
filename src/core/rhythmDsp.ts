import { EffectInstance } from './types';

type P = Record<string, number>;
export type Ctl = [string, string, number, number, number];
/** Set by the audio engine so these effects follow the project tempo and playhead. */
export const beatClock = { bpm: () => 120, beat: (): number | null => null };

// lengths in beats
export const INTERVALS = [1, 2, 4];
export const GRIDS = [0.5, 0.25, 0.125, 0.0625];
export const CYCLES = [0.25, 0.5, 1, 2, 4, 8, 16];
export const CYCLE_NAMES = ['1/16', '1/8', '1/4', '1/2', '1 BAR', '2 BAR', '4 BAR'];
const STEPS = [30, 80, 55, 45, 90, 50, 100, 60, 55, 70, 90, 45, 100, 55, 90, 40];
const c = (k: string, l: string, min: number, max: number, def: number): Ctl => [k, l, min, max, def];

export const RHYTHM: Record<string, { name: string; knobs: Ctl[]; hidden: Ctl[] }> = {
  'beat-repeat': { name: 'Beat Repeat', knobs: [c('mix', 'MIX / AMOUNT', 0, 100, 62), c('chance', 'CHANCE', 0, 100, 35), c('interval', 'INTERVAL', 0, 2, 0), c('grid', 'GRID', 0, 3, 1), c('decay', 'DECAY', 0, 100, 48), c('pitch', 'PITCH', -12, 12, -2.4)], hidden: [] },
  'trance-gate': { name: 'Trance Gate', knobs: [c('amount', 'STEP AMOUNT', 5, 100, 25), c('rate', 'RATE', 0, 3, 2), c('depth', 'DEPTH', 0, 100, 85), c('shape', 'SHAPE', 0, 2, 1), c('mix', 'MIX', 0, 100, 70), c('attack', 'ATTACK', 0, 60, 12)], hidden: STEPS.map((v, i) => c(`s${i}`, 'step', 0, 100, v)) },
  'volume-shaper': { name: 'Volume Shaper', knobs: [c('amount', 'AMOUNT', 0, 100, 75), c('rate', 'RATE', 0, 6, 2), c('smooth', 'SMOOTH', 0, 100, 40), c('offset', 'OFFSET', 0, 100, 10), c('mix', 'MIX', 0, 100, 100)], hidden: [-6, 0, 3, -4, 0].map((v, i) => c(`p${i}`, 'point', -24, 6, v)) },
};
export const LFO_SHAPES: Record<string, number[]> = { SINE: [0, 4, 0, -12, 0], TRI: [-12, -3, 3, -3, -12], SAW: [-18, -8, -3, 0, 3], RND: [-4, 2, -14, 3, -8] };
export const isRhythm = (t: string) => t in RHYTHM;
export const RHYTHM_TYPES = Object.keys(RHYTHM);
export const RHYTHM_CATALOG = RHYTHM_TYPES.map((type) => ({
  type: type as EffectInstance['type'], name: RHYTHM[type].name, nameAr: RHYTHM[type].name, category: 'time' as const,
  params: [...RHYTHM[type].knobs, ...RHYTHM[type].hidden].map(([key, label, min, max, def]) => ({ key, label, min, max, step: 0.01, defaultValue: def })),
}));
export const rhythmParams = (t: string, p: P): P => ({ ...Object.fromEntries([...RHYTHM[t].knobs, ...RHYTHM[t].hidden].map((k) => [k[0], k[4]])), ...p });

/** Smooth curve through the five points (in dB); u runs 0..1 and wraps. */
export function curveDb(p: P, u: number) {
  const x = (((u % 1) + 1) % 1) * 4, i = Math.floor(x), f = x - i, s = f * f * (3 - 2 * f);
  return p[`p${i}`] + (p[`p${i + 1}`] - p[`p${i}`]) * s;
}

export function buildRhythm(ctx: BaseAudioContext, input: AudioNode, fx: EffectInstance) {
  const t = fx.type as string, sr = ctx.sampleRate;
  const offline = typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext;
  let p = rhythmParams(t, fx.params), gain = 1, start = -1, pos = 0, active = false, slot = -1, write = 0;
  const ring = [new Float32Array(sr * 8), new Float32Array(sr * 8)];
  const node = ctx.createScriptProcessor(1024, 2, 2);
  node.onaudioprocess = (e) => {
    const bpm = beatClock.bpm(), perSample = bpm / 60 / sr;
    const playing = offline ? null : beatClock.beat();
    const beat0 = playing === null ? (e.playbackTime * bpm) / 60 : playing + ((e.playbackTime - ctx.currentTime) * bpm) / 60;
    const src = [0, 1].map((ch) => e.inputBuffer.getChannelData(ch));
    const dst = [0, 1].map((ch) => e.outputBuffer.getChannelData(ch));
    const mix = p.mix / 100;
    for (let i = 0; i < 1024; i++) {
      const beat = beat0 + i * perSample;
      if (t === 'beat-repeat') {
        const every = INTERVALS[Math.round(p.interval)], now = Math.floor(beat / every);
        ring[0][write] = src[0][i]; ring[1][write] = src[1][i];
        if (now !== slot) {
          slot = now;
          // same answer for the same place in the song, so exports match playback
          const dice = Math.abs(Math.sin(now * 91.7) * 43758.5) % 1;
          active = dice * 100 < p.chance;
          start = write; pos = 0;
        }
        const len = Math.max(64, Math.floor(GRIDS[Math.round(p.grid)] / perSample));
        const ratio = Math.pow(2, p.pitch / 12);
        const repeats = Math.floor(pos / len);
        const inSlice = ((pos % len) * ratio) % len;
        const fade = Math.min(1, (pos % len) / 64, (len - (pos % len)) / 64);
        const vol = Math.pow(1 - p.decay / 160, repeats) * fade;
        for (let ch = 0; ch < 2; ch++) {
          // the first pass is the live signal; the slice repeats after it has been recorded
          const wet = active && repeats > 0 ? ring[ch][(start + Math.floor(inSlice)) % ring[ch].length] * vol : src[ch][i];
          dst[ch][i] = src[ch][i] * (1 - mix) + wet * mix;
        }
        write = (write + 1) % ring[0].length;
        pos++;
        continue;
      }
      let target: number, ms: number;
      if (t === 'trance-gate') {
        const size = GRIDS[Math.min(3, Math.round(p.rate))] * (p.rate < 0.5 ? 2 : 1);
        const at = beat / size, step = ((Math.floor(at) % 16) + 16) % 16, inside = at - Math.floor(at);
        const open = (p[`s${step}`] / 100) * Math.min(1, 0.4 + p.amount / 100 * 1.6);
        const on = inside < p.amount / 100 + 0.25;
        const shape = Math.round(p.shape);
        const level = !on ? 0 : shape === 0 ? open * Math.sin(Math.PI * Math.min(1, inside / (p.amount / 100 + 0.25))) : shape === 1 ? open * (1 - inside * 0.5) : open;
        target = 1 - (p.depth / 100) * (1 - Math.min(1, level));
        ms = Math.max(1, p.attack);
      } else {
        const u = beat / CYCLES[Math.round(p.rate)] + p.offset / 100;
        target = Math.pow(10, (curveDb(p, u) * (p.amount / 100)) / 20);
        ms = 1 + p.smooth / 2;
      }
      gain += (target - gain) * (1 - Math.exp(-1000 / (sr * ms)));
      const g = 1 - mix + mix * gain;
      dst[0][i] = src[0][i] * g;
      dst[1][i] = src[1][i] * g;
    }
  };
  input.connect(node);
  return {
    out: node as AudioNode,
    update: (raw: P) => { p = rhythmParams(t, raw); },
    stop: () => { node.onaudioprocess = null; node.disconnect(); },
  };
}
