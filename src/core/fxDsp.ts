import { EffectInstance } from './types';

type P = Record<string, number>;
// [key, label, min, max, default, unit]
export type Ctl = [string, string, number, number, number, string];
const fx = (name: string, cat: 'dynamics' | 'distortion', color: string, knobs: Ctl[], modes: string[] = []) => ({ name, cat, color, knobs, modes });
const mix = (d: number): Ctl => ['mix', 'MIX', 0, 100, d, '%'];

export const FX = {
  'pro-clipper': fx('Clipper Pro', 'dynamics', '#ff8a1f', [['drive', 'DRIVE', 0, 24, 6, 'dB'], ['thr', 'THRESHOLD', -24, 0, -6, 'dB'], ['ceil', 'CEILING', -12, 0, 0, 'dB'], mix(80)], ['SOFT', 'HARD']),
  'pro-comp': fx('Dynamics Compressor', 'dynamics', '#ff8a1f', [['thr', 'THRESHOLD', -60, 0, -18, 'dB'], ['ratio', 'RATIO', 1, 20, 4, ':1'], ['att', 'ATTACK', 0, 200, 10, 'ms'], ['rel', 'RELEASE', 10, 1000, 120, 'ms'], ['knee', 'KNEE', 0, 40, 6, 'dB'], ['makeup', 'MAKEUP', 0, 24, 3.5, 'dB']]),
  ott: fx('OTT Compressor', 'dynamics', '#ff8a1f', [['input', 'INPUT', -18, 18, 0, 'dB'], ['depth', 'DEPTH', 0, 100, 75, '%'], ['time', 'TIME', 1, 100, 12, 'ms'], ['output', 'OUTPUT', -18, 18, 0, 'dB']]),
  sidechain: fx('Side Chain', 'dynamics', '#ff8a1f', [['amount', 'AMOUNT', 0, 24, 6, 'dB'], ['bpm', 'BPM', 60, 200, 120, ''], ['att', 'ATTACK', 1, 100, 10, 'ms'], ['rel', 'RELEASE', 20, 400, 180, 'ms'], mix(100)]),
  exciter: fx('Exciter', 'distortion', '#35d0f0', [['amount', 'AMOUNT', 0, 100, 68, '%'], ['freq', 'FREQUENCY', 1000, 12000, 4200, 'Hz'], ['harm', 'HARMONICS', 0, 100, 62, '%'], ['tone', 'TONE', 0, 100, 75, '%'], mix(80)]),
  'guitar-amp': fx('Guitar Amp', 'distortion', '#ff3b3b', [['gain', 'GAIN', 0, 10, 6.8, ''], ['bass', 'BASS', 0, 10, 6.2, ''], ['mid', 'MID', 0, 10, 5.4, ''], ['treble', 'TREBLE', 0, 10, 6.7, ''], ['pres', 'PRESENCE', 0, 10, 5.9, ''], ['master', 'MASTER', 0, 10, 7.5, '']]),
  megaphone: fx('Megaphone', 'distortion', '#ffd400', [['vol', 'VOLUME', 0, 100, 72, '%'], ['tone', 'TONE', 300, 4000, 1200, 'Hz'], ['dist', 'DISTORTION', 0, 100, 58, '%'], ['bw', 'BANDWIDTH', 200, 4000, 1200, 'Hz'], mix(85)]),
  overdrive: fx('Overdrive', 'distortion', '#c04dff', [['drive', 'DRIVE', 0, 100, 72, '%'], ['tone', 'TONE', 0, 100, 58, '%'], ['level', 'LEVEL', -24, 6, -2.1, 'dB'], mix(85)]),
  'wave-shaper': fx('Wave Shaper', 'distortion', '#4dffa6', [['drive', 'DRIVE', 0, 100, 42, '%'], ['sym', 'SYMMETRY', 0, 100, 50, '%'], mix(100), ['out', 'OUT', -18, 12, 0, 'dB']], ['Soft Clip', 'Hard Clip', 'Fold']),
};
export type FxType = keyof typeof FX;
export const isFx = (t: string): t is FxType => t in FX;

export const FX_CATALOG = (Object.keys(FX) as FxType[]).map((type) => ({
  type, name: FX[type].name, nameAr: FX[type].name, category: FX[type].cat,
  params: [...FX[type].knobs.map(([key, label, min, max, def]) => ({ key, label, min, max, step: 0.01, defaultValue: def })),
    ...(FX[type].modes.length ? [{ key: 'mode', label: 'mode', min: 0, max: FX[type].modes.length - 1, step: 1, defaultValue: type === 'pro-clipper' ? 1 : 0 }] : [])],
}));

export const withDefaults = (t: FxType, p: P): P => ({
  mode: t === 'pro-clipper' ? 1 : 0, ...Object.fromEntries(FX[t].knobs.map((k) => [k[0], k[4]])), ...p,
});
const lin = (db: number) => Math.pow(10, db / 20);

/** The static input → output curve, shared by the sound and the drawing. */
export function shape(t: FxType, p: P, x: number): number {
  if (t === 'pro-clipper') {
    const th = lin(p.thr), v = x * lin(p.drive);
    return (p.mode ? Math.max(-th, Math.min(th, v)) : th * Math.tanh(v / th)) * lin(p.ceil - p.thr) * 0.99;
  }
  if (t === 'wave-shaper') {
    const v = x * (1 + p.drive / 8) + (p.sym - 50) / 100;
    return p.mode === 1 ? Math.max(-0.8, Math.min(0.8, v)) : p.mode === 2 ? Math.sin(v * 1.6) : Math.tanh(v);
  }
  const k = t === 'exciter' ? 1 + p.harm / 10 : t === 'guitar-amp' ? 1 + p.gain * 4 : t === 'megaphone' ? 1 + p.dist / 4 : 1 + p.drive / 5;
  return Math.tanh(x * k) / Math.tanh(Math.min(k, 3));
}

