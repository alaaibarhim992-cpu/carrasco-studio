import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeProjectState } from './dsp';
import {
  createBlankProject,
  createProjectFromTemplate,
  DRUM_KITS,
  insertMelodicLoopIntoProject,
  MELODIC_LOOPS,
} from './presets';
import { resolveInstrumentId } from './instruments/registry';
import { ProjectState } from './types';

test('DRUM_KITS: all 5 kits specify v2 per-lane voice models with genuine Shaabi hand percussion', () => {
  assert.equal(DRUM_KITS.length, 5);
  for (const kit of DRUM_KITS) {
    assert.equal(kit.kitVoiceVersion, 2, `${kit.id} should be kitVoiceVersion 2`);
    assert.ok(kit.lanes.length >= 5, `${kit.id} should have >= 5 lanes`);
    for (const lane of kit.lanes) {
      assert.ok(lane.voice, `${kit.id}/${lane.id} missing voice definition`);
      assert.ok(lane.voice.method.length > 0, `${kit.id}/${lane.id} missing voice.method`);
    }
  }

  const shaabi = DRUM_KITS.find((k) => k.id === 'kit-shaabi');
  assert.ok(shaabi);
  assert.equal(shaabi.lanes.find((l) => l.name === 'Darbuka Tak')?.voice?.method, 'darbuka-tak');
  assert.equal(shaabi.lanes.find((l) => l.name === 'Sagat 16th')?.voice?.method, 'sagat');
  assert.equal(shaabi.lanes.find((l) => l.name === 'Tabla Roll')?.voice?.method, 'tabla-roll');

  const rnb = DRUM_KITS.find((k) => k.id === 'kit-rnb');
  assert.ok(rnb);
  assert.equal(rnb.lanes.find((l) => l.name === 'Shaker Perc')?.voice?.method, 'shaker');
});

test('Pattern normalization preserves v1 legacy patterns untouched while keeping v2 kit voices', () => {
  const base = createProjectFromTemplate('tpl-shaabi');
  assert.equal(base.patterns[0].kitId, 'kit-shaabi');
  assert.equal(base.patterns[0].kitVoiceVersion, 2);
  assert.equal(base.patterns[0].lanes[2].voice?.method, 'darbuka-tak');

  // Cloned pattern does not mutate catalog singleton
  base.patterns[0].lanes[0].voice!.startHz = 999;
  assert.notEqual(DRUM_KITS[2].lanes[0].voice?.startHz, 999);

  // Legacy saved project without kitVoiceVersion or lane.voice must remain v1 (never auto-upgraded)
  const legacySaved: ProjectState = {
    ...base,
    patterns: [
      {
        id: 'legacy-pat-1',
        name: 'Old Trap Beat',
        stepsCount: 16,
        lanes: base.patterns[0].lanes.map((l) => {
          const copy = { ...l };
          delete copy.voice;
          return copy;
        }),
      },
    ],
  };
  const normalized = normalizeProjectState(legacySaved);
  assert.equal(normalized.patterns[0].kitVoiceVersion, undefined);
  assert.equal(normalized.patterns[0].lanes[0].voice, undefined);
});

test('MELODIC_LOOPS use canonical instrument IDs and Cairo Oud & Pluck maps primarily to oud', () => {
  const expected: Record<string, string> = {
    'loop-hijaz-keys': 'grand-piano',
    'loop-drill-808': '808-sub',
    'loop-oud-pluck': 'oud',
    'loop-rnb-ep': 'electric-piano',
  };
  for (const loop of MELODIC_LOOPS) {
    assert.equal(loop.instrument, expected[loop.id], `${loop.id} should use canonical ID`);
    assert.equal(resolveInstrumentId(loop.instrument), loop.instrument);
  }
  const oudLoop = MELODIC_LOOPS.find((l) => l.id === 'loop-oud-pluck');
  assert.ok(oudLoop);
  assert.equal(oudLoop.instrument, 'oud');
  assert.equal(oudLoop.optionalLayerInstrument, 'plucks');
});

