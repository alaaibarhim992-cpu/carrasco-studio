import type { AIRequestLogEntry, AIMode, AIToolId } from './ai/types';

export interface AudioDiagnosticActionEntry {
  ts: number;
  kind: 'full-rebuild' | 'incremental-sync' | 'scheduler-start' | 'scheduler-stop';
  detail: string;
  tracks: number;
}

export type AudioDiagnosticEventKind =
  | 'screen-open'
  | 'screen-close'
  | 'engine-created'
  | 'context-created'
  | 'graph-rebuild'
  | 'graph-sync'
  | 'scheduler-start'
  | 'scheduler-stop'
  | 'playback-start'
  | 'playback-stop'
  | 'audio-clip-start'
  | 'audio-clip-end'
  | 'audio-clip-blocked';

export interface AudioDiagnosticEventEntry {
  ts: number;
  kind: AudioDiagnosticEventKind;
  detail: string;
  screen: string;
}

export interface DuplicateEventSample {
  key: string;
  beatKey: string;
  whenSec: number;
  beat: number;
  count: number;
}

export interface RecordingDiagnosticInfo {
  chunksCaptured: number;
  droppedChunks: number;
  contextSuspends: number;
  latencyCompMs: number;
  captureMethod: 'audioworklet' | 'scriptprocessor' | 'none';
  appliedSettings: {
    sampleRate?: number;
    channelCount?: number;
    echoCancellation?: boolean | string;
    noiseSuppression?: boolean;
    autoGainControl?: boolean;
    latency?: number;
    deviceLabel?: string;
  } | null;
  lastWarning: string | null;
}

export interface AudioAssetDiagnosticEntry {
  id: string;
  fileName: string;
  bytesInMemory: number;
  bytesPersisted: number;
  status: 'ready' | 'loading' | 'missing' | 'error';
  lastSaveResult: 'ok' | 'error' | 'pending' | 'legacy' | 'none';
  errorName: string | null;
}

export interface AudioAssetStorageInfo {
  dbName: string;
  dbVersion: number | null;
  objectStores: string[];
  storageUsageBytes: number | null;
  storageQuotaBytes: number | null;
  persisted: boolean | null;
}

export interface AudioAssetDiagnosticEvent {
  ts: number;
  kind: string;
  assetId: string;
  detail: string;
}

export interface AiHealthStatusInfo {
  mode: AIMode;
  modelId: string;
  keyStatus: 'present' | 'missing' | 'unknown';
  dailyDate: string;
  dailyCounts: Record<AIToolId, number>;
  lastQuotaError: string | null;
}

export interface AudioDiagnosticsSnapshot {
  enabled: boolean;
  engineId: string;
  enginesCreated: number;
  engineIds: string[];
  activeScreen: string;
  contextsCreated: number;
  contextsAlive: number;
  contextState: AudioContextState | 'none';
  sampleRate: number;
  baseLatencyMs: number | null;
  outputLatencyMs: number | null;
  latencyHint: string;
  schedulerLoopsRunning: number;
  schedulerRestarts: number;
  graphFullRebuilds: number;
  graphIncrementalSyncs: number;
  scheduledEventsTotal: number;
  duplicateScheduledCount: number;
  duplicateBeatIterCount: number;
  droppedLateEventsCount: number;
  eventRegistrySize: number;
  duplicateSamples: DuplicateEventSample[];
  activeLiveVoices: number;
  activeScheduledVoices: number;
  sourcesCreated: number;
  sourcesDisposed: number;
  sourcesAlive: number;
  oscillatorsCreated: number;
  oscillatorsDisposed: number;
  oscillatorsAlive: number;
  nodesCreated: number;
  nodesDisposed: number;
  longTaskCount: number;
  longTaskMaxMs: number;
  longTaskTotalMs: number;
  tickCount: number;
  tickAvgMs: number;
  tickP95Ms: number;
  tickMaxMs: number;
  tickOverLookaheadCount: number;
  lookaheadMs: number;
  liveClipSourceCounts: Record<string, number>;
  liveClipSourcesTotal: number;
  duplicateClipSourcesBlocked: number;
  graphConnectionPathsCount: number | null;
  recording: RecordingDiagnosticInfo;
  audioAssetsStorage: AudioAssetStorageInfo;
  audioAssetEntries: AudioAssetDiagnosticEntry[];
  assetEvents: AudioAssetDiagnosticEvent[];
  aiStatus: AiHealthStatusInfo;
  aiRequests: AIRequestLogEntry[];
  recentActions: AudioDiagnosticActionEntry[];
  recentEvents: AudioDiagnosticEventEntry[];
}

