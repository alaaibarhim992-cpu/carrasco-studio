import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjectFromTemplate } from '../core/presets';
import { AudioAssetRecord } from '../core/types';
import { DEFAULT_DESKTOP_API_BASE_URL, resolveApiUrl } from '../desktop/apiBase';
import { classifyDroppedFilename } from '../desktop/fileBridge';
import { parseMidiNoteOn } from '../desktop/midiAndAudio';
import { parseProjectBundle, serializeProjectBundle } from '../desktop/projectBundle';
import {
  classifyDesktopShortcut,
  classifyDrumPadKey,
  classifyQwertyPianoKey,
  DRUM_SAMPLER_PADS,
  QWERTY_PIANO_KEYS,
} from '../desktop/shortcuts';

test('resolveApiUrl preserves relative URL on Web/PWA and prepends backend origin on Desktop', () => {
  assert.equal(resolveApiUrl('/api/ai/beat', { desktop: false }), '/api/ai/beat');
  assert.equal(
    resolveApiUrl('/api/ai/beat', { desktop: true }),
    `${DEFAULT_DESKTOP_API_BASE_URL}/api/ai/beat`
  );
  assert.equal(
    resolveApiUrl('api/vocal/analyze', {
      desktop: true,
      baseUrl: 'https://example.run.app/',
    }),
    'https://example.run.app/api/vocal/analyze'
  );
  assert.equal(
    resolveApiUrl('https://custom.api/test', { desktop: true }),
    'https://custom.api/test'
  );
});

test('serializeProjectBundle and parseProjectBundle preserve project tracks, clips, and PCM audio assets', () => {
  const project = createProjectFromTemplate('tpl-trap');
  const assetId = 'vox-take-1';
  const left = new Float32Array([0, 0.25, -0.5, 0.75, -0.125]);
  const right = new Float32Array([0.1, -0.25, 0.5, -0.75, 0.125]);

  const asset: AudioAssetRecord = {
    id: assetId,
    name: 'Lead Take 1.wav',
    sampleRate: 48000,
    channels: [left, right],
    durationSec: left.length / 48000,
    peaks: [0.2, 0.8],
    createdAt: 1700000000000,
  };

  project.tracks[0].takes.push({
    id: 'tk-1',
    name: asset.name,
    createdAt: asset.createdAt,
    durationSec: asset.durationSec,
    startBeat: 0,
    audioAssetId: assetId,
    waveformPeaks: asset.peaks,
  });

  const encoded = serializeProjectBundle(project, { [assetId]: asset });
  const rawJson = new TextDecoder().decode(encoded);
  const restored = parseProjectBundle(rawJson);

  assert.equal(restored.project.name, project.name);
  assert.equal(restored.project.bpm, project.bpm);
  assert.equal(restored.project.tracks.length, project.tracks.length);
  assert.equal(restored.audioAssets.length, 1);
  assert.equal(restored.audioAssets[0].id, assetId);
  assert.equal(restored.audioAssets[0].sampleRate, 48000);
  assert.deepEqual(Array.from(restored.audioAssets[0].channels[0]), Array.from(left));
  assert.deepEqual(Array.from(restored.audioAssets[0].channels[1]), Array.from(right));
});

test('parseProjectBundle rejects malformed or non-project files clearly', () => {
  assert.throws(() => parseProjectBundle('{not-valid-json'), /malformed JSON/i);
  assert.throws(() => parseProjectBundle('{"format":"other"}'), /Unsupported or corrupted/i);
});

