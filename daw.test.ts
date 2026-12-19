import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildChordNotes,
  getStepTimeWithSwing,
  humanizeNotes,
  isMidiInScale,
  midiToFreq,
  midiToNoteName,
  quantizeNotes,
} from './musicTheory';
import { decodeMidiFile, encodeMidiFile } from './midiCodec';
import { computeWaveformPeaks, encodeWavBuffer } from './wavEncoder';
import {
  createBlankProject,
  createEffectInstance,
  createProjectFromTemplate,
  DRUM_KITS,
  EFFECT_CATALOG,
  EFFECT_CATEGORIES,
  INSTRUMENTS,
  PROJECT_TEMPLATES,
} from './presets';
import {
  clearWaveformCacheEntry,
  computeMinMaxWaveformForWindow,
  getOrBuildWaveformPyramid,
  validateAudioFile,
} from './waveformCache';
import { resolveWorkspaceTabRoute } from './viewportLayout';

test('music theory: MIDI conversion, scales, maqamat, and chord builder', () => {
  assert.equal(midiToNoteName(69), 'A4');
  assert.equal(Math.round(midiToFreq(69)), 440);
  // C Hijaz: C(0), Db(1), E(4), F(5), G(7), Ab(8), Bb(10)
  assert.equal(isMidiInScale(60, 0, 'hijaz'), true);
  assert.equal(isMidiInScale(61, 0, 'hijaz'), true);
  assert.equal(isMidiInScale(64, 0, 'hijaz'), true);
  assert.equal(isMidiInScale(62, 0, 'hijaz'), false);

  const chord = buildChordNotes(60, 'min7', 1, 2, 100);
  assert.deepEqual(
    chord.map((n) => n.pitch),
    [60, 63, 67, 70]
  );
});

test('quantize, humanize, and swing timing math', () => {
  const raw = [{ id: '1', pitch: 60, startBeat: 0.27, durationBeats: 0.21, velocity: 90 }];
  const q = quantizeNotes(raw, '1/16');
  assert.equal(q[0].startBeat, 0.25);
  assert.equal(q[0].durationBeats, 0.25);

  const hum = humanizeNotes(q, 0.02, 10, 42);
  assert.notEqual(hum[0].startBeat, q[0].startBeat);
  assert.ok(hum[0].velocity >= 15 && hum[0].velocity <= 127);

  const evenStep = getStepTimeWithSwing(2, 120, 0.5);
  const oddStep = getStepTimeWithSwing(3, 120, 0.5);
  assert.ok(oddStep - evenStep > 0.125);
});

test('MIDI file codec round-trip preserves notes and BPM', () => {
  const notes = [
    { id: 'a', pitch: 60, startBeat: 0, durationBeats: 1, velocity: 100 },
    { id: 'b', pitch: 67, startBeat: 1.5, durationBeats: 0.5, velocity: 92 },
  ];
  const encoded = encodeMidiFile(notes, 138, 'Test Track');
  const decoded = decodeMidiFile(encoded);
  assert.equal(decoded.bpm, 138);
  assert.equal(decoded.notes.length, 2);
  assert.equal(decoded.notes[0].pitch, 60);
  assert.equal(decoded.notes[1].pitch, 67);
  assert.equal(decoded.notes[1].startBeat, 1.5);
});

test('WAV encoder supports 16-bit and 24-bit PCM headers and waveform peaks', () => {
  const left = new Float32Array([0, 0.5, -0.5, 1, -1]);
  const right = new Float32Array([0, 0.25, -0.25, 0.8, -0.8]);

  const wav16 = encodeWavBuffer(left, right, 48000, 16);
  assert.equal(String.fromCharCode(...wav16.slice(0, 4)), 'RIFF');
  assert.equal(wav16.length, 44 + 5 * 2 * 2);

  const wav24 = encodeWavBuffer(left, right, 96000, 24);
  assert.equal(wav24.length, 44 + 5 * 2 * 3);

  const peaks = computeWaveformPeaks(left, 2);
  assert.equal(peaks.length, 2);
  assert.ok(peaks[1] >= 0.5);
});