function readInitialDebugFlag(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const winFlag = (window as unknown as { __CARRASCO_AUDIO_DEBUG__?: boolean })
      .__CARRASCO_AUDIO_DEBUG__;
    if (winFlag === true) return true;
    if (window.localStorage?.getItem('carrasco-audio-debug') === '1') return true;
  } catch {
    // ignore storage errors
  }
  return false;
}

class AudioDiagnosticsCollector {
  private enabled = readInitialDebugFlag();
  private activeEngineId = 'none';
  private engineIdsList: string[] = [];
  private activeScreen = 'unknown';

  private contextsCreated = 0;
  private contextStates = new Map<number, AudioContextState>();
  private nextCtxId = 1;
  private ctxIdMap = new WeakMap<BaseAudioContext, number>();

  private contextState: AudioContextState | 'none' = 'none';
  private sampleRate = 48000;
  private baseLatencyMs: number | null = null;
  private outputLatencyMs: number | null = null;
  private latencyHint = 'default';

  private activeSchedulerLoops = new Set<string>();
  private schedulerRestarts = 0;
  private graphFullRebuilds = 0;
  private graphIncrementalSyncs = 0;

  private scheduledEventsTotal = 0;
  private duplicateScheduledCount = 0;
  private duplicateBeatIterCount = 0;
  private droppedLateEventsCount = 0;
  private eventRegistrySize = 0;
  private seenTimeKeys = new Map<string, DuplicateEventSample>();
  private seenBeatKeys = new Map<string, number>();

  private activeScheduledVoices = 0;
  private sourcesCreated = 0;
  private sourcesDisposed = 0;
  private oscillatorsCreated = 0;
  private oscillatorsDisposed = 0;
  private nodesCreated = 0;
  private nodesDisposed = 0;

  private longTaskCount = 0;
  private longTaskMaxMs = 0;
  private longTaskTotalMs = 0;
  private longTaskObserver: PerformanceObserver | null = null;

  private tickCount = 0;
  private tickDeltasMs: number[] = [];
  private lastTickPerfMs = 0;
  private tickOverLookaheadCount = 0;
  private lookaheadMs = 140;
  private liveClipSourceCounts: Record<string, number> = {};
  private duplicateClipSourcesBlocked = 0;
  private graphConnectionPathsCount: number | null = null;

  private recentActions: AudioDiagnosticActionEntry[] = [];
  private recentEvents: AudioDiagnosticEventEntry[] = [];
  private audioAssetsStorage: AudioAssetStorageInfo = {
    dbName: 'carrasco_studio_db',
    dbVersion: null,
    objectStores: [],
    storageUsageBytes: null,
    storageQuotaBytes: null,
    persisted: null,
  };
  private audioAssetEntries = new Map<string, AudioAssetDiagnosticEntry>();
  private assetEvents: AudioAssetDiagnosticEvent[] = [];
  private aiStatus: AiHealthStatusInfo = {
    mode: 'auto',
    modelId: 'gemini-3.5-flash-lite',
    keyStatus: 'unknown',
    dailyDate: '',
    dailyCounts: { beat: 0, assistant: 0, audio: 0, ping: 0 },
    lastQuotaError: null,
  };
  private aiRequests: AIRequestLogEntry[] = [];
  private recording: RecordingDiagnosticInfo = {
    chunksCaptured: 0,
    droppedChunks: 0,
    contextSuspends: 0,
    latencyCompMs: 0,
    captureMethod: 'none',
    appliedSettings: null,
    lastWarning: null,
  };

