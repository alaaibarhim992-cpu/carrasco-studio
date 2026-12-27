import { EffectInstance } from './types';
import { buildFx, FX, isFx } from './fxDsp';
import { buildLofi, isLofi, LOFI_TYPES } from './lofiDsp';
import { buildMod, isMod, MOD_TYPES } from './modDsp';
import { buildSpace, isSpace, SPACE_TYPES } from './spaceDsp';
import { buildUtil, isUtil, UTIL_TYPES } from './utilDsp';
import { buildPitch, isPitch, PITCH_TYPES } from './pitchDsp';
import { AURA_TYPES, buildAura, isAura } from './auraDsp';
import { buildRhythm, isRhythm, RHYTHM_TYPES } from './rhythmDsp';

export type Band = { type: BiquadFilterType; f: number; q: number; g: number };
type P = Record<string, number>;
export const PRO_TYPES = ['eq-5', 'eq-8', 'biquad-filter', 'multi-filter', 'formant-filter', 'lp-hp', 'resonant-filter', ...Object.keys(FX), ...LOFI_TYPES, ...MOD_TYPES, ...SPACE_TYPES, ...UTIL_TYPES, ...PITCH_TYPES, ...AURA_TYPES, ...RHYTHM_TYPES];
export const EQ8 = [31, 62, 125, 250, 500, 1000, 2000, 4000];
export const EQ5 = [50, 130, 800, 3200, 12000];
const VOWELS = [[730, 1090, 2440], [530, 1840, 2480], [270, 2290, 3010], [570, 840, 2410], [300, 870, 2240]];
export const formants = (p: P) => {
  const v = Math.max(0, Math.min(4, p.vowel ?? 0)), a = Math.floor(v), b = Math.min(4, a + 1);
  return VOWELS[a].map((f, i) => (f + (VOWELS[b][i] - f) * (v - a)) * Math.pow(2, (p.shift ?? 0) / 12));
};

const flat: Band = { type: 'peaking', f: 1000, q: 1, g: 0 };
const toDb = (q: number) => 20 * Math.log10(q);
// always 4 stages, so changing the slope never rebuilds the audio graph
const slope = (type: BiquadFilterType, f: number, res: number, s: number): Band[] =>
  Array.from({ length: 4 }, (_, i) => (i < s / 12 ? { type, f, q: -3 + (i ? 0 : res * 0.21), g: 0 } : flat));

export function filterSpec(type: string, p: P) {
  const out = { series: [] as Band[], parallel: [] as Band[], mix: (p.mix ?? 100) / 100, drive: 0, rate: 0.5, cents: 0 };
  if (type === 'eq-5') {
    out.series = EQ5.map((f, i) => ({
      type: (['lowshelf', 'peaking', 'highshelf'] as const)[Math.round(p[`t${i}`] ?? (i === 0 ? 0 : i === 4 ? 2 : 1))],
      f: p[`f${i}`] ?? f, q: p[`q${i}`] ?? 1.4, g: p[`g${i}`] ?? 0,
    }));
  } else if (type === 'eq-8') {
    out.series = EQ8.map((f, i) => ({ type: 'peaking', f, q: p.q ?? 1, g: p[`g${i}`] ?? 0 }));
  } else if (type === 'biquad-filter') {
    const t = (['lowpass', 'highpass', 'bandpass', 'notch', 'peaking', 'highshelf'] as const)[Math.round(p.mode ?? 4)];
    const q = p.q ?? 0.71;
    out.series = [{ type: t, f: p.freq ?? 1200, q: t === 'lowpass' || t === 'highpass' ? toDb(q) : q, g: p.gain ?? 4 }];
  } else if (type === 'multi-filter') {
    const t = (['lowpass', 'bandpass', 'highpass', 'notch'] as const)[Math.round(p.mode ?? 0)];
    const res = p.res ?? 40, f = p.freq ?? 1240;
    out.series = slope(t, f, res, p.slope ?? 24);
    if (t === 'bandpass' || t === 'notch') out.series = out.series.map((b) => (b === flat ? b : { ...b, q: 0.7 + res / 25 }));
    out.drive = (p.drive ?? 0) * 5;
    out.rate = p.rate ?? 0.5;
    out.cents = (p.mod ?? 0) * 24;
  } else if (type === 'lp-hp') {
    out.series = [...slope('lowpass', p.lpf ?? 8000, p.lpr ?? 18, p.lps ?? 12), ...slope('highpass', p.hpf ?? 90, p.hpr ?? 12, p.hps ?? 24)];
  } else if (type === 'formant-filter') {
    out.parallel = formants(p).map((f, i) => ({ type: 'bandpass', f, q: 3 + (p.res ?? 68) / 10, g: [2.5, 1.6, 1][i] }));
  } else {
    const t = (['lowpass', 'bandpass', 'highpass'] as const)[Math.round(p.mode ?? 1)];
    const res = p.res ?? 42;
    out.series = [{ type: t, f: p.freq ?? 1020, q: t === 'bandpass' ? 0.7 + res / 8 : res * 0.2, g: 0 }];
    out.drive = (p.drive ?? 3.2) * 5;
    out.mix = (p.mix ?? 80) / 100;
  }
  return out;
}