test('insertMelodicLoopIntoProject never overwrites existing track instruments and adds new tracks when missing', () => {
  const initial = createBlankProject('Loop Safety Test');
  initial.tracks = [
    {
      id: 'trk-piano',
      name: 'Piano Main',
      type: 'midi',
      color: '#7C3AED',
      instrument: 'grand-piano',
      volume: 0.9,
      pan: 0,
      mute: false,
      solo: false,
      armed: false,
      inputGain: 1,
      directMonitor: false,
      sendReverb: 0.1,
      sendDelay: 0,
      busTarget: 'music',
      effects: [],
      takes: [],
      compRegions: [],
    },
    {
      id: 'trk-drum',
      name: 'Drums',
      type: 'drum',
      color: '#14D8C0',
      instrument: 'drum-kit',
      volume: 0.9,
      pan: 0,
      mute: false,
      solo: false,
      armed: false,
      inputGain: 1,
      directMonitor: false,
      sendReverb: 0,
      sendDelay: 0,
      busTarget: 'drums',
      effects: [],
      takes: [],
      compRegions: [],
    },
    {
      id: 'trk-audio',
      name: 'Lead Vocal',
      type: 'audio',
      color: '#F43F5E',
      instrument: 'grand-piano',
      volume: 0.85,
      pan: 0,
      mute: false,
      solo: false,
      armed: false,
      inputGain: 1,
      directMonitor: false,
      sendReverb: 0.2,
      sendDelay: 0,
      busTarget: 'vocals',
      effects: [],
      takes: [],
      compRegions: [],
    },
  ];
  initial.clips = [
    {
      id: 'clip-existing-piano',
      trackId: 'trk-piano',
      name: 'Existing Chords',
      type: 'midi',
      startBeat: 0,
      durationBeats: 8,
      color: '#7C3AED',
      notes: [{ id: 'n1', pitch: 60, startBeat: 0, durationBeats: 2, velocity: 100 }],
    },
  ];

  // Insert 808 loop -> must NOT touch piano, drum, or audio tracks; must create a new 808-sub track
  const after808 = insertMelodicLoopIntoProject(initial, 'loop-drill-808');
  assert.equal(after808.tracks.length, 4);
  assert.equal(after808.tracks[0].instrument, 'grand-piano');
  assert.equal(after808.tracks[1].instrument, 'drum-kit');
  assert.equal(after808.tracks[2].type, 'audio');
  assert.equal(after808.tracks[3].type, 'midi');
  assert.equal(after808.tracks[3].instrument, '808-sub');
  const clip808 = after808.clips.find((c) => c.trackId === after808.tracks[3].id);
  assert.ok(clip808);
  assert.equal(clip808.startBeat, 0);
  // Existing piano clip stays untouched
  assert.deepEqual(after808.clips[0], initial.clips[0]);

  // Insert Hijaz Keys (grand-piano) -> reuses trk-piano WITHOUT moving existing clip, appends at beat 8
  const afterKeys = insertMelodicLoopIntoProject(after808, 'loop-hijaz-keys');
  assert.equal(afterKeys.tracks.length, 4);
  const appendedKeysClip = afterKeys.clips[afterKeys.clips.length - 1];
  assert.equal(appendedKeysClip.trackId, 'trk-piano');
  assert.equal(appendedKeysClip.startBeat, 8);
  assert.deepEqual(afterKeys.clips[0], initial.clips[0]);

  // Insert Cairo Oud & Pluck (default) -> creates canonical 'oud' track only
  const afterOud = insertMelodicLoopIntoProject(afterKeys, 'loop-oud-pluck');
  assert.equal(afterOud.tracks.length, 5);
  assert.equal(afterOud.tracks[4].instrument, 'oud');

  // Insert with optional layer -> adds 'plucks' second track cleanly
  const afterOudLayered = insertMelodicLoopIntoProject(afterKeys, 'loop-oud-pluck', {
    includeOptionalLayer: true,
  });
  assert.equal(afterOudLayered.tracks.length, 6);
  assert.equal(afterOudLayered.tracks[4].instrument, 'oud');
  assert.equal(afterOudLayered.tracks[5].instrument, 'plucks');
});
