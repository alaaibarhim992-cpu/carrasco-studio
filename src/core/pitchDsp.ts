import { EffectInstance } from './types';

type P = Record<string, number>;
export type Ctl = [string, string, number, number, number, string];
const mix = (d: number): Ctl => ['mix', 'MIX', 0, 100, d, '%'];
const n = (name: string, knobs: Ctl[], modes: string[] = []) => ({ name, knobs, modes });
export const PITCH: Record<string, ReturnType<typeof n>> = {
  detune: n('Detune', [['fine', 'FINE', -50, 50, 14, 'cents'], mix(35), ['output', 'OUTPUT', -24, 12, 0, 'dB']], ['256', '512', '1024', '2048', '4096']),
  harmonizer: n('Harmonizer', [['v1', 'VOICE 1', -12, 12, 7, 'st'], ['v2', 'VOICE 2', -12, 24, 12, 'st'], mix(72)], ['Major', 'Minor', 'Harm. Minor', 'Mel. Minor', 'Dorian', 'Phrygian', 'Lydian', 'Mixolydian', 'Pentatonic']),
  repsycho: n('RePsycho', [['tune', 'TUNE', -24, 12, -7, 'st'], ['fine', 'FINE', -50, 50, 12, 'cents'], ['threshold', 'THRESHOLD', -48, 0, -28, 'dB'], ['decay', 'DECAY', 20, 800, 140, 'ms'], mix(100)], ['FIXED', 'STEPS']),
  shepard: n('Shepard Tone', [['rate', 'RATE', 0.05, 2, 0.5, 'Hz'], ['tone', 'TONE', 0, 100, 75, '%'], mix(75)], ['↗ Rise', '↘ Fall']),
  'sub-bass': n('Sub Bass', [['level', 'LEVEL', -24, 12, 6, 'dB'], ['tune', 'TUNE', -12, 12, 0, 'st'], ['dry', 'DRY MIX', 0, 100, 35, '%'], ['threshold', 'THRESHOLD', -60, 0, -36, 'dB'], ['release', 'RELEASE', 20, 600, 120, 'ms']], ['Distort', 'Divide', 'Invert', 'Key Osc']),
  'pitch-tracker': n('Pitch Tracker', [['tune', 'TUNE', -12, 12, 0, 'st'], ['glide', 'GLIDE', 0, 250, 42, 'ms'], ['sens', 'SENSITIVITY', 0, 100, 68, '%'], mix(75)], ['MONO', 'LEGATO', 'SQUARE']),
};
export const WAVES = ['Sine', 'Triangle', 'Square', 'Saw'];
export const isPitch = (t: string) => t in PITCH;
export const PITCH_TYPES = Object.keys(PITCH);
const extra = (t: string): Ctl[] => [['mode', 'mode', 0, PITCH[t].modes.length - 1, t === 'detune' ? 2 : 0, ''],
  ...(t === 'harmonizer' ? [['key', 'key', 0, 11, 0, '']] as Ctl[] : t === 'sub-bass' ? [['wave', 'wave', 0, 3, 0, '']] as Ctl[] : [])];
export const PITCH_CATALOG = PITCH_TYPES.map((type) => ({
  type: type as EffectInstance['type'], name: PITCH[type].name, nameAr: PITCH[type].name, category: 'vocal' as const,
  params: [...PITCH[type].knobs, ...extra(type)].map(([key, label, min, max, def]) => ({ key, label, min, max, step: 0.01, defaultValue: def })),
}));
export const pitchParams = (t: string, p: P): P => ({ ...Object.fromEntries([...PITCH[t].knobs, ...extra(t)].map((k) => [k[0], k[4]])), ...p });

const SCALES = [[0, 2, 4, 5, 7, 9, 11], [0, 2, 3, 5, 7, 8, 10], [0, 2, 3, 5, 7, 8, 11], [0, 2, 3, 5, 7, 9, 11], [0, 2, 3, 5, 7, 9, 10], [0, 1, 3, 5, 7, 8, 10], [0, 2, 4, 6, 7, 9, 11], [0, 2, 4, 5, 7, 9, 10], [0, 2, 4, 7, 9]];
/** Interval that lands the played note + `st` on the nearest note of the key. */
export function inKey(note: number, st: number, key: number, scale: number) {
  for (const d of [0, -1, 1, -2, 2]) {
    if (SCALES[scale].includes((((Math.round(note + st) + d - key) % 12) + 12) % 12)) return Math.round(note + st) + d - Math.round(note);
  }
  return st;
}

