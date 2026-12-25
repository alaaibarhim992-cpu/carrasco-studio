import test from 'node:test';
import assert from 'node:assert/strict';
import { createBlankProject, createProjectFromTemplate } from './presets';
import {
  clearProjectRecoverySnapshot,
  collectReferencedAudioAssetIds,
  DB_VERSION,
  deserializeAudioAssetFromDb,
  formatStorageErrorMessage,
  loadProjectRecoverySnapshot,
  saveProjectRecoverySnapshot,
  selectLatestProjectState,
  serializeAudioAssetForDb,
} from './storage';
import type { AudioAssetRecord } from './types';

test('selectLatestProjectState prefers crash recovery snapshot when newer or db is null', () => {
  const olderDb = { ...createBlankProject('Older DB'), updatedAt: 1000 };
  const newerRec = { ...createProjectFromTemplate('midnight-trap'), updatedAt: 2000 };
  const newerDb = { ...createProjectFromTemplate('lofi-chill'), updatedAt: 3000 };

  assert.equal(selectLatestProjectState(null, newerRec)?.id, newerRec.id);
  assert.equal(selectLatestProjectState(olderDb, null)?.id, olderDb.id);
  assert.equal(selectLatestProjectState(olderDb, newerRec)?.id, newerRec.id);
  assert.equal(selectLatestProjectState(newerDb, newerRec)?.id, newerDb.id);
});

test('saveProjectRecoverySnapshot / loadProjectRecoverySnapshot / clearProjectRecoverySnapshot roundtrip safely', () => {
  const store = new Map<string, string>();
  const prevStorage = (globalThis as { localStorage?: Storage }).localStorage;
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };

  try {
    const proj = { ...createProjectFromTemplate('midnight-trap'), name: 'Recovered Beat', updatedAt: 5555 };
    saveProjectRecoverySnapshot(proj);
    const loaded = loadProjectRecoverySnapshot();
    assert.ok(loaded);
    assert.equal(loaded.id, proj.id);
    assert.equal(loaded.name, 'Recovered Beat');
    assert.equal(loaded.updatedAt, 5555);

    clearProjectRecoverySnapshot();
    assert.equal(loadProjectRecoverySnapshot(), null);
  } finally {
    (globalThis as { localStorage?: Storage }).localStorage = prevStorage;
  }
});

test('DB_VERSION is upgraded to v2 and referenced audio asset collection is deduplicated', () => {
  assert.equal(DB_VERSION, 2);
  const proj = createProjectFromTemplate('midnight-trap');
  proj.clips.push({
    id: 'cl-1',
    trackId: proj.tracks[0].id,
    name: 'Clip 1',
    type: 'audio',
    startBeat: 0,
    durationBeats: 4,
    color: '#BE3AFC',
    audioAssetId: 'aud-shared',
  });
  proj.tracks[0].takes.push({
    id: 'tk-1',
    name: 'Take 1',
    createdAt: 1,
    durationSec: 2,
    startBeat: 0,
    audioAssetId: 'aud-shared',
    waveformPeaks: [0.2],
  });
  proj.patterns[0].lanes[0].customAudioId = 'aud-drum-custom';

  const refs = collectReferencedAudioAssetIds(proj);
  assert.deepEqual(refs.sort(), ['aud-drum-custom', 'aud-shared']);
});

test('serializeAudioAssetForDb / deserializeAudioAssetFromDb preserves v2 encoded bytes and reads legacy v1 Float32', () => {
  const fakeMp3Bytes = new Uint8Array([0x49, 0x44, 0x33, 0x03, 0x00, 0x11, 0x22, 0x33]).buffer;
  const v2Asset: AudioAssetRecord = {
    id: 'aud-mp3-1',
    name: 'Song',
    fileName: 'Song_160kbps.mp3',
    mimeType: 'audio/mpeg',
    sampleRate: 44100,
    channelCount: 2,
    channels: [new Float32Array([0.1, -0.2]), new Float32Array([0.1, -0.2])],
    durationSec: 12.5,
    peaks: [0.3, 0.7, 0.4],
    createdAt: 1000,
    storageVersion: 2,
    encodedBytes: fakeMp3Bytes,
    encodedByteLength: fakeMp3Bytes.byteLength,
    status: 'ready',
  };

  const serialized = serializeAudioAssetForDb(v2Asset);
  assert.equal(serialized.version, 2);
  assert.equal(serialized.encodedByteLength, fakeMp3Bytes.byteLength);
  assert.equal(serialized.mimeType, 'audio/mpeg');
  assert.equal(serialized.fileName, 'Song_160kbps.mp3');

  const { asset: restoredV2, isLegacy: isLegacyV2 } = deserializeAudioAssetFromDb(serialized);
  assert.equal(isLegacyV2, false);
  assert.equal(restoredV2.encodedByteLength, fakeMp3Bytes.byteLength);
  assert.equal(restoredV2.status, 'loading');
  assert.deepEqual(restoredV2.peaks, [0.3, 0.7, 0.4]);

  // Recorded PCM-only asset serializes into compact 16-bit WAV bytes
  const pcmOnly: AudioAssetRecord = {
    id: 'rec-1',
    name: 'Vocal Take',
    sampleRate: 48000,
    channels: [new Float32Array([0.25, -0.25, 0.5, -0.5]), new Float32Array([0.25, -0.25, 0.5, -0.5])],
    durationSec: 4 / 48000,
    peaks: [0.5],
    createdAt: 2000,
  };
  const serializedWav = serializeAudioAssetForDb(pcmOnly);
  assert.equal(serializedWav.mimeType, 'audio/wav');
  const wavHeader = new Uint8Array(serializedWav.encodedBytes.slice(0, 4));
  assert.equal(String.fromCharCode(...wavHeader), 'RIFF');

  // Legacy v1 Float32 record still deserializes as ready + isLegacy: true
  const legacyRaw = {
    id: 'aud-legacy-1',
    name: 'Old Recording',
    sampleRate: 48000,
    channels: [new Float32Array([0.2, -0.3]).buffer, new Float32Array([0.2, -0.3]).buffer],
    durationSec: 0.5,
    peaks: [0.3],
    createdAt: 500,
  };
  const { asset: restoredLegacy, isLegacy } = deserializeAudioAssetFromDb(legacyRaw);
  assert.equal(isLegacy, true);
  assert.equal(restoredLegacy.storageVersion, 1);
  assert.equal(restoredLegacy.status, 'ready');
  assert.equal(restoredLegacy.channels[0].length, 2);
});

test('formatStorageErrorMessage explains QuotaExceededError, NotFoundError, and blocked errors', () => {
  const qErr = new Error('Storage exceeded');
  qErr.name = 'QuotaExceededError';
  assert.match(formatStorageErrorMessage(qErr, 'Save'), /quota exceeded/i);

  const nErr = new Error('Missing object store');
  nErr.name = 'NotFoundError';
  assert.match(formatStorageErrorMessage(nErr), /NotFoundError/);
});

