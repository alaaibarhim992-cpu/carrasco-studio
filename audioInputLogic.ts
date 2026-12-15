import type { AudioDiagnosticsSnapshot } from './audioDiagnostics';

export const MANUAL_LATENCY_OFFSET_KEY = 'carrasco-mic-offset-ms';
export const VOICE_PROCESSING_PREF_KEY = 'carrasco-mic-voice-processing';
export const MIN_MANUAL_LATENCY_OFFSET_MS = -100;
export const MAX_MANUAL_LATENCY_OFFSET_MS = 300;
export const DEFAULT_MANUAL_LATENCY_OFFSET_MS = 0;

export function clampManualLatencyOffsetMs(ms: number): number {
  if (!Number.isFinite(ms)) return DEFAULT_MANUAL_LATENCY_OFFSET_MS;
  return Math.round(Math.max(MIN_MANUAL_LATENCY_OFFSET_MS, Math.min(MAX_MANUAL_LATENCY_OFFSET_MS, ms)));
}

export function readManualLatencyOffsetMs(): number {
  if (typeof localStorage === 'undefined') return DEFAULT_MANUAL_LATENCY_OFFSET_MS;
  try {
    const raw = localStorage.getItem(MANUAL_LATENCY_OFFSET_KEY);
    if (raw === null) return DEFAULT_MANUAL_LATENCY_OFFSET_MS;
    return clampManualLatencyOffsetMs(Number(raw));
  } catch {
    return DEFAULT_MANUAL_LATENCY_OFFSET_MS;
  }
}

export function saveManualLatencyOffsetMs(ms: number): number {
  const clamped = clampManualLatencyOffsetMs(ms);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(MANUAL_LATENCY_OFFSET_KEY, String(clamped));
    } catch {
      // ignore storage quota errors
    }
  }
  return clamped;
}

export function readVoiceProcessingPref(): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    return localStorage.getItem(VOICE_PROCESSING_PREF_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveVoiceProcessingPref(enabled: boolean): boolean {
  const clean = Boolean(enabled);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(VOICE_PROCESSING_PREF_KEY, clean ? '1' : '0');
    } catch {
      // ignore
    }
  }
  return clean;
}

export interface BuildMicConstraintsOptions {
  voiceProcessing: boolean;
  deviceId?: string;
  exactDevice?: boolean;
}

export function buildMicrophoneConstraints(options: BuildMicConstraintsOptions): MediaTrackConstraints {
  const vp = Boolean(options.voiceProcessing);
  const constraints: MediaTrackConstraints & { latency?: { ideal: number } } = {
    echoCancellation: vp,
    noiseSuppression: vp,
    autoGainControl: vp,
    channelCount: { ideal: 1 },
    sampleRate: { ideal: 48000 },
    latency: { ideal: 0 },
  };
  if (options.deviceId && options.deviceId !== 'default') {
    constraints.deviceId = options.exactDevice
      ? { exact: options.deviceId }
      : { ideal: options.deviceId };
  }
  return constraints;
}

export function isBluetoothHeadsetLabel(label?: string | null): boolean {
  if (!label) return false;
  return /bluetooth|airpods|galaxy\s*buds|pixel\s*buds|buds|hands[- ]?free|\bhfp\b|\bhsp\b|headset|wh-1000|wf-1000|jabra|bose\s*qc/i.test(
    label
  );
}

export interface LatencyCompensationInput {
  sampleRate: number;
  baseLatencySec: number;
  outputLatencySec: number;
  inputLatencySec: number;
  prePlayLeadSec: number;
  manualOffsetMs: number;
  playbackActive: boolean;
}

export function computeRecordingLatencyCompensationFrames(input: LatencyCompensationInput): {
  totalFrames: number;
  totalMs: number;
  autoMs: number;
  manualMs: number;
} {
  const sr = Math.max(8000, Number.isFinite(input.sampleRate) ? input.sampleRate : 48000);
  const manualMs = clampManualLatencyOffsetMs(input.manualOffsetMs);
  if (!input.playbackActive) {
    // Even without backing playback, trim initial pre-roll only if negative manual offset isn't below 0
    return { totalFrames: 0, totalMs: 0, autoMs: 0, manualMs };
  }

  const base = Number.isFinite(input.baseLatencySec) ? Math.max(0, Math.min(0.25, input.baseLatencySec)) : 0;
  const out = Number.isFinite(input.outputLatencySec) ? Math.max(0, Math.min(0.25, input.outputLatencySec)) : 0;
  const inp = Number.isFinite(input.inputLatencySec) ? Math.max(0, Math.min(0.25, input.inputLatencySec)) : 0;
  const lead = Number.isFinite(input.prePlayLeadSec) ? Math.max(0, Math.min(0.25, input.prePlayLeadSec)) : 0;

  const autoMs = Number(((base + out + inp + lead) * 1000).toFixed(2));
  const totalMs = Math.max(0, Number((autoMs + manualMs).toFixed(2)));
  const totalFrames = Math.round((totalMs / 1000) * sr);
  return { totalFrames, totalMs, autoMs, manualMs };
}

