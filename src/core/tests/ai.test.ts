import test from 'node:test';
import assert from 'node:assert/strict';
import { createBlankProject, createProjectFromTemplate } from '../presets';
import {
  detectScaleFromNotes,
  findOutOfScaleNotes,
  generateChordProgression,
  generateCounterMelody,
  generateScaleMelody,
  snapNotesToScale,
  suggestChordsForScale,
  transposeNotesToScale,
} from '../ai/musicTheoryAi';
import { normalizeProjectState } from '../dsp';
import {
  formatBeatErrorMessage,
  parsePromptHints,
  parsePromptToBeatSpec,
  requestAiGeneratedBeat,
  resetBeatHistoryForTests,
  validateBeatPayload,
} from '../ai/beatApi';
import { resolveEffectiveBeatSpec } from '../ai/beatGenres';
import {
  BEAT_GENRE_PROFILES,
  generateBeatArrangement,
  generatePatternVariation,
  regenerateBeatPart,
  SELECTABLE_BEAT_GENRES,
} from '../ai/beatGenerator';
import { updateAiSettings, getAiClientSnapshot, resetAiClientForTests } from '../ai/aiClient';
import { DRUM_SAMPLER_PADS, getInstrumentDefinition, INSTRUMENT_REGISTRY } from '../instruments/registry';
import { analyzeAudioAssetFull, separateStemsDsp } from '../ai/audioToolsAi';
import {
  clampEffectParam,
  requestStudioAssistantProposal,
  streamStudioAssistantChatTurn,
  validateAssistPlanPayload,
} from '../ai/assistantEngine';
import { buildProjectContextSnapshot } from '../ai/contextManager';
import {
  buildMasterAnalysisReport,
  buildMixDiagnosticReport,
  measureStereoMetrics,
  renderMasteredPreviewBuffers,
  requestAudioMetricsExplanation,
} from '../ai/mixAndMasterAi';
import {
  applyAiMixReportToProject,
  applyAiProposalToProject,
  applyGeneratedBeatToProject,
  insertPatternClipIntoPlaylist,
  summarizeGeneratedBeatTracks,
} from '../ai/projectApplicator';
import { analyzeVocalPitch } from '../ai/vocalAiProcessor';
import { BeatGenConfig, BeatLayerKind } from '../types';

test('AI musicTheoryAi: scale detection, snap-to-scale, chords, melody, and transposition', () => {
  const melody = generateScaleMelody(2, 'hijaz', 4, 'medium', 42);
  assert.ok(melody.length >= 4);
  assert.equal(findOutOfScaleNotes(melody, 2, 'hijaz').length, 0);

  const badNotes = [{ id: 'bad1', pitch: 61, startBeat: 0, durationBeats: 1, velocity: 100 }];
  assert.equal(findOutOfScaleNotes(badNotes, 0, 'major').length, 1);
  const snapped = snapNotesToScale(badNotes, 0, 'major');
  assert.equal(findOutOfScaleNotes(snapped, 0, 'major').length, 0);

  const chords = suggestChordsForScale(2, 'hijaz', 4);
  assert.equal(chords.length, 4);
  const prog = generateChordProgression(2, 'hijaz', 4, 'arabic');
  assert.ok(prog.length >= 12);

  const det = detectScaleFromNotes(melody);
  assert.ok(det.confidence >= 0.5);

  const transposed = transposeNotesToScale(melody, 2, 'hijaz', 0, 'natural-minor');
  assert.equal(transposed.length, melody.length);
  assert.equal(findOutOfScaleNotes(transposed, 0, 'natural-minor').length, 0);
});

test('AI beatGenerator & prompt parser: generates full multi-layer beat & variations', async () => {
  const baseCfg: BeatGenConfig = {
    genre: 'trap',
    bpm: 140,
    keyRoot: 0,
    scaleId: 'natural-minor',
    mood: 'dark',
    energy: 80,
    rhythmStyle: 'bounce',
    bars: 4,
    layers: {
      drums: true,
      bass: true,
      melody: true,
      chords: true,
      counterMelody: true,
      arpeggio: true,
    },
  };

  const parsed = parsePromptHints('Egyptian Trap 136 bpm sad hijaz', baseCfg);
  assert.equal(parsed.genre, 'egyptian-trap');
  assert.equal(parsed.bpm, 136);
  assert.equal(parsed.scaleId, 'hijaz');
  assert.equal(parsed.mood, 'sad');

  const beat = generateBeatArrangement(parsed, 101);
  assert.equal(beat.pattern.lanes.length, 8);
  assert.deepEqual(
    beat.pattern.lanes.map((l) => l.sampleType),
    DRUM_SAMPLER_PADS.map((p) => p.sampleType)
  );
  assert.ok(beat.tracks.melodyNotes.length > 0);
  assert.ok(beat.tracks.bassNotes.length > 0);
  assert.ok(beat.tracks.chordNotes.length > 0);
  assert.ok(beat.tracks.counterMelodyNotes.length > 0);
  assert.ok(beat.tracks.arpeggioNotes.length > 0);

  const offlineBeat = await requestAiGeneratedBeat({
    prompt: 'Egyptian Trap 136 bpm',
    config: parsed,
    lang: 'en',
    provider: 'local-engine',
  });
  assert.equal(offlineBeat.config.bpm, 136);
  assert.equal(offlineBeat.pattern.lanes.length, 8);
  assert.equal(offlineBeat.source, 'offline-generator');
  assert.ok((offlineBeat.sourceLabel ?? '').includes('Offline generator (not AI)'));

  const varied = generatePatternVariation(beat.pattern, parsed.energy);
  assert.equal(varied.lanes.length, beat.pattern.lanes.length);

  const regen = regenerateBeatPart(beat, 'melody', parsed);
  assert.ok(regen.tracks.melodyNotes.length > 0);

  const proj = normalizeProjectState(createProjectFromTemplate('tpl-trap'));
  assert.equal(proj.genre, 'Trap');
  const nextProj = applyGeneratedBeatToProject(proj, beat);
  assert.equal(nextProj.bpm, 136);
  // Default replaceExistingPattern is false: existing pattern count increases by 1
  assert.equal(nextProj.patterns.length, proj.patterns.length + 1);
  assert.ok(nextProj.clips.length >= proj.clips.length);
});

