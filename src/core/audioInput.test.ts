import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMicrophoneConstraints,
  clampManualLatencyOffsetMs,
  classifyInputLevelDbfs,
  computeRecordingLatencyCompensationFrames,
  formatAudioHealthReport,
  generateLoopbackCalibrationBurst,
  isBluetoothHeadsetLabel,
  measureLoopbackLatencyMs,
} from './audioInputLogic';
import { audioDiagnostics } from './audioDiagnostics';

test('buildMicrophoneConstraints defaults to mono 48kHz zero-latency raw studio capture', () => {
  const raw = buildMicrophoneConstraints({ voiceProcessing: false }) as MediaTrackConstraints & {
    latency?: { ideal: number };
  };
  assert.equal(raw.echoCancellation, false);
  assert.equal(raw.noiseSuppression, false);
  assert.equal(raw.autoGainControl, false);
  assert.deepEqual(raw.channelCount, { ideal: 1 });
  assert.deepEqual(raw.sampleRate, { ideal: 48000 });
  assert.deepEqual(raw.latency, { ideal: 0 });
  assert.equal(raw.deviceId, undefined);

  const vpOn = buildMicrophoneConstraints({
    voiceProcessing: true,
    deviceId: 'usb-mic-1',
    exactDevice: true,
  });
  assert.equal(vpOn.echoCancellation, true);
  assert.equal(vpOn.noiseSuppression, true);
  assert.equal(vpOn.autoGainControl, true);
  assert.deepEqual(vpOn.deviceId, { exact: 'usb-mic-1' });
});

test('computeRecordingLatencyCompensationFrames sums hardware latency, pre-play lead, and clamped manual offset', () => {
  const comp = computeRecordingLatencyCompensationFrames({
    sampleRate: 48000,
    baseLatencySec: 0.01,
    outputLatencySec: 0.032,
    inputLatencySec: 0.008,
    prePlayLeadSec: 0.04,
    manualOffsetMs: 25,
    playbackActive: true,
  });
  // auto = 10 + 32 + 8 + 40 = 90 ms; manual = 25 ms -> total 115 ms -> 5520 frames
  assert.equal(comp.autoMs, 90);
  assert.equal(comp.manualMs, 25);
  assert.equal(comp.totalMs, 115);
  assert.equal(comp.totalFrames, Math.round(0.115 * 48000));

  const clampedHigh = clampManualLatencyOffsetMs(999);
  const clampedLow = clampManualLatencyOffsetMs(-999);
  assert.equal(clampedHigh, 300);
  assert.equal(clampedLow, -100);
});

test('measureLoopbackLatencyMs recovers exact delayed acoustic burst within < 0.5 ms', () => {
  const sr = 48000;
  const burst = generateLoopbackCalibrationBurst(sr);
  const targetMs = 67.5;
  const delaySamples = Math.round((targetMs / 1000) * sr);
  const recorded = new Float32Array(delaySamples + burst.length + 4000);
  for (let i = 0; i < burst.length; i++) {
    recorded[delaySamples + i] = burst[i] * 0.45;
  }
  const res = measureLoopbackLatencyMs(recorded, burst, sr);
  assert.equal(res.ok, true);
  assert.ok(Math.abs(res.latencyMs - targetMs) < 0.5, `Expected ~${targetMs}ms, got ${res.latencyMs}ms`);
  assert.ok(res.confidence > 0.9);

  const silent = new Float32Array(sr / 2);
  const silentRes = measureLoopbackLatencyMs(silent, burst, sr);
  assert.equal(silentRes.ok, false);
});

test('isBluetoothHeadsetLabel detects Bluetooth HFP headsets without false-positives on wired mics', () => {
  assert.equal(isBluetoothHeadsetLabel('AirPods Pro Hands-Free AG Audio'), true);
  assert.equal(isBluetoothHeadsetLabel('Galaxy Buds2 Pro Bluetooth'), true);
  assert.equal(isBluetoothHeadsetLabel('WH-1000XM5'), true);
  assert.equal(isBluetoothHeadsetLabel('Focusrite Scarlett 2i2 USB'), false);
  assert.equal(isBluetoothHeadsetLabel('Built-in Microphone'), false);
});

test('classifyInputLevelDbfs flags silent, low (< -36 dBFS), healthy, and clipping (>= -1 dBFS)', () => {
  assert.equal(classifyInputLevelDbfs(0).status, 'silent');
  assert.equal(classifyInputLevelDbfs(0.01).status, 'low'); // -40 dBFS
  assert.equal(classifyInputLevelDbfs(0.25).status, 'healthy'); // -12 dBFS
  assert.equal(classifyInputLevelDbfs(0.95).status, 'clipping'); // -0.4 dBFS
});

test('formatAudioHealthReport formats diagnostic summary cleanly for clipboard export', () => {
  audioDiagnostics.setLiveAudioClipSources({ 'clip-aud-1': 1 });
  audioDiagnostics.setGraphConnectionPathsCount(3);
  audioDiagnostics.updateAudioAssetsStorage({
    dbName: 'carrasco_studio_db',
    dbVersion: 2,
    objectStores: ['projects', 'audio_assets', 'user_presets'],
    storageUsageBytes: 1024 * 1024,
    storageQuotaBytes: 100 * 1024 * 1024,
    persisted: true,
  });
  audioDiagnostics.upsertAudioAssetDiagnostic('aud-test-1', {
    fileName: 'beat.mp3',
    bytesInMemory: 2048,
    bytesPersisted: 1024,
    status: 'ready',
    lastSaveResult: 'ok',
    errorName: null,
  });
  for (let i = 0; i < 35; i++) {
    audioDiagnostics.recordAssetEvent('test-evt', 'aud-test-1', `evt-${i}`);
  }
  const snap = audioDiagnostics.getSnapshot(2);
  const report = formatAudioHealthReport(snap, { manualOffsetMs: 15, voiceProcessing: false });
  assert.ok(report.includes('CARRASCO STUDIO'));
  assert.ok(report.includes('manualOffset=15 ms'));
  assert.ok(report.includes('voiceProcessing=off'));
  assert.ok(report.includes('Audio Clips: liveSourcesTotal=1'));
  assert.ok(report.includes('clip-aud-1:1'));
  assert.ok(report.includes('graphPaths=3'));
  assert.ok(report.includes('lagOverLookahead='));
  assert.ok(report.includes('droppedLate='));
  assert.ok(report.includes('Recent Events ('));
  assert.ok(report.includes('Audio Assets:\n  DB: name=carrasco_studio_db, version=2'));
  assert.ok(report.includes('objectStores=[projects,audio_assets,user_presets]'));
  assert.ok(report.includes('persisted=true'));
  assert.ok(report.includes('file="beat.mp3"'));
  assert.ok(report.includes('persistedBytes=1024'));
  assert.ok(report.includes('Asset Events (30/30):'));
  assert.ok(!report.includes('evt-0\n'));
  assert.ok(report.includes('evt-34'));
});