  constructor() {
    this.ensureMaps();
    this.attachLongTaskObserver();
  }

  private ensureMaps(): void {
    if (!(this.contextStates instanceof Map)) {
      this.contextStates = new Map<number, AudioContextState>();
    }
    if (!(this.ctxIdMap instanceof WeakMap)) {
      this.ctxIdMap = new WeakMap<BaseAudioContext, number>();
    }
    if (!(this.activeSchedulerLoops instanceof Set)) {
      this.activeSchedulerLoops = new Set<string>();
    }
    if (!(this.seenTimeKeys instanceof Map)) {
      this.seenTimeKeys = new Map<string, DuplicateEventSample>();
    }
    if (!(this.seenBeatKeys instanceof Map)) {
      this.seenBeatKeys = new Map<string, number>();
    }
    if (!(this.audioAssetEntries instanceof Map)) {
      this.audioAssetEntries = new Map<string, AudioAssetDiagnosticEntry>();
    }
  }

  public isEnabled(): boolean {
    if (!this.enabled && typeof window !== 'undefined') {
      const winFlag = (window as unknown as { __CARRASCO_AUDIO_DEBUG__?: boolean })
        .__CARRASCO_AUDIO_DEBUG__;
      if (winFlag === true) {
        this.enabled = true;
      }
    }
    return this.enabled;
  }

  public setEnabled(next: boolean): void {
    this.enabled = next;
    this.attachLongTaskObserver();
  }