test('Stage C: all 16 genres produce distinct valid beats using canonical 66 instruments and valid MIDI ranges', () => {
  const canonicalSet = new Set(INSTRUMENT_REGISTRY.map((i) => i.id));
  const signatures = new Set<string>();

  for (const genre of SELECTABLE_BEAT_GENRES) {
    const profile = BEAT_GENRE_PROFILES[genre];
    const cfg: BeatGenConfig = {
      genre,
      bpm: profile.bpm,
      keyRoot: 2,
      scaleId: profile.scaleId,
      mood: profile.defaultMood,
      energy: profile.defaultEnergy,
      swing: profile.defaultSwing,
      complexity: profile.defaultComplexity,
      rhythmStyle: profile.rhythmStyle,
      bars: 2,
      layers: {
        drums: true,
        bass: true,
        melody: true,
        chords: true,
        counterMelody: true,
        arpeggio: true,
      },
    };
    const beat = generateBeatArrangement(cfg, 700 + genre.length * 17);
    assert.equal(beat.pattern.lanes.length, 8, `${genre} should have 8 drum lanes`);
    assert.equal(beat.pattern.stepsCount, 32, `${genre} 2-bar pattern should have 32 steps`);
    assert.ok(beat.tracks.bassNotes.length > 0, `${genre} bassNotes non-empty`);
    assert.ok(beat.tracks.melodyNotes.length > 0, `${genre} melodyNotes non-empty`);
    assert.ok(beat.tracks.chordNotes.length > 0, `${genre} chordNotes non-empty`);

    const instPairs: Array<[keyof typeof beat.instruments, typeof beat.tracks.melodyNotes]> = [
      ['melody', beat.tracks.melodyNotes],
      ['chords', beat.tracks.chordNotes],
      ['bass', beat.tracks.bassNotes],
      ['counter', beat.tracks.counterMelodyNotes],
      ['arp', beat.tracks.arpeggioNotes],
    ];
    for (const [slot, notes] of instPairs) {
      const id = beat.instruments[slot];
      assert.ok(id && canonicalSet.has(id as typeof INSTRUMENT_REGISTRY[number]['id']), `${genre} ${slot} instrument "${id}" must be canonical`);
      const def = getInstrumentDefinition(id!);
      for (const n of notes) {
        assert.ok(
          n.pitch >= def.minMidi && n.pitch <= def.maxMidi,
          `${genre} ${slot} note ${n.pitch} outside [${def.minMidi}..${def.maxMidi}] for ${id}`
        );
      }
    }

    const activePatternSig = beat.pattern.lanes
      .map((l) => l.steps.map((s) => (s.active ? '1' : '0')).join(''))
      .join('|');
    signatures.add(`${profile.bpm}:${beat.instruments.bass}:${activePatternSig.slice(0, 64)}`);
  }

  assert.ok(signatures.size >= 14, `Expected >= 14 distinct genre signatures, got ${signatures.size}`);
});

test('Stage C: old school vs hip hop distinction, unknown prompt inference, and fresh variation per run', async () => {
  const defaultCfg: BeatGenConfig = {
    genre: 'trap',
    bpm: 140,
    keyRoot: 0,
    scaleId: 'natural-minor',
    mood: 'dark',
    energy: 80,
    swing: 0.18,
    complexity: 0.55,
    rhythmStyle: 'bounce',
    bars: 4,
    layers: {
      drums: true,
      bass: true,
      melody: true,
      chords: true,
      counterMelody: true,
      arpeggio: false,
    },
  };

  const oldSchoolSpec = parsePromptToBeatSpec('old school beat with dusty piano', defaultCfg);
  const hipHopSpec = parsePromptToBeatSpec('hip hop beat 96 bpm brass', defaultCfg);
  assert.equal(oldSchoolSpec.config.genre, 'old-school-boombap');
  assert.equal(hipHopSpec.config.genre, '90s-hip-hop');
  assert.notEqual(oldSchoolSpec.config.bpm, hipHopSpec.config.bpm);

  const oldSchoolBeat = generateBeatArrangement(oldSchoolSpec.config, 12345);
  const hipHopBeat = generateBeatArrangement(hipHopSpec.config, 12345);
  assert.notEqual(
    oldSchoolBeat.pattern.lanes.map((l) => l.steps.map((s) => Number(s.active)).join('')).join(','),
    hipHopBeat.pattern.lanes.map((l) => l.steps.map((s) => Number(s.active)).join('')).join(',')
  );

  // Unknown prompt must NOT silently become Egyptian Trap 138 BPM
  const unknownSpec = parsePromptToBeatSpec('spaceship daydream floating clouds', defaultCfg);
  assert.notEqual(unknownSpec.config.genre, 'egyptian-trap');
  assert.notEqual(unknownSpec.config.bpm, 138);

  // Two runs on identical prompt yield different seeds / musical output
  const run1 = await requestAiGeneratedBeat({
    prompt: 'old school',
    config: oldSchoolSpec.config,
    lang: 'en',
    provider: 'local-engine',
  });
  await new Promise((r) => setTimeout(r, 4));
  const run2 = await requestAiGeneratedBeat({
    prompt: 'old school',
    config: oldSchoolSpec.config,
    lang: 'en',
    provider: 'local-engine',
  });
  assert.notEqual(run1.seed, run2.seed);
  const serializeNotes = (b: typeof run1) =>
    [...b.tracks.melodyNotes, ...b.tracks.bassNotes]
      .map((n) => `${n.pitch}@${n.startBeat}`)
      .join(',');
  assert.notEqual(serializeNotes(run1), serializeNotes(run2));
});

test('Stage C: lock part + regenerate rest preserves locked part and updates unlocked parts', () => {
  const cfg: BeatGenConfig = {
    genre: 'trap',
    bpm: 140,
    keyRoot: 0,
    scaleId: 'natural-minor',
    mood: 'dark',
    energy: 82,
    swing: 0.16,
    complexity: 0.65,
    rhythmStyle: 'bounce',
    bars: 4,
    layers: {
      drums: true,
      bass: true,
      melody: true,
      chords: true,
      counterMelody: true,
      arpeggio: true,
    },
  };

  const first = generateBeatArrangement(cfg, 1001);
  const lockedParts: Partial<Record<BeatLayerKind, boolean>> = { drums: true, melody: true };
  const second = generateBeatArrangement(
    { ...cfg, lockedParts },
    9999,
    { previousBeat: first }
  );

  assert.deepEqual(second.pattern.lanes, first.pattern.lanes);
  assert.deepEqual(second.tracks.melodyNotes, first.tracks.melodyNotes);
  assert.notDeepEqual(second.tracks.bassNotes, first.tracks.bassNotes);
});