import {
  applyMidSideWidth,
  computeEq8TotalResponseDb,
  computeFormantShiftFreqs,
  createDeEsserState,
  createGateState,
  createLimiterState,
  createPitchShifterState,
  createTransientState,
  detectPitchHz,
  extractEq8Bands,
  makeSaturationTransferCurve,
  mergeSelectedClipsPure,
  nearestChromaticTargetRatio,
  normalizeProjectState,
  processDeEsserStereo,
  processExpanderStereo,
  processGateStereo,
  processGranularPitchShiftStereo,
  processLimiterLookaheadStereo,
  processTransientStereo,
  sampleAutomationValue,
} from './dsp';
import {
  computeAutoScrollTop,
  computeTwoFingerTransform,
  moveMidiNote,
  moveSelectedMidiNotes,
  resizeMidiNote,
  resizeSelectedMidiNotes,
  selectNotesInRect,
  snapBeatValue,
  splitMidiNoteAtBeat,
  trimLeftMidiNote,
  updateMidiNoteVelocity,
  updateSelectedNotesVelocity,
  volumeToDbLabel,
} from './pianoRollLogic';

test('Studio catalogs & templates contain all instruments, 26 effects, and free kits', () => {
  assert.ok(INSTRUMENTS.length >= 64, `Expected >= 64 instruments, got ${INSTRUMENTS.length}`);
  assert.ok(EFFECT_CATALOG.length >= 26);
  assert.ok(DRUM_KITS.length >= 5);
  assert.ok(PROJECT_TEMPLATES.length >= 5);

  const proj = createProjectFromTemplate('tpl-trap');
  assert.equal(proj.bpm, 140);
  assert.ok(proj.tracks.length >= 4);
  assert.ok(proj.clips.length >= 4);
  const fx = createEffectInstance('auto-pitch');
  assert.equal(fx.type, 'auto-pitch');
  assert.equal(fx.enabled, true);

  // Legacy project normalization backfills busVolumes/busMutes, step fields, and synth timbre safely
  const legacy = { ...proj };
  delete legacy.busVolumes;
  delete legacy.busMutes;
  const normalized = normalizeProjectState(legacy);
  assert.equal(normalized.busVolumes?.drums, 1);
  assert.equal(normalized.busMutes?.vocals, false);
  assert.equal(normalized.tracks[0].synthCutoff, 4800);
  assert.equal(normalized.patterns[0].lanes[0].steps[0].probability, 100);
  assert.equal(normalized.patterns[0].lanes[0].steps[0].rollCount, 1);
});

test('DSP: Mid/Side stereo widener & formant shifter compute real transformations', () => {
  const l = new Float32Array([0.8, 0.8, 0.8]);
  const r = new Float32Array([-0.4, -0.4, -0.4]);

  // width = 0% collapses stereo difference to pure mono
  const mono = applyMidSideWidth(l, r, 0);
  assert.ok(Math.abs(mono.left[0] - mono.right[0]) < 1e-6);
  assert.ok(Math.abs(mono.left[0] - 0.2) < 1e-6);

  // monoCheck collapses stereo difference to mono even when width = 180%
  const monoChk = applyMidSideWidth(l, r, 180, 0, true);
  assert.ok(Math.abs(monoChk.left[0] - monoChk.right[0]) < 1e-6);

  // width = 200% doubles Side energy
  const wide = applyMidSideWidth(l, r, 200);
  assert.ok(Math.abs(wide.left[0] - wide.right[0]) > Math.abs(l[0] - r[0]) * 1.9);

  // Formant shift moves F1/F2/F3 upward cleanly
  const [f1Up, f2Up] = computeFormantShiftFreqs(12);
  const [f1Zero, f2Zero] = computeFormantShiftFreqs(0);
  assert.ok(f1Up > f1Zero && f2Up > f2Zero);
});