export function generateLoopbackCalibrationBurst(sampleRate: number): Float32Array {
  const sr = Math.max(8000, sampleRate);
  const durSamples = Math.round(0.16 * sr);
  const out = new Float32Array(durSamples);
  // 3 short windowed tone bursts with uneven spacing (0ms, 43ms, 107ms) for unmistakable correlation peak
  const pulseStartsSec = [0.0, 0.043, 0.107];
  const pulseLen = Math.round(0.012 * sr);
  for (let p = 0; p < pulseStartsSec.length; p++) {
    const startIdx = Math.round(pulseStartsSec[p] * sr);
    const freq = 1480 + p * 340;
    for (let i = 0; i < pulseLen && startIdx + i < durSamples; i++) {
      const win = Math.sin((Math.PI * i) / Math.max(1, pulseLen - 1));
      out[startIdx + i] += Math.sin((2 * Math.PI * freq * i) / sr) * win * 0.72;
    }
  }
  return out;
}

export function measureLoopbackLatencyMs(
  recordedMono: Float32Array,
  referenceBurst: Float32Array,
  sampleRate: number,
  expectedMinMs = 4,
  expectedMaxMs = 420
): { ok: boolean; latencyMs: number; confidence: number; peakAmplitude: number } {
  const sr = Math.max(8000, sampleRate);
  let peakAmplitude = 0;
  for (let i = 0; i < recordedMono.length; i++) {
    const a = Math.abs(recordedMono[i]);
    if (a > peakAmplitude) peakAmplitude = a;
  }
  if (peakAmplitude < 0.008 || recordedMono.length < referenceBurst.length + Math.round(0.01 * sr)) {
    return { ok: false, latencyMs: 0, confidence: 0, peakAmplitude };
  }

  let refEnergy = 0;
  for (let i = 0; i < referenceBurst.length; i++) {
    refEnergy += referenceBurst[i] * referenceBurst[i];
  }
  if (refEnergy <= 1e-9) {
    return { ok: false, latencyMs: 0, confidence: 0, peakAmplitude };
  }

  const minLag = Math.max(0, Math.floor((expectedMinMs / 1000) * sr));
  const maxLag = Math.min(
    recordedMono.length - referenceBurst.length - 1,
    Math.ceil((expectedMaxMs / 1000) * sr)
  );
  if (maxLag <= minLag) {
    return { ok: false, latencyMs: 0, confidence: 0, peakAmplitude };
  }

  let bestCorr = 0;
  let bestLag = minLag;
  const coarseStep = Math.max(1, Math.floor(sr / 12000)); // ~4 samples coarse pass

  for (let lag = minLag; lag <= maxLag; lag += coarseStep) {
    let dot = 0;
    let sigEnergy = 0;
    for (let j = 0; j < referenceBurst.length; j++) {
      const s = recordedMono[lag + j];
      dot += s * referenceBurst[j];
      sigEnergy += s * s;
    }
    const norm = Math.sqrt(refEnergy * sigEnergy);
    const corr = norm > 1e-8 ? dot / norm : 0;
    if (corr > bestCorr) {
      bestCorr = corr;
      bestLag = lag;
    }
  }

  // Fine single-sample refinement around bestLag
  const fineStart = Math.max(minLag, bestLag - coarseStep * 2);
  const fineEnd = Math.min(maxLag, bestLag + coarseStep * 2);
  for (let lag = fineStart; lag <= fineEnd; lag++) {
    let dot = 0;
    let sigEnergy = 0;
    for (let j = 0; j < referenceBurst.length; j++) {
      const s = recordedMono[lag + j];
      dot += s * referenceBurst[j];
      sigEnergy += s * s;
    }
    const norm = Math.sqrt(refEnergy * sigEnergy);
    const corr = norm > 1e-8 ? dot / norm : 0;
    if (corr > bestCorr) {
      bestCorr = corr;
      bestLag = lag;
    }
  }

  const latencyMs = Number(((bestLag / sr) * 1000).toFixed(1));
  return {
    ok: bestCorr >= 0.28,
    latencyMs,
    confidence: Number(bestCorr.toFixed(3)),
    peakAmplitude: Number(peakAmplitude.toFixed(4)),
  };
}