/** Magnitude in dB of one band, using the same formulas as BiquadFilterNode. */
export function bandDb({ type, f, q, g }: Band, hz: number, fs = 48000): number {
  const w0 = (2 * Math.PI * Math.min(f, fs / 2.1)) / fs, c = Math.cos(w0), s = Math.sin(w0), A = Math.pow(10, g / 40);
  const al = s / (2 * (type === 'lowpass' || type === 'highpass' ? Math.pow(10, q / 20) : Math.max(0.05, q)));
  const sh = s * Math.SQRT1_2 * 2 * Math.sqrt(A);
  let b: number[], a = [1 + al, -2 * c, 1 - al];
  if (type === 'lowpass') b = [(1 - c) / 2, 1 - c, (1 - c) / 2];
  else if (type === 'highpass') b = [(1 + c) / 2, -(1 + c), (1 + c) / 2];
  else if (type === 'bandpass') b = [al, 0, -al];
  else if (type === 'notch') b = [1, -2 * c, 1];
  else if (type === 'peaking') { b = [1 + al * A, -2 * c, 1 - al * A]; a = [1 + al / A, -2 * c, 1 - al / A]; }
  else {
    const k = type === 'lowshelf' ? 1 : -1;
    b = [A * (A + 1 - k * (A - 1) * c + sh), 2 * k * A * (A - 1 - k * (A + 1) * c), A * (A + 1 - k * (A - 1) * c - sh)];
    a = [A + 1 + k * (A - 1) * c + sh, -2 * k * (A - 1 + k * (A + 1) * c), A + 1 + k * (A - 1) * c - sh];
  }
  const w = (2 * Math.PI * hz) / fs;
  const mag = (x: number[]) =>
    Math.hypot(x[0] + x[1] * Math.cos(w) + x[2] * Math.cos(2 * w), x[1] * Math.sin(w) + x[2] * Math.sin(2 * w));
  return 20 * Math.log10(Math.max(1e-6, mag(b) / mag(a)));
}

export function buildProFilter(
  ctx: BaseAudioContext, input: AudioNode, fx: EffectInstance,
  makeCurve: (amount: number) => Float32Array<ArrayBuffer>
) {
  if (isRhythm(fx.type)) return buildRhythm(ctx, input, fx);
  if (isAura(fx.type)) return buildAura(ctx, input, fx);
  if (isPitch(fx.type)) return buildPitch(ctx, input, fx);
  if (isUtil(fx.type)) return buildUtil(ctx, input, fx);
  if (isSpace(fx.type)) return buildSpace(ctx, input, fx);
  if (isMod(fx.type)) return buildMod(ctx, input, fx);
  if (isLofi(fx.type)) return buildLofi(ctx, input, fx);
  if (isFx(fx.type)) return buildFx(ctx, input, fx);
  const dry = ctx.createGain(), wet = ctx.createGain(), out = ctx.createGain(), shaper = ctx.createWaveShaper();
  const lfo = ctx.createOscillator(), depth = ctx.createGain();
  const first = filterSpec(fx.type, fx.params);
  const node = () => ctx.createBiquadFilter();
  const series = first.series.map(node), parallel = first.parallel.map(node);
  const gains = parallel.map(() => ctx.createGain());
  input.connect(dry).connect(out);
  input.connect(shaper);
  let cur: AudioNode = shaper;
  for (const n of series) { cur.connect(n); depth.connect(n.detune); cur = n; }
  if (parallel.length) parallel.forEach((n, i) => cur.connect(n).connect(gains[i]).connect(wet));
  else cur.connect(wet);
  wet.connect(out);
  lfo.connect(depth);
  lfo.start();
  let drive = -1;
  const update = (params: P) => {
    const s = filterSpec(fx.type, params);
    const set = (n: BiquadFilterNode, b: Band) => { n.type = b.type; n.frequency.value = b.f; n.Q.value = b.q; n.gain.value = b.g; };
    s.series.forEach((b, i) => set(series[i], b));
    s.parallel.forEach((b, i) => { set(parallel[i], b); gains[i].gain.value = b.g; });
    if (s.drive !== drive) { drive = s.drive; shaper.curve = drive > 0 ? makeCurve(drive) : null; }
    dry.gain.value = 1 - s.mix;
    wet.gain.value = s.mix;
    lfo.frequency.value = s.rate;
    depth.gain.value = s.cents;
  };
  update(fx.params);
  return { out, update, stop: () => lfo.stop() };
}