test('DSP: 8-Band Parametric EQ extraction & biquad response calculation', () => {
  const bands = extractEq8Bands({ lowGain: 6, midFreq: 1000, midGain: -6, highGain: 4 });
  assert.equal(bands.length, 8);
  assert.equal(bands[1].gain, 6);
  assert.equal(bands[3].freq, 1000);
  assert.equal(bands[3].gain, -6);
  assert.equal(bands[6].gain, 4);

  const lowDb = computeEq8TotalResponseDb(bands, 80, 48000);
  const midDb = computeEq8TotalResponseDb(bands, 1000, 48000);
  const highDb = computeEq8TotalResponseDb(bands, 12000, 48000);
  assert.ok(lowDb > 2.5, `Expected low boost > 2.5dB, got ${lowDb}`);
  assert.ok(midDb < -3.5, `Expected 1kHz cut < -3.5dB, got ${midDb}`);
  assert.ok(highDb > 1.5, `Expected high boost > 1.5dB, got ${highDb}`);
});

test('DSP: De-Esser, Lookahead Limiter, and Saturation transfer curve', () => {
  const sr = 48000;
  const sib = new Float32Array(2048);
  for (let i = 0; i < sib.length; i++) {
    sib[i] = 0.7 * Math.sin((2 * Math.PI * 6500 * i) / sr);
  }
  const outL = new Float32Array(2048);
  const outR = new Float32Array(2048);
  const deState = createDeEsserState();
  const red = processDeEsserStereo(sib, sib, outL, outR, sr, 6500, -24, 12, 2, 50, deState);
  assert.ok(red > 1, `Expected sibilance gain reduction > 1dB, got ${red}`);
  assert.ok(Math.abs(outL[1900]) < Math.abs(sib[1900]) * 0.8);

  // Lookahead limiter keeps peaks under ceiling
  const loud = new Float32Array(2048).fill(1.5);
  const limState = createLimiterState(1024);
  const limRed = processLimiterLookaheadStereo(
    loud,
    loud,
    outL,
    outR,
    sr,
    0,
    -6,
    -0.5,
    50,
    3,
    true,
    0,
    limState
  );
  assert.ok(limRed > 3, `Expected limiter GR > 3dB, got ${limRed}`);
  const ceilingLin = Math.pow(10, -0.5 / 20);
  assert.ok(Math.abs(outL[1800]) <= ceilingLin + 0.002, 'Limiter strictly obeys ceiling');

  // Saturation curve shape differs smoothly by mode
  const tape = makeSaturationTransferCurve(0, 50);
  const quant = makeSaturationTransferCurve(4, 80);
  assert.equal(tape.length, 1024);
  assert.notEqual(tape[600], quant[600]);
});

test('DSP: Noise Gate, Expander, and Transient Shaper respond dynamically to signal envelopes', () => {
  const sr = 48000;
  const quiet = new Float32Array(2048).fill(0.002); // ~ -54dB
  const loud = new Float32Array(2048).fill(0.5); // ~ -6dB
  const outL = new Float32Array(2048);
  const outR = new Float32Array(2048);

  const gateSt = createGateState();
  processGateStereo(quiet, quiet, outL, outR, sr, -30, 0.9, gateSt);
  assert.ok(Math.abs(outL[2000]) < Math.abs(quiet[2000]) * 0.5, 'Gate attenuates quiet signal below threshold');

  processGateStereo(loud, loud, outL, outR, sr, -30, 0.9, gateSt);
  assert.ok(Math.abs(outL[2000]) > 0.45, 'Gate opens for loud signal above threshold');

  const expSt = { env: 0 };
  processExpanderStereo(quiet, quiet, outL, outR, sr, -25, 0.8, expSt);
  assert.ok(Math.abs(outL[2000]) < Math.abs(quiet[2000]) * 0.25, 'Expander reduces low-level floor');

  const trSt = createTransientState();
  const burst = new Float32Array(2048);
  burst.fill(0.05, 0, 1000);
  burst.fill(0.6, 1000, 1060);
  burst.fill(0.05, 1060, 2048);
  processTransientStereo(burst, burst, outL, outR, sr, 10, -4, trSt);
  assert.ok(outL[1040] > burst[1040] * 1.15, 'Transient shaper boosts sharp attack');
});

