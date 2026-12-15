import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFaderDragGain,
  faderRatioToGain,
  formatMixerDb,
  formatOutputTargetLabel,
  formatPanLabel,
  gainToFaderRatio,
  groupTracksForMixer,
  isBusAudibleInMix,
  isTrackAudibleInMix,
  MIXER_CLIP_THRESHOLD,
  MIXER_DESKTOP_DB_TICKS,
  MIXER_MAX_GAIN,
  stepFaderGainByWheel,
  stepPeakHoldTracker,
} from './mixerLogic';
import { reorderEffectChain } from './effectChainLogic';
import { createEffectInstance, createProjectFromTemplate } from './presets';
import { Track } from './types';

test('Mixer dB-tapered fader curve maps unity (0 dB) at 0.80 and +6 dB ceiling cleanly', () => {
  assert.equal(faderRatioToGain(0), 0);
  assert.ok(Math.abs(faderRatioToGain(0.8) - 1.0) < 0.002, '0.80 fader travel equals 0 dB (unity)');
  assert.ok(
    Math.abs(faderRatioToGain(1.0) - MIXER_MAX_GAIN) < 0.01,
    '1.00 fader travel reaches +6 dB headroom ceiling'
  );
  assert.ok(faderRatioToGain(0.5) < 0.3 && faderRatioToGain(0.5) > 0.15, '0.50 travel sits around -12 dB');

  // Round-trip consistency
  for (const ratio of [0.15, 0.35, 0.5, 0.8, 0.95, 1.0]) {
    const g = faderRatioToGain(ratio);
    const back = gainToFaderRatio(g);
    assert.ok(Math.abs(back - ratio) < 0.015, `Round-trip ratio ${ratio} -> ${g} -> ${back}`);
  }
});

test('Mixer LTR formatting for dB, Pan, and Output labels matches spec', () => {
  assert.equal(formatMixerDb(1.0), '0.0 dB');
  assert.equal(formatMixerDb(1.995), '+6.0 dB');
  assert.equal(formatMixerDb(0), '-∞ dB');
  assert.equal(formatMixerDb(0, false), '-∞');
  assert.equal(formatMixerDb(Math.pow(10, -12 / 20), false), '-12.0');
  assert.equal(formatMixerDb(Math.pow(10, -20.9 / 20)), '-20.9 dB');

  assert.equal(formatPanLabel(0), 'C');
  assert.equal(formatPanLabel(-0.5), 'L50');
  assert.equal(formatPanLabel(1), 'R100');

  assert.equal(formatOutputTargetLabel('drums'), 'Bus: Drums');
  assert.equal(formatOutputTargetLabel('guitars'), 'Bus: Guitars');
  assert.equal(formatOutputTargetLabel('fx'), 'Bus: FX');
  assert.equal(formatOutputTargetLabel('master'), 'Master');
});

test('Mixer Solo/Mute audibility handles multi-solo and bus mute/solo accurately', () => {
  const tracks: Pick<Track, 'id' | 'mute' | 'solo' | 'busTarget'>[] = [
    { id: 't1', mute: false, solo: false, busTarget: 'drums' },
    { id: 't2', mute: false, solo: true, busTarget: 'vocals' },
    { id: 't3', mute: false, solo: true, busTarget: 'guitars' },
    { id: 't4', mute: true, solo: true, busTarget: 'music' },
  ];

  assert.equal(isTrackAudibleInMix(tracks[0], tracks), false, 'Non-solo track muted when others are soloed');
  assert.equal(isTrackAudibleInMix(tracks[1], tracks), true, 'First solo track audible (multi-solo)');
  assert.equal(isTrackAudibleInMix(tracks[2], tracks), true, 'Second solo track audible (multi-solo)');
  assert.equal(isTrackAudibleInMix(tracks[3], tracks), false, 'Explicit Mute overrides Solo');

  // Bus Mute silences channel even if track soloed
  assert.equal(isTrackAudibleInMix(tracks[1], tracks, { vocals: true }, {}), false);

  // Bus Solo makes its child tracks audible without track-level solo
  const noTrackSolo: Pick<Track, 'id' | 'mute' | 'solo' | 'busTarget'>[] = [
    { id: 't1', mute: false, solo: false, busTarget: 'drums' },
    { id: 't2', mute: false, solo: false, busTarget: 'vocals' },
  ];
  assert.equal(isTrackAudibleInMix(noTrackSolo[0], noTrackSolo, {}, { drums: true }), true);
  assert.equal(isTrackAudibleInMix(noTrackSolo[1], noTrackSolo, {}, { drums: true }), false);
  assert.equal(isBusAudibleInMix('drums', noTrackSolo, {}, { drums: true }), true);
  assert.equal(isBusAudibleInMix('vocals', noTrackSolo, {}, { drums: true }), false);
});

