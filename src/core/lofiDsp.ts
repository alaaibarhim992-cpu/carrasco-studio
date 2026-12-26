import { EffectInstance } from './types';

type P = Record<string, number>;
export type Ctl = [string, string, number, number, number, string]; // key, label, min, max, default, unit
const mix = (d: number): Ctl => ['mix', 'MIX', 0, 100, d, '%'];
const pc = (k: string, l: string, d: number): Ctl => [k, l, 0, 100, d, '%'];
const bits: Ctl = ['bits', 'BITS', 2, 16, 8, 'bit'];

export const LOFI: Record<string, { name: string; color: string; knobs: Ctl[] }> = {
  bitcrusher: { name: 'BitCrusher', color: '#ff1f7a', knobs: [bits, ['down', 'DOWNSAMPLE', 1, 20, 4, 'x'], pc('drive', 'DRIVE', 24), mix(78)] },
  decimator: { name: 'Decimator', color: '#c6ff1a', knobs: [['rate', 'DECIMATE', 1000, 22000, 10700, 'Hz'], ['filter', 'FILTER', 300, 18000, 2400, 'Hz'], pc('alias', 'ALIAS', 68), mix(82)] },
  degrade: { name: 'Degrade', color: '#d9934a', knobs: [pc('amount', 'AMOUNT', 62), pc('noise', 'NOISE', 38), pc('wow', 'WOW', 24), pc('flutter', 'FLUTTER', 31), pc('tone', 'TONE', 58), mix(85)] },
  dither: { name: 'Dither', color: '#7f9bff', knobs: [pc('amount', 'AMOUNT', 32), pc('shaping', 'NOISE SHAPING', 68), ['bits', 'BIT DEPTH', 4, 24, 16, 'bit'], mix(84)] },
  'hx-bitcrusher': { name: 'HX Bitcrusher', color: '#1f6bff', knobs: [bits, ['rate', 'SAMPLE RATE', 1000, 44100, 11025, 'Hz'], ['drive', 'DRIVE', 0, 36, 18, 'dB'], pc('tone', 'TONE', 68), mix(82)] },
  vinyl: { name: 'Vinyl', color: '#e8b877', knobs: [pc('crackle', 'CRACKLE', 42), ['wow', 'WOW', 0, 5, 0.8, '%'], pc('warp', 'WARP', 18), ['tone', 'TONE', -18, 6, -3.2, 'dB']] },
};
export const isLofi = (t: string) => t in LOFI;
export const LOFI_TYPES = Object.keys(LOFI);
export const LOFI_CATALOG = LOFI_TYPES.map((type) => ({
  type: type as EffectInstance['type'], name: LOFI[type].name, nameAr: LOFI[type].name, category: 'distortion' as const,
  params: LOFI[type].knobs.map(([key, label, min, max, def]) => ({ key, label, min, max, step: 0.01, defaultValue: def })),
}));
export const lofiParams = (t: string, p: P): P => ({ ...Object.fromEntries(LOFI[t].knobs.map((k) => [k[0], k[4]])), ...p });