test('classifyDesktopShortcut maps transport, workspace keys, project actions, and respects text inputs', () => {
  const base = { ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, targetTag: 'DIV' };

  assert.equal(classifyDesktopShortcut({ ...base, key: ' ', code: 'Space' }), 'toggle-play');
  assert.equal(classifyDesktopShortcut({ ...base, key: ' ', code: 'Space', targetTag: 'INPUT' }), null);
  assert.equal(classifyDesktopShortcut({ ...base, key: ' ', code: 'Space', targetTag: 'TEXTAREA' }), null);
  assert.equal(classifyDesktopShortcut({ ...base, key: ' ', code: 'Space', targetTag: 'SELECT' }), null);
  assert.equal(classifyDesktopShortcut({ ...base, key: ' ', code: 'Space', isContentEditable: true }), null);
  assert.equal(classifyDesktopShortcut({ ...base, key: ' ', code: 'Space', targetTag: 'BUTTON' }), null);
  assert.equal(classifyDesktopShortcut({ ...base, key: ' ', code: 'Space', repeat: true }), null);

  assert.equal(classifyDesktopShortcut({ ...base, key: 'r', code: 'KeyR' }), 'toggle-record');
  assert.equal(classifyDesktopShortcut({ ...base, key: 'm', code: 'KeyM' }), 'toggle-metronome');
  assert.equal(classifyDesktopShortcut({ ...base, key: 'l', code: 'KeyL' }), 'toggle-loop');
  assert.equal(
    classifyDesktopShortcut({ ...base, key: 'l', code: 'KeyL' }, { allowLKeyAsNote: true }),
    null
  );
  assert.equal(
    classifyDesktopShortcut(
      { ...base, key: 'L', code: 'KeyL', shiftKey: true },
      { allowLKeyAsNote: true }
    ),
    'toggle-loop'
  );

  assert.equal(classifyDesktopShortcut({ ...base, key: 'z', ctrlKey: true }), 'undo');
  assert.equal(classifyDesktopShortcut({ ...base, key: 'z', ctrlKey: true, shiftKey: true }), 'redo');
  assert.equal(classifyDesktopShortcut({ ...base, key: 'y', ctrlKey: true }), 'redo');
  assert.equal(classifyDesktopShortcut({ ...base, key: 's', ctrlKey: true }), 'save');
  assert.equal(classifyDesktopShortcut({ ...base, key: 'n', ctrlKey: true }), 'new-project');
  assert.equal(classifyDesktopShortcut({ ...base, key: 'o', ctrlKey: true }), 'open-projects');
  assert.equal(classifyDesktopShortcut({ ...base, key: 'e', ctrlKey: true }), 'open-export');

  assert.equal(classifyDesktopShortcut({ ...base, key: 'F5', code: 'F5' }), 'nav-playlist');
  assert.equal(classifyDesktopShortcut({ ...base, key: 'F6', code: 'F6' }), 'nav-sequencer');
  assert.equal(classifyDesktopShortcut({ ...base, key: 'F7', code: 'F7' }), 'nav-pianoroll');
  assert.equal(classifyDesktopShortcut({ ...base, key: 'F9', code: 'F9' }), 'nav-mixer');
  assert.equal(classifyDesktopShortcut({ ...base, key: 'F1', code: 'F1' }), 'toggle-shortcuts-help');
  assert.equal(classifyDesktopShortcut({ ...base, key: '?', code: 'Slash', shiftKey: true }), 'toggle-shortcuts-help');

  assert.equal(classifyDesktopShortcut({ ...base, key: 'Escape', targetTag: 'INPUT' }), 'escape');
});

