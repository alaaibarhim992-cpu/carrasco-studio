import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AUTOTUNE_SCALES,
  createAutoTuneState,
  midiToHz,
  nearestScaleMidi,
  processAutoTuneStereo,
  readAutoTuneParams,
  scalePitchClasses,
} from './autotuneDsp';

const SR = 48000;
const BLOCK = 1024;

function voice(seconds: number, f0: (t: number) => number, amp = 0.35): Float32Array {
  const n = Math.floor(seconds * SR);
  const out = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    phase += (2 * Math.PI * f0(i / SR)) / SR;
    let s = 0;
    for (let h = 1; h <= 8; h++) s += Math.sin(h * phase) / h;
    out[i] = (amp * s) / 1.6;
  }
  return out;
}

/** Independent pitch measurement (normalised autocorrelation, restricted lag range). */
function measureHz(x: Float32Array, from: number, len: number): number {
  const minLag = 60;
  const maxLag = 330;
  const corr = new Float32Array(maxLag + 2);
  let bestLag = minLag;
  let best = -1;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let num = 0;
    let a = 0;
    let b = 0;
    for (let i = 0; i < len - maxLag; i++) {
      const p = x[from + i];
      const q = x[from + i + lag];
      num += p * q;
      a += p * p;
      b += q * q;
    }
    corr[lag] = num / Math.sqrt(a * b + 1e-12);
    if (corr[lag] > best) {
      best = corr[lag];
      bestLag = lag;
    }
  }
  const y0 = corr[bestLag - 1];
  const y1 = corr[bestLag];
  const y2 = corr[bestLag + 1];
  const den = 2 * (2 * y1 - y2 - y0);
  const shift = Math.abs(den) > 1e-9 ? (y2 - y0) / den : 0;
  return SR / (bestLag + shift);
}

const cents = (a: number, b: number) => 1200 * Math.log2(a / b);

function run(input: Float32Array, p: Record<string, number>) {
  const params = readAutoTuneParams(p);
  const st = createAutoTuneState(SR);
  const out = new Float32Array(input.length);
  const teles: ReturnType<typeof processAutoTuneStereo>[] = [];
  for (let pos = 0; pos + BLOCK <= input.length; pos += BLOCK) {
    const l = input.subarray(pos, pos + BLOCK);
    teles.push(processAutoTuneStereo(l, l, out.subarray(pos, pos + BLOCK), new Float32Array(BLOCK), params, st));
  }
  return { out, teles };
}

test('chromatic hard tune snaps a sharp A3 back to 220 Hz', () => {
  const input = voice(1.6, () => 220 * Math.pow(2, 40 / 1200));
  const { out } = run(input, { key: 0, scale: 0, retune: 0, humanize: 0, amount: 100 });
  assert.ok(Math.abs(cents(measureHz(out, 40000, 8192), 220)) < 10);
});

test('C major pulls 275 Hz (not in the scale) to C4', () => {
  const input = voice(1.6, () => 275);
  const { out } = run(input, { key: 0, scale: 1, retune: 0, humanize: 0, amount: 100 });
  assert.ok(Math.abs(cents(measureHz(out, 40000, 8192), 261.63)) < 12);
});

test('D Hijaz moves E4 down to Eb4 because E is not in the maqam', () => {
  const hijaz = AUTOTUNE_SCALES.findIndex((s) => s.id === 'hijaz');
  const input = voice(1.6, () => 329.63);
  const { out } = run(input, { key: 2, scale: hijaz, retune: 0, humanize: 0, amount: 100 });
  assert.ok(Math.abs(cents(measureHz(out, 40000, 8192), 311.13)) < 12);
});

test('D Bayati snaps to the quarter-tone E half-flat', () => {
  const bayati = AUTOTUNE_SCALES.findIndex((s) => s.id === 'bayati');
  const input = voice(1.6, () => 322.5);
  const { out } = run(input, { key: 2, scale: bayati, retune: 0, humanize: 0, amount: 100 });
  assert.ok(Math.abs(cents(measureHz(out, 40000, 8192), midiToHz(63.5))) < 12);
});

test('retune speed: instant at 0 ms, gradual at 200 ms', () => {
  const input = voice(1.5, () => 220 * Math.pow(2, 40 / 1200));
  const fast = run(input, { key: 0, scale: 0, retune: 0, humanize: 0, amount: 100 });
  const slow = run(input, { key: 0, scale: 0, retune: 200, humanize: 0, amount: 100 });
  const firstVoiced = (t: typeof fast.teles) => t.findIndex((x) => x.voiced);
  const at = (t: typeof fast.teles, i0: number, ms: number) =>
    t[Math.min(t.length - 1, i0 + Math.round(((ms / 1000) * SR) / BLOCK))].correctionCents;
  assert.ok(Math.abs(at(fast.teles, firstVoiced(fast.teles), 0) + 40) < 8);
  const s100 = at(slow.teles, firstVoiced(slow.teles), 100);
  const s1000 = at(slow.teles, firstVoiced(slow.teles), 1000);
  assert.ok(s100 > -30 && s100 < -5, `partial correction at 100 ms, got ${s100}`);
  assert.ok(Math.abs(s1000 + 40) < 6, `full correction after 1 s, got ${s1000}`);
});

test('noise and silence pass through safely', () => {
  const n = SR;
  const noise = new Float32Array(n);
  let seed = 1;
  for (let i = 0; i < n; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    noise[i] = ((seed / 4294967296) * 2 - 1) * 0.2;
  }
  const { out } = run(noise, { key: 0, scale: 0 });
  const rms = (x: Float32Array) => Math.sqrt(x.reduce((a, b) => a + b * b, 0) / x.length);
  const deltaDb = 20 * Math.log10(rms(out.subarray(8000)) / rms(noise.subarray(8000)));
  assert.ok(Math.abs(deltaDb) < 3, `noise level changed by ${deltaDb} dB`);

  const silent = run(new Float32Array(SR), { key: 0, scale: 0 });
  assert.ok(silent.out.every((v) => v === 0 && Number.isFinite(v)));
});

test('mix = 0 returns the dry signal exactly', () => {
  const input = voice(1, () => 250);
  const { out } = run(input, { key: 0, scale: 0, mix: 0 });
  for (let i = 0; i < out.length - BLOCK; i++) {
    assert.ok(Math.abs(out[i] - input[i]) < 1e-6);
  }
});

test('scale tables are valid and hysteresis stops note flicker', () => {
  AUTOTUNE_SCALES.forEach((_, i) => {
    const pcs = scalePitchClasses(5, i);
    pcs.forEach((v, k) => {
      assert.ok(v >= 0 && v < 12);
      if (k > 0) assert.ok(v >= pcs[k - 1]);
    });
  });
  const chromatic = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  assert.equal(nearestScaleMidi(60.52, chromatic, 60, 30), 60);
  assert.equal(nearestScaleMidi(60.7, chromatic, 60, 30), 61);
  assert.equal(nearestScaleMidi(60.52, chromatic, null, 30), 61);
});
