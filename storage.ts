import { audioDiagnostics } from './audioDiagnostics';
import { AudioAssetRecord, ProjectState, TempoDetectionResult, UserPresetRecord } from './types';
import { encodeWavBuffer } from './wavEncoder';

export const DB_NAME = 'carrasco_studio_db';
export const DB_VERSION = 2;
const STORE_PROJECTS = 'projects';
const STORE_ASSETS = 'audio_assets';
const STORE_PRESETS = 'user_presets';
const LAST_PROJECT_KEY = 'carrasco_last_project_id';
const CRASH_RECOVERY_KEY = 'carrasco_crash_recovery_project_v1';

export function saveProjectRecoverySnapshot(project: ProjectState): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(CRASH_RECOVERY_KEY, JSON.stringify(project));
    localStorage.setItem(LAST_PROJECT_KEY, project.id);
  } catch {
    // ignore storage quota errors on secondary snapshot
  }
}

export function loadProjectRecoverySnapshot(): ProjectState | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(CRASH_RECOVERY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ProjectState;
    if (!parsed || typeof parsed.id !== 'string' || !Array.isArray(parsed.tracks)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearProjectRecoverySnapshot(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(CRASH_RECOVERY_KEY);
  } catch {
    // ignore
  }
}

export function selectLatestProjectState(
  dbProject: ProjectState | null,
  recoveryProject: ProjectState | null
): ProjectState | null {
  if (!dbProject) return recoveryProject;
  if (!recoveryProject) return dbProject;
  const dbTime = typeof dbProject.updatedAt === 'number' ? dbProject.updatedAt : 0;
  const recTime = typeof recoveryProject.updatedAt === 'number' ? recoveryProject.updatedAt : 0;
  return recTime >= dbTime ? recoveryProject : dbProject;
}

export function collectReferencedAudioAssetIds(project: ProjectState | null | undefined): string[] {
  if (!project) return [];
  const ids = new Set<string>();
  for (const clip of project.clips ?? []) {
    if (clip.audioAssetId) ids.add(clip.audioAssetId);
  }
  for (const track of project.tracks ?? []) {
    for (const take of track.takes ?? []) {
      if (take.audioAssetId) ids.add(take.audioAssetId);
    }
  }
  for (const pat of project.patterns ?? []) {
    for (const lane of pat.lanes ?? []) {
      if (lane.customAudioId) ids.add(lane.customAudioId);
    }
  }
  return Array.from(ids);
}

export interface SerializedAudioAssetLegacy {
  id: string;
  name: string;
  sampleRate: number;
  channels: ArrayBuffer[] | Float32Array[];
  durationSec: number;
  peaks: number[];
  createdAt: number;
  fileName?: string;
  mimeType?: string;
}

export interface SerializedAudioAssetV2 {
  version: 2;
  id: string;
  name: string;
  fileName: string;
  mimeType: string;
  sampleRate: number;
  channelCount: number;
  durationSec: number;
  peaks: number[];
  createdAt: number;
  encodedBytes: ArrayBuffer;
  encodedByteLength: number;
  tempoAnalysis?: TempoDetectionResult;
}

export type SerializedAudioAssetAny = SerializedAudioAssetV2 | SerializedAudioAssetLegacy;

export function formatStorageErrorMessage(err: unknown, contextLabel?: string): string {
  const name = err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err ?? 'Unknown storage error');
  const prefix = contextLabel ? `${contextLabel}: ` : '';
  if (name === 'QuotaExceededError' || /quota/i.test(msg)) {
    return `${prefix}Device storage quota exceeded. Free space on your device or delete unused projects.`;
  }
  if (name === 'NotFoundError') {
    return `${prefix}Offline audio database store was missing (NotFoundError). Reload the app to finish migrating storage.`;
  }
  if (/blocked/i.test(msg)) {
    return `${prefix}Storage upgrade blocked by another open tab. Close other CARRASCO STUDIO tabs and try again.`;
  }
  return `${prefix}${msg}`;
}

export function inferAudioMimeType(fileName?: string, explicitMime?: string): string {
  if (explicitMime && explicitMime.trim()) return explicitMime.trim();
  const lower = (fileName ?? '').toLowerCase();
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.m4a') || lower.endsWith('.mp4')) return 'audio/mp4';
  if (lower.endsWith('.flac')) return 'audio/flac';
  return 'audio/wav';
}