test('classifyQwertyPianoKey maps Ableton white/black keys, octave Z/X, e.code layout fallback, and blocks text inputs', () => {
  const base = { ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, targetTag: 'DIV' };

  assert.equal(QWERTY_PIANO_KEYS.length, 17);

  // White keys A S D F G H J K L ;
  assert.deepEqual(classifyQwertyPianoKey({ ...base, key: 'a', code: 'KeyA' }), {
    type: 'note',
    id: 'KeyA',
    semitone: 0,
    isSharp: false,
    keyLabel: 'A',
  });
  assert.deepEqual(classifyQwertyPianoKey({ ...base, key: ';', code: 'Semicolon' }), {
    type: 'note',
    id: 'Semicolon',
    semitone: 16,
    isSharp: false,
    keyLabel: ';',
  });

  // Black keys W E T Y U O P
  assert.deepEqual(classifyQwertyPianoKey({ ...base, key: 'e', code: 'KeyE' }), {
    type: 'note',
    id: 'KeyE',
    semitone: 3,
    isSharp: true,
    keyLabel: 'E',
  });
  assert.deepEqual(classifyQwertyPianoKey({ ...base, key: 'p', code: 'KeyP' }), {
    type: 'note',
    id: 'KeyP',
    semitone: 15,
    isSharp: true,
    keyLabel: 'P',
  });

  // Arabic OS layout fallback via physical e.code
  assert.deepEqual(classifyQwertyPianoKey({ ...base, key: 'ش', code: 'KeyA' }), {
    type: 'note',
    id: 'KeyA',
    semitone: 0,
    isSharp: false,
    keyLabel: 'A',
  });

  // Octave Z / X
  assert.deepEqual(classifyQwertyPianoKey({ ...base, key: 'z', code: 'KeyZ' }), {
    type: 'octave-down',
  });
  assert.deepEqual(classifyQwertyPianoKey({ ...base, key: 'x', code: 'KeyX' }), {
    type: 'octave-up',
  });

  // L key yields to Loop when allowLKeyAsNote is false, plays D+1 when true
  assert.equal(
    classifyQwertyPianoKey({ ...base, key: 'l', code: 'KeyL' }, { allowLKeyAsNote: false }),
    null
  );
  assert.deepEqual(
    classifyQwertyPianoKey({ ...base, key: 'l', code: 'KeyL' }, { allowLKeyAsNote: true }),
    {
      type: 'note',
      id: 'KeyL',
      semitone: 14,
      isSharp: false,
      keyLabel: 'L',
    }
  );

  // Suppressed inside inputs or when modifiers held
  assert.equal(classifyQwertyPianoKey({ ...base, key: 'a', code: 'KeyA', targetTag: 'INPUT' }), null);
  assert.equal(classifyQwertyPianoKey({ ...base, key: 'a', code: 'KeyA', ctrlKey: true }), null);
});

test('classifyDroppedFilename and parseMidiNoteOn handle valid and invalid inputs', () => {
  assert.equal(classifyDroppedFilename('BeatLoop.WAV'), 'audio');
  assert.equal(classifyDroppedFilename('VocalTake.mp3'), 'audio');
  assert.equal(classifyDroppedFilename('LeadLine.mid'), 'midi');
  assert.equal(classifyDroppedFilename('MySong.carrasco.json'), 'project-bundle');
  assert.equal(classifyDroppedFilename('readme.txt'), 'unsupported');

  assert.deepEqual(parseMidiNoteOn(new Uint8Array([0x90, 60, 100])), { pitch: 60, velocity: 100 });
  assert.equal(parseMidiNoteOn(new Uint8Array([0x90, 60, 0])), null);
  assert.equal(parseMidiNoteOn(new Uint8Array([0x80, 60, 64])), null);
});

test('classifyDrumPadKey maps Digit1..Digit8 to 8 independent drum pads and pauses in text fields', () => {
  const base = { ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, targetTag: 'DIV' };
  assert.equal(DRUM_SAMPLER_PADS.length, 8);
  const kick = classifyDrumPadKey({ ...base, key: '1', code: 'Digit1' });
  assert.equal(kick?.pad.sampleType, 'kick');
  assert.equal(kick?.pad.midiNote, 36);
  const crash = classifyDrumPadKey({ ...base, key: '8', code: 'Digit8' });
  assert.equal(crash?.pad.sampleType, 'crash');
  assert.equal(crash?.pad.midiNote, 49);
  assert.equal(classifyDrumPadKey({ ...base, key: '1', code: 'Digit1', targetTag: 'INPUT' }), null);
  assert.equal(classifyDrumPadKey({ ...base, key: '9', code: 'Digit9' }), null);
});
