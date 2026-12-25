import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeLoopSchedulerWindows,
  formatDbSignalOrValue,
  hasOfflineJsProcessorEffects,
  shouldAutoStopPunchOut,
  trimLatencyCompensationFrames,
} from './schedulerLogic';
import { normalizeProjectState } from './dsp';
import { resolveInstrumentId } from './instruments/registry';
import { parseProjectBundle } from '../desktop/projectBundle';
import { createEffectInstance } from './presets';

test('Area 2/7: loop wrap lookahead never overshoots past loopEndBeat and pre-schedules loopStartBeat cleanly', () => {
  const plan = computeLoopSchedulerWindows(1.8, 2.25, 1.9, true, 0, 2.0);
  assert.equal(plan.windows.length, 2);
  assert.equal(plan.windows[0].startBeat, 1.8);
  assert.equal(plan.windows[0].endBeat, 2.0);
  assert.equal(plan.windows[0].isWrappedSlice, false);

  assert.equal(plan.windows[1].startBeat, 0);
  assert.ok(Math.abs(plan.windows[1].endBeat - 0.25) < 1e-6);
  assert.equal(plan.windows[1].isWrappedSlice, true);
  // Virtual origin is playheadBeat - loopLen = 1.9 - 2.0 = -0.1, so beat 0 schedules at +0.1 beats from now
  assert.ok(Math.abs(0 - plan.windows[1].originPlayheadBeat - 0.1) < 1e-6);
  assert.equal(plan.nextScheduledUntilBeat, 2.0);
  assert.ok(plan.wrappedPreScheduledUntilBeat !== null && Math.abs(plan.wrappedPreScheduledUntilBeat - 0.25) < 1e-6);
});

test('Area 6: recording round-trip latency compensation trims offset while preserving short takes', () => {
  const sr = 48000;
  const chL = Float32Array.from({ length: sr }, (_, i) => i);
  const chR = Float32Array.from({ length: sr }, (_, i) => i * 2);
  const trimmed = trimLatencyCompensationFrames(chL, chR, 4096);
  assert.equal(trimmed.trimmedFrames, 4096);
  assert.equal(trimmed.left.length, sr - 4096);
  assert.equal(trimmed.left[0], 4096);

  // Ultra-short take (600 samples) retains safe minimum 512 frames
  const shortL = new Float32Array(600);
  const shortR = new Float32Array(600);
  const shortRes = trimLatencyCompensationFrames(shortL, shortR, 4096);
  assert.equal(shortRes.left.length, 512);
});

test('Area 6: punch-out auto-stop triggers only during active audio punch recording at or past punchOutBeat', () => {
  assert.equal(shouldAutoStopPunchOut(true, 'audio', true, 4, 8, 7.99), false);
  assert.equal(shouldAutoStopPunchOut(true, 'audio', true, 4, 8, 8.0), true);
  assert.equal(shouldAutoStopPunchOut(true, 'midi', true, 4, 8, 9.0), false);
  assert.equal(shouldAutoStopPunchOut(true, 'audio', false, 4, 8, 9.0), false);
});

test('Area 4: silent meter readouts consistently format <= -59.5 dB as No signal', () => {
  assert.equal(formatDbSignalOrValue(-60, ' dB'), 'No signal');
  assert.equal(formatDbSignalOrValue(-59.6, ' LUFS'), 'No signal');
  assert.equal(formatDbSignalOrValue(-14.2, ' LUFS'), '-14.2 LUFS');
  assert.equal(formatDbSignalOrValue(-12.34, ' dB'), '-12.3 dB');
});

test('Area 5: detects JS processor effects on Group Bus for offline export processing', () => {
  const eq = createEffectInstance('parametric-eq');
  const gate = createEffectInstance('gate');
  const lim = createEffectInstance('limiter');
  assert.equal(hasOfflineJsProcessorEffects([eq]), false);
  assert.equal(hasOfflineJsProcessorEffects([eq, gate]), true);
  assert.equal(hasOfflineJsProcessorEffects([{ ...lim, enabled: false }]), false);
});

test('Area 8: legacy project schema normalizes all 9 legacy IDs + ins1/ins2/ins3 insert slots and preserves bass & pluck', () => {
  const legacyIds = [
    ['piano', 'grand-piano'],
    ['synth', 'analog-lead'],
    ['808', '808-sub'],
    ['guitar', 'nylon-guitar'],
    ['strings', 'string-ensemble'],
    ['pads', 'velvet-pad'],
    ['bells', 'fm-bell'],
    ['orchestral', 'brass-section'],
    ['drum-sampler', 'drum-kit'],
    ['bass', 'bass'],
    ['pluck', 'pluck'],
  ] as const;

  for (const [legacy, expected] of legacyIds) {
    assert.equal(resolveInstrumentId(legacy), expected);
  }

  const eq = createEffectInstance('parametric-eq');
  const comp = createEffectInstance('compressor');
  const normalized = normalizeProjectState({
    id: 'legacy-proj',
    name: 'Legacy Song',
    tracks: [
      { id: 't1', name: 'P', type: 'midi', color: '#fff', instrument: 'piano' as never, volume: 0.8, pan: 0, mute: false, solo: false, armed: false, inputGain: 1, directMonitor: false, busTarget: 'music', sendReverb: 0, sendDelay: 0, ins1: eq, ins2: comp, takes: [] } as never,
      { id: 't2', name: 'O', type: 'midi', color: '#fff', instrument: 'orchestral' as never, volume: 0.8, pan: 0, mute: false, solo: false, armed: false, inputGain: 1, directMonitor: false, busTarget: 'music', sendReverb: 0, sendDelay: 0, effects: [], takes: [], compRegions: [] },
      { id: 't3', name: 'B', type: 'midi', color: '#fff', instrument: 'bass', volume: 0.8, pan: 0, mute: false, solo: false, armed: false, inputGain: 1, directMonitor: false, busTarget: 'music', sendReverb: 0, sendDelay: 0, effects: [], takes: [], compRegions: [] },
    ],
  });
  assert.equal(normalized.tracks[0].instrument, 'grand-piano');
  assert.equal(normalized.tracks[0].effects.length, 2);
  assert.ok(Array.isArray(normalized.tracks[0].compRegions));
  assert.equal(normalized.tracks[1].instrument, 'brass-section');
  assert.equal(normalized.tracks[2].instrument, 'bass');
  assert.equal(normalized.tracks[0].busTarget, 'music');

  assert.throws(() => parseProjectBundle('{bad json'), /malformed/i);
});