export function computeAssetMemoryBytes(asset: AudioAssetRecord): number {
  const chBytes = (asset.channels ?? []).reduce((s, ch) => s + (ch?.byteLength ?? 0), 0);
  const encBytes = asset.encodedBytes?.byteLength ?? 0;
  return chBytes + encBytes;
}

export function serializeAudioAssetForDb(asset: AudioAssetRecord): SerializedAudioAssetV2 {
  const fileName = asset.fileName || asset.name || `${asset.id}.wav`;
  let encodedBytes: ArrayBuffer;
  let mimeType = inferAudioMimeType(fileName, asset.mimeType);

  if (asset.encodedBytes && asset.encodedBytes.byteLength > 0) {
    encodedBytes = asset.encodedBytes.slice(0);
  } else if (asset.channels && asset.channels.length > 0 && asset.channels[0].length > 0) {
    const chL = asset.channels[0];
    const chR = asset.channels[1] ?? chL;
    const wav = encodeWavBuffer(chL, chR, asset.sampleRate || 48000, 16);
    const copy = new Uint8Array(wav.byteLength);
    copy.set(wav);
    encodedBytes = copy.buffer;
    mimeType = 'audio/wav';
  } else {
    throw new Error(`Audio asset "${fileName}" has no encoded bytes or PCM samples to persist.`);
  }

  return {
    version: 2,
    id: asset.id,
    name: asset.name,
    fileName,
    mimeType,
    sampleRate: asset.sampleRate || 48000,
    channelCount: asset.channelCount ?? Math.max(1, asset.channels?.length ?? 2),
    durationSec: asset.durationSec,
    peaks: Array.isArray(asset.peaks) ? asset.peaks.slice() : [],
    createdAt: asset.createdAt || Date.now(),
    encodedBytes,
    encodedByteLength: encodedBytes.byteLength,
    ...(asset.tempoAnalysis ? { tempoAnalysis: asset.tempoAnalysis } : {}),
  };
}

export function deserializeAudioAssetFromDb(raw: SerializedAudioAssetAny): {
  asset: AudioAssetRecord;
  isLegacy: boolean;
} {
  const maybeV2 = raw as Partial<SerializedAudioAssetV2>;
  if (
    (maybeV2.version === 2 || maybeV2.encodedBytes instanceof ArrayBuffer) &&
    maybeV2.encodedBytes instanceof ArrayBuffer &&
    maybeV2.encodedBytes.byteLength > 0
  ) {
    const asset: AudioAssetRecord = {
      id: raw.id,
      name: raw.name,
      fileName: maybeV2.fileName || raw.name,
      mimeType: inferAudioMimeType(maybeV2.fileName || raw.name, maybeV2.mimeType),
      sampleRate: raw.sampleRate || 48000,
      channelCount: maybeV2.channelCount ?? 2,
      channels: [],
      durationSec: raw.durationSec || 0,
      peaks: Array.isArray(raw.peaks) ? raw.peaks.slice() : [],
      createdAt: raw.createdAt ?? Date.now(),
      storageVersion: 2,
      encodedBytes: maybeV2.encodedBytes,
      encodedByteLength: maybeV2.encodedByteLength ?? maybeV2.encodedBytes.byteLength,
      status: 'loading',
      ...(maybeV2.tempoAnalysis ? { tempoAnalysis: maybeV2.tempoAnalysis } : {}),
    };
    return { asset, isLegacy: false };
  }

  const legacy = raw as SerializedAudioAssetLegacy;
  const channels = (legacy.channels ?? []).map((buf) =>
    buf instanceof Float32Array ? buf : new Float32Array(buf)
  );
  const byteLen = channels.reduce((s, ch) => s + ch.byteLength, 0);
  const asset: AudioAssetRecord = {
    id: legacy.id,
    name: legacy.name,
    fileName: legacy.fileName || legacy.name,
    mimeType: inferAudioMimeType(legacy.fileName || legacy.name, legacy.mimeType),
    sampleRate: legacy.sampleRate || 48000,
    channelCount: Math.max(1, channels.length),
    channels,
    durationSec: legacy.durationSec || 0,
    peaks: Array.isArray(legacy.peaks) ? legacy.peaks.slice() : [],
    createdAt: legacy.createdAt ?? Date.now(),
    storageVersion: 1,
    encodedByteLength: byteLen,
    status: channels.length > 0 && channels[0].length > 0 ? 'ready' : 'error',
    errorMessage:
      channels.length > 0 && channels[0].length > 0
        ? undefined
        : 'Legacy stored audio asset contained no samples.',
  };
  return { asset, isLegacy: true };
}