test('DSP: Pitch detection, chromatic correction, granular pitch shift, and automation sampling', () => {
  const sr = 48000;
  const freq = 220; // A3
  const buf = new Float32Array(2048);
  for (let i = 0; i < buf.length; i++) {
    buf[i] = 0.5 * Math.sin((2 * Math.PI * freq * i) / sr);
  }
  const detected = detectPitchHz(buf, sr);
  assert.ok(detected !== null && Math.abs(detected - 220) < 3, `Detected ${detected}Hz near 220Hz`);

  // Slightly sharp A3 (225Hz) corrects downward toward 220Hz (< 1 ratio)
  const ratio = nearestChromaticTargetRatio(225, 1.0, 0);
  assert.ok(ratio < 1.0 && ratio > 0.95);

  const shifterSt = createPitchShifterState(4096);
  const outL = new Float32Array(2048);
  const outR = new Float32Array(2048);
  processGranularPitchShiftStereo(buf, buf, outL, outR, Math.pow(2, 5 / 12), 1, shifterSt);
  let energy = 0;
  for (let i = 512; i < outL.length; i++) energy += outL[i] * outL[i];
  assert.ok(energy > 1, 'Granular pitch shifter outputs coherent shifted audio');

  const sampledAuto = sampleAutomationValue([{ beat: 0, value: 0.2 }, { beat: 4, value: 1.0 }], 2);
  assert.ok(Math.abs(sampledAuto - 0.6) < 1e-9, `Expected ~0.6, got ${sampledAuto}`);
});