/** Autocorrelation pitch detector. Returns Hz, or 0 when there is no clear note. */
export function detector(sr: number) {
  const hist = new Float32Array(1024);
  return (block: Float32Array) => {
    const m = Math.floor(block.length / 4);
    hist.copyWithin(0, m);
    for (let i = 0; i < m; i++) hist[hist.length - m + i] = (block[i * 4] + block[i * 4 + 1] + block[i * 4 + 2] + block[i * 4 + 3]) / 4;
    const fs = sr / 4, lo = Math.floor(fs / 1000), hi = Math.ceil(fs / 50), c: number[] = [];
    for (let lag = lo; lag <= hi; lag++) {
      let ab = 0, aa = 0;
      for (let i = 0; i < 700; i++) { const a = hist[i], b = hist[i + lag]; ab += a * b; aa += a * a + b * b; }
      c.push(aa > 1e-4 ? (2 * ab) / aa : 0);
    }
    const best = Math.max(...c);
    if (best < 0.6) return 0;
    for (let i = 1; i < c.length - 1; i++) {
      if (c[i] > best * 0.9 && c[i] >= c[i - 1] && c[i] >= c[i + 1]) {
        const shift = (c[i - 1] - c[i + 1]) / (2 * (c[i - 1] - 2 * c[i] + c[i + 1]) || 1);
        return fs / (lo + i + shift);
      }
    }
    return 0;
  };
}