function ensureObjectStores(db: IDBDatabase, prevVersion: number): void {
  const created: string[] = [];
  if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
    db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
    created.push(STORE_PROJECTS);
  }
  if (!db.objectStoreNames.contains(STORE_ASSETS)) {
    db.createObjectStore(STORE_ASSETS, { keyPath: 'id' });
    created.push(STORE_ASSETS);
  }
  if (!db.objectStoreNames.contains(STORE_PRESETS)) {
    db.createObjectStore(STORE_PRESETS, { keyPath: 'id' });
    created.push(STORE_PRESETS);
  }
  if (created.length > 0 || prevVersion < DB_VERSION) {
    audioDiagnostics.recordAssetEvent(
      'db-upgrade',
      'db',
      `v${prevVersion}->v${DB_VERSION}, created=[${created.join(',') || 'none'}]`
    );
  }
}

export async function refreshStorageDiagnostics(db?: IDBDatabase): Promise<{
  persisted: boolean | null;
  usage: number | null;
  quota: number | null;
}> {
  if (db) {
    audioDiagnostics.updateAudioAssetsStorage({
      dbName: DB_NAME,
      dbVersion: db.version,
      objectStores: Array.from(db.objectStoreNames),
    });
  }
  let persisted: boolean | null = null;
  let usage: number | null = null;
  let quota: number | null = null;
  if (typeof navigator !== 'undefined' && navigator.storage) {
    try {
      if (typeof navigator.storage.persisted === 'function') {
        persisted = await navigator.storage.persisted();
      }
    } catch {
      persisted = null;
    }
    try {
      if (typeof navigator.storage.estimate === 'function') {
        const est = await navigator.storage.estimate();
        usage = typeof est.usage === 'number' ? est.usage : null;
        quota = typeof est.quota === 'number' ? est.quota : null;
      }
    } catch {
      // ignore estimate failure
    }
  }
  audioDiagnostics.updateAudioAssetsStorage({
    storageUsageBytes: usage,
    storageQuotaBytes: quota,
    persisted,
  });
  return { persisted, usage, quota };
}

export async function requestPersistentStorage(): Promise<boolean | null> {
  if (typeof navigator === 'undefined' || !navigator.storage) {
    return null;
  }
  try {
    let persisted =
      typeof navigator.storage.persisted === 'function'
        ? await navigator.storage.persisted()
        : false;
    if (!persisted && typeof navigator.storage.persist === 'function') {
      persisted = await navigator.storage.persist();
      audioDiagnostics.recordAssetEvent('persist-request', 'storage', `persisted=${persisted}`);
    }
    await refreshStorageDiagnostics();
    return persisted;
  } catch {
    await refreshStorageDiagnostics();
    return null;
  }
}

function openStudioDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available'));
      return;
    }
    let settled = false;
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (ev) => {
      try {
        ensureObjectStores(req.result, ev.oldVersion ?? 0);
      } catch (err) {
        if (!settled) {
          settled = true;
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      }
    };
    req.onblocked = () => {
      audioDiagnostics.recordAssetEvent(
        'db-blocked',
        'db',
        `Upgrade to v${DB_VERSION} blocked by another open tab`
      );
      if (!settled) {
        settled = true;
        reject(
          new Error(
            'IndexedDB upgrade blocked by another open CARRASCO STUDIO tab. Close other tabs and retry.'
          )
        );
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        audioDiagnostics.recordAssetEvent('db-versionchange', 'db', 'Closing DB for incoming upgrade');
        db.close();
      };
      audioDiagnostics.updateAudioAssetsStorage({
        dbName: DB_NAME,
        dbVersion: db.version,
        objectStores: Array.from(db.objectStoreNames),
      });
      if (!settled) {
        settled = true;
        resolve(db);
      }
    };
    req.onerror = () => {
      if (!settled) {
        settled = true;
        reject(req.error ?? new Error('Failed to open IndexedDB'));
      }
    };
  });
}

