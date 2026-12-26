import { EffectInstance } from './types';

type P = Record<string, number>;
export type Ctl = [string, string, number, number, number, string];
const pc = (k: string, l: string, d: number, max = 100): Ctl => [k, l, 0, max, d, '%'];
const rate = (d: number, max = 12): Ctl => ['rate', 'RATE', 0.05, max, d, 'Hz'];
const mix = (d: number) => pc('mix', 'MIX', d);
const m = (name: string, color: string, knobs: Ctl[], modes: string[] = []) => ({ name, color, knobs, modes });

export const MOD: Record<string, ReturnType<typeof m>> = {
  'auto-pan': m('Auto Pan', '#f4714e', [rate(0.5), pc('depth', 'DEPTH', 65), mix(80)], ['Sine', 'Triangle', 'Square', 'Random']),
  'freq-mod': m('Frequency Modulator', '#6a2fe0', [['carrier', 'CARRIER', 20, 2000, 440, 'Hz'], ['modfreq', 'MODULATOR', 0.1, 200, 2.8, 'Hz'], ['index', 'INDEX', 0, 10, 3.2, ''], mix(75)]),
  'freq-shifter': m('Frequency Shifter', '#0fa9a3', [['shift', 'SHIFT', -1000, 1000, 125, 'Hz'], pc('feedback', 'FEEDBACK', 32, 80), mix(78)]),
  'hx-dimension': m('HX Dimension', '#8a5cf0', [pc('width', 'WIDTH', 72), rate(0.45, 5), mix(38)], ['STEREO', 'WIDE', 'SPACE', 'DEPTH']),
  leslie: m('Leslie', '#c5721c', [rate(3.2, 8), pc('drive', 'DRIVE', 28), ['balance', 'BALANCE', -100, 100, 0, ''], mix(82)]),
  'ring-mod': m('Ring Mod', '#bd6a48', [['freq', 'FREQ', 20, 5000, 440, 'Hz'], pc('tone', 'TONE', 72), mix(65)], ['Sine', 'Triangle', 'Saw', 'Square']),
  'tz-flanger': m('Thru Zero Flanger', '#1e6fe0', [rate(0.35, 8), pc('depth', 'DEPTH', 68), pc('feedback', 'FEEDBACK', 42, 90), ['manual', 'MANUAL', -5, 5, 0, 'ms'], mix(100)]),
  tremolo: m('Tremolo', '#0f9d63', [rate(4), pc('depth', 'DEPTH', 68), mix(100), pc('shape', 'SHAPE', 42)], ['SINE', 'TRIANGLE', 'SQUARE', 'SAW', 'RANDOM']),
};
export const isMod = (t: string) => t in MOD;
export const MOD_TYPES = Object.keys(MOD);
export const MOD_CATALOG = MOD_TYPES.map((type) => ({
  type: type as EffectInstance['type'], name: MOD[type].name, nameAr: MOD[type].name, category: 'modulation' as const,
  params: [...MOD[type].knobs.map(([key, label, min, max, def]) => ({ key, label, min, max, step: 0.01, defaultValue: def })),
    ...(MOD[type].modes.length ? [{ key: 'mode', label: 'mode', min: 0, max: MOD[type].modes.length - 1, step: 1, defaultValue: 0 }] : [])],
}));
export const modParams = (t: string, p: P): P => ({ mode: 0, ...Object.fromEntries(MOD[t].knobs.map((k) => [k[0], k[4]])), ...p });

/** One LFO cycle; `u` runs 0..1. Shared by the sound and the drawings. */
export function wave(kind: string, u: number): number {
  const x = u - Math.floor(u);
  if (kind === 'triangle') return x < 0.25 ? 4 * x : x < 0.75 ? 2 - 4 * x : 4 * x - 4;
  if (kind === 'square') return x < 0.5 ? 1 : -1;
  if (kind === 'saw') return 1 - 2 * x;
  if (kind === 'random') return [0.3, -0.8, 0.9, -0.1, -0.6, 0.6, 1, -0.9][Math.floor(x * 8)];
  return Math.sin(2 * Math.PI * x);
}

