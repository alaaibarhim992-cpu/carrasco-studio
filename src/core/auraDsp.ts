import { EffectInstance } from './types';

type P = Record<string, number>;
export type Ctl = [string, string, number, number, number, string];
const db = (k: string, l: string, d = 0, min = -24, max = 12): Ctl => [k, l, min, max, d, 'dB'];
const pan: Ctl = ['pan', 'Pan', -100, 100, 0, ''];
const sw = (k: string, max = 1, d = 0): Ctl => [k, k, 0, max, d, ''];

export const AURA: Record<string, { name: string; knobs: Ctl[]; switches: Ctl[] }> = {
  'aura-dc': { name: 'DC Offset Filter', knobs: [['freq', 'Frequency', 5, 20, 10, 'Hz'], db('output', 'Output', 0, -60, 6)], switches: [sw('slope', 3, 1)] },
  'aura-amp': { name: 'Simple Amp', knobs: [db('input', 'Input'), db('gain', 'Gain', 6), pan, db('output', 'Output')], switches: [] },
  'aura-splitter': { name: 'Splitter', knobs: [['freq', 'Freq', 40, 8000, 820, 'Hz'], db('level', 'Level'), ['env', 'Envelope', 0, 100, 62, '%'], db('gain', 'Gain', 6)], switches: [sw('band', 2, 1), sw('mode', 2)] },
  'aura-utility': { name: 'Utility', knobs: [db('gain', 'Gain'), pan, ['width', 'Width', 0, 200, 100, '%']], switches: [sw('invert'), sw('mono'), sw('swap')] },
};
export const isAura = (t: string) => t in AURA;
export const AURA_TYPES = Object.keys(AURA);
export const AURA_CATALOG = AURA_TYPES.map((type) => ({
  type: type as EffectInstance['type'], name: `${AURA[type].name} Aura`, nameAr: `${AURA[type].name} Aura`, category: 'eq' as const,
  params: [...AURA[type].knobs, ...AURA[type].switches].map(([key, label, min, max, def]) => ({ key, label, min, max, step: 0.01, defaultValue: def })),
}));
export const auraParams = (t: string, p: P): P => ({ ...Object.fromEntries([...AURA[t].knobs, ...AURA[t].switches].map((k) => [k[0], k[4]])), ...p });
const lin = (d: number) => Math.pow(10, d / 20);

export function buildAura(ctx: BaseAudioContext, input: AudioNode, fx: EffectInstance) {
  const t = fx.type as string;
  const g = (v = 1) => { const n = ctx.createGain(); n.gain.value = v; return n; };
  const filt = (type: BiquadFilterType, f: number, q = -3) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; return n; };
  const out = g();
  const stereo = () => { const n = g(); n.channelCount = 2; n.channelCountMode = 'explicit'; return n; };
  let apply: (p: P) => void;

  if (t === 'aura-dc') {
    const src = g();
    input.connect(src);
    let chain: AudioNode[] = [], key = '';
    apply = (p) => {
      const slope = Math.round(p.slope), next = `${slope}:${p.freq.toFixed(1)}`;
      if (next !== key) {
        key = next;
        src.disconnect(); chain.forEach((n) => n.disconnect());
        const w = Math.tan((Math.PI * p.freq) / ctx.sampleRate), k = 1 / (1 + w);
        const one = () => ctx.createIIRFilter([k, -k], [1, (w - 1) * k]);
        chain = [[one()], [filt('highpass', p.freq)], [one(), filt('highpass', p.freq, 0)], [filt('highpass', p.freq), filt('highpass', p.freq)]][slope];
        chain.reduce((from, n) => { from.connect(n); return n; }, src as AudioNode).connect(out);
      }
      out.gain.value = p.output <= -59.5 ? 0 : lin(p.output);
    };
  } else if (t === 'aura-amp') {
    const pre = g(), panner = ctx.createStereoPanner();
    input.connect(pre).connect(panner).connect(out);
    apply = (p) => { pre.gain.value = lin(p.input + p.gain); panner.pan.value = p.pan / 100; out.gain.value = lin(p.output); };
  } else if (t === 'aura-splitter') {
    const low = [filt('lowpass', 820), filt('lowpass', 820)], high = [filt('highpass', 820), filt('highpass', 820)];
    const lv = g(), hv = g(), merge = ctx.createChannelMerger(2), stereoOut = g(), monoOut = g(0), splitOut = g(0), sum = g();
    input.connect(low[0]).connect(low[1]).connect(lv);
    input.connect(high[0]).connect(high[1]).connect(hv);
    lv.connect(sum); hv.connect(sum);
    sum.connect(stereoOut).connect(out);
    const mono = g(); mono.channelCount = 1; mono.channelCountMode = 'explicit';
    sum.connect(mono).connect(monoOut).connect(out);
    lv.connect(merge, 0, 0); hv.connect(merge, 0, 1); merge.connect(splitOut).connect(out);
    // the envelope moves the crossover up when the signal gets louder
    const rect = ctx.createWaveShaper(), follow = filt('lowpass', 8), depth = g(0);
    rect.curve = Float32Array.from({ length: 257 }, (_, i) => Math.abs(i / 128 - 1));
    input.connect(rect).connect(follow).connect(depth);
    [...low, ...high].forEach((f) => depth.connect(f.detune));
    apply = (p) => {
      [...low, ...high].forEach((f) => { f.frequency.value = p.freq; });
      depth.gain.value = (p.env / 100) * 4800;
      const band = Math.round(p.band), mode = Math.round(p.mode);
      lv.gain.value = band === 2 ? 0 : band === 0 ? lin(p.level) : 1;
      hv.gain.value = band === 0 ? 0 : lin(p.level);
      stereoOut.gain.value = mode === 0 ? 1 : 0; monoOut.gain.value = mode === 1 ? 1 : 0; splitOut.gain.value = mode === 2 ? 1 : 0;
      out.gain.value = lin(p.gain);
    };
  } else {
    const src = stereo(), split = ctx.createChannelSplitter(2), merge = ctx.createChannelMerger(2), panner = ctx.createStereoPanner();
    input.connect(src).connect(split);
    // cell[from][to]: how much of each input channel reaches each output channel
    const cell = [0, 1].map((from) => [0, 1].map((to) => { const n = g(0); split.connect(n, from); n.connect(merge, 0, to); return n; }));
    merge.connect(panner).connect(out);
    apply = (p) => {
      const w = p.mono > 0.5 ? 0 : p.width / 100, same = (1 + w) / 2, other = (1 - w) / 2, swap = p.swap > 0.5;
      cell.forEach((row, from) => row.forEach((n, to) => { n.gain.value = (from === to) !== swap ? same : other; }));
      panner.pan.value = p.pan / 100;
      out.gain.value = lin(p.gain) * (p.invert > 0.5 ? -1 : 1);
    };
  }
  const update = (raw: P) => apply(auraParams(t, raw));
  update(fx.params);
  return { out, update, stop: () => {} };
}