function awaitTxRequest<T>(tx: IDBTransaction, req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    let hasResult = false;
    let resultVal: T;
    let settled = false;

    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      reject(err instanceof Error ? err : new Error(String(err ?? 'IndexedDB transaction failed')));
    };

    req.onsuccess = () => {
      hasResult = true;
      resultVal = req.result;
    };
    req.onerror = () => fail(req.error ?? tx.error ?? new Error('IndexedDB request failed'));
    tx.onerror = () => fail(tx.error ?? req.error ?? new Error('IndexedDB transaction error'));
    tx.onabort = () => fail(tx.error ?? req.error ?? new Error('IndexedDB transaction aborted'));
    tx.oncomplete = () => {
      if (settled) return;
      settled = true;
      if (hasResult) {
        resolve(resultVal);
      } else {
        resolve(req.result);
      }
    };
  });
}

function awaitTxMultiGet<T>(
  tx: IDBTransaction,
  store: IDBObjectStore,
  keys: string[]
): Promise<Array<{ id: string; value: T | undefined; error?: string }>> {
  return new Promise((resolve, reject) => {
    if (keys.length === 0) {
      resolve([]);
      return;
    }
    const items: Array<{ id: string; value: T | undefined; error?: string }> = keys.map((id) => ({
      id,
      value: undefined,
    }));
    let settled = false;
    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      reject(err instanceof Error ? err : new Error(String(err ?? 'IndexedDB transaction failed')));
    };

    keys.forEach((id, idx) => {
      try {
        const req = store.get(id);
        req.onsuccess = () => {
          items[idx].value = req.result as T | undefined;
        };
        req.onerror = () => {
          items[idx].error = req.error ? `${req.error.name}: ${req.error.message}` : 'Read error';
        };
      } catch (err) {
        items[idx].error = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
      }
    });

    tx.onerror = () => fail(tx.error ?? new Error('IndexedDB read transaction failed'));
    tx.onabort = () => fail(tx.error ?? new Error('IndexedDB read transaction aborted'));
    tx.oncomplete = () => {
      if (settled) return;
      settled = true;
      resolve(items);
    };
  });
}

export async function saveProjectToDb(project: ProjectState): Promise<void> {
  const db = await openStudioDb();
  try {
    const txWrite = db.transaction(STORE_PROJECTS, 'readwrite');
    await awaitTxRequest(txWrite, txWrite.objectStore(STORE_PROJECTS).put(project));

    const txVerify = db.transaction(STORE_PROJECTS, 'readonly');
    const saved = await awaitTxRequest<ProjectState | undefined>(
      txVerify,
      txVerify.objectStore(STORE_PROJECTS).get(project.id)
    );
    if (!saved || saved.id !== project.id) {
      throw new Error(`Project "${project.name}" failed read-back verification in IndexedDB.`);
    }
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(LAST_PROJECT_KEY, project.id);
      } catch {
        // ignore localStorage failure when IDB succeeded
      }
    }
  } finally {
    db.close();
  }
}

export async function loadAllProjectsFromDb(): Promise<ProjectState[]> {
  const db = await openStudioDb();
  try {
    const tx = db.transaction(STORE_PROJECTS, 'readonly');
    const items = (await awaitTxRequest(tx, tx.objectStore(STORE_PROJECTS).getAll())) as ProjectState[];
    return items.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  } finally {
    db.close();
  }
}

export async function loadLastProjectFromDb(): Promise<ProjectState | null> {
  const all = await loadAllProjectsFromDb();
  if (all.length === 0) return null;
  if (typeof localStorage !== 'undefined') {
    const lastId = localStorage.getItem(LAST_PROJECT_KEY);
    if (lastId) {
      const match = all.find((p) => p.id === lastId);
      if (match) return match;
    }
  }
  return all[0] ?? null;
}

export async function deleteProjectFromDb(projectId: string): Promise<void> {
  const db = await openStudioDb();
  try {
    const tx = db.transaction(STORE_PROJECTS, 'readwrite');
    await awaitTxRequest(tx, tx.objectStore(STORE_PROJECTS).delete(projectId));
  } finally {
    db.close();
  }
}