  private attachLongTaskObserver(): void {
    if (this.longTaskObserver || typeof PerformanceObserver === 'undefined') return;
    try {
      const supported = PerformanceObserver.supportedEntryTypes ?? [];
      if (!supported.includes('longtask')) return;
      this.longTaskObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          this.longTaskCount++;
          this.longTaskTotalMs += entry.duration;
          if (entry.duration > this.longTaskMaxMs) {
            this.longTaskMaxMs = entry.duration;
          }
        }
      });
      this.longTaskObserver.observe({ entryTypes: ['longtask'] });
    } catch {
      // PerformanceObserver longtask not available
    }
  }

  private pushEvent(kind: AudioDiagnosticEventKind, detail: string, screenOverride?: string): void {
    if (!Array.isArray(this.recentEvents)) this.recentEvents = [];
    this.recentEvents.push({
      ts: Date.now(),
      kind,
      detail,
      screen: screenOverride ?? this.activeScreen,
    });
    if (this.recentEvents.length > 50) {
      this.recentEvents.shift();
    }
  }

  public recordEngineCreated(engineId: string): void {
    this.activeEngineId = engineId;
    if (!Array.isArray(this.engineIdsList)) this.engineIdsList = [];
    if (!this.engineIdsList.includes(engineId)) {
      this.engineIdsList.push(engineId);
    }
    this.pushEvent('engine-created', `id=${engineId}, total=${this.engineIdsList.length}`);
  }

  public setActiveScreen(screen: string): void {
    const clean = screen || 'unknown';
    if (this.activeScreen === clean) return;
    if (this.activeScreen && this.activeScreen !== 'unknown') {
      this.pushEvent('screen-close', this.activeScreen, this.activeScreen);
    }
    this.activeScreen = clean;
    this.pushEvent('screen-open', clean, clean);
  }

  public setEventRegistrySize(size: number): void {
    this.eventRegistrySize = Math.max(0, size);
  }

  public recordPlaybackStart(detail = ''): void {
    this.pushEvent('playback-start', detail);
  }

  public recordPlaybackStop(detail = ''): void {
    this.pushEvent('playback-stop', detail);
  }

  public resetCounters(keepContextMeta = true): void {
    this.ensureMaps();
    this.schedulerRestarts = 0;
    this.graphFullRebuilds = 0;
    this.graphIncrementalSyncs = 0;
    this.scheduledEventsTotal = 0;
    this.duplicateScheduledCount = 0;
    this.duplicateBeatIterCount = 0;
    this.droppedLateEventsCount = 0;
    this.eventRegistrySize = 0;
    this.seenTimeKeys.clear();
    this.seenBeatKeys.clear();
    this.sourcesCreated = 0;
    this.sourcesDisposed = 0;
    this.oscillatorsCreated = 0;
    this.oscillatorsDisposed = 0;
    this.nodesCreated = 0;
    this.nodesDisposed = 0;
    this.longTaskCount = 0;
    this.longTaskMaxMs = 0;
    this.longTaskTotalMs = 0;
    this.tickCount = 0;
    this.tickDeltasMs = [];
    this.lastTickPerfMs = 0;
    this.tickOverLookaheadCount = 0;
    this.duplicateClipSourcesBlocked = 0;
    this.recentActions = [];
    this.recentEvents = [];
    if (!keepContextMeta) {
      this.contextsCreated = 0;
      this.contextStates.clear();
      this.liveClipSourceCounts = {};
      this.graphConnectionPathsCount = null;
    }
  }

  public recordContextCreated(ctx: AudioContext, latencyHint = 'default'): void {
    this.ensureMaps();
    let id = this.ctxIdMap.get(ctx);
    if (!id) {
      id = this.nextCtxId++;
      this.ctxIdMap.set(ctx, id);
      this.contextsCreated++;
      this.pushEvent('context-created', `ctx#${id}, sr=${ctx.sampleRate}, state=${ctx.state}`);
    }
    this.contextStates.set(id, ctx.state);
    this.latencyHint = latencyHint;
    this.updateContextTelemetry(ctx);
  }

  public updateContextTelemetry(ctx: AudioContext | null): void {
    if (!ctx) {
      this.contextState = 'none';
      return;
    }
    this.ensureMaps();
    const id = this.ctxIdMap.get(ctx);
    if (id) {
      this.contextStates.set(id, ctx.state);
    }
    this.contextState = ctx.state;
    this.sampleRate = ctx.sampleRate || 48000;
    const rawBase = (ctx as AudioContext & { baseLatency?: number }).baseLatency;
    const rawOut = (ctx as AudioContext & { outputLatency?: number }).outputLatency;
    this.baseLatencyMs =
      typeof rawBase === 'number' && Number.isFinite(rawBase)
        ? Number((rawBase * 1000).toFixed(2))
        : null;
    this.outputLatencyMs =
      typeof rawOut === 'number' && Number.isFinite(rawOut)
        ? Number((rawOut * 1000).toFixed(2))
        : null;
  }

  public recordSchedulerLoopStart(loopId: string): void {
    this.ensureMaps();
    this.activeSchedulerLoops.add(loopId);
    this.schedulerRestarts++;
    this.lastTickPerfMs = 0;
    this.pushAction({
      ts: Date.now(),
      kind: 'scheduler-start',
      detail: loopId,
      tracks: 0,
    });
    this.pushEvent('scheduler-start', loopId);
  }

  public recordSchedulerLoopStop(loopId: string): void {
    this.ensureMaps();
    this.activeSchedulerLoops.delete(loopId);
    this.lastTickPerfMs = 0;
    this.pushAction({
      ts: Date.now(),
      kind: 'scheduler-stop',
      detail: loopId,
      tracks: 0,
    });
    this.pushEvent('scheduler-stop', loopId);
  }

  public recordSchedulerTick(lookaheadSec: number): void {
    this.lookaheadMs = Math.round(lookaheadSec * 1000);
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (this.lastTickPerfMs > 0) {
      const delta = nowMs - this.lastTickPerfMs;
      this.tickDeltasMs.push(delta);
      if (this.tickDeltasMs.length > 320) {
        this.tickDeltasMs.shift();
      }
      if (delta > this.lookaheadMs) {
        this.tickOverLookaheadCount++;
      }
    }
    this.lastTickPerfMs = nowMs;
    this.tickCount++;
  }

  public recordGraphRebuild(kind: 'full-rebuild' | 'incremental-sync', tracks: number, detail: string): void {
    if (kind === 'full-rebuild') {
      this.graphFullRebuilds++;
      this.pushEvent('graph-rebuild', `tracks=${tracks} (${detail})`);
    } else {
      this.graphIncrementalSyncs++;
      this.pushEvent('graph-sync', `tracks=${tracks}`);
    }
    this.pushAction({ ts: Date.now(), kind, detail, tracks });
  }

  private pushAction(entry: AudioDiagnosticActionEntry): void {
    if (!Array.isArray(this.recentActions)) this.recentActions = [];
    this.recentActions.push(entry);
    if (this.recentActions.length > 60) {
      this.recentActions.shift();
    }
  }

  public recordScheduledEvent(params: {
    kind: 'midi' | 'drum' | 'audio' | 'click';
    trackId: string;
    clipId: string;
    itemKey: string;
    beat: number;
    whenSec: number;
    iteration?: number;
    epoch?: number;
  }): void {
    this.ensureMaps();
    this.scheduledEventsTotal++;

    const timeBucket = Math.round(params.whenSec * 67);
    const timeKey = `${params.kind}|${params.trackId}|${params.clipId}|${params.itemKey}|t=${timeBucket}`;
    const beatKey = `${params.kind}|${params.trackId}|${params.clipId}|${params.itemKey}|e=${params.epoch ?? 0}|i=${params.iteration ?? 0}|b=${Math.round(params.beat * 1000)}`;

    const prevTime = this.seenTimeKeys.get(timeKey);
    if (prevTime) {
      this.duplicateScheduledCount++;
      prevTime.count++;
    } else {
      this.seenTimeKeys.set(timeKey, {
        key: timeKey,
        beatKey,
        whenSec: Number(params.whenSec.toFixed(4)),
        beat: Number(params.beat.toFixed(4)),
        count: 1,
      });
      if (this.seenTimeKeys.size > 4000) {
        const firstKey = this.seenTimeKeys.keys().next().value;
        if (firstKey !== undefined) this.seenTimeKeys.delete(firstKey);
      }
    }

    const prevBeatCount = this.seenBeatKeys.get(beatKey) ?? 0;
    if (prevBeatCount > 0) {
      this.duplicateBeatIterCount++;
    }
    this.seenBeatKeys.set(beatKey, prevBeatCount + 1);
    if (this.seenBeatKeys.size > 4000) {
      const firstKey = this.seenBeatKeys.keys().next().value;
      if (firstKey !== undefined) this.seenBeatKeys.delete(firstKey);
    }
  }

  public recordDroppedLateEvent(): void {
    this.droppedLateEventsCount++;
  }

  public trackAudioSource(node: AudioNode, kind: 'osc' | 'buffer' | 'node'): void {
    this.nodesCreated++;
    if (kind === 'osc' || kind === 'buffer') {
      this.sourcesCreated++;
      if (kind === 'osc') this.oscillatorsCreated++;
      const src = node as AudioScheduledSourceNode;
      let handled = false;
      const markDone = () => {
        if (handled) return;
        handled = true;
        this.sourcesDisposed++;
        this.nodesDisposed++;
        if (kind === 'osc') this.oscillatorsDisposed++;
      };
      if (typeof src.addEventListener === 'function') {
        src.addEventListener('ended', markDone, { once: true });
      }
    }
  }

  public markNodeDisposed(kind: 'osc' | 'buffer' | 'node'): void {
    this.nodesDisposed++;
    if (kind === 'osc' || kind === 'buffer') {
      this.sourcesDisposed++;
      if (kind === 'osc') this.oscillatorsDisposed++;
    }
  }

  public setActiveScheduledVoices(count: number): void {
    this.activeScheduledVoices = Math.max(0, count);
  }

  public setLiveAudioClipSources(counts: Record<string, number>): void {
    this.liveClipSourceCounts = { ...counts };
  }

  public recordAudioClipEvent(
    kind: 'audio-clip-start' | 'audio-clip-end' | 'audio-clip-blocked',
    detail: string
  ): void {
    if (kind === 'audio-clip-blocked') {
      this.duplicateClipSourcesBlocked++;
    }
    this.pushEvent(kind, detail);
  }

  public setGraphConnectionPathsCount(count: number | null): void {
    this.graphConnectionPathsCount =
      typeof count === 'number' && Number.isFinite(count) ? Math.max(0, Math.round(count)) : null;
  }

  public updateRecordingMetrics(patch: Partial<RecordingDiagnosticInfo>): void {
    this.recording = { ...this.recording, ...patch };
  }

  public updateAudioAssetsStorage(patch: Partial<AudioAssetStorageInfo>): void {
    this.audioAssetsStorage = {
      ...this.audioAssetsStorage,
      ...patch,
      objectStores: patch.objectStores
        ? [...patch.objectStores]
        : [...this.audioAssetsStorage.objectStores],
    };
  }

  public upsertAudioAssetDiagnostic(
    id: string,
    patch: Partial<AudioAssetDiagnosticEntry>
  ): void {
    this.ensureMaps();
    const prev = this.audioAssetEntries.get(id) ?? {
      id,
      fileName: 'unknown',
      bytesInMemory: 0,
      bytesPersisted: 0,
      status: 'loading' as const,
      lastSaveResult: 'none' as const,
      errorName: null,
    };
    this.audioAssetEntries.set(id, { ...prev, ...patch, id });
  }

  public recordAssetEvent(kind: string, assetId: string, detail: string): void {
    if (!Array.isArray(this.assetEvents)) this.assetEvents = [];
    this.assetEvents.push({ ts: Date.now(), kind, assetId, detail });
    if (this.assetEvents.length > 30) {
      this.assetEvents.splice(0, this.assetEvents.length - 30);
    }
  }

  public updateAiStatus(patch: Partial<AiHealthStatusInfo>): void {
    this.aiStatus = {
      ...this.aiStatus,
      ...patch,
      dailyCounts: patch.dailyCounts
        ? { ...patch.dailyCounts }
        : { ...this.aiStatus.dailyCounts },
    };
  }

  public recordAiRequest(entry: AIRequestLogEntry): void {
    if (!Array.isArray(this.aiRequests)) this.aiRequests = [];
    this.aiRequests.push({
      id: entry.id,
      ts: entry.ts,
      tool: entry.tool,
      mode: entry.mode,
      status: entry.status,
      latencyMs: Math.max(0, Math.round(entry.latencyMs)),
      validationErrors: entry.validationErrors ? entry.validationErrors.slice(0, 180) : null,
      errorCode: entry.errorCode ?? null,
    });
    if (this.aiRequests.length > 20) {
      this.aiRequests.splice(0, this.aiRequests.length - 20);
    }
  }

  public setAiRequests(entries: AIRequestLogEntry[]): void {
    this.aiRequests = entries.slice(-20).map((e) => ({
      ...e,
      validationErrors: e.validationErrors ? e.validationErrors.slice(0, 180) : null,
    }));
  }

  public getSnapshot(activeLiveVoices = 0): AudioDiagnosticsSnapshot {
    this.ensureMaps();
    const sorted = [...this.tickDeltasMs].sort((a, b) => a - b);
    const avg =
      sorted.length > 0 ? sorted.reduce((acc, v) => acc + v, 0) / sorted.length : 0;
    const p95 =
      sorted.length > 0 ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : 0;
    const max = sorted.length > 0 ? sorted[sorted.length - 1] : 0;

    let alive = 0;
    this.contextStates.forEach((st) => {
      if (st !== 'closed') alive++;
    });

    const dupSamples = Array.from(this.seenTimeKeys.values())
      .filter((it) => it.count > 1)
      .slice(-20);

    const liveClipSourcesTotal = Object.values(this.liveClipSourceCounts).reduce(
      (sum, n) => sum + n,
      0
    );

    return {
      enabled: this.isEnabled(),
      engineId: this.activeEngineId,
      enginesCreated: this.engineIdsList.length,
      engineIds: [...this.engineIdsList],
      activeScreen: this.activeScreen,
      contextsCreated: this.contextsCreated,
      contextsAlive: alive,
      contextState: this.contextState,
      sampleRate: this.sampleRate,
      baseLatencyMs: this.baseLatencyMs,
      outputLatencyMs: this.outputLatencyMs,
      latencyHint: this.latencyHint,
      schedulerLoopsRunning: this.activeSchedulerLoops.size,
      schedulerRestarts: this.schedulerRestarts,
      graphFullRebuilds: this.graphFullRebuilds,
      graphIncrementalSyncs: this.graphIncrementalSyncs,
      scheduledEventsTotal: this.scheduledEventsTotal,
      duplicateScheduledCount: this.duplicateScheduledCount,
      duplicateBeatIterCount: this.duplicateBeatIterCount,
      droppedLateEventsCount: this.droppedLateEventsCount,
      eventRegistrySize: this.eventRegistrySize,
      duplicateSamples: dupSamples,
      activeLiveVoices,
      activeScheduledVoices: this.activeScheduledVoices,
      sourcesCreated: this.sourcesCreated,
      sourcesDisposed: this.sourcesDisposed,
      sourcesAlive: Math.max(0, this.sourcesCreated - this.sourcesDisposed),
      oscillatorsCreated: this.oscillatorsCreated,
      oscillatorsDisposed: this.oscillatorsDisposed,
      oscillatorsAlive: Math.max(0, this.oscillatorsCreated - this.oscillatorsDisposed),
      nodesCreated: this.nodesCreated,
      nodesDisposed: this.nodesDisposed,
      longTaskCount: this.longTaskCount,
      longTaskMaxMs: Number(this.longTaskMaxMs.toFixed(2)),
      longTaskTotalMs: Number(this.longTaskTotalMs.toFixed(2)),
      tickCount: this.tickCount,
      tickAvgMs: Number(avg.toFixed(2)),
      tickP95Ms: Number(p95.toFixed(2)),
      tickMaxMs: Number(max.toFixed(2)),
      tickOverLookaheadCount: this.tickOverLookaheadCount,
      lookaheadMs: this.lookaheadMs,
      liveClipSourceCounts: { ...this.liveClipSourceCounts },
      liveClipSourcesTotal,
      duplicateClipSourcesBlocked: this.duplicateClipSourcesBlocked,
      graphConnectionPathsCount: this.graphConnectionPathsCount,
      recording: { ...this.recording },
      audioAssetsStorage: {
        ...this.audioAssetsStorage,
        objectStores: [...this.audioAssetsStorage.objectStores],
      },
      audioAssetEntries: Array.from(this.audioAssetEntries.values()),
      assetEvents: this.assetEvents.slice(-30),
      aiStatus: {
        ...this.aiStatus,
        dailyCounts: { ...this.aiStatus.dailyCounts },
      },
      aiRequests: this.aiRequests.slice(-20),
      recentActions: this.recentActions.slice(-20),
      recentEvents: this.recentEvents.slice(-50),
    };
  }
}

function getGlobalDiagnostics(): AudioDiagnosticsCollector {
  const g = globalThis as unknown as { __CARRASCO_AUDIO_DIAGNOSTICS__?: AudioDiagnosticsCollector };
  if (!g.__CARRASCO_AUDIO_DIAGNOSTICS__) {
    g.__CARRASCO_AUDIO_DIAGNOSTICS__ = new AudioDiagnosticsCollector();
  }
  return g.__CARRASCO_AUDIO_DIAGNOSTICS__;
}

export const audioDiagnostics = getGlobalDiagnostics();
