import { EffectInstance } from './types';
import { HILBERT } from './modDsp';

type P = Record<string, number>;
export type Ctl = [string, string, number, number, number]; // key, label, min, max, default
const u = (name: string, knobs: Ctl[], switches: Ctl[]) => ({ name, knobs, switches });
export const UTIL: Record<string, ReturnType<typeof u>> = {
  'dc-offset': u('DC Offset Filter', [['trim', 'DC TRIM mV', -100, 100, 0], ['cutoff', 'HP CUTOFF Hz', 10, 60, 18], ['phase', 'PHASE TRIM °', -180, 180, 0], ['mix', 'WET / DRY %', 0, 100, 100]], [['slope', 'SLOPE', 0, 2, 1]]),
  'simple-amp': u('Simple Amp', [['input', 'INPUT GAIN dB', -28, 16, 6], ['drive', 'TUBE DRIVE', 1, 10, 4.5], ['bias', 'BIAS / CHARACTER', 0, 100, 40], ['output', 'OUTPUT TRIM dB', -18, 12, -3.5], ['mix', 'MIX %', 0, 100, 100]], [['pad', 'PAD', 0, 1, 0], ['tube', 'TUBE', 0, 1, 0]]),
  splitter: u('Splitter', [['low', 'LOW CUTOFF Hz', 40, 1000, 160], ['high', 'HIGH CUTOFF Hz', 1000, 12000, 2800], ['spread', 'STEREO SPREAD %', 0, 200, 100], ['mix', 'WET / DRY %', 0, 100, 100]], [['solo', 'SOLO', 0, 3, 0], ['invert', 'PHASE', 0, 1, 0], ['two', 'SPLIT', 0, 1, 0]]),
  utility: u('Utility', [['gain', 'GAIN dB', -24, 24, 0], ['width', 'WIDTH %', 0, 200, 100], ['pan', 'PAN', -100, 100, 0], ['ms', 'M / S BALANCE', -100, 100, 0], ['output', 'OUTPUT LEVEL dB', -24, 12, 0]], [['mono', 'MONO', 0, 1, 0], ['invert', 'PHASE INV', 0, 1, 0], ['side', 'MID/SIDE', 0, 1, 0], ['mute', 'MUTE', 0, 1, 0]]),
};
export const isUtil = (t: string) => t in UTIL;
export const UTIL_TYPES = Object.keys(UTIL);
export const UTIL_CATALOG = UTIL_TYPES.map((type) => ({
  type: type as EffectInstance['type'], name: UTIL[type].name, nameAr: UTIL[type].name, category: 'eq' as const,
  params: [...UTIL[type].knobs, ...UTIL[type].switches].map(([key, label, min, max, def]) => ({ key, label, min, max, step: 0.01, defaultValue: def })),
}));
export const utilParams = (t: string, p: P): P => ({ ...Object.fromEntries([...UTIL[t].knobs, ...UTIL[t].switches].map((k) => [k[0], k[4]])), ...p });

/** Tube transfer curve, shared by the sound and the drawing. */
export function tube(p: P, x: number): number {
  const k = 0.4 + p.drive / 2, bias = (p.bias / 100) * 0.35;
  const f = (v: number) => (p.tube ? v / Math.cbrt(1 + Math.abs(v * v * v)) : Math.tanh(v));
  return (f(k * (x + bias)) - f(k * bias)) / Math.max(1, k * 0.7);
}
const lin = (db: number) => Math.pow(10, db / 20);