export async function saveAudioAssetToDb(
  asset: AudioAssetRecord
): Promise<{ persistedBytes: number }> {
  const fileName = asset.fileName || asset.name || asset.id;
  audioDiagnostics.upsertAudioAssetDiagnostic(asset.id, {
    fileName,
    bytesInMemory: computeAssetMemoryBytes(asset),
    status: asset.status ?? 'ready',
    lastSaveResult: 'pending',
    errorName: null,
  });

  let db: IDBDatabase | null = null;
  try {
    const serialized = serializeAudioAssetForDb(asset);
    const expectedBytes = serialized.encodedByteLength;
    db = await openStudioDb();

    const txWrite = db.transaction(STORE_ASSETS, 'readwrite');
    await awaitTxRequest(txWrite, txWrite.objectStore(STORE_ASSETS).put(serialized));

    const txVerify = db.transaction(STORE_ASSETS, 'readonly');
    const verified = await awaitTxRequest<SerializedAudioAssetV2 | undefined>(
      txVerify,
      txVerify.objectStore(STORE_ASSETS).get(asset.id)
    );
    const readBackBytes =
      verified && verified.encodedBytes instanceof ArrayBuffer
        ? verified.encodedBytes.byteLength
        : 0;
    if (!verified || readBackBytes !== expectedBytes || readBackBytes <= 0) {
      const mismatchErr = new Error(
        `Audio asset "${fileName}" verification mismatch (expected ${expectedBytes} B, read back ${readBackBytes} B).`
      );
      mismatchErr.name = 'StorageVerificationError';
      throw mismatchErr;
    }

    audioDiagnostics.upsertAudioAssetDiagnostic(asset.id, {
      fileName,
      bytesInMemory: computeAssetMemoryBytes(asset),
      bytesPersisted: readBackBytes,
      status: asset.status ?? 'ready',
      lastSaveResult: 'ok',
      errorName: null,
    });
    audioDiagnostics.recordAssetEvent(
      'save-verify-ok',
      asset.id,
      `"${fileName}" verified ${readBackBytes} B`
    );
    await refreshStorageDiagnostics(db);
    return { persistedBytes: readBackBytes };
  } catch (err) {
    const errName = err instanceof Error ? err.name || 'Error' : 'Error';
    const message = formatStorageErrorMessage(err, `Saving "${fileName}"`);
    audioDiagnostics.upsertAudioAssetDiagnostic(asset.id, {
      fileName,
      bytesInMemory: computeAssetMemoryBytes(asset),
      lastSaveResult: 'error',
      errorName: errName,
    });
    audioDiagnostics.recordAssetEvent('save-error', asset.id, `${errName}: ${message}`);
    await refreshStorageDiagnostics(db ?? undefined);
    const wrapped = new Error(message);
    wrapped.name = errName;
    throw wrapped;
  } finally {
    if (db) db.close();
  }
}

export async function loadAudioAssetsByIdsFromDb(ids: string[]): Promise<{
  assets: AudioAssetRecord[];
  missingIds: string[];
  legacyAssets: AudioAssetRecord[];
  errors: Array<{ id: string; error: string }>;
}> {
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
  if (uniqueIds.length === 0) {
    return { assets: [], missingIds: [], legacyAssets: [], errors: [] };
  }

  const db = await openStudioDb();
  try {
    const tx = db.transaction(STORE_ASSETS, 'readonly');
    const rawItems = await awaitTxMultiGet<SerializedAudioAssetAny>(
      tx,
      tx.objectStore(STORE_ASSETS),
      uniqueIds
    );
    const assets: AudioAssetRecord[] = [];
    const legacyAssets: AudioAssetRecord[] = [];
    const missingIds: string[] = [];
    const errors: Array<{ id: string; error: string }> = [];

    for (const item of rawItems) {
      if (item.error) {
        errors.push({ id: item.id, error: item.error });
        audioDiagnostics.upsertAudioAssetDiagnostic(item.id, {
          status: 'error',
          errorName: 'ReadError',
        });
        audioDiagnostics.recordAssetEvent('load-error', item.id, item.error);
        continue;
      }
      if (!item.value) {
        missingIds.push(item.id);
        audioDiagnostics.upsertAudioAssetDiagnostic(item.id, {
          bytesPersisted: 0,
          status: 'missing',
          errorName: 'MissingAsset',
        });
        audioDiagnostics.recordAssetEvent('load-missing', item.id, 'Not found in audio_assets');
        continue;
      }
      const { asset, isLegacy } = deserializeAudioAssetFromDb(item.value);
      assets.push(asset);
      if (isLegacy) {
        legacyAssets.push(asset);
      }
      audioDiagnostics.upsertAudioAssetDiagnostic(asset.id, {
        fileName: asset.fileName || asset.name,
        bytesInMemory: computeAssetMemoryBytes(asset),
        bytesPersisted: asset.encodedByteLength ?? 0,
        status: asset.status ?? 'ready',
        lastSaveResult: isLegacy ? 'legacy' : 'ok',
        errorName: null,
      });
      audioDiagnostics.recordAssetEvent(
        isLegacy ? 'load-legacy-v1' : 'load-v2-ok',
        asset.id,
        `"${asset.fileName || asset.name}" ${asset.encodedByteLength ?? 0} B`
      );
    }

    await refreshStorageDiagnostics(db);
    return { assets, missingIds, legacyAssets, errors };
  } finally {
    db.close();
  }
}

