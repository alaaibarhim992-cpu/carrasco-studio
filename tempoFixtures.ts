function createRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

export function synthesizeDrumSample(kind: 'kick' | 'snare' | 'hihat', sampleRate: number): Float32Array {
  const rng = createRng(kind === 'kick' ? 11 : kind === 'snare' ? 22 : 33);
  if (kind === 'kick') {
    const len = Math.round(sampleRate * 0.24);
    const buf = new Float32Array(len);
    let phase = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      const freq = 48 + 115 * Math.exp(-t / 0.025);
      phase += (2 * Math.PI * freq) / sampleRate;
      const env = Math.exp(-t / 0.065);
      const click = t < 0.008 ? Math.sin(2 * Math.PI * 1600 * t) * 0.35 * (1 - t / 0.008) : 0;
      buf[i] = Math.sin(phase) * env + click;
    }
    return buf;
  }
  if (kind === 'snare') {
    const len = Math.round(sampleRate * 0.18);
    const buf = new Float32Array(len);
    let hpPrev = 0;
    let xPrev = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      const tone = Math.sin(2 * Math.PI * 195 * t) * Math.exp(-t / 0.032) * 0.55;
      const white = rng() * 2 - 1;
      const hp = 0.82 * (hpPrev + white - xPrev);
      hpPrev = hp;
      xPrev = white;
      const noise = hp * Math.exp(-t / 0.058) * 0.85;
      buf[i] = tone + noise;
    }
    return buf;
  }
  const len = Math.round(sampleRate * 0.065);
  const buf = new Float32Array(len);
  let hp1 = 0;
  let px = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sampleRate;
    const white = rng() * 2 - 1;
    const hp = 0.9 * (hp1 + white - px);
    hp1 = hp;
    px = white;
    const metal =
      Math.sin(2 * Math.PI * 3420 * t) * 0.2 +
      Math.sin(2 * Math.PI * 5210 * t) * 0.18;
    buf[i] = (hp * 0.72 + metal) * Math.exp(-t / 0.016);
  }
  return buf;
}

function mixSampleIntoBuffer(
  dest: Float32Array,
  sample: Float32Array,
  startSample: number,
  gain = 1.0
): void {
  const len = dest.length;
  for (let i = 0; i < sample.length; i++) {
    const idx = startSample + i;
    if (idx >= 0 && idx < len) {
      dest[idx] += sample[i] * gain;
    }
  }
}

export function generateBeatFixture(opts: {
  bpm: number;
  durationSec: number;
  sampleRate?: number;
  swingRatio?: number;
  triplets?: boolean;
  leadingSilenceSec?: number;
  quietIntroSec?: number;
  stereo?: boolean;
  fourOnFloor?: boolean;
}): { chL: Float32Array; chR: Float32Array; sampleRate: number } {
  const sr = opts.sampleRate ?? 22050;
  const totalSamples = Math.round(opts.durationSec * sr);
  const chL = new Float32Array(totalSamples);
  const chR = new Float32Array(totalSamples);

  const kick = synthesizeDrumSample('kick', sr);
  const snare = synthesizeDrumSample('snare', sr);
  const hihat = synthesizeDrumSample('hihat', sr);

  const periodSec = 60 / opts.bpm;
  const leadSec = opts.leadingSilenceSec ?? 0;
  const quietIntroSec = opts.quietIntroSec ?? 0;

  let beat = 0;
  while (true) {
    const tBeat = leadSec + beat * periodSec;
    if (tBeat >= opts.durationSec - 0.05) break;

    const inIntro = tBeat < leadSec + quietIntroSec;
    const stepGain = inIntro ? 0.22 : 0.88;

    if (opts.fourOnFloor || beat % 2 === 0) {
      mixSampleIntoBuffer(chL, kick, Math.round(tBeat * sr), stepGain * 0.95);
    }
    if (beat % 2 === 1) {
      mixSampleIntoBuffer(chL, snare, Math.round(tBeat * sr), stepGain * 0.86);
    }

    if (!inIntro) {
      mixSampleIntoBuffer(chL, hihat, Math.round(tBeat * sr), 0.36);
      if (opts.triplets) {
        mixSampleIntoBuffer(chL, hihat, Math.round((tBeat + periodSec / 3) * sr), 0.33);
        mixSampleIntoBuffer(chL, hihat, Math.round((tBeat + (2 * periodSec) / 3) * sr), 0.31);
      } else {
        const subOffset = opts.swingRatio ? periodSec * opts.swingRatio : periodSec * 0.5;
        mixSampleIntoBuffer(chL, hihat, Math.round((tBeat + subOffset) * sr), 0.34);
      }
    }

    beat++;
  }

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sr;
    const active = t >= leadSec;
    const bassFreq = active ? 55 * (1 + 0.02 * Math.sin(2 * Math.PI * (opts.bpm / 120) * t)) : 0;
    const env = active ? (t < leadSec + quietIntroSec ? 0.05 : 0.12) : 0;
    chL[i] = Math.max(-0.98, Math.min(0.98, chL[i] + env * Math.sin(2 * Math.PI * bassFreq * t)));
    chR[i] = opts.stereo ? chL[i] * 0.94 : chL[i];
  }

  return { chL, chR, sampleRate: sr };
}

export function generateAmbientFixture(durationSec = 12, sampleRate = 22050): {
  chL: Float32Array;
  chR: Float32Array;
  sampleRate: number;
} {
  const rng = createRng(777);
  const len = Math.round(sampleRate * durationSec);
  const chL = new Float32Array(len);
  const chR = new Float32Array(len);
  let lp = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sampleRate;
    const white = rng() * 2 - 1;
    lp = lp * 0.985 + white * 0.015;
    const pad = 0.14 * Math.sin(2 * Math.PI * 196 * t) + 0.08 * Math.sin(2 * Math.PI * 293.66 * t);
    chL[i] = lp * 0.4 + pad;
    chR[i] = chL[i];
  }
  return { chL, chR, sampleRate };
}
