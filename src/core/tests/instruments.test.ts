import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeProjectState } from '../dsp';
import { createProjectFromTemplate, INSTRUMENTS } from '../presets';
import { LegacyInstrumentId } from '../types';
import {
  clampMidiToInstrumentRange,
  createInstrumentPatch,
  DRUM_SAMPLER_PADS,
  getInstrumentDefinition,
  INSTRUMENT_CATEGORIES,
  INSTRUMENT_MIGRATION_MAP,
  INSTRUMENT_REGISTRY,
  resolveDrumPadForMidi,
  resolveInstrumentId,
} from '../instruments/registry';

test('Instrument registry covers >= 64 unique instruments across 8 studio categories', () => {
  assert.ok(INSTRUMENT_REGISTRY.length >= 64, `Got ${INSTRUMENT_REGISTRY.length}`);
  assert.equal(INSTRUMENTS.length, INSTRUMENT_REGISTRY.length);
  assert.equal(INSTRUMENT_CATEGORIES.length, 8);

  const ids = new Set<string>();
  for (const def of INSTRUMENT_REGISTRY) {
    assert.ok(!ids.has(def.id), `Duplicate instrument ID: ${def.id}`);
    ids.add(def.id);
    assert.ok(def.minMidi < def.maxMidi, `${def.id} has invalid MIDI range`);
    assert.ok(def.maxPolyphony >= 1);
    assert.ok(def.nameEn.length > 0 && def.nameAr.length > 0);
  }
});

test('Every instrument creates an independent patch instance (never shared by reference)', () => {
  for (const def of INSTRUMENT_REGISTRY) {
    const p1 = createInstrumentPatch(def.id);
    const p2 = createInstrumentPatch(def.id);
    assert.notEqual(p1, p2, `${def.id} returned shared patch reference`);
    p1.baseCutoffHz = 12345;
    assert.notEqual(p2.baseCutoffHz, 12345, `${def.id} patch mutation leaked to second instance`);
  }
});

test('Legacy instrument IDs migrate accurately without breaking saved projects', () => {
  const expected: Record<LegacyInstrumentId, string> = {
    piano: 'grand-piano',
    synth: 'analog-lead',
    '808': '808-sub',
    guitar: 'nylon-guitar',
    strings: 'string-ensemble',
    pads: 'velvet-pad',
    bells: 'fm-bell',
    orchestral: 'brass-section',
    'drum-sampler': 'drum-kit',
  };

  for (const [legacyId, canonicalId] of Object.entries(expected)) {
    assert.equal(INSTRUMENT_MIGRATION_MAP[legacyId as LegacyInstrumentId], canonicalId);
    assert.equal(resolveInstrumentId(legacyId), canonicalId);
    assert.equal(getInstrumentDefinition(legacyId).id, canonicalId);
  }

  // Simulate loading a legacy v1 project
  const legacyProject = createProjectFromTemplate('tpl-trap');
  legacyProject.tracks[0].instrument = 'drum-sampler';
  legacyProject.tracks[1].instrument = 'piano';
  legacyProject.tracks[2].instrument = '808';
  legacyProject.tracks[3].instrument = 'guitar';
  legacyProject.tracks[4].instrument = 'pads';
  legacyProject.tracks[5].instrument = 'orchestral';

  const migrated = normalizeProjectState(legacyProject);
  assert.equal(migrated.tracks[0].instrument, 'drum-kit');
  assert.equal(migrated.tracks[1].instrument, 'grand-piano');
  assert.equal(migrated.tracks[2].instrument, '808-sub');
  assert.equal(migrated.tracks[3].instrument, 'nylon-guitar');
  assert.equal(migrated.tracks[4].instrument, 'velvet-pad');
  assert.equal(migrated.tracks[5].instrument, 'brass-section');
});

test('Drum Sampler maps 8 independent pads (36, 38, 39, 42, 46, 45, 37, 49) with hi-hat choke group', () => {
  assert.equal(DRUM_SAMPLER_PADS.length, 8);
  const sampleTypes = new Set(DRUM_SAMPLER_PADS.map((p) => p.sampleType));
  assert.equal(sampleTypes.size, 8);

  const closedHat = resolveDrumPadForMidi(42);
  const openHat = resolveDrumPadForMidi(46);
  assert.equal(closedHat.sampleType, 'hihat');
  assert.equal(openHat.sampleType, 'openhat');
  assert.equal(closedHat.chokeGroup, 'hihat');
  assert.equal(openHat.chokeGroup, 'hihat');

  // MIDI range clamping stays inside bounds
  assert.equal(clampMidiToInstrumentRange('tuba', 100), getInstrumentDefinition('tuba').maxMidi);
  assert.equal(clampMidiToInstrumentRange('violin', 20), getInstrumentDefinition('violin').minMidi);
});