test('Playlist & Piano Roll logic: clip merge, left trim, multi-select batch move/resize/marquee', () => {
  const proj = createProjectFromTemplate('tpl-trap');
  const keysClips = proj.clips.filter((c) => c.trackId === 'trk-keys');
  const merged = mergeSelectedClipsPure(proj.clips, new Set(keysClips.map((c) => c.id)));
  const newKeysClips = merged.filter((c) => c.trackId === 'trk-keys');
  assert.equal(newKeysClips.length, 1);
  assert.equal(newKeysClips[0].durationBeats, 8);
  assert.equal(newKeysClips[0].notes?.length, keysClips[0].notes!.length + keysClips[1].notes!.length);

  const notes = [
    { id: 'n1', pitch: 60, startBeat: 1, durationBeats: 2, velocity: 100 },
    { id: 'n2', pitch: 64, startBeat: 3, durationBeats: 1, velocity: 90 },
  ];
  assert.equal(snapBeatValue(0.61, '1/16', true), 0.5);

  const moved = moveMidiNote(notes, 'n1', 62, 1.5, 36, 84);
  assert.equal(moved[0].pitch, 62);
  assert.equal(moved[0].startBeat, 1.5);

  const leftTrimmed = trimLeftMidiNote(moved, 'n1', 2.0, 0.25);
  assert.equal(leftTrimmed[0].startBeat, 2.0);
  assert.equal(leftTrimmed[0].durationBeats, 1.5);

  const batchMoved = moveSelectedMidiNotes(leftTrimmed, new Set(['n1', 'n2']), 1, 0.5, 36, 84);
  assert.equal(batchMoved[0].pitch, 63);
  assert.equal(batchMoved[1].startBeat, 3.5);

  const batchResized = resizeSelectedMidiNotes(batchMoved, new Set(['n1', 'n2']), 0.5, 0.25);
  assert.equal(batchResized[0].durationBeats, 2.0);
  assert.equal(batchResized[1].durationBeats, 1.5);

  const batchVel = updateSelectedNotesVelocity(batchResized, new Set(['n1', 'n2']), 115);
  assert.equal(batchVel[0].velocity, 115);
  assert.equal(batchVel[1].velocity, 115);

  const resized = resizeMidiNote(notes, 'n1', 2.25, 0.125);
  assert.equal(resized[0].durationBeats, 2.25);
  const velUpdated = updateMidiNoteVelocity(resized, 'n1', 120);
  assert.equal(velUpdated[0].velocity, 120);

  const selected = selectNotesInRect(notes, 0.5, 3.5, 59, 65);
  assert.equal(selected.length, 2);

  // Notes around C4 (60) should scroll near middle of C2(36)..C6(84), not stuck at top (0)
  const scrollTop = computeAutoScrollTop(notes, 36, 84, 22, 320);
  assert.ok(scrollTop > 200, `Expected centered auto-scroll > 200px, got ${scrollTop}`);

  // Split tool logic divides note cleanly at beat inside bounds
  const split = splitMidiNoteAtBeat(notes, 'n1', 2.0, 0.125, () => 'n1-right');
  assert.equal(split.length, 3);
  assert.equal(split[0].startBeat, 1);
  assert.equal(split[0].durationBeats, 1);
  assert.equal(split[1].id, 'n1-right');
  assert.equal(split[1].startBeat, 2);
  assert.equal(split[1].durationBeats, 1);

  // Too close to edge -> unchanged
  const splitNoOp = splitMidiNoteAtBeat(notes, 'n1', 1.01, 0.125);
  assert.equal(splitNoOp.length, 2);

  // Volume dB readout formatting
  assert.equal(volumeToDbLabel(1), '0.0 dB');
  assert.equal(volumeToDbLabel(0), '-∞ dB');
  assert.ok(volumeToDbLabel(0.5).startsWith('-6.'));

  // Two-finger independent X/Y scaling & pan delta
  const tf = computeTwoFingerTransform(
    { dx: 100, dy: 80, midX: 200, midY: 150 },
    { dx: 120, dy: 80, midX: 185, midY: 162 }
  );
  assert.ok(Math.abs(tf.scaleX - 1.2) < 1e-6);
  assert.equal(tf.scaleY, 1);
  assert.equal(tf.panDeltaX, 15);
  assert.equal(tf.panDeltaY, -12);
});

import {
  classifyViewportLayout,
  computePianoGridDimensions,
  requestLandscapeOrientationLock,
  shouldShowLandscapeGate,
} from './viewportLayout';

test('Viewport layout classifier & Piano Roll grid dimension math handle Portrait & Landscape phones', () => {
  // Portrait phones
  const p390 = classifyViewportLayout(390, 844);
  assert.equal(p390.orientation, 'portrait');
  assert.equal(p390.layoutMode, 'portrait-mobile');
  assert.equal(p390.isPortraitMobile, true);
  assert.equal(p390.isCompactLandscape, false);
  assert.equal(p390.isSmallLandscape, false);
  assert.equal(shouldShowLandscapeGate(p390, false), true);
  assert.equal(shouldShowLandscapeGate(p390, true), false);

  const p412 = classifyViewportLayout(412, 915);
  assert.equal(p412.orientation, 'portrait');
  assert.equal(p412.layoutMode, 'portrait-mobile');

  // Small Landscape phones (640x360)
  const s640 = classifyViewportLayout(640, 360);
  assert.equal(s640.orientation, 'landscape');
  assert.equal(s640.layoutMode, 'compact-landscape');
  assert.equal(s640.isCompactLandscape, true);
  assert.equal(s640.isSmallLandscape, true);
  assert.equal(s640.recommendedPianoRowHeight, 20);
  assert.equal(shouldShowLandscapeGate(s640, false), false);

  // Landscape phones
  const l844 = classifyViewportLayout(844, 390);
  assert.equal(l844.orientation, 'landscape');
  assert.equal(l844.layoutMode, 'compact-landscape');
  assert.equal(l844.isCompactLandscape, true);
  assert.equal(l844.isSmallLandscape, false);
  assert.equal(l844.recommendedPianoRowHeight, 22);

  const l915 = classifyViewportLayout(915, 412);
  assert.equal(l915.orientation, 'landscape');
  assert.equal(l915.layoutMode, 'compact-landscape');
  assert.equal(l915.isCompactLandscape, true);

  // Desktop
  const d = classifyViewportLayout(1440, 900);
  assert.equal(d.orientation, 'landscape');
  assert.equal(d.layoutMode, 'desktop');
  assert.equal(d.isCompactLandscape, false);
  assert.equal(d.isSmallLandscape, false);

  // Piano Roll horizontal fill in wide landscape
  const dims = computePianoGridDimensions(4, 116, 760);
  assert.equal(dims.gridWidthPx, 760);
  assert.equal(dims.displayBeats, 7);

  // When clip is wider than viewport, preserve clip width
  const wideClip = computePianoGridDimensions(16, 116, 760);
  assert.equal(wideClip.gridWidthPx, 1856);
  assert.equal(wideClip.displayBeats, 16);
});

