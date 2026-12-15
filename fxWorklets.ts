export const LIMITER_WORKLET_NAME = 'carrasco-true-peak-limiter';
export const MIC_CAPTURE_WORKLET_NAME = 'carrasco-mic-capture';

const registeredContexts = new WeakSet<BaseAudioContext>();
const pendingRegistrations = new WeakMap<BaseAudioContext, Promise<boolean>>();

const WORKLETS_SOURCE = `
class CarrascoTruePeakLimiterProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'inputGainDb', defaultValue: 2.5, minValue: -18, maxValue: 24, automationRate: 'k-rate' },
      { name: 'thresholdDb', defaultValue: -3, minValue: -30, maxValue: 0, automationRate: 'k-rate' },
      { name: 'ceilingDb', defaultValue: -0.3, minValue: -12, maxValue: 0, automationRate: 'k-rate' },
      { name: 'releaseMs', defaultValue: 60, minValue: 10, maxValue: 1000, automationRate: 'k-rate' },
      { name: 'lookaheadMs', defaultValue: 3, minValue: 0, maxValue: 12, automationRate: 'k-rate' },
      { name: 'truePeak', defaultValue: 1, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'outputGainDb', defaultValue: 0, minValue: -18, maxValue: 12, automationRate: 'k-rate' }
    ];
  }

  constructor() {
    super();
    this.maxDelay = 1024;
    this.ringL = new Float32Array(this.maxDelay);
    this.ringR = new Float32Array(this.maxDelay);
    this.writeIdx = 0;
    this.env = 1;
    this.prevL = 0;
    this.prevR = 0;
    this.frameCounter = 0;
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const outL = output[0];
    const outR = output[1] || output[0];
    const inL = input && input[0] ? input[0] : null;
    const inR = input && input[1] ? input[1] : inL;

    const inGain = Math.pow(10, (parameters.inputGainDb[0] || 0) / 20);
    const threshLin = Math.pow(10, (parameters.thresholdDb[0] || -3) / 20);
    const ceilLin = Math.pow(10, (parameters.ceilingDb[0] || -0.3) / 20);
    const outGain = Math.pow(10, (parameters.outputGainDb[0] || 0) / 20);
    const releaseMs = Math.max(10, parameters.releaseMs[0] || 60);
    const releaseCoeff = Math.exp(-1 / ((releaseMs / 1000) * sampleRate));
    const lookSamples = Math.max(0, Math.min(this.maxDelay - 1, Math.round(((parameters.lookaheadMs[0] || 3) / 1000) * sampleRate)));
    const truePeak = (parameters.truePeak[0] || 0) >= 0.5;

    let maxGrDb = 0;
    for (let i = 0; i < outL.length; i++) {
      const sL = (inL ? inL[i] : 0) * inGain;
      const sR = (inR ? inR[i] : 0) * inGain;

      let peak = Math.max(Math.abs(sL), Math.abs(sR));
      if (truePeak) {
        const midL = 0.5 * (sL + this.prevL);
        const midR = 0.5 * (sR + this.prevR);
        peak = Math.max(peak, Math.abs(midL) * 1.04, Math.abs(midR) * 1.04);
      }
      this.prevL = sL;
      this.prevR = sR;

      this.ringL[this.writeIdx] = sL;
      this.ringR[this.writeIdx] = sR;
      const readIdx = (this.writeIdx - lookSamples + this.maxDelay) % this.maxDelay;
      this.writeIdx = (this.writeIdx + 1) % this.maxDelay;

      const limitRef = Math.min(threshLin, ceilLin);
      const targetGain = peak > limitRef && peak > 1e-6 ? limitRef / peak : 1;
      if (targetGain < this.env) {
        this.env = targetGain;
      } else {
        this.env = releaseCoeff * this.env + (1 - releaseCoeff) * targetGain;
      }

      const dL = this.ringL[readIdx] * this.env * outGain;
      const dR = this.ringR[readIdx] * this.env * outGain;
      const hardCeil = ceilLin * outGain;
      outL[i] = Math.max(-hardCeil, Math.min(hardCeil, dL));
      outR[i] = Math.max(-hardCeil, Math.min(hardCeil, dR));

      const grDb = this.env < 0.9999 ? -20 * Math.log10(Math.max(1e-5, this.env)) : 0;
      if (grDb > maxGrDb) maxGrDb = grDb;
    }

    this.frameCounter++;
    if (this.frameCounter % 16 === 0) {
      this.port.postMessage({ reductionDb: maxGrDb });
    }
    return true;
  }
}

class CarrascoMicCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.active = false;
    this.seq = 0;
    this.disposed = false;
    this.port.onmessage = (ev) => {
      const msg = ev.data;
      if (!msg) return;
      if (msg === 'start' || msg.cmd === 'start') {
        this.seq = 0;
        this.active = true;
      } else if (msg === 'stop' || msg.cmd === 'stop') {
        this.active = false;
      } else if (msg === 'dispose' || msg.cmd === 'dispose') {
        this.active = false;
        this.disposed = true;
      }
    };
  }

  process(inputs) {
    if (this.disposed) return false;
    if (!this.active) return true;
    const input = inputs[0];
    if (!input || !input[0]) return true;
    const inL = input[0];
    const hasDistinctR = input.length > 1 && input[1] && input[1] !== inL;
    const bufL = new Float32Array(inL.length);
    let peak = 0;
    for (let i = 0; i < inL.length; i++) {
      const v = inL[i];
      bufL[i] = v;
      const a = v < 0 ? -v : v;
      if (a > peak) peak = a;
    }
    if (hasDistinctR) {
      const inR = input[1];
      const bufR = new Float32Array(inR.length);
      for (let i = 0; i < inR.length; i++) {
        bufR[i] = inR[i];
      }
      this.port.postMessage(
        {
          kind: 'chunk',
          seq: this.seq++,
          frame: currentFrame,
          ctxTime: currentTime,
          peak,
          ch0: bufL,
          ch1: bufR,
        },
        [bufL.buffer, bufR.buffer]
      );
    } else {
      this.port.postMessage(
        {
          kind: 'chunk',
          seq: this.seq++,
          frame: currentFrame,
          ctxTime: currentTime,
          peak,
          ch0: bufL,
          ch1: null,
        },
        [bufL.buffer]
      );
    }
    return true;
  }
}

registerProcessor('${LIMITER_WORKLET_NAME}', CarrascoTruePeakLimiterProcessor);
registerProcessor('${MIC_CAPTURE_WORKLET_NAME}', CarrascoMicCaptureProcessor);
`;

export function isWorkletRegistered(ctx: BaseAudioContext): boolean {
  return registeredContexts.has(ctx);
}

export async function registerCarrascoWorklets(ctx: AudioContext): Promise<boolean> {
  if (registeredContexts.has(ctx)) return true;
  if (typeof AudioWorkletNode === 'undefined' || !ctx.audioWorklet) return false;
  const existing = pendingRegistrations.get(ctx);
  if (existing) return existing;

  const job = (async () => {
    try {
      const blob = new Blob([WORKLETS_SOURCE], { type: 'application/javascript' });
      const url = URL.createObjectURL(blob);
      try {
        await ctx.audioWorklet.addModule(url);
        registeredContexts.add(ctx);
        return true;
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch {
      return false;
    }
  })();

  pendingRegistrations.set(ctx, job);
  return job;
}