export function buildUtil(ctx: BaseAudioContext, input: AudioNode, fx: EffectInstance) {
  const t = fx.type as string;
  const g = (v = 1) => { const n = ctx.createGain(); n.gain.value = v; return n; };
  const filt = (type: BiquadFilterType, f: number, q = -3) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; return n; };
  const stereo = () => { const n = g(); n.channelCount = 2; n.channelCountMode = 'explicit'; return n; };
  /** Mid/side matrix: left = a·M + b·S, right = c·M + d·S. */
  const matrix = (from: AudioNode, to: AudioNode) => {
    const src = stereo(), split = ctx.createChannelSplitter(2), m = g(), s = g(), neg = g(-1), merge = ctx.createChannelMerger(2);
    from.connect(src).connect(split);
    const hl = g(0.5), hr = g(0.5);
    split.connect(hl, 0); split.connect(hr, 1);
    hl.connect(m); hr.connect(m); hl.connect(s); hr.connect(neg).connect(s);
    const out = [g(1), g(1), g(1), g(-1)];
    [m, s, m, s].forEach((n, i) => n.connect(out[i]).connect(merge, 0, i < 2 ? 0 : 1));
    merge.connect(to);
    return out;
  };
  const out = g(), dry = g(0), wet = g(0);
  const stops: (() => void)[] = [];
  input.connect(dry).connect(out);
  wet.connect(out);
  let apply: (p: P) => void;

  if (t === 'dc-offset') {
    const src = g(), trimmed = g(), direct = g(), ci = g(0), cq = g(0);
    const offset = ctx.createConstantSource();
    offset.offset.value = 0; offset.start(); stops.push(() => offset.stop());
    input.connect(src); offset.connect(src);
    let chain: AudioNode[] = [], key = '';
    const [a, b] = HILBERT.map((set) => set.reduce((n: AudioNode, k) => { const f = ctx.createIIRFilter([k * k, 0, -1], [1, 0, -k * k]); n.connect(f); return f; }, trimmed));
    trimmed.connect(direct).connect(wet);
    a.connect(ctx.createIIRFilter([0, 1], [1])).connect(ci).connect(wet);
    b.connect(cq).connect(wet);
    apply = (p) => {
      offset.offset.value = p.trim / 1000;
      const slope = Math.round(p.slope), next = `${slope}:${Math.round(p.cutoff)}`;
      if (next !== key) {
        key = next;
        src.disconnect(); chain.forEach((n) => n.disconnect());
        const w = Math.tan((Math.PI * p.cutoff) / ctx.sampleRate), norm = 1 / (1 + w);
        const first = () => ctx.createIIRFilter([norm, -norm], [1, (w - 1) * norm]);
        chain = slope === 0 ? [first()] : slope === 1 ? [filt('highpass', p.cutoff)] : [first(), filt('highpass', p.cutoff, 0)];
        chain.reduce((from, n) => { from.connect(n); return n; }, src as AudioNode).connect(trimmed);
      }
      const rad = (p.phase * Math.PI) / 180, flat = Math.abs(p.phase) < 1;
      direct.gain.value = flat ? 1 : 0;
      ci.gain.value = flat ? 0 : Math.cos(rad);
      cq.gain.value = flat ? 0 : Math.sin(rad);
    };
  } else if (t === 'simple-amp') {
    const pre = g(), sh = ctx.createWaveShaper(), dc = filt('highpass', 15), post = g();
    sh.oversample = '2x';
    input.connect(pre).connect(sh).connect(dc).connect(post).connect(wet);
    let key = '';
    apply = (p) => {
      pre.gain.value = lin(p.input - (p.pad > 0.5 ? 20 : 0));
      const next = `${p.drive.toFixed(1)}:${Math.round(p.bias)}:${Math.round(p.tube)}`;
      if (next !== key) { key = next; sh.curve = Float32Array.from({ length: 2049 }, (_, i) => tube(p, i / 1024 - 1)); }
      post.gain.value = lin(p.output);
    };
  } else if (t === 'splitter') {
    const bands = [0, 1, 2].map(() => {
      const nodes = [filt('highpass', 20), filt('highpass', 20), filt('lowpass', 20000), filt('lowpass', 20000)], level = g();
      nodes.reduce((from, n) => { from.connect(n); return n; }, input).connect(level);
      return { nodes, level };
    });
    const sum = g(), lows = g();
    bands[0].level.connect(lows).connect(wet);
    bands[1].level.connect(sum); bands[2].level.connect(sum);
    const m = matrix(sum, wet); // lows stay centred; spread works on mids and highs
    apply = (p) => {
      const two = p.two > 0.5, top = ctx.sampleRate / 2.2;
      [[10, p.low], [p.low, two ? top : p.high], [two ? top : p.high, top]].forEach(([lo, hi], i) => {
        bands[i].nodes.forEach((n, j) => { n.frequency.value = j < 2 ? lo : hi; });
        const solo = Math.round(p.solo);
        bands[i].level.gain.value = (two && i === 2) || (solo && solo !== i + 1) ? 0 : p.invert > 0.5 && i === 1 ? -1 : 1;
      });
      m[1].gain.value = p.spread / 100; m[3].gain.value = -p.spread / 100;
    };
  } else {
    const pre = g(), pan = ctx.createStereoPanner(), post = g();
    input.connect(pre);
    const m = matrix(pre, pan);
    pan.connect(post).connect(wet);
    apply = (p) => {
      pre.gain.value = lin(p.gain) * (p.invert > 0.5 ? -1 : 1);
      const mid = p.ms > 0 ? 1 - p.ms / 100 : 1, side = (p.ms < 0 ? 1 + p.ms / 100 : 1) * (p.mono > 0.5 ? 0 : p.width / 100);
      const ms = p.side > 0.5;
      [mid, ms ? 0 : side, ms ? 0 : mid, ms ? side : -side].forEach((v, i) => { m[i].gain.value = v; });
      pan.pan.value = p.pan / 100;
      post.gain.value = p.mute > 0.5 ? 0 : lin(p.output);
    };
  }
  const update = (raw: P) => {
    const p = utilParams(t, raw), x = (p.mix ?? 100) / 100;
    apply(p);
    dry.gain.value = 1 - x;
    wet.gain.value = x;
  };
  update(fx.params);
  return { out, update, stop: () => stops.forEach((s) => s()) };
}