test('requestLandscapeOrientationLock requests fullscreen before screen.orientation.lock and handles fallbacks', async () => {
  const order: string[] = [];
  const res1 = await requestLandscapeOrientationLock(
    {
      fullscreenElement: null,
      documentElement: {
        requestFullscreen: async () => {
          order.push('fullscreen');
        },
      },
    },
    {
      orientation: {
        lock: async (mode: string) => {
          order.push(`lock:${mode}`);
        },
      },
    }
  );
  assert.deepEqual(order, ['fullscreen', 'lock:landscape']);
  assert.equal(res1.ok, true);
  assert.equal(res1.fullscreenEntered, true);

  // Even when requestFullscreen rejects (e.g. PWA standalone), orientation.lock fallback still runs
  const res2 = await requestLandscapeOrientationLock(
    {
      fullscreenElement: null,
      documentElement: {
        requestFullscreen: async () => {
          throw new Error('Fullscreen blocked');
        },
      },
    },
    {
      orientation: {
        lock: async (mode: string) => {
          if (mode === 'landscape') throw new Error('Try primary');
        },
      },
    }
  );
  assert.equal(res2.ok, true);
  assert.equal(res2.fullscreenEntered, false);

  // When both landscape and landscape-primary reject, reports failure cleanly
  const res3 = await requestLandscapeOrientationLock(
    { fullscreenElement: null, documentElement: {} },
    {
      orientation: {
        lock: async () => {
          throw new Error('Auto-rotate disabled');
        },
      },
    }
  );
  assert.equal(res3.ok, false);
  assert.equal(res3.reason, 'denied');
});

test('createBlankProject initializes 100% empty session with unity 0.0 dB volumes and zero effects', () => {
  const blank = createBlankProject('Blank Session');
  assert.equal(blank.name, 'Blank Session');
  assert.equal(blank.tracks.length, 0);
  assert.equal(blank.clips.length, 0);
  assert.equal(blank.patterns.length, 0);
  assert.equal(blank.masterEffects.length, 0);
  assert.equal(blank.masterVolume, 1);
  assert.equal(blank.sendReverbVolume, 0);
  assert.equal(blank.sendDelayVolume, 0);
  assert.deepEqual(blank.busVolumes, {
    drums: 1,
    vocals: 1,
    guitars: 1,
    fx: 1,
    music: 1,
  });
  assert.deepEqual(blank.busEffects, {
    drums: [],
    vocals: [],
    guitars: [],
    fx: [],
    music: [],
  });
});