export function buildPitch(ctx: BaseAudioContext, input: AudioNode, fx: EffectInstance) {
  const t = fx.type as string, sr = ctx.sampleRate;
  const g = (v = 1) => { const x = ctx.createGain(); x.gain.value = v; return x; };
  const out = g(), dry = g(0), wet = g(0);
  input.connect(dry).connect(out);
  wet.connect(out);
  const stops: (() => void)[] = [];
  let p = pitchParams(t, fx.params);

  /** Delay-line pitch shifter: two crossfaded voices whose delay ramps at the wanted ratio. */
  const shifter = (to: AudioNode) => {
    const ramp = ctx.createBuffer(1, sr, sr), fade = ctx.createBuffer(1, sr, sr);
    for (let i = 0; i < sr; i++) { ramp.getChannelData(0)[i] = i / sr; fade.getChannelData(0)[i] = Math.sin((Math.PI * i) / sr); }
    const voices = [0, 0.5].map((offset) => {
      const delay = ctx.createDelay(0.2), amp = g(0), depth = g(0), base = ctx.createConstantSource();
      base.offset.value = 0; base.connect(delay.delayTime); base.start();
      const [r, f] = [ramp, fade].map((buffer) => {
        const s = ctx.createBufferSource(); s.buffer = buffer; s.loop = true; s.playbackRate.value = 0; s.start(0, offset); return s;
      });
      r.connect(depth).connect(delay.delayTime);
      f.connect(amp.gain);
      input.connect(delay).connect(amp).connect(to);
      stops.push(() => { r.stop(); f.stop(); base.stop(); });
      return { r, f, depth, base };
    });
    let last = NaN;
    return (semi: number, win: number) => {
      if (semi === last && win === 0) return;
      last = semi;
      const w = win || 0.05, ratio = Math.pow(2, semi / 12);
      for (const v of voices) {
        v.r.playbackRate.value = v.f.playbackRate.value = Math.abs(1 - ratio) / w;
        v.depth.gain.value = ratio > 1 ? -w : w;
        v.base.offset.value = ratio > 1 ? w : 0;
      }
    };
  };
  /** Sample-by-sample processing for the effects that need to listen to the signal. */
  const process = (run: (i: Float32Array, o: Float32Array) => void) => {
    const node = ctx.createScriptProcessor(1024, 1, 1);
    node.onaudioprocess = (e) => run(e.inputBuffer.getChannelData(0), e.outputBuffer.getChannelData(0));
    input.connect(node);
    stops.push(() => { node.onaudioprocess = null; node.disconnect(); });
    return node;
  };
  let apply = () => {};

  if (t === 'detune') {
    const l = ctx.createStereoPanner(), r = ctx.createStereoPanner();
    l.pan.value = -0.7; r.pan.value = 0.7;
    l.connect(wet); r.connect(wet);
    const up = shifter(l), down = shifter(r);
    apply = () => {
      const win = Math.max(0.01, (256 << Math.round(p.mode)) / sr);
      up(p.fine / 100, win); down(-p.fine / 100, win);
      out.gain.value = Math.pow(10, p.output / 20);
    };
  } else if (t === 'harmonizer') {
    const voices = [shifter(wet), shifter(wet)], find = detector(sr);
    let note = 0;
    const retune = () => [p.v1, p.v2].forEach((st, i) => voices[i](note ? inKey(note, Math.round(st), Math.round(p.key), Math.round(p.mode)) : Math.round(st), 0));
    const tap = process((i) => {
      const hz = find(i);
      if (!hz) return;
      const next = Math.round(69 + 12 * Math.log2(hz / 440));
      if (next !== note) { note = next; retune(); }
    });
    const mute = g(0);
    tap.connect(mute).connect(ctx.destination);
    apply = retune;
  } else {
    const find = detector(sr), ring = new Float32Array(sr * 2);
    let env = 0, level = 0, phase = 0, hz = 0, target = 0, low = 0, low2 = 0, flip = 1, prev = 0;
    let write = 0, read = 0, ratio = 1, hitEnv = 0, hits = 0, armed = true, pos = 0;
    const osc = (kind: number, ph: number) => kind === 1 ? 4 * Math.abs(ph - 0.5) - 1 : kind === 2 ? (ph < 0.5 ? 0.6 : -0.6) : kind === 3 ? 2 * ph - 1 : Math.sin(2 * Math.PI * ph);
    process((input0, o) => {
      const mode = Math.round(p.mode), found = t === 'repsycho' || t === 'shepard' ? 0 : find(input0);
      if (found) target = found;
      else if (t === 'pitch-tracker' && mode !== 1) target = 0;
      const gate = Math.pow(10, (t === 'pitch-tracker' ? -20 - p.sens * 0.4 : p.threshold ?? -60) / 20);
      for (let i = 0; i < o.length; i++) {
        const x = input0[i], a = Math.abs(x);
        env = a > env ? a : env * Math.exp(-1 / (sr * (t === 'sub-bass' ? p.release / 1000 : 0.08)));
        if (t === 'repsycho') {
          ring[write] = x;
          if (armed && a > gate) {
            const step = mode === 1 ? [0, -3, -7, -12][hits++ % 4] : 0;
            ratio = Math.pow(2, (p.tune + p.fine / 100 + step) / 12);
            read = write; hitEnv = 1; armed = false;
          } else if (env < gate * 0.5) armed = true;
          const behind = (write - read + ring.length) % ring.length;
          o[i] = behind < ring.length / 2 ? ring[Math.floor(read)] * hitEnv : 0;
          read = (read + Math.min(ratio, behind + 1)) % ring.length;
          hitEnv *= Math.exp(-4 / ((sr * p.decay) / 1000));
          write = (write + 1) % ring.length;
        } else if (t === 'shepard') {
          level += (Math.min(1, env * 4) - level) * 0.002;
          pos = (pos + ((mode ? -1 : 1) * p.rate) / sr + 1) % 1;
          let sum = 0;
          for (let k = 0; k < 8; k++) {
            const place = k + pos, f = 27.5 * Math.pow(2, place), center = 3 + (p.tone / 100) * 2.5;
            ring[k] = (ring[k] + f / sr) % 1;
            sum += Math.sin(2 * Math.PI * ring[k]) * Math.exp(-((place - center) ** 2) / 2.5);
          }
          // the phases follow their tone when it moves up or down an octave
          if (!mode && pos < p.rate / sr) { ring.copyWithin(1, 0, 7); ring[0] = 0; }
          if (mode && pos > 1 - p.rate / sr) { ring.copyWithin(0, 1, 8); ring[7] = 0; }
          o[i] = sum * 0.22 * level;
        } else {
          const smooth = 1 - Math.exp(-1 / (sr * Math.max(0.001, (t === 'sub-bass' ? 10 : p.glide) / 1000)));
          if (target) hz = hz ? hz + (target - hz) * smooth : target;
          const open = env > gate ? env : 0;
          level += (open - level) * 0.004;
          const st = p.tune - (t === 'sub-bass' ? 12 : 0);
          phase = (phase + (hz * Math.pow(2, st / 12)) / sr) % 1;
          if (t === 'pitch-tracker') o[i] = osc(mode === 1 ? 0 : mode === 2 ? 2 : 3, phase) * level * 1.2;
          else {
            low += (x - low) * ((2 * Math.PI * 110) / sr);
            low2 += (low - low2) * ((2 * Math.PI * 110) / sr);
            if (prev <= 0 && low2 > 0) flip = -flip;
            prev = low2;
            const shape = Math.round(p.wave);
            const sub = mode === 0 ? Math.tanh(low2 * 14) * level : mode === 1 ? flip * (shape === 2 ? 1 : Math.abs(low2) * 4) * level : mode === 2 ? low2 * flip * 3 : osc(shape, phase) * level;
            o[i] = open || level > 0.001 ? sub * Math.pow(10, p.level / 20) : 0;
          }
        }
      }
    }).connect(wet);
  }
  const update = (raw: P) => {
    p = pitchParams(t, raw);
    apply();
    dry.gain.value = t === 'sub-bass' ? p.dry / 100 : t === 'shepard' ? 1 - p.mix / 200 : 1 - p.mix / 100;
    wet.gain.value = t === 'sub-bass' ? 1 : p.mix / 100;
  };
  update(fx.params);
  return { out, update, stop: () => stops.forEach((s) => s()) };
}