// Two all-pass chains 90° apart (Hilbert pair), for single-sideband frequency shifting
export const HILBERT = [[0.6923878, 0.9360654323, 0.9882295227, 0.9987488453], [0.4021921162, 0.856171088, 0.9722909546, 0.9952884791]];

export function buildMod(ctx: BaseAudioContext, input: AudioNode, fx: EffectInstance) {
  const t = fx.type as string;
  const g = (v = 1) => { const n = ctx.createGain(); n.gain.value = v; return n; };
  const filt = (type: BiquadFilterType, f: number) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; return n; };
  const dl = (s: number) => { const n = ctx.createDelay(0.1); n.delayTime.value = s; return n; };
  const stops: AudioScheduledSourceNode[] = [];
  const osc = (f: number, type: OscillatorType = 'sine') => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.start(); stops.push(o); return o; };
  const out = g(), dry = g(0), wet = g(0);
  input.connect(dry).connect(out);
  wet.connect(out);
  const lfoOut = g();
  let lfo: AudioBufferSourceNode | null = null, lfoKey = '';
  const setLfo = (kind: string, hz: number, shape = 0) => {
    const key = `${kind}:${Math.round(shape)}`;
    if (key !== lfoKey) {
      lfoKey = key;
      lfo?.stop(); lfo?.disconnect();
      const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), d = buf.getChannelData(0), k = 1 + shape / 8;
      for (let i = 0; i < d.length; i++) d[i] = Math.tanh(wave(kind, i / d.length) * k) / Math.tanh(k);
      lfo = ctx.createBufferSource(); lfo.buffer = buf; lfo.loop = true; lfo.connect(lfoOut); lfo.start();
    }
    if (lfo) lfo.playbackRate.value = hz;
  };
  let apply: (p: P) => void;

  if (t === 'auto-pan') {
    const pan = ctx.createStereoPanner(), depth = g(0);
    input.connect(pan).connect(wet);
    lfoOut.connect(depth).connect(pan.pan);
    apply = (p) => { setLfo(['sine', 'triangle', 'square', 'random'][p.mode], p.rate); depth.gain.value = p.depth / 100; };
  } else if (t === 'tremolo') {
    const vca = g(), depth = g(0);
    input.connect(vca).connect(wet);
    lfoOut.connect(depth).connect(vca.gain);
    apply = (p) => {
      setLfo(['sine', 'triangle', 'square', 'saw', 'random'][p.mode], p.rate, p.shape);
      depth.gain.value = p.depth / 200; vca.gain.value = 1 - p.depth / 200;
    };
  } else if (t === 'ring-mod' || t === 'freq-mod') {
    const ring = g(0), tone = filt('lowpass', 20000), car = osc(440), mod = osc(2.8), amt = g(0);
    input.connect(ring).connect(tone).connect(wet);
    car.connect(ring.gain);
    mod.connect(amt).connect(car.frequency);
    apply = (p) => {
      if (t === 'ring-mod') {
        car.type = (['sine', 'triangle', 'sawtooth', 'square'] as const)[p.mode];
        car.frequency.value = p.freq; tone.frequency.value = 800 + p.tone * 190;
      } else {
        car.frequency.value = p.carrier; mod.frequency.value = p.modfreq;
        amt.gain.value = p.index * Math.max(p.modfreq, 20);
      }
    };
  } else if (t === 'freq-shifter') {
    const sum = g(), fb = g(0), loop = dl(0.012);
    const c = osc(0), s = osc(0);
    c.setPeriodicWave(ctx.createPeriodicWave(new Float32Array([0, 1]), new Float32Array([0, 0])));
    input.connect(sum);
    const [a, b] = HILBERT.map((set) => set.reduce((node: AudioNode, k) => {
      const f = ctx.createIIRFilter([k * k, 0, -1], [1, 0, -k * k]); node.connect(f); return f;
    }, sum));
    const i = g(0), q = g(0), shifted = g();
    a.connect(ctx.createIIRFilter([0, 1], [1])).connect(i).connect(shifted);
    b.connect(q).connect(shifted);
    c.connect(i.gain); s.connect(q.gain);
    shifted.connect(wet);
    shifted.connect(loop).connect(fb).connect(sum);
    apply = (p) => { c.frequency.value = p.shift; s.frequency.value = p.shift; fb.gain.value = p.feedback / 100; };
  } else if (t === 'hx-dimension') {
    const l = osc(0.45), voices = [1, -1].map((side) => {
      const d = dl(0.012), pan = ctx.createStereoPanner(), depth = g(0);
      input.connect(d).connect(pan).connect(wet);
      l.connect(depth).connect(d.delayTime);
      return { d, pan, depth, side };
    });
    apply = (p) => {
      const [base, swing] = [[12, 2], [18, 3], [28, 4], [8, 1.2]][p.mode];
      l.frequency.value = p.rate;
      for (const v of voices) {
        v.d.delayTime.value = (base + (v.side > 0 ? 0 : 3)) / 1000;
        v.depth.gain.value = (v.side * swing) / 1000;
        v.pan.pan.value = (v.side * p.width) / 100;
      }
    };
  } else if (t === 'leslie') {
    const drive = ctx.createWaveShaper();
    input.connect(drive);
    const rotors = [['highpass', 1, 0.0006], ['lowpass', 0.82, 0.0012]].map(([type, speed, doppler]) => {
      const band = filt(type as BiquadFilterType, 800), d = dl(0.004), am = g(0.8), pan = ctx.createStereoPanner(), level = g();
      const o = osc(1), pitch = g(doppler as number), vol = g(0.25), side = g(0.7);
      drive.connect(band).connect(d).connect(am).connect(pan).connect(level).connect(wet);
      o.connect(pitch).connect(d.delayTime); o.connect(vol).connect(am.gain); o.connect(side).connect(pan.pan);
      return { o, level, speed: speed as number };
    });
    let last = -1;
    apply = (p) => {
      rotors.forEach((r, i) => { r.o.frequency.value = p.rate * r.speed; r.level.gain.value = 1 + ((i ? -1 : 1) * p.balance) / 100; });
      if (p.drive !== last) {
        last = p.drive;
        const k = 1 + p.drive / 20;
        drive.curve = Float32Array.from({ length: 1024 }, (_, n) => Math.tanh((n / 511.5 - 1) * k) / Math.tanh(k));
      }
    };
  } else {
    // thru-zero: the dry side is delayed too, so the swept copy can pass "before" it
    const ref = dl(0.008), sweep = dl(0.008), l = osc(0.35), depth = g(0), fb = g(0), a = g(0.5), b = g(0.5);
    input.connect(ref).connect(a).connect(out);
    input.connect(sweep).connect(b).connect(out);
    sweep.connect(fb).connect(sweep);
    l.connect(depth).connect(sweep.delayTime);
    apply = (p) => {
      l.frequency.value = p.rate;
      sweep.delayTime.value = (8 + p.manual * (1 - p.depth / 100)) / 1000;
      depth.gain.value = (p.depth / 100) * 0.005;
      fb.gain.value = p.feedback / 100;
      a.gain.value = 1 - p.mix / 200; b.gain.value = p.mix / 200;
    };
  }
  const update = (raw: P) => {
    const p = modParams(t, raw), x = t === 'tz-flanger' ? 0 : p.mix / 100;
    apply(p);
    dry.gain.value = t === 'tz-flanger' ? 0 : 1 - x;
    wet.gain.value = x;
  };
  update(fx.params);
  return { out, update, stop: () => { stops.forEach((s) => s.stop()); lfo?.stop(); } };
}