test('All 27 effects belong to one of the 6 studio categories', () => {
  assert.equal(EFFECT_CATALOG.length, 27);
  assert.equal(EFFECT_CATEGORIES.length, 6);
  const validIds = new Set(EFFECT_CATEGORIES.map((c) => c.id));
  for (const fx of EFFECT_CATALOG) {
    assert.ok(validIds.has(fx.category), `Effect ${fx.type} has invalid category ${fx.category}`);
  }
  // Ensure every category has at least 2 effects
  for (const cat of EFFECT_CATEGORIES) {
    const count = EFFECT_CATALOG.filter((f) => f.category === cat.id).length;
    assert.ok(count >= 2, `Category ${cat.id} should have at least 2 effects, got ${count}`);
  }
});

test('validateAudioFile validates supported extensions and rejects invalid or empty files', () => {
  for (const ext of ['wav', 'mp3', 'ogg', 'm4a', 'flac']) {
    const res = validateAudioFile({ name: `beat.${ext}`, size: 4096, type: '' });
    assert.equal(res.valid, true, `Should accept .${ext}`);
  }
  const badExt = validateAudioFile({ name: 'notes.txt', size: 1200, type: 'text/plain' });
  assert.equal(badExt.valid, false);
  const emptyFile = validateAudioFile({ name: 'empty.wav', size: 0, type: 'audio/wav' });
  assert.equal(emptyFile.valid, false);
});

test('waveformCache computes accurate min/max peaks across zoom levels and clip offsets', () => {
  const sr = 48000;
  const totalSamples = sr * 2; // 2 seconds
  const ch = new Float32Array(totalSamples);
  // First second: low amplitude 0.2; Second second: high amplitude 0.9
  for (let i = 0; i < totalSamples; i++) {
    ch[i] = (i < sr ? 0.2 : 0.9) * Math.sin((2 * Math.PI * 100 * i) / sr);
  }
  const asset = {
    id: 'test-wave-asset',
    name: 'Test Wave',
    sampleRate: sr,
    channels: [ch, ch],
    durationSec: 2,
    peaks: [],
    createdAt: Date.now(),
  };

  clearWaveformCacheEntry(asset.id);
  const pyramid = getOrBuildWaveformPyramid(asset);
  assert.ok(pyramid);
  assert.equal(pyramid.sampleRate, sr);
  assert.ok(pyramid.levels.length === 4);

  // Full 2s window into 100 pixels -> first half ~0.2, second half ~0.9
  const fullWin = computeMinMaxWaveformForWindow(asset, 0, 2, 100);
  assert.equal(fullWin.mins.length, 100);
  assert.equal(fullWin.maxs.length, 100);
  assert.ok(fullWin.maxs[10] < 0.3, `Expected ~0.2 in first half, got ${fullWin.maxs[10]}`);
  assert.ok(fullWin.maxs[80] > 0.8, `Expected ~0.9 in second half, got ${fullWin.maxs[80]}`);

  // Zoomed-in split second half (offset = 1.0s, duration = 0.5s) -> all pixels ~0.9
  const splitWin = computeMinMaxWaveformForWindow(asset, 1.0, 0.5, 60);
  assert.ok(splitWin.maxs[25] > 0.8, `Expected split offset window ~0.9, got ${splitWin.maxs[25]}`);
  assert.ok(splitWin.mins[25] < -0.8, `Expected negative peak ~-0.9, got ${splitWin.mins[25]}`);
});

test('resolveWorkspaceTabRoute redirects legacy samples route cleanly to library (Sounds)', () => {
  assert.equal(resolveWorkspaceTabRoute('samples'), 'library');
  assert.equal(resolveWorkspaceTabRoute('#samples'), 'library');
  assert.equal(resolveWorkspaceTabRoute('SAMPLES'), 'library');
  assert.equal(resolveWorkspaceTabRoute('library'), 'library');
  assert.equal(resolveWorkspaceTabRoute('mixer'), 'mixer');
  assert.equal(resolveWorkspaceTabRoute(''), 'dashboard');
  assert.equal(resolveWorkspaceTabRoute('unknown-tab'), 'dashboard');
});



