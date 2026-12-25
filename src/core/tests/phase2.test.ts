import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeProjectState } from '../dsp';
import { createBlankProject, createProjectFromTemplate } from '../presets';
import { CanonicalInstrumentId } from '../types';
import {
  applyControlPatchToSettings,
  getInstrumentControlDefaults,
  matchesInstrumentQuery,
  normalizeInstrumentSearchText,
  pushRecentInstrument,
  readFavoriteInstruments,
  readRecentInstruments,
  resolveInstrumentControls,
  StorageLike,
  toggleFavoriteInstrument,
} from '../instruments/discovery';
import { getInstrumentIconSignature, INSTRUMENT_ICON_DEFS } from '../instruments/iconData';
import { createInstrumentPatch, INSTRUMENT_CATEGORIES, INSTRUMENT_REGISTRY } from '../instruments/registry';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

test('Every instrument in INSTRUMENT_REGISTRY (66) has a unique geometric SVG icon signature', () => {
  assert.equal(INSTRUMENT_REGISTRY.length, 66);
  const signatures = new Set<string>();

  for (const def of INSTRUMENT_REGISTRY) {
    const primitives = INSTRUMENT_ICON_DEFS[def.id];
    assert.ok(Array.isArray(primitives) && primitives.length > 0, `Missing icon primitives for ${def.id}`);
    assert.equal(def.iconKey, def.id);
    const sig = getInstrumentIconSignature(def.id);
    assert.ok(sig.length > 0, `Empty icon signature for ${def.id}`);
    assert.ok(!signatures.has(sig), `Duplicate SVG icon signature detected for ${def.id}`);
    signatures.add(sig);
  }

  assert.equal(signatures.size, 66);
});

test('Arabic and English search normalization handles tashkeel, hamza, taa marbuta, and category matching', () => {
  assert.equal(normalizeInstrumentSearchText('بِيَانُو جْرَانْد'), 'بيانو جراند');
  assert.equal(normalizeInstrumentSearchText('أُورْجْ كَنَائِسِي'), 'اورج كنايسي');
  assert.equal(normalizeInstrumentSearchText('طَبْلَةٌ شَرْقِيَّة'), 'طبله شرقيه');
  assert.equal(normalizeInstrumentSearchText('نَاى'), 'ناي');

  const grandPiano = INSTRUMENT_REGISTRY.find((d) => d.id === 'grand-piano')!;
  const pipeOrgan = INSTRUMENT_REGISTRY.find((d) => d.id === 'pipe-organ')!;
  const tabla = INSTRUMENT_REGISTRY.find((d) => d.id === 'tabla')!;
  const sax = INSTRUMENT_REGISTRY.find((d) => d.id === 'saxophone')!;
  const trumpet = INSTRUMENT_REGISTRY.find((d) => d.id === 'trumpet')!;
  const oud = INSTRUMENT_REGISTRY.find((d) => d.id === 'oud')!;

  assert.ok(matchesInstrumentQuery(grandPiano, 'بيانو'));
  assert.ok(matchesInstrumentQuery(grandPiano, 'بِيَانُو'));
  assert.ok(matchesInstrumentQuery(pipeOrgan, 'اورج'));
  assert.ok(matchesInstrumentQuery(pipeOrgan, 'أورج'));
  assert.ok(matchesInstrumentQuery(tabla, 'طبله'));
  assert.ok(matchesInstrumentQuery(tabla, 'طبلة'));
  assert.ok(matchesInstrumentQuery(sax, 'SAX'));
  assert.ok(matchesInstrumentQuery(oud, 'Oud'));
  assert.ok(matchesInstrumentQuery(oud, 'شرقيه'));
  assert.ok(matchesInstrumentQuery(trumpet, 'brass'));
  assert.ok(!matchesInstrumentQuery(trumpet, 'drum-kit-xyz'));
});

