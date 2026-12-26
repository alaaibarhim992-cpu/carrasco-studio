import { EffectInstance } from './types';

type P = Record<string, number>;
export type Ctl = [string, string, number, number, number, string];
export const SPACE: Record<string, { name: string; color: string; knobs: Ctl[] }> = {
  ambience: { name: 'Ambience', color: '#8f7bff', knobs: [['size', 'SIZE', 0, 100, 72, '%'], ['decay', 'DECAY', 0.3, 8, 3.8, 's'], ['predelay', 'PRE-DELAY', 0, 200, 28, 'ms'], ['damping', 'DAMPING', 0, 100, 42, '%'], ['mix', 'MIX', 0, 100, 65, '%']] },
  'dub-delay': { name: 'Dub Delay', color: '#f0c36a', knobs: [['time', 'TIME', 30, 1500, 375, 'ms'], ['feedback', 'FEEDBACK', 0, 95, 62, '%'], ['filter', 'FILTER', 500, 16000, 8400, 'Hz'], ['drive', 'DRIVE', 0, 100, 18, '%'], ['mix', 'MIX', 0, 100, 35, '%']] },
};
export const isSpace = (t: string) => t in SPACE;
export const SPACE_TYPES = Object.keys(SPACE);
export const SPACE_CATALOG = SPACE_TYPES.map((type) => ({
  type: type as EffectInstance['type'], name: SPACE[type].name, nameAr: SPACE[type].name, category: 'time' as const,
  params: SPACE[type].knobs.map(([key, label, min, max, def]) => ({ key, label, min, max, step: 0.01, defaultValue: def })),
}));
export const spaceParams = (t: string, p: P): P => ({ ...Object.fromEntries(SPACE[t].knobs.map((k) => [k[0], k[4]])), ...p });

/** Stereo room impulse: a bigger size spreads the early reflections and slows the build-up. */
function impulse(ctx: BaseAudioContext, decay: number, size: number) {
  const len = Math.floor(ctx.sampleRate * decay), buf = ctx.createBuffer(2, len, ctx.sampleRate);
  let seed = 12345;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const build = ctx.sampleRate * (0.002 + (size / 100) * 0.09);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = rnd() * Math.pow(0.001, i / len) * Math.min(1, i / build);
    for (let n = 1; n <= 8; n++) {
      const at = Math.floor(build * n * (0.35 + Math.abs(rnd()) * 0.4));
      if (at < len) d[at] += (n % 2 ? 1 : -1) * (1.5 / n);
    }
  }
  return buf;
}

export function buildSpace(ctx: BaseAudioContext, input: AudioNode, fx: EffectInstance) {
  const t = fx.type as string;
  const g = (v = 1) => { const n = ctx.createGain(); n.gain.value = v; return n; };
  const filt = (type: BiquadFilterType, f: number) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = -3; return n; };
  const out = g(), dry = g(0), wet = g(0);
  input.connect(dry).connect(out);
  wet.connect(out);
  let apply: (p: P) => void;

  if (t === 'ambience') {
    const pre = ctx.createDelay(0.25), room = ctx.createConvolver(), damp = filt('lowpass', 8000);
    input.connect(pre).connect(room).connect(damp).connect(wet);
    let key = '';
    apply = (p) => {
      const next = `${p.decay.toFixed(1)}:${Math.round(p.size)}`;
      if (next !== key) { key = next; room.buffer = impulse(ctx, p.decay, p.size); }
      pre.delayTime.value = p.predelay / 1000;
      damp.frequency.value = 18000 * Math.pow(0.07, p.damping / 100);
    };
  } else {
    const delay = ctx.createDelay(2), sh = ctx.createWaveShaper(), lp = filt('lowpass', 8400), hp = filt('highpass', 120), fb = g(0);
    input.connect(delay).connect(sh).connect(lp).connect(hp).connect(wet);
    hp.connect(fb).connect(delay);
    let drive = -1, first = true;
    apply = (p) => {
      const sec = p.time / 1000;
      // glide like a tape machine when the time knob moves
      if (first) delay.delayTime.value = sec;
      else delay.delayTime.setTargetAtTime(sec, ctx.currentTime, 0.12);
      first = false;
      fb.gain.value = p.feedback / 100;
      lp.frequency.value = p.filter;
      if (p.drive !== drive) {
        drive = p.drive;
        // unity gain for quiet signals, so high feedback cannot run away
        const k = 1 + p.drive / 20;
        sh.curve = Float32Array.from({ length: 2049 }, (_, i) => Math.tanh((i / 1024 - 1) * k) / k);
      }
    };
  }
  const update = (raw: P) => {
    const p = spaceParams(t, raw);
    apply(p);
    dry.gain.value = 1 - p.mix / 100;
    wet.gain.value = p.mix / 100;
  };
  update(fx.params);
  return { out, update, stop: () => {} };
}