export function buildLofi(ctx: BaseAudioContext, input: AudioNode, fx: EffectInstance) {
  const t = fx.type as string;
  const g = (v = 1) => { const n = ctx.createGain(); n.gain.value = v; return n; };
  const filt = (type: BiquadFilterType, f: number) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; return n; };
  const sources: (OscillatorNode | AudioBufferSourceNode)[] = [];
  const osc = (f: number, type: OscillatorType = 'sine') => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.start(); sources.push(o); return o; };
  const out = g(), dry = g(0), wet = g(0), pre = g(), tone = filt('lowpass', 20000), shelf = filt('highshelf', 3000), sh = ctx.createWaveShaper();
  const delay = ctx.createDelay(0.05), am = g();
  delay.delayTime.value = 0.006;
  input.connect(dry).connect(out);
  input.connect(pre).connect(sh).connect(delay).connect(am).connect(tone).connect(shelf).connect(wet).connect(out);
  const wowD = g(0), flutD = g(0), aliasD = g(0), warpD = g(0);
  osc(0.55).connect(wowD).connect(delay.delayTime);
  osc(7.3).connect(flutD).connect(delay.delayTime);
  osc(0.28).connect(warpD).connect(am.gain);
  const carrier = osc(10000, 'square');
  carrier.connect(aliasD).connect(am.gain);

  // noise bed, opened by the level of the incoming audio so it is silent when nothing plays
  const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) {
    const r = Math.random();
    d[i] = t === 'vinyl' ? (r < 0.0003 ? (Math.random() * 2 - 1) * 0.9 : (r - 0.5) * 0.02) : r * 2 - 1;
  }
  const noise = ctx.createBufferSource(), shape = filt('highpass', 500), gate = g(0), level = g(0);
  noise.buffer = buf; noise.loop = true; noise.start(); sources.push(noise);
  noise.connect(shape).connect(gate).connect(level);
  const rect = ctx.createWaveShaper();
  rect.curve = Float32Array.from({ length: 257 }, (_, i) => Math.abs(i / 128 - 1));
  const follow = filt('lowpass', 6), sens = g(12);
  input.connect(rect).connect(follow).connect(sens).connect(gate.gain);
  level.connect(t === 'dither' ? sh : wet);

  let key = '';
  const update = (raw: P) => {
    const p = lofiParams(t, raw);
    const crush = t === 'bitcrusher' || t === 'hx-bitcrusher' || t === 'dither';
    const bitDepth = Math.round(p.bits ?? 16);
    const sat = t === 'degrade' ? p.amount / 15 : 0;
    const next = `${crush ? bitDepth : 0}:${sat}`;
    if (next !== key) {
      key = next;
      const steps = Math.pow(2, Math.min(bitDepth, 16) - 1);
      sh.curve = crush || sat ? Float32Array.from({ length: 4097 }, (_, i) => {
        const x = i / 2048 - 1;
        return crush ? Math.round(x * steps) / steps : Math.tanh(x * (1 + sat)) / Math.tanh(1 + sat);
      }) : null;
    }
    const m = (p.mix ?? 100) / 100;
    dry.gain.value = 1 - m;
    wet.gain.value = m;
    pre.gain.value = t === 'bitcrusher' ? 1 + p.drive / 25 : t === 'hx-bitcrusher' ? Math.pow(10, p.drive / 20) : 1;
    out.gain.value = t === 'hx-bitcrusher' ? Math.pow(10, -p.drive / 40) : 1;
    // sample-rate reduction is imitated with modulation at the target rate
    const rate = t === 'bitcrusher' ? 44100 / p.down : p.rate ?? 10000;
    carrier.frequency.value = Math.min(rate, ctx.sampleRate / 2.2);
    aliasD.gain.value = t === 'decimator' ? p.alias / 110 : t === 'bitcrusher' ? Math.min(0.6, (p.down - 1) / 10) : t === 'hx-bitcrusher' ? Math.max(0, 1 - rate / 22000) * 0.6 : 0;
    tone.frequency.value = t === 'decimator' ? p.filter : t === 'degrade' ? 1500 + p.tone * 150 : t === 'hx-bitcrusher' ? 1500 + p.tone * 180 : t === 'bitcrusher' ? Math.min(20000, rate) : 20000;
    shelf.gain.value = t === 'vinyl' ? p.tone : 0;
    wowD.gain.value = t === 'degrade' ? p.wow / 40000 : t === 'vinyl' ? p.wow / 2000 : 0;
    flutD.gain.value = t === 'degrade' ? p.flutter / 400000 : 0;
    warpD.gain.value = t === 'vinyl' ? p.warp / 300 : 0;
    shape.frequency.value = t === 'dither' ? 200 + p.shaping * 120 : 500;
    level.gain.value = t === 'degrade' ? p.noise / 1500 : t === 'vinyl' ? p.crackle / 80 : t === 'dither' ? (p.amount / 100) * Math.pow(2, 1 - bitDepth) : 0;
  };
  update(fx.params);
  return { out, update, stop: () => sources.forEach((s) => s.stop()) };
}