export async function verifyAudioAssetsPersistedInDb(ids: string[]): Promise<{
  ok: boolean;
  missingIds: string[];
  verifiedBytes: Record<string, number>;
}> {
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
  if (uniqueIds.length === 0) {
    return { ok: true, missingIds: [], verifiedBytes: {} };
  }
  const db = await openStudioDb();
  try {
    const tx = db.transaction(STORE_ASSETS, 'readonly');
    const items = await awaitTxMultiGet<SerializedAudioAssetAny>(
      tx,
      tx.objectStore(STORE_ASSETS),
      uniqueIds
    );
    const missingIds: string[] = [];
    const verifiedBytes: Record<string, number> = {};
    for (const item of items) {
      if (!item.value || item.error) {
        missingIds.push(item.id);
        continue;
      }
      const maybeV2 = item.value as Partial<SerializedAudioAssetV2>;
      if (maybeV2.encodedBytes instanceof ArrayBuffer && maybeV2.encodedBytes.byteLength > 0) {
        verifiedBytes[item.id] = maybeV2.encodedBytes.byteLength;
      } else {
        const legacy = item.value as SerializedAudioAssetLegacy;
        const legacyLen = (legacy.channels ?? []).reduce((s, c) => s + (c?.byteLength ?? 0), 0);
        if (legacyLen > 0) {
          verifiedBytes[item.id] = legacyLen;
        } else {
          missingIds.push(item.id);
        }
      }
    }
    return {
      ok: missingIds.length === 0,
      missingIds,
      verifiedBytes,
    };
  } finally {
    db.close();
  }
}

export async function convertLegacyAudioAssetToV2(asset: AudioAssetRecord): Promise<number> {
  if (asset.storageVersion === 2 || !asset.channels || asset.channels.length === 0) {
    return asset.encodedByteLength ?? 0;
  }
  const { persistedBytes } = await saveAudioAssetToDb({
    ...asset,
    storageVersion: 2,
    status: 'ready',
  });
  audioDiagnostics.recordAssetEvent(
    'legacy-converted-v2',
    asset.id,
    `Converted Float32 -> WAV (${persistedBytes} B)`
  );
  return persistedBytes;
}

export async function loadAllAudioAssetsFromDb(): Promise<AudioAssetRecord[]> {
  const db = await openStudioDb();
  try {
    const tx = db.transaction(STORE_ASSETS, 'readonly');
    const rawList = (await awaitTxRequest(
      tx,
      tx.objectStore(STORE_ASSETS).getAll()
    )) as SerializedAudioAssetAny[];
    return rawList.map((raw) => deserializeAudioAssetFromDb(raw).asset);
  } finally {
    db.close();
  }
}

export async function saveUserPresetToDb(preset: UserPresetRecord): Promise<void> {
  const db = await openStudioDb();
  try {
    const tx = db.transaction(STORE_PRESETS, 'readwrite');
    await awaitTxRequest(tx, tx.objectStore(STORE_PRESETS).put(preset));
  } finally {
    db.close();
  }
}

export async function loadUserPresetsFromDb(): Promise<UserPresetRecord[]> {
  const db = await openStudioDb();
  try {
    const tx = db.transaction(STORE_PRESETS, 'readonly');
    const list = (await awaitTxRequest(
      tx,
      tx.objectStore(STORE_PRESETS).getAll()
    )) as UserPresetRecord[];
    return list.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  } finally {
    db.close();
  }
}