export const ampBands = (p: P) => [
  { type: 'lowshelf' as const, f: 160, q: 1, g: (p.bass - 5) * 2.4 },
  { type: 'peaking' as const, f: 700, q: 0.8, g: (p.mid - 5) * 2.4 },
  { type: 'highshelf' as const, f: 2500, q: 1, g: (p.treble - 5) * 2.4 },
  { type: 'peaking' as const, f: 4200, q: 1, g: (p.pres - 5) * 2 },
  { type: 'lowpass' as const, f: 5500, q: 0, g: 0 },
];

export function buildFx(ctx: BaseAudioContext, input: AudioNode, effect: EffectInstance) {
  const t = effect.type as FxType;
  const out = ctx.createGain();
  const stops: (() => void)[] = [];
  let apply: (p: P) => void;
  const gain = (v = 1) => { const g = ctx.createGain(); g.gain.value = v; return g; };
  const filter = (type: BiquadFilterType, f: number) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; return n; };
  const chain = (...nodes: AudioNode[]) => nodes.reduce((a, b) => { a.connect(b); return b; });
  const dry = gain(0), wet = gain(1);
  chain(input, dry, out);
  wet.connect(out);
  const curve = (p: P) => Float32Array.from({ length: 2048 }, (_, i) => shape(t, p, (i / 2047) * 2 - 1));
  const blend = (p: P) => { const m = (p.mix ?? 100) / 100; dry.gain.value = 1 - m; wet.gain.value = m; };

  if (t === 'pro-comp') {
    const c = ctx.createDynamicsCompressor(), up = gain();
    chain(input, c, up, wet);
    apply = (p) => {
      c.threshold.value = p.thr; c.ratio.value = p.ratio; c.knee.value = p.knee;
      c.attack.value = p.att / 1000; c.release.value = p.rel / 1000; up.gain.value = lin(p.makeup);
    };
  } else if (t === 'ott') {
    const pre = gain(), sum = gain();
    input.connect(pre);
    const comps = [[0, 250], [250, 4000], [4000, 0]].map(([lo, hi]) => {
      const c = ctx.createDynamicsCompressor();
      const path: AudioNode[] = [pre];
      if (lo) path.push(filter('highpass', lo), filter('highpass', lo));
      if (hi) path.push(filter('lowpass', hi), filter('lowpass', hi));
      chain(...path, c, sum);
      return c;
    });
    sum.connect(wet);
    apply = (p) => {
      pre.gain.value = lin(p.input);
      for (const c of comps) {
        c.threshold.value = -36; c.ratio.value = 12; c.knee.value = 12;
        c.attack.value = p.time / 1000; c.release.value = p.time / 100;
      }
      dry.gain.value = 1 - p.depth / 100;
      wet.gain.value = p.depth / 100;
      out.gain.value = lin(p.output);
    };
  } else if (t === 'sidechain') {
    const duck = gain(), saw = ctx.createOscillator(), env = ctx.createWaveShaper(), amt = gain(0);
    saw.type = 'sawtooth';
    chain(input, duck, wet);
    chain(saw, env, amt);
    amt.connect(duck.gain);
    saw.start();
    stops.push(() => saw.stop());
    apply = (p) => {
      const len = 60000 / p.bpm;
      saw.frequency.value = p.bpm / 60;
      env.curve = Float32Array.from({ length: 1024 }, (_, i) => {
        const ms = (i / 1023) * len;
        return ms < p.att ? ms / p.att : Math.exp(-(ms - p.att) / (p.rel / 2));
      });
      amt.gain.value = lin(-p.amount) - 1;
      blend(p);
    };
  } else {
    const pre = filter('highpass', 20), sh = ctx.createWaveShaper(), dc = filter('highpass', 20), post = gain();
    sh.oversample = '2x';
    const tone = filter('lowpass', 20000);
    const amp = t === 'guitar-amp' ? ampBands(withDefaults(t, {})).map((b) => filter(b.type, b.f)) : [];
    chain(input, pre, sh, dc, tone, ...amp, post, wet);
    if (t === 'exciter') { dry.disconnect(); chain(input, gain(), out); }
    apply = (p) => {
      sh.curve = curve(p);
      post.gain.value = 1;
      blend(p);
      if (t === 'exciter') {
        pre.frequency.value = p.freq; dc.frequency.value = p.freq;
        tone.frequency.value = 5000 + p.tone * 150;
        wet.gain.value = (p.amount / 100) * (p.mix / 100);
      } else if (t === 'guitar-amp') {
        pre.frequency.value = 80;
        ampBands(p).forEach((b, i) => { amp[i].gain.value = b.g; amp[i].Q.value = b.q; });
        post.gain.value = p.master / 14;
      } else if (t === 'megaphone') {
        pre.type = 'bandpass'; pre.frequency.value = p.tone; pre.Q.value = p.tone / p.bw;
        tone.frequency.value = p.tone + p.bw;
        post.gain.value = p.vol / 80;
      } else if (t === 'overdrive') {
        tone.frequency.value = 800 + p.tone * 120; post.gain.value = lin(p.level);
      } else if (t === 'wave-shaper') {
        // pro-clipper has no `out` knob: its curve already applies the ceiling
        post.gain.value = lin(p.out);
      }
    };
  }
  const update = (p: P) => apply(withDefaults(t, p));
  update(effect.params);
  return { out, update, stop: () => stops.forEach((s) => s()) };
}