test('Category counts sum strictly to 66 instruments', () => {
  const sum = INSTRUMENT_CATEGORIES.reduce(
    (acc, cat) => acc + INSTRUMENT_REGISTRY.filter((d) => d.category === cat.id).length,
    0
  );
  assert.equal(sum, 66);
});

test('Favorites toggle and Recent MRU strip persist in storage with max 8 deduped entries', () => {
  const storage = createMemoryStorage();
  assert.deepEqual(readFavoriteInstruments(storage), []);
  assert.deepEqual(readRecentInstruments(storage), []);

  let favs = toggleFavoriteInstrument([], 'oud', storage);
  favs = toggleFavoriteInstrument(favs, 'grand-piano', storage);
  favs = toggleFavoriteInstrument(favs, 'piano', storage); // legacy ID resolves to grand-piano and removes it
  assert.deepEqual(favs, ['oud']);
  assert.deepEqual(readFavoriteInstruments(storage), ['oud']);

  favs = toggleFavoriteInstrument(favs, 'celesta', storage);
  assert.deepEqual(readFavoriteInstruments(storage), ['celesta', 'oud']);

  const sequence: CanonicalInstrumentId[] = [
    'grand-piano',
    'oud',
    'qanun',
    'ney',
    'tabla',
    'saxophone',
    'trumpet',
    'marimba',
    'violin',
    'oud', // moves 'oud' back to front without growing > 8
  ];
  let recent: CanonicalInstrumentId[] = [];
  for (const id of sequence) {
    recent = pushRecentInstrument(recent, id, storage);
  }
  assert.equal(recent.length, 8);
  assert.equal(recent[0], 'oud');
  assert.equal(new Set(recent).size, 8);
  assert.deepEqual(readRecentInstruments(storage), recent);
});

test('Instrument control defaults match patch defaults and normalizeProjectState preserves instrumentSettings', () => {
  for (const def of INSTRUMENT_REGISTRY) {
    const patch = createInstrumentPatch(def.id);
    const defaults = getInstrumentControlDefaults(def.id);
    assert.equal(defaults.cutoff, Math.round(patch.baseCutoffHz));
    assert.equal(defaults.volume, 1.0);
    assert.equal(defaults.reverbSend, 0);
    assert.ok(Math.abs(defaults.attack - Math.max(0.002, Math.min(1.5, def.defaultAttack))) < 1e-6);
    assert.ok(Math.abs(defaults.release - Math.max(0.02, Math.min(2.5, def.defaultRelease))) < 1e-6);
  }

  // Legacy/blank project stays clean without spurious instrumentSettings
  const blank = createBlankProject();
  const normalizedBlank = normalizeProjectState(blank);
  assert.equal(normalizedBlank.instrumentSettings, undefined);
  const blankControls = resolveInstrumentControls(normalizedBlank, 'grand-piano');
  assert.equal(blankControls.isModified, false);

  // Applying custom settings then resetting reverts cleanly to undefined
  const patched = applyControlPatchToSettings(
    undefined,
    { volume: 1.25, cutoff: 950, attack: 0.25, release: 0.9, reverbSend: 0.6 },
    'oud'
  );
  assert.ok(patched);
  assert.equal(patched?.volume, 1.25);
  assert.equal(patched?.cutoff, 950);
  assert.equal(patched?.reverbSend, 0.6);

  const proj = createProjectFromTemplate('tpl-pop');
  proj.instrumentSettings = { oud: patched };
  const normProj = normalizeProjectState(proj);
  const oudResolved = resolveInstrumentControls(normProj, 'oud');
  assert.equal(oudResolved.isModified, true);
  assert.equal(oudResolved.cutoff, 950);
  assert.equal(oudResolved.reverbSend, 0.6);

  // Resetting individual controls back to defaults removes entry
  const oudDefaults = getInstrumentControlDefaults('oud');
  const cleared = applyControlPatchToSettings(patched, oudDefaults, 'oud');
  assert.equal(cleared, undefined);
});