test('Peak Hold decays after hold period and Clipping LED stays latched until cleared', () => {
  let state = stepPeakHoldTracker(undefined, 0.65, 2, 0.1);
  assert.equal(state.peakHold, 0.65);
  assert.equal(state.clipped, false);

  // Drop instant peak -> holds for 2 frames
  state = stepPeakHoldTracker(state, 0.1, 2, 0.1);
  assert.equal(state.peakHold, 0.65);
  state = stepPeakHoldTracker(state, 0.1, 2, 0.1);
  assert.equal(state.peakHold, 0.65);
  // 3rd frame decays
  state = stepPeakHoldTracker(state, 0.1, 2, 0.1);
  assert.equal(state.peakHold, 0.55);

  // Exceed 0 dBFS -> clips and stays latched even when signal drops to 0
  state = stepPeakHoldTracker(state, MIXER_CLIP_THRESHOLD + 0.05, 2, 0.1);
  assert.equal(state.clipped, true);
  state = stepPeakHoldTracker(state, 0, 2, 0.1);
  assert.equal(state.clipped, true, 'Clip LED must latch until manually reset');
});

test('Default template builds 6 tracks spanning group buses + Insert reorder updates chain order', () => {
  const proj = createProjectFromTemplate('tpl-trap');
  assert.equal(proj.tracks.length, 6);

  const groups = groupTracksForMixer(proj.tracks);
  assert.ok(groups.some((g) => g.key === 'drums'));
  assert.ok(groups.some((g) => g.key === 'vocals'));
  assert.ok(groups.some((g) => g.key === 'guitars'));
  assert.ok(groups.some((g) => g.key === 'fx'));
  assert.ok(groups.some((g) => g.key === 'music'));

  const chain = [
    createEffectInstance('parametric-eq'),
    createEffectInstance('compressor'),
    createEffectInstance('reverb'),
  ];
  const reordered = reorderEffectChain(chain, 0, 2);
  assert.deepEqual(
    reordered.map((e) => e.type),
    ['compressor', 'reverb', 'parametric-eq']
  );
});

test('Desktop Mixer dB ticks expose exact +6, 0, -6, -12, -24, -inf scale positions', () => {
  assert.deepEqual(
    MIXER_DESKTOP_DB_TICKS.map((t) => t.label),
    ['+6', '0', '-6', '-12', '-24', '-∞']
  );
  const tickMap = Object.fromEntries(MIXER_DESKTOP_DB_TICKS.map((t) => [t.label, t.ratio]));
  assert.ok(Math.abs(tickMap['0'] - 0.8) < 0.001);
  assert.ok(Math.abs(tickMap['-6'] - 0.6625) < 0.002);
  assert.ok(Math.abs(tickMap['-12'] - 0.525) < 0.002);
  assert.ok(Math.abs(tickMap['-24'] - 0.25) < 0.002);
  assert.equal(tickMap['-∞'], 0);
});

test('Desktop Mixer mouse wheel and Shift+drag fine-tuning adjust gain smoothly within bounds', () => {
  const up = stepFaderGainByWheel(1.0, -100, false);
  const upFine = stepFaderGainByWheel(1.0, -100, true);
  assert.ok(up > 1.0, 'Scrolling up raises gain above 0 dB');
  assert.ok(upFine > 1.0 && upFine < up, 'Fine wheel mode produces smaller increment');

  const down = stepFaderGainByWheel(1.0, 100, false);
  assert.ok(down < 1.0, 'Scrolling down lowers gain below 0 dB');

  // Shift+drag produces 0.2x movement compared to standard drag
  const normalDrag = computeFaderDragGain(0.8, 50, 400, false);
  const fineDrag = computeFaderDragGain(0.8, 50, 400, true);
  assert.ok(normalDrag > fineDrag && fineDrag > 1.0);
  const normalDeltaRatio = gainToFaderRatio(normalDrag) - 0.8;
  const fineDeltaRatio = gainToFaderRatio(fineDrag) - 0.8;
  assert.ok(Math.abs(fineDeltaRatio / normalDeltaRatio - 0.2) < 0.05);
});