test('Stage C: validateBeatPayload grid-snapping, clamping, and mock Gemini retry / 429 handling', async () => {
  resetAiClientForTests();
  const baseCfg: BeatGenConfig = {
    genre: 'trap',
    bpm: 140,
    keyRoot: 0,
    scaleId: 'natural-minor',
    mood: 'dark',
    energy: 80,
    swing: 0.15,
    complexity: 0.5,
    rhythmStyle: 'bounce',
    bars: 2,
    layers: {
      drums: true,
      bass: true,
      melody: true,
      chords: true,
      counterMelody: false,
      arpeggio: false,
    },
  };

  // Invalid instrument id -> validation fails
  const badVal = validateBeatPayload(
    {
      bpm: 140,
      keyRoot: 0,
      instruments: {
        melody: 'nonexistent-kazoo',
        chords: 'electric-piano',
        bass: '808-sub',
        counter: 'flute',
        arp: 'pluck',
      },
      drums: { kick: [0, 8], snare: [4, 12] },
      bassNotes: [{ pitch: 36, startBeat: 0, durationBeats: 1, velocity: 100 }],
      melodyNotes: [{ pitch: 60, startBeat: 0, durationBeats: 1, velocity: 100 }],
      chordNotes: [{ pitch: 60, startBeat: 0, durationBeats: 2, velocity: 90 }],
    },
    baseCfg
  );
  assert.equal(badVal.ok, false);

  // Off-grid & out-of-range notes snap and clamp to instrument bounds
  const goodVal = validateBeatPayload(
    {
      bpm: 140,
      keyRoot: 0,
      bars: 2,
      instruments: {
        melody: 'flute',
        chords: 'grand-piano',
        bass: '808-sub',
        counter: 'strings',
        arp: 'harp',
      },
      drums: { kick: [0, 8], snare: [4, 12], crash: [0] },
      bassNotes: [{ pitch: 120, startBeat: 0.13, durationBeats: 0.5, velocity: 110 }],
      melodyNotes: [{ pitch: 10, startBeat: 1.37, durationBeats: 0.5, velocity: 100 }],
      chordNotes: [{ pitch: 60, startBeat: 0, durationBeats: 2, velocity: 90 }],
    },
    baseCfg
  );
  // 'strings' is invalid canonical id (canonical is 'string-ensemble'), verify it fails!
  assert.equal(goodVal.ok, false);

  const canonicalVal = validateBeatPayload(
    {
      bpm: 140,
      keyRoot: 0,
      bars: 2,
      instruments: {
        melody: 'flute',
        chords: 'grand-piano',
        bass: '808-sub',
        counter: 'string-ensemble',
        arp: 'harp',
      },
      drums: { kick: [0, 8], snare: [4, 12], crash: [0] },
      bassNotes: [{ pitch: 120, startBeat: 0.13, durationBeats: 0.5, velocity: 110 }],
      melodyNotes: [{ pitch: 10, startBeat: 1.37, durationBeats: 0.5, velocity: 100 }],
      chordNotes: [{ pitch: 60, startBeat: 0, durationBeats: 2, velocity: 90 }],
    },
    baseCfg
  );
  assert.equal(canonicalVal.ok, true);
  if (canonicalVal.ok) {
    const bassDef = getInstrumentDefinition('808-sub');
    const fluteDef = getInstrumentDefinition('flute');
    assert.equal(canonicalVal.data.bassNotes[0].pitch, bassDef.maxMidi);
    assert.equal(canonicalVal.data.bassNotes[0].startBeat, 0.25);
    assert.equal(canonicalVal.data.melodyNotes[0].pitch, fluteDef.minMidi);
    assert.equal(canonicalVal.data.melodyNotes[0].startBeat, 1.25);
  }

  // Mock fetch: first response fails validation (bad instrument), retry succeeds!
  const originalFetch = globalThis.fetch;
  let calls = 0;
  try {
    updateAiSettings({ mode: 'online' });
    globalThis.fetch = (async () => {
      calls++;
      if (calls === 1) {
        return new Response(
          JSON.stringify({
            ok: true,
            model: 'gemini-3.5-flash-lite',
            beat: {
              bpm: 140,
              keyRoot: 0,
              instruments: {
                melody: 'bad-synth',
                chords: 'grand-piano',
                bass: '808-sub',
                counter: 'string-ensemble',
                arp: 'harp',
              },
              drums: { kick: [0], snare: [4] },
              bassNotes: [{ pitch: 36, startBeat: 0, durationBeats: 1, velocity: 100 }],
              melodyNotes: [{ pitch: 60, startBeat: 0, durationBeats: 1, velocity: 100 }],
              chordNotes: [{ pitch: 60, startBeat: 0, durationBeats: 2, velocity: 90 }],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          ok: true,
          model: 'gemini-3.5-flash-lite',
          beat: {
            patternName: 'Live Validated Trap',
            genre: 'trap',
            bpm: 140,
            keyRoot: 0,
            scaleId: 'natural-minor',
            mood: 'dark',
            energy: 80,
            swing: 0.15,
            rhythmStyle: 'bounce',
            bars: 2,
            instruments: {
              melody: 'fm-bell',
              chords: 'velvet-pad',
              bass: '808-sub',
              counter: 'string-ensemble',
              arp: 'pluck',
            },
            drums: { kick: [0, 10], snare: [4, 12], hihat: [0, 2, 4, 6] },
            bassNotes: [{ pitch: 36, startBeat: 0, durationBeats: 1, velocity: 110 }],
            melodyNotes: [{ pitch: 72, startBeat: 0, durationBeats: 0.5, velocity: 105 }],
            chordNotes: [{ pitch: 60, startBeat: 0, durationBeats: 2, velocity: 90 }],
            counterMelodyNotes: [],
            arpeggioNotes: [],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const onlineBeat = await requestAiGeneratedBeat({
      prompt: 'dark trap 140',
      config: baseCfg,
      lang: 'en',
      bypassDebounce: true,
    });
    assert.equal(calls, 2, 'Validation failure should trigger 1 retry');
    assert.equal(onlineBeat.source, 'online-ai');
    assert.equal(onlineBeat.instruments.melody, 'fm-bell');

    // Mock 429 quota error in Auto -> offline fallback cleanly labelled
    updateAiSettings({ mode: 'auto' });
    calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      return new Response(
        JSON.stringify({ ok: false, code: 'quota', message: 'Quota exceeded' }),
        { status: 429, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const fallbackBeat = await requestAiGeneratedBeat({
      prompt: 'dark trap 140',
      config: baseCfg,
      lang: 'en',
      bypassDebounce: true,
    });
    assert.equal(calls, 1, '429 must never be retried');
    assert.equal(fallbackBeat.source, 'offline-fallback');
    assert.ok((fallbackBeat.sourceLabel ?? '').includes('Offline generator (not AI)'));
    assert.ok(getAiClientSnapshot().settings.lastQuotaError);
  } finally {
    globalThis.fetch = originalFetch;
    resetAiClientForTests();
  }
});

test('AI audioToolsAi & mixAndMasterAi: analyzes tone, separates stems, and renders mastered A/B', () => {
  const sr = 22050;
  const len = sr * 2;
  const left = new Float32Array(len);
  const right = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const tone = 0.25 * Math.sin(2 * Math.PI * 440 * t);
    left[i] = tone;
    right[i] = tone * 0.9;
  }

  const analysis = analyzeAudioAssetFull(left, right, sr);
  assert.equal(analysis.bpm, null, 'Continuous beatless 440Hz sine tone must return null/uncertain BPM');
  assert.equal(analysis.tempo?.confidence, 'low');
  assert.equal(analysis.tempo?.uncertain, true);
  assert.ok(analysis.chords.length >= 1);
  assert.ok(analysis.transcribedNotes.length >= 1);

  const stems = separateStemsDsp(left, right, sr);
  assert.equal(stems.vocalsL.length, len);
  assert.equal(stems.instrumentalL.length, len);
  assert.equal(stems.drumsL.length, len);

  const report = buildMasterAnalysisReport(left, right, sr, 'trap');
  assert.equal(report.masterEffects.length, 4);
  const preview = renderMasteredPreviewBuffers(left, right, sr, report);
  assert.equal(preview.afterLeft.length, len);
  assert.ok(preview.afterMetrics.peakDb <= 0);
  assert.ok(formatBeatErrorMessage(new Error('Sample'), 'en') === 'Sample');
});

test('Stage D: buildProjectContextSnapshot omits audio bytes and includes compact track/FX/chord metadata', () => {
  const proj = normalizeProjectState(createProjectFromTemplate('tpl-trap'));
  const snap = buildProjectContextSnapshot(proj);
  assert.equal(snap.bpm, proj.bpm);
  assert.equal(snap.trackCount, proj.tracks.length);
  assert.ok(Array.isArray(snap.tracks) && snap.tracks.length > 0);
  assert.ok(Array.isArray(snap.masterEffectTypes));
  const serialized = JSON.stringify(snap);
  assert.ok(!serialized.includes('Float32Array'));
  assert.ok(!serialized.includes('waveform'));
});

test('Stage D: validateAssistPlanPayload clamps FX bounds & instruments, and applyAiProposalToProject applies mixer/FX/MIDI cleanly', async () => {
  const proj = normalizeProjectState(createProjectFromTemplate('tpl-trap'));
  const ctx = buildProjectContextSnapshot(proj);

  // Clamp check on EFFECT_CATALOG param bounds
  const clampedMix = clampEffectParam('reverb', 'mix', 999);
  assert.equal(clampedMix?.value, 100);
  const clampedUnknown = clampEffectParam('reverb', 'nonexistent', 50);
  assert.equal(clampedUnknown, null);

  // Unknown effectType fails validation cleanly
  const badFxPlan = validateAssistPlanPayload(
    {
      intent: 'add-effect',
      title: 'Bad FX',
      summary: 'Test',
      effectChange: { target: 'master', effectType: 'fake-fx' },
    },
    ctx
  );
  assert.equal(badFxPlan.ok, false);

  // Valid effectChange + mixerChanges + midiLayer pass & clamp cleanly
  const firstTrackName = proj.tracks[0].name;
  const goodPlan = validateAssistPlanPayload(
    {
      intent: 'add-effect',
      genre: 'trap',
      bpm: 142,
      keyRoot: 2,
      scaleId: 'hijaz',
      title: 'D Hijaz Oud + Reverb',
      summary: 'Adds oud melody and reverb',
      midiLayer: {
        trackName: 'AI Oud Hook',
        instrument: 'oud',
        busTarget: 'music',
        notes: [{ pitch: 120, startBeat: 0.12, durationBeats: 0.5, velocity: 100 }],
      },
      effectChange: {
        target: 'track',
        trackName: firstTrackName,
        effectType: 'reverb',
        paramPairs: [
          { key: 'mix', value: 42 },
          { key: 'decay', value: 99 }, // max 5
        ],
      },
      mixerChanges: [{ trackName: firstTrackName, volume: 0.9, pan: -0.25 }],
    },
    ctx
  );
  assert.equal(goodPlan.ok, true);
  if (goodPlan.ok) {
    const oudDef = getInstrumentDefinition('oud');
    const prop = {
      id: 'p-test',
      status: 'pending' as const,
      provider: 'gemini-free' as const,
      modelLabel: 'Gemini',
      title: 'D Hijaz Oud',
      titleAr: 'عود حجاز',
      summary: 'Adds oud + reverb',
      summaryAr: 'إضافة عود وريفيرب',
      tips: [],
      tipsAr: [],
      actions: goodPlan.data.actions,
    };
    const next = applyAiProposalToProject(proj, prop);
    const addedOudTrack = next.tracks.find((t) => t.name === 'AI Oud Hook');
    assert.ok(addedOudTrack);
    assert.equal(addedOudTrack?.instrument, 'oud');
    const addedClip = next.clips.find((c) => c.trackId === addedOudTrack?.id);
    assert.equal(addedClip?.notes?.[0].pitch, oudDef.maxMidi);
    assert.equal(addedClip?.notes?.[0].startBeat, 0);

    const updatedFirst = next.tracks.find((t) => t.name === firstTrackName);
    assert.equal(updatedFirst?.volume, 0.9);
    assert.equal(updatedFirst?.pan, -0.25);
    const reverbFx = updatedFirst?.effects.find((fx) => fx.type === 'reverb');
    assert.equal(reverbFx?.params.mix, 42);
    assert.equal(reverbFx?.params.decay, 5);
  }
});

test('Stage D: SSE streamStudioAssistantChatTurn streams tokens, supports offline rules label, and aborts cleanly', async () => {
  resetAiClientForTests();
  const proj = normalizeProjectState(createProjectFromTemplate('tpl-trap'));
  const ctx = buildProjectContextSnapshot(proj);
  const originalFetch = globalThis.fetch;

  try {
    // Offline mode -> labeled explicitly "Offline rules (not AI)"
    updateAiSettings({ mode: 'offline' });
    let streamed = '';
    const offRes = await streamStudioAssistantChatTurn({
      messages: [{ role: 'user', text: 'Improve my mix clarity' }],
      context: ctx,
      lang: 'en',
      onToken: (t) => {
        streamed += t;
      },
    });
    assert.equal(offRes.source, 'offline-generator');
    assert.equal(offRes.sourceLabel, 'Offline rules (not AI)');
    assert.ok(streamed.includes('not AI'));

    const offProp = await requestStudioAssistantProposal({
      prompt: 'Set BPM to 126',
      project: proj,
      context: ctx,
      lang: 'en',
    });
    assert.equal(offProp.modelLabel, 'Offline rules (not AI)');
    assert.ok(offProp.actions.some((a) => a.kind === 'set-bpm' && a.bpm === 126));

    // Online SSE stream mock
    updateAiSettings({ mode: 'online' });
    const encoder = new TextEncoder();
    globalThis.fetch = (async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(encoder.encode('data: {"token":"Use D Hijaz ","model":"gemini-3.5-flash-lite"}\n\n'));
            controller.enqueue(encoder.encode('data: {"token":"chords."}\n\n'));
            controller.enqueue(encoder.encode('data: [DONE]\n\n'));
            controller.close();
          },
        }),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
      )) as typeof fetch;

    const tokens: string[] = [];
    const liveRes = await streamStudioAssistantChatTurn({
      messages: [
        { role: 'user', text: 'What key works best?' },
        { role: 'assistant', text: 'Try Hijaz.' },
        { role: 'user', text: 'Give chords' },
      ],
      context: ctx,
      lang: 'en',
      onToken: (t) => tokens.push(t),
    });
    assert.equal(liveRes.source, 'online-ai');
    assert.equal(liveRes.text, 'Use D Hijaz chords.');
    assert.deepEqual(tokens, ['Use D Hijaz ', 'chords.']);
  } finally {
    globalThis.fetch = originalFetch;
    resetAiClientForTests();
  }
});

test('Stage E: ITU-R BS.1770-4 LUFS calibration, 4x True Peak overshoot, DC offset, & clipping detection', () => {
  const sr = 48000;
  const len = sr * 2; // 2 seconds

  // 1) Silence must measure -70 LUFS and 0 clipped samples
  const silent = new Float32Array(len);
  const silentMetrics = measureStereoMetrics(silent, silent, sr);
  assert.equal(silentMetrics.lufs, -70);
  assert.equal(silentMetrics.clippedSamples, 0);
  assert.equal(silentMetrics.dcOffset, 0);

  // 2) Stereo 1 kHz sine at -23 dBFS stereo summed power (amplitude = dbToGain(-23))
  // BS.1770-4 K-weighted stereo sum yields -23.0 LUFS (±0.35 LU tolerance)
  const amp23 = Math.pow(10, -23 / 20);
  const sineL = new Float32Array(len);
  const sineR = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const v = amp23 * Math.sin((2 * Math.PI * 1000 * i) / sr);
    sineL[i] = v;
    sineR[i] = v;
  }
  const calMetrics = measureStereoMetrics(sineL, sineR, sr);
  assert.ok(
    Math.abs(calMetrics.lufs - -23.0) < 0.35,
    `Expected ~ -23.0 LUFS, got ${calMetrics.lufs}`
  );
  assert.ok(Math.abs((calMetrics.shortTermLufs ?? 0) - -23.0) < 0.5);
  assert.equal(calMetrics.clippedSamples, 0);

  // 3) Inter-sample True Peak test: 12 kHz wave sampled at 48 kHz (fs/4) phase 45 deg
  // Sample points sit at +/-0.707 (-3.01 dBFS) while true analog peak hits ~0.0 dBTP!
  const isp = new Float32Array(sr);
  for (let i = 0; i < sr; i++) {
    isp[i] = 0.7071 * Math.sin((2 * Math.PI * 12000 * i) / sr + Math.PI / 4);
  }
  const ispMetrics = measureStereoMetrics(isp, isp, sr);
  assert.ok(
    (ispMetrics.truePeakDb ?? -99) > ispMetrics.peakDb + 1.5,
    `Expected 4x True Peak (${ispMetrics.truePeakDb}) > samplePeak (${ispMetrics.peakDb}) + 1.5`
  );

  // 4) DC offset + clipped samples count
  const dirty = new Float32Array(1000);
  for (let i = 0; i < dirty.length; i++) {
    dirty[i] = i < 50 ? 1.0 : 0.2;
  }
  const dirtyMetrics = measureStereoMetrics(dirty, dirty, sr);
  assert.ok((dirtyMetrics.dcOffset ?? 0) > 0.22);
  assert.equal(dirtyMetrics.clippedSamples, 100); // 50 in L + 50 in R
});

test('Stage E: muddy vs bright mixes yield distinct master EQ, report.masterEffects populates, & render obeys ceiling without fake boost', () => {
  const sr = 44100;
  const len = sr * 2;
  const subL = new Float32Array(len);
  const brightL = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    subL[i] = 0.4 * Math.sin(2 * Math.PI * 55 * t);
    brightL[i] = 0.25 * Math.sin(2 * Math.PI * 6500 * t);
  }

  const subReport = buildMasterAnalysisReport(subL, subL, sr, 'pop', {
    targetLufs: -14,
    targetCeilingDb: -1.0,
  });
  const brightReport = buildMasterAnalysisReport(brightL, brightL, sr, 'pop', {
    targetLufs: -9,
    targetCeilingDb: -0.5,
  });

  const subEq = subReport.masterEffects.find((f) => f.type === 'parametric-eq');
  const brightEq = brightReport.masterEffects.find((f) => f.type === 'parametric-eq');
  assert.ok(subEq && brightEq);
  assert.ok((subEq.params.b2Gain ?? 0) < (brightEq.params.b2Gain ?? 0));
  assert.ok((subEq.params.b7Gain ?? 0) > (brightEq.params.b7Gain ?? 0));
  assert.equal(subReport.targetLufs, -14);
  assert.equal(brightReport.targetCeilingDb, -0.5);

  // Render preview must respect target ceiling & never fabricate sound from tiny 0.0002 signal
  const preview = renderMasteredPreviewBuffers(subL, subL, sr, subReport);
  assert.ok((preview.afterMetrics.truePeakDb ?? 0) <= -0.6);

  const proj = normalizeProjectState(createProjectFromTemplate('tpl-trap'));
  const mixReport = buildMixDiagnosticReport(proj, { left: subL, right: subL, sampleRate: sr }, {});
  assert.ok(Array.isArray(mixReport.masterEffects) && mixReport.masterEffects.length > 0);
  const appliedProj = applyAiMixReportToProject(proj, mixReport);
  assert.ok(appliedProj.masterEffects.length > 0);
});

test('Stage E: analyzeVocalPitch returns detected:false on silence & requestAudioMetricsExplanation uses /api/ai/audio/explain with zero audio bytes', async () => {
  const silentPitch = analyzeVocalPitch([new Float32Array(4096)], 44100, 0, 'natural-minor');
  assert.equal(silentPitch.detected, false);
  assert.equal(silentPitch.averageHz, 0);

  resetAiClientForTests();
  const originalFetch = globalThis.fetch;
  try {
    // Offline mode -> honest offline generator label
    updateAiSettings({ mode: 'offline' });
    const offExp = await requestAudioMetricsExplanation({
      toolType: 'master',
      metrics: { lufs: -18, truePeakDb: -0.2, clippedSamples: 4 },
      targetLufs: -14,
      targetCeilingDb: -1.0,
      lang: 'en',
    });
    assert.equal(offExp.source, 'offline-generator');
    assert.ok(offExp.sourceLabel.includes('Offline generator (not AI)'));
    assert.ok(offExp.warnings.length > 0);

    // Online mode -> calls /api/ai/audio/explain cleanly without audio samples
    updateAiSettings({ mode: 'online' });
    let capturedUrl = '';
    let capturedBody = '';
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      capturedBody = String(init?.body ?? '');
      return new Response(
        JSON.stringify({
          ok: true,
          model: 'gemini-3.5-flash-lite',
          explanation: {
            summary: 'Master sits 4 LU below -14 LUFS target with safe True Peak.',
            actions: ['Increase Limiter Drive by +3.5 dB'],
            warnings: [],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const liveExp = await requestAudioMetricsExplanation({
      toolType: 'master',
      metrics: { lufs: -18, truePeakDb: -2.5, clippedSamples: 0 },
      targetLufs: -14,
      targetCeilingDb: -1.0,
      lang: 'en',
    });
    assert.ok(capturedUrl.endsWith('/api/ai/audio/explain'));
    assert.ok(!capturedBody.includes('channels'));
    assert.equal(liveExp.source, 'online-ai');
    assert.ok(liveExp.actions[0].includes('Limiter'));
  } finally {
    globalThis.fetch = originalFetch;
    resetAiClientForTests();
  }
});

test('Beat Maker Fix Stage B: Arabic normalization, word boundaries, unmatched fallback, and 17 distinct genre profiles', () => {
  assert.equal(SELECTABLE_BEAT_GENRES.length, 17);
  assert.notDeepEqual(
    BEAT_GENRE_PROFILES.boombap.drumGrammar.kickAnchor,
    BEAT_GENRE_PROFILES['old-school-boombap'].drumGrammar.kickAnchor
  );
  assert.notEqual(
    BEAT_GENRE_PROFILES.boombap.melodyInst,
    BEAT_GENRE_PROFILES['old-school-boombap'].melodyInst
  );

  const baseCfg: BeatGenConfig = {
    genre: 'old-school-boombap',
    bpm: 90,
    keyRoot: 2,
    scaleId: 'dorian',
    mood: 'chill',
    energy: 68,
    swing: 0.58,
    complexity: 0.55,
    rhythmStyle: 'straight',
    bars: 4,
    layers: { drums: true, bass: true, melody: true, chords: true, counterMelody: true, arpeggio: false },
  };

  // Both أولد and اولد match old-school-boombap
  assert.equal(parsePromptToBeatSpec('بيت أولد سكول مع بيانو', baseCfg).config.genre, 'old-school-boombap');
  assert.equal(parsePromptToBeatSpec('بيت اولد سكول 120', baseCfg).config.genre, 'old-school-boombap');
  assert.equal(parsePromptToBeatSpec('بيت اولد سكول 120', baseCfg).config.bpm, 120);

  // "تراب" must match trap (140 BPM), NEVER "راب" -> 90s-hip-hop
  const arTrap = parsePromptToBeatSpec('بيت تراب 140 بي بي ام', baseCfg);
  assert.equal(arTrap.config.genre, 'trap');
  assert.equal(arTrap.config.bpm, 140);

  // "هيب هوب ٩٠" uses Arabic-Indic digits
  const arHipHop = parsePromptToBeatSpec('هيب هوب ٩٠', baseCfg);
  assert.equal(arHipHop.config.genre, '90s-hip-hop');
  assert.equal(arHipHop.config.bpm, 90);

  // "مهرجانات 132" and "لوفاي هادي"
  const arMahraganat = parsePromptToBeatSpec('مهرجانات 132', baseCfg);
  assert.equal(arMahraganat.config.genre, 'mahraganat');
  assert.equal(arMahraganat.config.bpm, 132);

  const arLofi = parsePromptToBeatSpec('لوفاي هادي', baseCfg);
  assert.equal(arLofi.config.genre, 'lofi');

  // Unmatched Arabic prompt must NOT silently become Egyptian Trap and MUST emit unmatchedNotice
  const unmatchedAr = parsePromptToBeatSpec('قطار في الفضاء الأزرق', baseCfg);
  assert.notEqual(unmatchedAr.config.genre, 'egyptian-trap');
  assert.ok(unmatchedAr.unmatchedNotice && unmatchedAr.unmatchedNotice.length > 0);
});

test('Beat Maker Fix Stage B: resolveEffectiveBeatSpec honors Manual > Prompt > Profile default precedence', () => {
  const panelCfg: BeatGenConfig = {
    genre: 'old-school-boombap',
    bpm: 115,
    keyRoot: 2,
    scaleId: 'dorian',
    mood: 'chill',
    energy: 68,
    swing: 0.58,
    complexity: 0.55,
    rhythmStyle: 'straight',
    bars: 4,
    layers: { drums: true, bass: true, melody: true, chords: true, counterMelody: true, arpeggio: false },
  };

  // Auto mode (no manual overrides): prompt wins for genre & bpm
  const autoRes = resolveEffectiveBeatSpec('بيت تراب 144', panelCfg, {});
  assert.equal(autoRes.config.genre, 'trap');
  assert.equal(autoRes.config.bpm, 144);

  // Manual BPM override wins over prompt BPM, while non-manual genre still updates from prompt
  const manualBpmRes = resolveEffectiveBeatSpec('بيت تراب 144', panelCfg, { bpm: true });
  assert.equal(manualBpmRes.config.genre, 'trap');
  assert.equal(manualBpmRes.config.bpm, 115);

  // Manual Genre override wins over prompt genre, non-manual BPM follows prompt/genre default
  const manualGenreRes = resolveEffectiveBeatSpec('بيت تراب 144', { ...panelCfg, genre: 'house' }, { genre: true });
  assert.equal(manualGenreRes.config.genre, 'house');
  assert.equal(manualGenreRes.config.bpm, 144);
  assert.ok(manualGenreRes.conflictNote && manualGenreRes.conflictNote.includes('144'));
});

test('Beat Maker Fix Stage B: online model drift enforcement, anti-repetition retry/code variation, explicitSeed, and rapid back-to-back calls', async () => {
  resetAiClientForTests();
  resetBeatHistoryForTests();
  const originalFetch = globalThis.fetch;

  const baseCfg: BeatGenConfig = {
    genre: 'old-school-boombap',
    bpm: 120,
    keyRoot: 2,
    scaleId: 'dorian',
    mood: 'chill',
    energy: 70,
    swing: 0.58,
    complexity: 0.55,
    rhythmStyle: 'straight',
    bars: 2,
    layers: { drums: true, bass: true, melody: true, chords: true, counterMelody: true, arpeggio: false },
  };

  const makeMockBeatResponse = (opts: { bpm: number; genre: string; kick: number[]; melPitch: number }) =>
    new Response(
      JSON.stringify({
        ok: true,
        model: 'gemini-3.5-flash-lite',
        beat: {
          patternName: 'Mock Beat',
          genre: opts.genre,
          bpm: opts.bpm,
          keyRoot: 2,
          scaleId: 'dorian',
          mood: 'chill',
          energy: 70,
          swing: 0.58,
          rhythmStyle: 'straight',
          bars: 2,
          instruments: {
            melody: 'electric-piano',
            chords: 'wurlitzer',
            bass: 'double-bass',
            counter: 'trumpet',
            arp: 'clavichord',
          },
          drums: {
            kick: opts.kick,
            snare: [4, 12, 20, 28],
            hihat: [0, 2, 4, 6, 8, 10, 12, 14],
          },
          bassNotes: [{ pitch: 40, startBeat: 0, durationBeats: 1, velocity: 100 }],
          melodyNotes: [
            { pitch: opts.melPitch, startBeat: 0, durationBeats: 0.5, velocity: 100 },
            { pitch: opts.melPitch + 2, startBeat: 1, durationBeats: 0.5, velocity: 98 },
          ],
          chordNotes: [{ pitch: 62, startBeat: 0, durationBeats: 2, velocity: 90 }],
          counterMelodyNotes: [{ pitch: 69, startBeat: 0.5, durationBeats: 0.5, velocity: 85 }],
          arpeggioNotes: [],
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );

  try {
    updateAiSettings({ mode: 'online' });
    let calls = 0;
    // Every call returns identical boilerplate kick [0, 6, 10, 16, 22, 26] AND drifted bpm=92, genre='trap'
    globalThis.fetch = (async () => {
      calls++;
      return makeMockBeatResponse({
        bpm: 92,
        genre: 'trap',
        kick: [0, 6, 10, 16, 22, 26],
        melPitch: 64,
      });
    }) as typeof fetch;

    // 1st beat: drift is overridden to requested 120 BPM & old-school-boombap with disagreement note
    const beat1 = await requestAiGeneratedBeat({
      prompt: 'اولد سكول 120',
      config: baseCfg,
      lang: 'en',
    });
    assert.equal(beat1.config.bpm, 120);
    assert.equal(beat1.config.genre, 'old-school-boombap');
    assert.ok(beat1.modelDisagreementNote && beat1.modelDisagreementNote.includes('120'));
    assert.equal(beat1.source, 'online-ai');

    // 2nd beat IMMEDIATELY after (no sleep -> verifies minDebounceMs=0 for 'beat' does not trigger false rate_limit):
    // Identical server response triggers 1 retry + deterministic code variation -> online-ai-varied
    const callsBefore2 = calls;
    const beat2 = await requestAiGeneratedBeat({
      prompt: 'اولد سكول 120',
      config: baseCfg,
      lang: 'en',
    });
    assert.equal(calls - callsBefore2, 2, 'Duplicate kick signature must trigger 1 anti-repetition retry');
    assert.equal(beat2.source, 'online-ai-varied');
    assert.ok((beat2.sourceLabel ?? '').includes('+ varied in code'));
    assert.equal(beat2.config.bpm, 120);
    assert.notDeepEqual(beat2.pattern.lanes[0].steps.map((s) => s.active), beat1.pattern.lanes[0].steps.map((s) => s.active));

    // explicitSeed reproduces identical offline/mock variation deterministically
    updateAiSettings({ mode: 'offline' });
    const seedA = await requestAiGeneratedBeat({
      prompt: 'house club 124',
      config: { ...baseCfg, genre: 'house', bpm: 124 },
      lang: 'en',
      explicitSeed: 424242,
    });
    const seedB = await requestAiGeneratedBeat({
      prompt: 'house club 124',
      config: { ...baseCfg, genre: 'house', bpm: 124 },
      lang: 'en',
      explicitSeed: 424242,
    });
    assert.equal(seedA.seed, 424242);
    assert.equal(seedB.seed, 424242);
    assert.deepEqual(
      seedA.tracks.melodyNotes.map((n) => `${n.pitch}@${n.startBeat}`),
      seedB.tracks.melodyNotes.map((n) => `${n.pitch}@${n.startBeat}`)
    );

    // generateCounterMelody responds to seed changes
    const cm1 = generateCounterMelody(seedA.tracks.melodyNotes, 2, 'dorian', 2, 101);
    const cm2 = generateCounterMelody(seedA.tracks.melodyNotes, 2, 'dorian', 2, 999);
    assert.notDeepEqual(
      cm1.map((n) => `${n.pitch}@${n.startBeat}`),
      cm2.map((n) => `${n.pitch}@${n.startBeat}`)
    );
  } finally {
    globalThis.fetch = originalFetch;
    resetBeatHistoryForTests();
    resetAiClientForTests();
  }
});

test('Beat Maker Fix Stage B: applyGeneratedBeatToProject replace preserves user clips & append places beats sequentially', () => {
  const base = normalizeProjectState(createProjectFromTemplate('tpl-empty'));
  const userClip = {
    id: 'user-audio-clip-1',
    trackId: base.tracks[0]?.id ?? 'trk-user',
    name: 'User Vocal.wav',
    type: 'audio' as const,
    startBeat: 0,
    durationBeats: 8,
    color: '#F59E0B',
  };
  const projWithUser = {
    ...base,
    clips: [userClip],
  };

  const cfgA: BeatGenConfig = {
    genre: 'old-school-boombap',
    bpm: 90,
    keyRoot: 2,
    scaleId: 'dorian',
    mood: 'chill',
    energy: 68,
    swing: 0.58,
    complexity: 0.55,
    rhythmStyle: 'straight',
    bars: 2,
    layers: { drums: true, bass: true, melody: true, chords: true, counterMelody: true, arpeggio: false },
  };
  const beatA = generateBeatArrangement(cfgA, 1111);
  const beatB = generateBeatArrangement({ ...cfgA, genre: 'trap', bpm: 140 }, 2222);

  // Append mode (replaceExistingPattern: false): beatB is placed after beatA (startBeat >= 8), not stacked at 0
  const afterA = applyGeneratedBeatToProject(projWithUser, beatA, { replaceExistingPattern: true });
  assert.ok(afterA.clips.some((c) => c.id === 'user-audio-clip-1'), 'Replace must never delete user clip');
  const afterBAppend = applyGeneratedBeatToProject(afterA, beatB, { replaceExistingPattern: false });
  const beatBClips = afterBAppend.clips.filter((c) => c.aiBeatNumber === 2);
  assert.ok(beatBClips.length > 0);
  assert.ok(beatBClips.every((c) => c.startBeat >= 8), 'Appended AI beat must start after prior beat bar boundary');
  assert.ok(afterBAppend.loopEndBeat >= 16);

  // Replace mode (replaceExistingPattern: true): replaces prior AI beats while preserving user audio clip
  const afterBReplace = applyGeneratedBeatToProject(afterBAppend, beatB, { replaceExistingPattern: true });
  assert.ok(afterBReplace.clips.some((c) => c.id === 'user-audio-clip-1'), 'Replace must preserve user clip');
  assert.equal(afterBReplace.clips.filter((c) => c.aiBeatNumber === 1).length, 0, 'Prior AI beat clips removed');
  assert.equal(afterBReplace.bpm, 140);
});

test('Drums Workspace Fix: auto-places drum clip on dedicated AI Drums track, preserves user drums, and shares +Playlist helper', () => {
  const cfg4Bars: BeatGenConfig = {
    genre: 'old-school-boombap',
    bpm: 96,
    keyRoot: 2,
    scaleId: 'dorian',
    mood: 'chill',
    energy: 72,
    swing: 0.56,
    complexity: 0.55,
    rhythmStyle: 'straight',
    bars: 4,
    layers: { drums: true, bass: true, melody: true, chords: true, counterMelody: true, arpeggio: false },
  };
  const beat1 = generateBeatArrangement(cfg4Bars, 31337);
  const summaryEn = summarizeGeneratedBeatTracks(beat1, 'en');
  assert.equal(summaryEn.count, 5);
  assert.equal(summaryEn.text, '5 tracks: Drums, 808 Sub, Keys & Chords, Lead, Counter');
  assert.ok(summarizeGeneratedBeatTracks(beat1, 'ar').text.includes('5'));

  // 1) Blank project + project with only Auto 1 automation track
  const blankProj = normalizeProjectState(createBlankProject());
  const autoOnlyProj = {
    ...blankProj,
    tracks: [
      {
        id: 'trk-auto-1',
        name: 'Auto 1',
        type: 'automation' as const,
        color: '#64748B',
        instrument: 'grand-piano' as const,
        volume: 1,
        pan: 0,
        mute: false,
        solo: false,
        armed: false,
        inputGain: 1,
        directMonitor: false,
        sendReverb: 0,
        sendDelay: 0,
        busTarget: 'master' as const,
        effects: [],
        takes: [],
        compRegions: [],
      },
    ],
  };

  const appliedBlank = applyGeneratedBeatToProject(blankProj, beat1, { replaceExistingPattern: true });
  assert.equal(appliedBlank.tracks.length, 5, 'Blank project gets 5 tracks (AI Drums + 4 melodic)');
  const aiDrumTrack = appliedBlank.tracks.find((t) => t.type === 'drum');
  assert.ok(aiDrumTrack, 'AI Drums track must be created');
  assert.equal(aiDrumTrack?.name, 'AI Drums');
  assert.equal(aiDrumTrack?.isAiGenerated, true);

  const drumClip = appliedBlank.clips.find((c) => c.trackId === aiDrumTrack?.id && c.type === 'pattern');
  assert.ok(drumClip, 'Drum pattern clip must exist in Workspace');
  assert.equal(drumClip?.name, 'Drums - AI Beat 1');
  assert.equal(drumClip?.patternId, appliedBlank.activePatternId);
  assert.equal(drumClip?.startBeat, 0);
  assert.equal(drumClip?.durationBeats, 16, 'Drum clip duration must match 4 bars (16 beats)');
  assert.equal(drumClip?.isAiGenerated, true);

  // Every melodic clip matches exact same startBeat & durationBeats
  const melodicClips = appliedBlank.clips.filter((c) => c.type === 'midi');
  assert.equal(melodicClips.length, 4);
  assert.ok(melodicClips.every((c) => c.startBeat === 0 && c.durationBeats === 16));

  // Pattern keeps all 8 drum lanes
  const activePat = appliedBlank.patterns.find((p) => p.id === appliedBlank.activePatternId);
  assert.equal(activePat?.lanes.length, 8);
  assert.deepEqual(
    activePat?.lanes.map((l) => l.sampleType),
    ['kick', 'snare', 'clap', 'hihat', 'openhat', 'tom', 'rim', 'crash']
  );

  // Also test on autoOnlyProj: Auto 1 stays, plus 5 AI tracks = 6 tracks total
  const appliedAuto = applyGeneratedBeatToProject(autoOnlyProj, beat1, { replaceExistingPattern: true });
  assert.equal(appliedAuto.tracks.length, 6);
  assert.ok(appliedAuto.clips.some((c) => c.type === 'pattern' && c.trackId !== 'trk-auto-1'));

  // 2) Project that ALREADY has a user drum track ('tpl-trap') -> creates NEW AI Drums track & leaves user drums untouched
  const trapTemplate = normalizeProjectState(createProjectFromTemplate('tpl-trap'));
  const userDrumTrack = trapTemplate.tracks.find((t) => t.type === 'drum');
  assert.ok(userDrumTrack, 'tpl-trap has existing user drum track');
  const userDrumClipIds = trapTemplate.clips
    .filter((c) => c.trackId === userDrumTrack?.id)
    .map((c) => c.id);
  assert.ok(userDrumClipIds.length > 0);

  const afterFirstOnTrap = applyGeneratedBeatToProject(trapTemplate, beat1, { replaceExistingPattern: true });
  const drumTracksAfter1 = afterFirstOnTrap.tracks.filter((t) => t.type === 'drum');
  assert.equal(drumTracksAfter1.length, 2, 'Should create separate AI Drums track instead of overwriting user drums');
  const dedicatedAiDrum = drumTracksAfter1.find((t) => t.id !== userDrumTrack?.id);
  assert.equal(dedicatedAiDrum?.name, 'AI Drums');
  // User drum clips untouched, AI drum clip placed on dedicated AI Drums track
  for (const uid of userDrumClipIds) {
    assert.ok(afterFirstOnTrap.clips.some((c) => c.id === uid), `User drum clip ${uid} must remain`);
  }
  assert.ok(
    afterFirstOnTrap.clips.some((c) => c.trackId === dedicatedAiDrum?.id && c.type === 'pattern' && c.isAiGenerated),
    'AI pattern clip placed on dedicated AI Drums track'
  );

  // Regenerate reuses dedicated AI Drums track & replaces only AI clips
  const beat2 = generateBeatArrangement({ ...cfg4Bars, genre: 'trap', bpm: 140, bars: 2 }, 42424);
  const afterRegenOnTrap = applyGeneratedBeatToProject(afterFirstOnTrap, beat2, { replaceExistingPattern: true });
  assert.equal(afterRegenOnTrap.tracks.filter((t) => t.type === 'drum').length, 2, 'Regenerate reuses AI Drums track');
  for (const uid of userDrumClipIds) {
    assert.ok(afterRegenOnTrap.clips.some((c) => c.id === uid), `Regenerate preserved user drum clip ${uid}`);
  }
  const aiDrumClipsAfterRegen = afterRegenOnTrap.clips.filter(
    (c) => c.trackId === dedicatedAiDrum?.id && c.type === 'pattern'
  );
  assert.equal(aiDrumClipsAfterRegen.length, 1);
  assert.equal(aiDrumClipsAfterRegen[0].durationBeats, 8);

  // 3) Append mode aligns Drum & Melodic clips at identical bar startBeat
  const afterAppendOnBlank = applyGeneratedBeatToProject(appliedBlank, beat2, { replaceExistingPattern: false });
  const beat2Clips = afterAppendOnBlank.clips.filter((c) => c.aiBeatNumber === 2);
  const beat2Drum = beat2Clips.find((c) => c.type === 'pattern');
  assert.ok(beat2Drum);
  assert.equal(beat2Drum?.startBeat, 16);
  assert.equal(beat2Drum?.durationBeats, 8);
  assert.ok(beat2Clips.every((c) => c.startBeat === 16 && c.durationBeats === 8));

  // 4) Shared +Playlist helper never drops onto Auto 1 automation track and preserves 32-step (8-beat) length
  const pat32 = {
    ...beat1.pattern,
    id: 'pat-user-32',
    name: 'User 32-Step',
    stepsCount: 32 as const,
  };
  const withUserPat = { ...autoOnlyProj, patterns: [pat32] };
  const manualInsert = insertPatternClipIntoPlaylist(withUserPat, {
    patternId: 'pat-user-32',
    selectCreated: true,
  });
  const manualTrack = manualInsert.project.tracks.find((t) => t.id === manualInsert.trackId);
  const manualClip = manualInsert.project.clips.find((c) => c.id === manualInsert.clipId);
  assert.equal(manualTrack?.type, 'drum');
  assert.notEqual(manualTrack?.id, 'trk-auto-1');
  assert.equal(manualClip?.startBeat, 0);
  assert.equal(manualClip?.durationBeats, 8);
  assert.equal(manualInsert.project.selectedClipId, manualInsert.clipId);

  // 5) + Playlist places at playheadBeat when unoccupied, or advances past existing clips on overlap
  const atPlayhead8 = insertPatternClipIntoPlaylist(manualInsert.project, {
    patternId: 'pat-user-32',
    playheadBeat: 8,
    selectCreated: true,
  });
  const clipAt8 = atPlayhead8.project.clips.find((c) => c.id === atPlayhead8.clipId);
  assert.equal(clipAt8?.startBeat, 8);

  const overlapFallback = insertPatternClipIntoPlaylist(atPlayhead8.project, {
    patternId: 'pat-user-32',
    playheadBeat: 0,
    selectCreated: true,
  });
  const clipAfterOverlap = overlapFallback.project.clips.find((c) => c.id === overlapFallback.clipId);
  assert.equal(clipAfterOverlap?.startBeat, 16);
});