export function classifyInputLevelDbfs(peakLinear: number): {
  dbfs: number;
  status: 'silent' | 'low' | 'healthy' | 'hot' | 'clipping';
} {
  if (!Number.isFinite(peakLinear) || peakLinear <= 0.001) {
    return { dbfs: -60, status: 'silent' };
  }
  const dbfs = Number(Math.max(-60, Math.min(3, 20 * Math.log10(peakLinear))).toFixed(1));
  if (dbfs <= -59.5) return { dbfs: -60, status: 'silent' };
  if (dbfs < -36) return { dbfs, status: 'low' };
  if (dbfs >= -1) return { dbfs, status: 'clipping' };
  if (dbfs >= -6) return { dbfs, status: 'hot' };
  return { dbfs, status: 'healthy' };
}

export function formatAudioHealthReport(
  snapshot: AudioDiagnosticsSnapshot,
  extra?: { manualOffsetMs?: number; voiceProcessing?: boolean }
): string {
  const s = snapshot.recording.appliedSettings;
  const micSummary = s
    ? `${s.sampleRate ?? 'n/a'} Hz, ch=${s.channelCount ?? 'n/a'}, AEC=${String(
        s.echoCancellation ?? 'n/a'
      )}, NS=${String(s.noiseSuppression ?? 'n/a')}, AGC=${String(s.autoGainControl ?? 'n/a')}${
        s.deviceLabel ? `, device="${s.deviceLabel}"` : ''
      }`
    : 'not-initialized';

  const eventsSummary =
    snapshot.recentEvents && snapshot.recentEvents.length > 0
      ? snapshot.recentEvents
          .slice(-50)
          .map((ev) => `${new Date(ev.ts).toISOString().slice(11, 23)} [${ev.screen}] ${ev.kind}: ${ev.detail}`)
          .join('\n  ')
      : 'none';

  const clipEntries = Object.entries(snapshot.liveClipSourceCounts ?? {});
  const clipSummary =
    clipEntries.length > 0
      ? clipEntries.map(([clipId, count]) => `${clipId}:${count}`).join(', ')
      : 'none';
  const graphPathsText =
    snapshot.graphConnectionPathsCount !== null && snapshot.graphConnectionPathsCount !== undefined
      ? String(snapshot.graphConnectionPathsCount)
      : 'n/a';

  const st = snapshot.audioAssetsStorage;
  const dbStores = st?.objectStores?.length ? st.objectStores.join(',') : 'unknown';
  const usageStr = st?.storageUsageBytes !== null && st?.storageUsageBytes !== undefined ? `${st.storageUsageBytes}` : 'n/a';
  const quotaStr = st?.storageQuotaBytes !== null && st?.storageQuotaBytes !== undefined ? `${st.storageQuotaBytes}` : 'n/a';
  const persistedStr = st?.persisted === null || st?.persisted === undefined ? 'n/a' : String(st.persisted);
  const assetLines =
    snapshot.audioAssetEntries && snapshot.audioAssetEntries.length > 0
      ? snapshot.audioAssetEntries
          .map(
            (a) =>
              `id=${a.id}, file="${a.fileName}", memBytes=${a.bytesInMemory}, persistedBytes=${a.bytesPersisted}, status=${a.status}, lastSave=${a.lastSaveResult}, error=${a.errorName ?? 'none'}`
          )
          .join('\n  ')
      : 'none';
  const assetEventLines =
    snapshot.assetEvents && snapshot.assetEvents.length > 0
      ? snapshot.assetEvents
          .slice(-30)
          .map((ev) => `${new Date(ev.ts).toISOString().slice(11, 23)} [${ev.assetId}] ${ev.kind}: ${ev.detail}`)
          .join('\n  ')
      : 'none';

  const aiStatus = snapshot.aiStatus;
  const aiRequests = snapshot.aiRequests ?? [];
  const aiCountsText = aiStatus?.dailyCounts
    ? `beat=${aiStatus.dailyCounts.beat ?? 0}, assistant=${aiStatus.dailyCounts.assistant ?? 0}, audio=${aiStatus.dailyCounts.audio ?? 0}, ping=${aiStatus.dailyCounts.ping ?? 0}`
    : 'beat=0, assistant=0, audio=0, ping=0';
  const aiRequestLines =
    aiRequests.length > 0
      ? aiRequests
          .slice(-20)
          .map(
            (r) =>
              `${new Date(r.ts).toISOString().slice(11, 23)} tool=${r.tool} mode=${r.mode} status=${r.status} latency=${r.latencyMs}ms err=${r.errorCode ?? 'none'} validation=${r.validationErrors ?? 'none'}`
          )
          .join('\n  ')
      : 'none';

  return [
    'CARRASCO STUDIO — Audio Health Report',
    `Engine: id=${snapshot.engineId}, enginesCreated=${snapshot.enginesCreated} (${snapshot.engineIds.join(',') || 'none'}), activeScreen=${snapshot.activeScreen}`,
    `Context: state=${snapshot.contextState}, created=${snapshot.contextsCreated}, alive=${snapshot.contextsAlive}, sampleRate=${snapshot.sampleRate} Hz, hint=${snapshot.latencyHint}`,
    `Latencies: base=${snapshot.baseLatencyMs ?? 'n/a'} ms, output=${snapshot.outputLatencyMs ?? 'n/a'} ms, lookahead=${snapshot.lookaheadMs} ms`,
    `Scheduler: activeLoops=${snapshot.schedulerLoopsRunning}, restarts=${snapshot.schedulerRestarts}, ticks=${snapshot.tickCount} (avg=${snapshot.tickAvgMs} ms, p95=${snapshot.tickP95Ms} ms, max=${snapshot.tickMaxMs} ms, lagOverLookahead=${snapshot.tickOverLookaheadCount})`,
    `Graph & Voices: fullRebuilds=${snapshot.graphFullRebuilds}, incrementalSyncs=${snapshot.graphIncrementalSyncs}, graphPaths=${graphPathsText}, scheduledVoices=${snapshot.activeScheduledVoices}, liveVoices=${snapshot.activeLiveVoices}, sourcesAlive=${snapshot.sourcesAlive}, oscAlive=${snapshot.oscillatorsAlive}, duplicateScheduled=${snapshot.duplicateScheduledCount}, duplicateBeatIter=${snapshot.duplicateBeatIterCount}, droppedLate=${snapshot.droppedLateEventsCount}, eventRegistrySize=${snapshot.eventRegistrySize}`,
    `Audio Clips: liveSourcesTotal=${snapshot.liveClipSourcesTotal ?? 0}, dupClipBlocked=${snapshot.duplicateClipSourcesBlocked ?? 0}, perClip=[${clipSummary}]`,
    `Main Thread: longTasks=${snapshot.longTaskCount}, maxMs=${snapshot.longTaskMaxMs}, totalMs=${snapshot.longTaskTotalMs}`,
    `Recording: method=${snapshot.recording.captureMethod}, latencyComp=${snapshot.recording.latencyCompMs} ms, manualOffset=${extra?.manualOffsetMs ?? 0} ms, voiceProcessing=${extra?.voiceProcessing ? 'on' : 'off'}`,
    `Capture Telemetry: chunks=${snapshot.recording.chunksCaptured}, dropped=${snapshot.recording.droppedChunks}, suspends=${snapshot.recording.contextSuspends}, warning=${snapshot.recording.lastWarning ?? 'none'}`,
    `Microphone Settings: ${micSummary}`,
    `Audio Assets:\n  DB: name=${st?.dbName ?? 'carrasco_studio_db'}, version=${st?.dbVersion ?? 'n/a'}, objectStores=[${dbStores}]\n  Storage: usage=${usageStr} B, quota=${quotaStr} B, persisted=${persistedStr}\n  Assets (${snapshot.audioAssetEntries?.length ?? 0}):\n  ${assetLines}\n  Asset Events (${snapshot.assetEvents?.length ?? 0}/30):\n  ${assetEventLines}`,
    `AI:\n  Config: mode=${aiStatus?.mode ?? 'auto'}, model=${aiStatus?.modelId ?? 'gemini-3.5-flash-lite'}, key=${aiStatus?.keyStatus ?? 'unknown'}, todayCounts=[${aiCountsText}], lastQuotaError=${aiStatus?.lastQuotaError ?? 'none'}\n  Requests (${aiRequests.length}/20):\n  ${aiRequestLines}`,
    `Recent Events (${snapshot.recentEvents?.length ?? 0}/50):\n  ${eventsSummary}`,
  ].join('\n');
}
