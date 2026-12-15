import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Circle,
  Headphones,
  Layers,
  Mic,
  Play,
  Plus,
  Scissors,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { AIVocalPanel } from './AIVocalPanel';
import { NumericDraftInput } from './NumericDraftInput';
import { audioEngine, MeterSnapshot } from '../core/audioEngine';
import { useLiveMeters } from '../core/useAudioTelemetry';
import type { RecordingDiagnosticInfo } from '../core/audioDiagnostics';
import {
  classifyInputLevelDbfs,
  clampManualLatencyOffsetMs,
  isBluetoothHeadsetLabel,
  MAX_MANUAL_LATENCY_OFFSET_MS,
  MIN_MANUAL_LATENCY_OFFSET_MS,
} from '../core/audioInputLogic';
import { VOCAL_PRESETS } from '../core/presets';
import { readStudioCanvasPalette, useStudioThemeSignal } from '../core/theme';
import { computeWaveformPeaks } from '../core/wavEncoder';
import { SUPPORTED_AUDIO_ACCEPT, validateAudioFile } from '../core/waveformCache';
import { isDesktopApp } from '../desktop/apiBase';
import { openDesktopFiles } from '../desktop/fileBridge';
import {
  AudioAssetRecord,
  CompRegion,
  Language,
  ProjectState,
  Track,
  VocalTake,
} from '../core/types';
import { UI_TEXT } from '../core/i18n';

interface VocalStudioViewProps {
  project: ProjectState;
  isRecording: boolean;
  isPlaying: boolean;
  meters?: MeterSnapshot;
  audioAssets: Record<string, AudioAssetRecord>;
  lang: Language;
  onSelectTrack: (trackId: string) => void;
  onUpdateTrack: (trackId: string, patch: Partial<Track>) => void;
  onUpdateProject: (patch: Partial<ProjectState>) => void;
  onTogglePlay: () => void;
  onStartVocalRecord: (
    trackId: string,
    monitorFxTrackId?: string | null,
    deviceId?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onStopVocalRecord: (trackId: string) => void;
  onImportVocalFile: (trackId: string, file: File) => Promise<void>;
  onTrimVocalTake: (trackId: string, takeId: string, startPct: number, endPct: number) => Promise<void>;
  onSplitVocalTake: (trackId: string, takeId: string, splitPct: number) => Promise<void>;
  onBounceCompToTrack: (trackId: string, mergedAsset: AudioAssetRecord) => void;
  onSaveProcessedVocal?: (params: {
    trackId: string;
    processedAsset: AudioAssetRecord;
    harmonyAsset?: AudioAssetRecord;
    adlibsAsset?: AudioAssetRecord;
    recommendedEffects: import('../core/types').EffectInstance[];
  }) => void;
  onAddAudioTrack?: () => void;
}

export const VocalStudioView: React.FC<VocalStudioViewProps> = React.memo(({
  project,
  isRecording,
  isPlaying,
  meters: metersProp,
  audioAssets,
  lang,
  onSelectTrack,
  onUpdateTrack,
  onUpdateProject,
  onTogglePlay,
  onStartVocalRecord,
  onStopVocalRecord,
  onImportVocalFile,
  onTrimVocalTake,
  onSplitVocalTake,
  onBounceCompToTrack,
  onSaveProcessedVocal,
  onAddAudioTrack,
}) => {
  const [micStatus, setMicStatus] = useState<string>('');
  const [importError, setImportError] = useState<string>('');
  const [monitorFx, setMonitorFx] = useState<boolean>(true);
  const [compDrafts, setCompDrafts] = useState<Record<string, { startPct: number; endPct: number }>>({});
  const [isDraggingAudio, setIsDraggingAudio] = useState(false);
  const [inputDevices, setInputDevices] = useState<Array<{ deviceId: string; label: string }>>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('default');
  const [voiceProcessing, setVoiceProcessing] = useState<boolean>(() => audioEngine.getVoiceProcessing());
  const [manualOffsetMs, setManualOffsetMs] = useState<number>(() => audioEngine.getManualLatencyOffsetMs());
  const [appliedSettings, setAppliedSettings] = useState<RecordingDiagnosticInfo['appliedSettings']>(() =>
    audioEngine.getMicAppliedSettings()
  );
  const [recordingStats, setRecordingStats] = useState<RecordingDiagnosticInfo>(() =>
    audioEngine.getDiagnosticsSnapshot().recording
  );
  const [micReady, setMicReady] = useState<boolean>(false);
  const liveMeters = useLiveMeters('vocals', false, isRecording || micReady, 0, metersProp === undefined);
  const meters = metersProp ?? liveMeters;
  const t = UI_TEXT[lang];
  const audioTracks = project.tracks.filter((tr) => tr.type === 'audio');
  const activeTrack =
    audioTracks.find((tr) => tr.id === project.selectedTrackId) ?? audioTracks[0] ?? project.tracks[0];
  const [isCalibrating, setIsCalibrating] = useState<boolean>(false);
  const [calibrationNote, setCalibrationNote] = useState<string>('');
  const peakHoldLinearRef = useRef<number>(0);
  const peakHoldExpiryRef = useRef<number>(0);
  const dragDepthRef = useRef(0);
  const micScopeCanvasRef = useRef<HTMLCanvasElement>(null);
  const theme = useStudioThemeSignal();
  const canvasPalette = useMemo(() => readStudioCanvasPalette(), [theme]);
  const isAr = lang === 'ar';

  const nowMs = Date.now();
  if (meters.micLevel >= peakHoldLinearRef.current || nowMs > peakHoldExpiryRef.current) {
    peakHoldLinearRef.current = meters.micLevel;
    peakHoldExpiryRef.current = nowMs + 1500;
  }
  const peakHoldLinear = peakHoldLinearRef.current;

  const refreshInputDevices = useCallback(() => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    navigator.mediaDevices
      .enumerateDevices()
      .then((devices) => {
        const inputs = devices
          .filter((d) => d.kind === 'audioinput')
          .map((d, idx) => ({
            deviceId: d.deviceId || `input-${idx}`,
            label: d.label || `Audio Input ${idx + 1}`,
          }));
        setInputDevices(inputs);
      })
      .catch(() => {
        // Microphone permissions may not be granted yet; fallback gracefully
      });
  }, []);

  useEffect(() => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    refreshInputDevices();
    navigator.mediaDevices.addEventListener?.('devicechange', refreshInputDevices);
    return () => {
      navigator.mediaDevices?.removeEventListener?.('devicechange', refreshInputDevices);
    };
  }, [micStatus, refreshInputDevices]);

  useEffect(() => {
    const canvas = micScopeCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const palette = canvasPalette;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = palette.canvasBg;
    ctx.fillRect(0, 0, w, h);

    // Center line & subtle grid
    ctx.strokeStyle = palette.canvasGrid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    const peaks =
      meters.recordingWavePeaks.length > 0
        ? meters.recordingWavePeaks
        : Array.from({ length: 48 }, (_, i) =>
            Math.max(0.03, meters.micLevel * (0.45 + 0.55 * Math.abs(Math.sin(i * 0.42))))
          );
    const barW = w / peaks.length;
    for (let i = 0; i < peaks.length; i++) {
      const val = Math.min(1, Math.max(0.03, peaks[i]));
      const barH = Math.max(3, val * (h - 8));
      ctx.fillStyle = isRecording
        ? palette.rec
        : meters.micLevel > 0.85
        ? palette.meterHigh
        : palette.teal;
      ctx.fillRect(i * barW + 1, (h - barH) / 2, Math.max(1.5, barW - 2), barH);
    }

    // Live peak meter bar along bottom edge
    const levelW = Math.min(w, Math.max(0, meters.micLevel * w));
    ctx.fillStyle =
      meters.micLevel > 0.88
        ? palette.meterHigh
        : meters.micLevel > 0.65
        ? palette.meterWarn
        : palette.meterLow;
    ctx.fillRect(0, h - 3, levelW, 3);
  }, [meters.micLevel, meters.recordingWavePeaks, isRecording, theme]);

  const hasDraggedFiles = (e: React.DragEvent) =>
    Array.from(e.dataTransfer?.types ?? []).includes('Files');

  const handleValidatedVocalImport = async (file: File) => {
    setImportError('');
    const check = validateAudioFile(file);
    if (!check.valid) {
      setImportError(check.error ?? 'Unsupported audio file.');
      return;
    }
    try {
      await onImportVocalFile(activeTrack?.id ?? '', file);
      setMicStatus(`Imported "${file.name}"`);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : `Could not decode "${file.name}".`);
    }
  };

  useEffect(() => {
    if (!isRecording && !micReady) return;
    const id = window.setInterval(() => {
      const snap = audioEngine.getDiagnosticsSnapshot();
      setRecordingStats(snap.recording);
      if (snap.recording.appliedSettings) {
        setAppliedSettings(snap.recording.appliedSettings);
      }
    }, 350);
    return () => window.clearInterval(id);
  }, [isRecording, micReady]);

  const handleInitMic = async (overrideDeviceId?: string, overrideVp?: boolean) => {
    const devId = typeof overrideDeviceId === 'string' ? overrideDeviceId : selectedDeviceId;
    const vp = typeof overrideVp === 'boolean' ? overrideVp : voiceProcessing;
    const res = await audioEngine.initMicrophone(
      activeTrack?.inputGain ?? 1.0,
      activeTrack?.directMonitor ?? false,
      monitorFx && activeTrack ? activeTrack.id : null,
      devId,
      vp
    );
    if (res.ok) {
      setMicReady(true);
      setAppliedSettings(res.appliedSettings ?? audioEngine.getMicAppliedSettings());
      setRecordingStats(audioEngine.getDiagnosticsSnapshot().recording);
      setMicStatus(
        isAr
          ? 'الميكروفون جاهز (يدعم الميكروفون المدمج و USB حتى 48kHz)'
          : 'Microphone ready (48kHz / USB & internal mic supported)'
      );
    } else {
      setMicReady(false);
      setMicStatus(res.error ?? (isAr ? 'الميكروفون غير متاح' : 'Microphone unavailable'));
    }
    refreshInputDevices();
  };

  const handleToggleVoiceProcessing = async () => {
    const next = !voiceProcessing;
    setVoiceProcessing(next);
    audioEngine.setVoiceProcessing(next);
    if (micReady && !isRecording) {
      await handleInitMic(selectedDeviceId, next);
    }
  };

  const handleManualOffsetChange = (nextMs: number) => {
    const clamped = clampManualLatencyOffsetMs(nextMs);
    setManualOffsetMs(clamped);
    audioEngine.setManualLatencyOffsetMs(clamped);
  };

  const handleCalibrateLatency = async () => {
    if (isCalibrating || isRecording || isPlaying) return;
    setIsCalibrating(true);
    setCalibrationNote(isAr ? 'جاري تشغيل نبضة المعايرة...' : 'Running acoustic loopback pulse...');
    const res = await audioEngine.runLoopbackCalibration(selectedDeviceId);
    setIsCalibrating(false);
    setMicReady(true);
    setAppliedSettings(audioEngine.getMicAppliedSettings());
    if (res.ok && typeof res.offsetMs === 'number' && typeof res.latencyMs === 'number') {
      setManualOffsetMs(res.offsetMs);
      setCalibrationNote(
        isAr
          ? `تمت المعايرة: التأخير الكلي ${res.latencyMs} ms (التعويض اليدوي ${res.offsetMs >= 0 ? '+' : ''}${res.offsetMs} ms)`
          : `Calibrated: measured ${res.latencyMs} ms round-trip (offset set to ${res.offsetMs >= 0 ? '+' : ''}${res.offsetMs} ms)`
      );
    } else {
      setCalibrationNote(res.error ?? (isAr ? 'تعذرت المعايرة التلقائية.' : 'Calibration could not detect loopback signal.'));
    }
  };

  const handleRecordClick = async () => {
    if (!activeTrack) return;
    if (isRecording) {
      onStopVocalRecord(activeTrack.id);
      const snap = audioEngine.getDiagnosticsSnapshot();
      setRecordingStats(snap.recording);
      setAppliedSettings(snap.recording.appliedSettings);
      setMicStatus(
        isAr
          ? `تم حفظ اللقطة في المسار (تعويض التأخير ${snap.recording.latencyCompMs} ms).`
          : `Take saved to track (latency comp ${snap.recording.latencyCompMs} ms).`
      );
    } else {
      const res = await onStartVocalRecord(
        activeTrack.id,
        monitorFx ? activeTrack.id : null,
        selectedDeviceId
      );
      if (!res.ok) {
        setMicStatus(res.error ?? (isAr ? 'تعذر الوصول إلى الميكروفون' : 'Could not access microphone'));
      } else {
        setMicReady(true);
        const snap = audioEngine.getDiagnosticsSnapshot();
        setRecordingStats(snap.recording);
        setAppliedSettings(snap.recording.appliedSettings);
        setMicStatus(isAr ? 'جاري تسجيل الصوت...' : 'Recording vocal take...');
      }
      refreshInputDevices();
    }
  };

  const handlePreviewTake = async (take: VocalTake) => {
    const asset = audioAssets[take.audioAssetId];
    if (!asset) return;
    await audioEngine.playAssetThroughMaster(asset, 1);
  };

  const handleAddCompRegion = (take: VocalTake) => {
    if (!activeTrack) return;
    const draft = compDrafts[take.id] ?? { startPct: 0, endPct: 100 };
    const startSec = (Math.min(draft.startPct, draft.endPct) / 100) * take.durationSec;
    const endSec = (Math.max(draft.startPct, draft.endPct) / 100) * take.durationSec;
    if (endSec <= startSec) return;
    const region: CompRegion = {
      id: `comp-${Date.now().toString(36)}`,
      takeId: take.id,
      startSec,
      endSec,
    };
    onUpdateTrack(activeTrack.id, {
      compRegions: [...activeTrack.compRegions, region],
    });
  };

  const handleBounceComp = () => {
    if (!activeTrack || activeTrack.compRegions.length === 0) return;
    const sampleRate = project.sampleRate || 48000;
    const segments: { l: Float32Array; r: Float32Array }[] = [];
    let totalSamples = 0;

    for (const reg of activeTrack.compRegions) {
      const take = activeTrack.takes.find((tk) => tk.id === reg.takeId);
      const asset = take ? audioAssets[take.audioAssetId] : undefined;
      if (!asset || !asset.channels?.[0]?.length) continue;
      const s0 = Math.max(0, Math.floor(reg.startSec * asset.sampleRate));
      const s1 = Math.min(asset.channels[0].length, Math.floor(reg.endSec * asset.sampleRate));
      if (s1 <= s0) continue;
      const l = asset.channels[0].slice(s0, s1);
      const r = (asset.channels[1] ?? asset.channels[0]).slice(s0, s1);
      segments.push({ l, r });
      totalSamples += l.length;
    }

    if (totalSamples === 0) return;
    const outL = new Float32Array(totalSamples);
    const outR = new Float32Array(totalSamples);
    let offset = 0;
    for (const seg of segments) {
      outL.set(seg.l, offset);
      outR.set(seg.r, offset);
      offset += seg.l.length;
    }

    const merged: AudioAssetRecord = {
      id: `comp-mix-${Date.now().toString(36)}`,
      name: `${activeTrack.name} Comp`,
      sampleRate,
      channels: [outL, outR],
      durationSec: totalSamples / sampleRate,
      peaks: computeWaveformPeaks(outL, 140),
      createdAt: Date.now(),
    };
    onBounceCompToTrack(activeTrack.id, merged);
    setMicStatus('Comp bounced and placed onto Playlist!');
  };

  return (
    <div
      className="flex flex-col flex-1 h-full min-h-0 bg-[var(--studio-bg)] overflow-y-auto studio-scroll p-2.5 sm:p-3 md:p-4 space-y-3 relative"
      data-testid="vocals-view"
      onDragEnter={(e) => {
        if (!hasDraggedFiles(e)) return;
        e.preventDefault();
        dragDepthRef.current += 1;
        setIsDraggingAudio(true);
      }}
      onDragOver={(e) => {
        if (!hasDraggedFiles(e)) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      }}
      onDragLeave={(e) => {
        if (!hasDraggedFiles(e)) return;
        e.preventDefault();
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setIsDraggingAudio(false);
      }}
      onDrop={async (e) => {
        if (!hasDraggedFiles(e)) return;
        e.preventDefault();
        e.stopPropagation();
        dragDepthRef.current = 0;
        setIsDraggingAudio(false);
        const file = e.dataTransfer.files?.[0];
        if (file) await handleValidatedVocalImport(file);
      }}
    >
      {isDraggingAudio && (
        <div
          data-testid="vocals-drop-overlay"
          className="fixed inset-0 z-50 pointer-events-none bg-[var(--studio-bg)]/80 backdrop-blur-sm border-2 border-dashed border-[var(--studio-teal)] flex flex-col items-center justify-center gap-2 p-6 text-center"
        >
          <Upload className="w-7 h-7 text-[var(--studio-teal-text)]" />
          <div className="text-base font-bold text-[var(--studio-text-strong)]">Drop audio here</div>
          <p className="text-xs text-[var(--studio-text-muted)]">WAV, MP3, OGG, M4A, FLAC</p>
        </div>
      )}

      {/* Recording Hardware & Quality Controls */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {/* Card 1: Input & Record Controls */}
        <div className="rounded-xl studio-glass-panel p-3 sm:p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[var(--studio-text-strong)] flex items-center gap-2">
              <Mic className="w-4 h-4 text-[var(--studio-rec-text)]" />
              <span>{lang === 'ar' ? 'مدخل الصوت والتسجيل' : 'Vocal Input & Recording'}</span>
            </h2>
            {audioTracks.length > 0 ? (
              <select
                aria-label="Vocal Track"
                value={activeTrack?.id ?? ''}
                onChange={(e) => onSelectTrack(e.target.value)}
                className="h-8 rounded-md bg-[var(--studio-elevated)] border border-[var(--studio-border)] px-2 text-xs text-[var(--studio-text-strong)]"
              >
                {audioTracks.map((tr) => (
                  <option key={tr.id} value={tr.id}>
                    {tr.name}
                  </option>
                ))}
              </select>
            ) : (
              onAddAudioTrack && (
                <button
                  type="button"
                  onClick={onAddAudioTrack}
                  className="h-8 px-2.5 rounded-md studio-btn-primary text-xs font-semibold flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Audio Track</span>
                </button>
              )
            )}
          </div>

          {/* Input Device Selector + Voice Processing Toggle */}
          <div className="space-y-2">
            <label className="block text-[11px] text-[var(--studio-text-muted)]">
              <span>{isAr ? 'جهاز الإدخال الصوتي' : 'Input Device'}</span>
              <select
                aria-label="Input Audio Device"
                data-testid="vocal-input-device-select"
                value={selectedDeviceId}
                onChange={(e) => {
                  const nextDev = e.target.value;
                  setSelectedDeviceId(nextDev);
                  if (micReady && !isRecording) {
                    void handleInitMic(nextDev);
                  }
                }}
                className="mt-1 w-full h-11 rounded-lg bg-[var(--studio-elevated)] border border-[var(--studio-border)] px-2.5 text-xs text-[var(--studio-text-strong)]"
              >
                <option value="default">
                  {isAr ? 'المدخل الافتراضي للاستوديو (48kHz)' : 'Default Studio Input (Auto 48kHz)'}
                </option>
                {inputDevices.map((dev) => (
                  <option key={dev.deviceId} value={dev.deviceId}>
                    {dev.label}
                  </option>
                ))}
              </select>
            </label>

            <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-well-bg)] px-2.5 py-1.5">
              <div className="min-w-0">
                <div className="text-xs font-medium text-[var(--studio-text-strong)]">
                  {isAr ? 'معالجة الصوت (AEC / NS / AGC)' : 'Voice Processing (AEC / NS / AGC)'}
                </div>
                <p className="text-[11px] text-[var(--studio-text-muted)] truncate">
                  {voiceProcessing
                    ? isAr
                      ? 'مفعّل للمكالمات والضجيج العالي'
                      : 'Browser echo/noise/AGC active'
                    : isAr
                    ? 'متوقف (خام احترافي — موصى به للغناء)'
                    : 'Off — Raw studio capture (recommended)'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={voiceProcessing}
                data-testid="vocal-voice-processing-toggle"
                disabled={isRecording}
                onClick={() => {
                  void handleToggleVoiceProcessing();
                }}
                className={`min-h-[44px] min-w-[64px] px-3 rounded-lg text-xs font-bold shrink-0 transition-colors disabled:opacity-50 ${
                  voiceProcessing
                    ? 'bg-[var(--studio-teal)] text-[var(--studio-teal-contrast)]'
                    : 'bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                }`}
              >
                {voiceProcessing ? 'ON' : 'OFF'}
              </button>
            </div>

            {appliedSettings && (
              <div
                data-testid="vocal-applied-settings"
                dir="ltr"
                className="text-[11px] font-mono text-[var(--studio-text-muted)] bg-[var(--studio-well-bg)] border border-[var(--studio-border)] rounded-lg px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-1"
              >
                <span>
                  {appliedSettings.sampleRate ? `${Math.round(appliedSettings.sampleRate / 100) / 10}kHz` : 'auto'} ·{' '}
                  {appliedSettings.channelCount === 1 ? 'Mono' : `${appliedSettings.channelCount ?? 1}ch`} ·{' '}
                  {appliedSettings.echoCancellation || appliedSettings.noiseSuppression || appliedSettings.autoGainControl
                    ? 'Processed'
                    : 'Raw'}
                </span>
                <span className="text-[var(--studio-teal-text)]">
                  {recordingStats.captureMethod === 'audioworklet'
                    ? 'AudioWorklet'
                    : recordingStats.captureMethod === 'scriptprocessor'
                    ? 'Legacy Fallback'
                    : 'Worklet Ready'}
                </span>
              </div>
            )}

            {(isBluetoothHeadsetLabel(appliedSettings?.deviceLabel) ||
              isBluetoothHeadsetLabel(
                inputDevices.find((d) => d.deviceId === selectedDeviceId)?.label
              )) && (
              <div
                role="status"
                data-testid="vocal-bluetooth-warning"
                className="rounded-lg border border-[var(--studio-amber)] bg-[var(--studio-amber-tint)] px-2.5 py-2 text-[11px] text-[var(--studio-amber-text)] flex items-start gap-2"
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>
                  {isAr
                    ? 'تم رصد سماعة Bluetooth: وضع المكالمة (HFP) يقلل جودة الميكروفون ويزيد التأخير. يُفضّل الميكروفون المدمج أو السلكي.'
                    : 'Bluetooth headset detected: HFP hands-free mode reduces mic quality & adds delay. Wired or built-in mic recommended.'}
                </span>
              </div>
            )}
          </div>

          {/* Input Gain & Monitor */}
          {activeTrack && (() => {
            const levelInfo = classifyInputLevelDbfs(Math.max(meters.micLevel, peakHoldLinear * 0.85));
            const currentLevelInfo = classifyInputLevelDbfs(meters.micLevel);
            return (
              <div className="space-y-2.5">
                <label className="block text-xs text-[var(--studio-text-secondary)]">
                  <div className="flex justify-between font-mono mb-1">
                    <span>{t.inputGain}</span>
                    <span className="text-[var(--studio-teal-text)] tabular-nums" dir="ltr">
                      {Math.round(activeTrack.inputGain * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.25}
                    max={3}
                    step={0.05}
                    value={activeTrack.inputGain}
                    onChange={(e) => {
                      const g = Number(e.target.value);
                      onUpdateTrack(activeTrack.id, { inputGain: g });
                      audioEngine.updateMicSettings(
                        g,
                        activeTrack.directMonitor,
                        monitorFx ? activeTrack.id : null
                      );
                    }}
                    className="studio-slider w-full"
                  />
                </label>

                {/* Tokenized Live Canvas Mic Level & Input Waveform Scope */}
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] font-mono text-[var(--studio-text-muted)]">
                    <span>{isAr ? 'مستوى الإدخال والموجة الحية' : 'Input Level & Scope'}</span>
                    <span
                      dir="ltr"
                      className={`tabular-nums ${
                        currentLevelInfo.status === 'clipping'
                          ? 'text-[var(--studio-rec-text)] font-bold'
                          : levelInfo.status === 'low' && (micReady || isRecording)
                          ? 'text-[var(--studio-amber-text)]'
                          : 'text-[var(--studio-teal-text)]'
                      }`}
                    >
                      {currentLevelInfo.dbfs <= -59.5 ? '-∞' : `${currentLevelInfo.dbfs} dBFS`} (pk{' '}
                      {levelInfo.dbfs <= -59.5 ? '-∞' : `${levelInfo.dbfs}`})
                    </span>
                  </div>
                  <canvas
                    ref={micScopeCanvasRef}
                    width={360}
                    height={44}
                    data-testid="vocal-mic-scope-canvas"
                    className="w-full h-11 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas-bg)]"
                  />
                  {(micReady || isRecording) && currentLevelInfo.status === 'clipping' && (
                    <p
                      role="status"
                      className="text-[11px] text-[var(--studio-rec-text)] font-medium"
                    >
                      {isAr
                        ? 'تشويه صوتي (Clipping > -1 dBFS): خفّض حساسية الميكروفون.'
                        : 'Input clipping (> -1 dBFS): lower Input Gain cleanly.'}
                    </p>
                  )}
                  {(micReady || isRecording) && levelInfo.status === 'low' && (
                    <p
                      role="status"
                      className="text-[11px] text-[var(--studio-amber-text)]"
                    >
                      {isAr
                        ? 'الإشارة منخفضة (< -36 dBFS): اقترب من الميكروفون أو ارفع حساسية الإدخال.'
                        : 'Input signal low (< -36 dBFS): move closer or raise Input Gain.'}
                    </p>
                  )}
                </div>

                {/* Live Recording Status Indicator */}
                {isRecording && (
                  <div
                    data-testid="live-recording-waveform"
                    className="h-9 rounded-lg bg-[var(--studio-rec-bg)] border border-[var(--studio-rec)] px-2.5 flex items-center justify-between text-[11px] font-mono text-[var(--studio-rec-text)]"
                  >
                    <span className="flex items-center gap-1.5 font-bold">
                      <span className="w-2 h-2 rounded-full bg-[var(--studio-rec)] animate-pulse" />
                      REC ACTIVE
                    </span>
                    <span dir="ltr">
                      {recordingStats.captureMethod === 'audioworklet' ? 'Worklet' : 'Fallback'} ·{' '}
                      {recordingStats.chunksCaptured} blk
                      {recordingStats.droppedChunks > 0 ? ` · ${recordingStats.droppedChunks} drop` : ''}
                    </span>
                  </div>
                )}

                {(recordingStats.droppedChunks > 0 || recordingStats.contextSuspends > 0) && (
                  <div
                    role="alert"
                    data-testid="vocal-dropout-warning"
                    className="rounded-lg border border-[var(--studio-rec)] bg-[var(--studio-rec-bg)] px-2.5 py-2 text-[11px] text-[var(--studio-rec-text)] flex items-start gap-2"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>
                      {isAr
                        ? `تم رصد تقطع أثناء التسجيل (${recordingStats.droppedChunks} فقدان، ${recordingStats.contextSuspends} توقف مؤقت). أغلق التطبيقات الثقيلة في الخلفية.`
                        : `Capture interruption detected (${recordingStats.droppedChunks} dropped chunks, ${recordingStats.contextSuspends} suspends). Close heavy background tabs/apps.`}
                    </span>
                  </div>
                )}

                <div className="flex items-center gap-1.5 pt-1 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      const next = !activeTrack.directMonitor;
                      onUpdateTrack(activeTrack.id, { directMonitor: next });
                      audioEngine.updateMicSettings(
                        activeTrack.inputGain,
                        next,
                        monitorFx ? activeTrack.id : null
                      );
                    }}
                    aria-pressed={activeTrack.directMonitor}
                    className={`flex-1 min-h-[44px] px-2.5 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 border ${
                      activeTrack.directMonitor
                        ? 'bg-[var(--studio-secondary-tint)] border-[var(--studio-secondary-border)] text-[var(--studio-blue-text)]'
                        : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
                    }`}
                  >
                    <Headphones className="w-3.5 h-3.5" />
                    <span>{t.directMonitor}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const nextFx = !monitorFx;
                      setMonitorFx(nextFx);
                      audioEngine.updateMicSettings(
                        activeTrack.inputGain,
                        activeTrack.directMonitor,
                        nextFx ? activeTrack.id : null
                      );
                    }}
                    aria-pressed={monitorFx}
                    className={`min-h-[44px] px-2.5 rounded-lg text-xs font-medium flex items-center gap-1 border ${
                      monitorFx
                        ? 'bg-[var(--studio-teal-tint)] border-[var(--studio-teal-border)] text-[var(--studio-teal-text)]'
                        : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-muted)]'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Monitor FX</span>
                  </button>

                  <button
                    type="button"
                    data-testid="vocal-check-mic-btn"
                    onClick={() => {
                      void handleInitMic();
                    }}
                    className="min-h-[44px] px-3 rounded-lg bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-medium text-[var(--studio-text-secondary)]"
                  >
                    {isAr ? 'فحص الميكروفون' : 'Check Mic'}
                  </button>
                </div>

                {activeTrack.directMonitor && (
                  <p
                    role="status"
                    data-testid="vocal-monitor-warning"
                    className="rounded-lg border border-[var(--studio-secondary-border)] bg-[var(--studio-secondary-tint)] px-2.5 py-1.5 text-[11px] text-[var(--studio-blue-text)]"
                  >
                    {isAr
                      ? 'تحذير المراقبة المباشرة: استخدم سماعات الرأس لتفادي الصفير (Feedback) وتأخر المؤثرات الحية.'
                      : 'Direct Monitor ON: use wired headphones to prevent speaker feedback & live FX latency echo.'}
                  </p>
                )}

                {/* Latency Offset + Loopback Calibration */}
                <div className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-well-bg)] p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-medium text-[var(--studio-text-secondary)] flex items-center gap-1.5">
                      <Activity className="w-3.5 h-3.5 text-[var(--studio-teal-text)]" />
                      <span>{isAr ? 'تعديل تأخير الميكروفون اليدوي' : 'Manual Mic Latency Offset'}</span>
                    </span>
                    <span dir="ltr" className="font-mono font-semibold text-[var(--studio-teal-text)] tabular-nums">
                      {manualOffsetMs >= 0 ? `+${manualOffsetMs}` : manualOffsetMs} ms
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label={isAr ? 'إنقاص 5 مللي ثانية' : 'Decrease latency offset 5 ms'}
                      onClick={() => handleManualOffsetChange(manualOffsetMs - 5)}
                      className="min-w-[44px] min-h-[44px] rounded-lg bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-mono font-bold text-[var(--studio-text-strong)]"
                    >
                      -5
                    </button>
                    <input
                      type="range"
                      aria-label={isAr ? 'إزاحة التأخير بالملي ثانية' : 'Manual Latency Offset ms'}
                      data-testid="vocal-latency-offset-slider"
                      min={MIN_MANUAL_LATENCY_OFFSET_MS}
                      max={MAX_MANUAL_LATENCY_OFFSET_MS}
                      step={1}
                      value={manualOffsetMs}
                      onChange={(e) => handleManualOffsetChange(Number(e.target.value))}
                      className="studio-slider flex-1"
                    />
                    <button
                      type="button"
                      aria-label={isAr ? 'زيادة 5 مللي ثانية' : 'Increase latency offset 5 ms'}
                      onClick={() => handleManualOffsetChange(manualOffsetMs + 5)}
                      className="min-w-[44px] min-h-[44px] rounded-lg bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-mono font-bold text-[var(--studio-text-strong)]"
                    >
                      +5
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <button
                      type="button"
                      data-testid="vocal-calibrate-latency-btn"
                      disabled={isCalibrating || isRecording || isPlaying}
                      onClick={() => {
                        void handleCalibrateLatency();
                      }}
                      className="min-h-[44px] px-3 rounded-lg bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-semibold text-[var(--studio-text-strong)] disabled:opacity-50"
                    >
                      {isCalibrating
                        ? isAr
                          ? 'جاري المعايرة...'
                          : 'Calibrating...'
                        : isAr
                        ? 'معايرة التأخير'
                        : 'Calibrate latency'}
                    </button>
                    <span className="text-[11px] text-[var(--studio-text-muted)]">
                      {isAr
                        ? 'يتطلب سماعات الجهاز الخارجية + الميكروفون المدمج.'
                        : 'Requires speakers + built-in mic.'}
                    </span>
                  </div>

                  {calibrationNote && (
                    <p
                      data-testid="vocal-calibration-note"
                      className="text-[11px] text-[var(--studio-teal-text)]"
                    >
                      {calibrationNote}
                    </p>
                  )}
                </div>
              </div>
            );
          })()}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={handleRecordClick}
              className={`flex-1 min-h-[44px] rounded-xl font-semibold text-xs flex items-center justify-center gap-2 transition-colors ${
                isRecording
                  ? 'bg-[var(--studio-rec)] hover:brightness-110 text-[var(--studio-accent-contrast)]'
                  : 'studio-btn-primary'
              }`}
            >
              {isRecording ? <Square className="w-4 h-4 fill-current" /> : <Circle className="w-4 h-4 fill-current" />}
              <span>
                {isRecording
                  ? isAr
                    ? 'إيقاف وحفظ اللقطة'
                    : 'Stop & Save Take'
                  : isAr
                  ? 'تسجيل صوت'
                  : 'Record Vocal Take'}
              </span>
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              className={`min-h-[44px] px-3 rounded-xl text-xs font-semibold flex items-center gap-1 ${
                isPlaying
                  ? 'bg-[var(--studio-teal)] text-[var(--studio-teal-contrast)]'
                  : 'bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
              }`}
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>{isPlaying ? (isAr ? 'الإيقاع يعمل' : 'Beat Playing') : isAr ? 'مع الإيقاع' : 'With Beat'}</span>
            </button>

            <label
              onClick={async (e) => {
                if (!isDesktopApp()) return;
                e.preventDefault();
                const picked = await openDesktopFiles({
                  title: 'Import Vocal / Audio File',
                  filterName: 'Audio Files',
                  extensions: ['wav', 'mp3', 'm4a', 'ogg', 'flac'],
                });
                if (picked[0]) {
                  await handleValidatedVocalImport(picked[0]);
                }
              }}
              className="min-h-[44px] px-3 rounded-xl bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-medium text-[var(--studio-text-secondary)] flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-[var(--studio-teal-text)]" />
              <span>{isAr ? 'استيراد' : 'Import'}</span>
              <input
                type="file"
                accept={SUPPORTED_AUDIO_ACCEPT}
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) await handleValidatedVocalImport(file);
                  e.target.value = '';
                }}
              />
            </label>
          </div>

          {micStatus && <p className="text-xs text-[var(--studio-teal-text)]">{micStatus}</p>}
          {importError && (
            <p role="alert" className="text-xs text-[var(--studio-rec-text)]">
              {importError}
            </p>
          )}
        </div>

        {/* Card 2: Punch In/Out & Recording Format */}
        <div className="rounded-xl studio-glass-card p-4 space-y-3">
          <h2 className="text-sm font-bold text-[var(--studio-text-strong)]">{t.punchInOut} & Format</h2>

          <div className="flex items-center justify-between">
            <span className="text-xs text-[var(--studio-text-secondary)]">Auto Punch Range (Beats)</span>
            <button
              type="button"
              onClick={() => onUpdateProject({ punchEnabled: !project.punchEnabled })}
              aria-pressed={project.punchEnabled}
              className={`h-8 px-3 rounded-md text-xs font-semibold ${
                project.punchEnabled
                  ? 'bg-[var(--studio-teal)] text-[var(--studio-teal-contrast)]'
                  : 'bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
              }`}
            >
              {project.punchEnabled ? 'Punch Active' : 'Punch Off'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="text-xs text-[var(--studio-text-muted)]">
              Punch In (Beat)
              <NumericDraftInput
                min={0}
                max={512}
                allowDecimal
                decimals={2}
                value={project.punchInBeat}
                ariaLabel="Punch In (Beat)"
                onCommit={(nextVal) => onUpdateProject({ punchInBeat: nextVal })}
                className="mt-1 w-full h-9 rounded-lg bg-[var(--studio-elevated)] border border-[var(--studio-border)] px-2.5 font-mono text-xs text-[var(--studio-text-strong)]"
              />
            </label>
            <label className="text-xs text-[var(--studio-text-muted)]">
              Punch Out (Beat)
              <NumericDraftInput
                min={1}
                max={512}
                allowDecimal
                decimals={2}
                value={project.punchOutBeat}
                ariaLabel="Punch Out (Beat)"
                onCommit={(nextVal) => onUpdateProject({ punchOutBeat: nextVal })}
                className="mt-1 w-full h-9 rounded-lg bg-[var(--studio-elevated)] border border-[var(--studio-border)] px-2.5 font-mono text-xs text-[var(--studio-text-strong)]"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <label className="text-xs text-[var(--studio-text-muted)]">
              Sample Rate
              <select
                value={project.sampleRate}
                onChange={(e) =>
                  onUpdateProject({ sampleRate: Number(e.target.value) as 44100 | 48000 | 96000 })
                }
                className="mt-1 w-full h-9 rounded-lg bg-[var(--studio-elevated)] border border-[var(--studio-border)] px-2 font-mono text-xs text-[var(--studio-text-strong)]"
              >
                <option value={44100}>44.1 kHz</option>
                <option value={48000}>48 kHz</option>
                <option value={96000}>96 kHz</option>
              </select>
            </label>
            <label className="text-xs text-[var(--studio-text-muted)]">
              Bit Depth
              <select
                value={project.bitDepth}
                onChange={(e) => onUpdateProject({ bitDepth: Number(e.target.value) as 16 | 24 })}
                className="mt-1 w-full h-9 rounded-lg bg-[var(--studio-elevated)] border border-[var(--studio-border)] px-2 font-mono text-xs text-[var(--studio-text-strong)]"
              >
                <option value={16}>16-bit PCM</option>
                <option value={24}>24-bit Studio</option>
              </select>
            </label>
          </div>
        </div>

        {/* Card 3: Quick Vocal Presets */}
        <div className="rounded-xl studio-glass-card p-4 space-y-3">
          <h2 className="text-sm font-bold text-[var(--studio-text-strong)] flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[var(--studio-violet-light)]" />
            <span>Vocal Chain Presets</span>
          </h2>
          <div className="grid grid-cols-1 gap-2">
            {VOCAL_PRESETS.map((vp) => (
              <button
                key={vp.id}
                type="button"
                onClick={() =>
                  activeTrack &&
                  onUpdateTrack(activeTrack.id, {
                    effects: vp.effects.map((fx) => ({
                      ...fx,
                      id: `fx-${fx.type}-${Math.random().toString(36).slice(2, 6)}`,
                      params: { ...fx.params },
                    })),
                  })
                }
                className="flex items-center justify-between px-3 py-2.5 rounded-lg bg-[var(--studio-elevated)] hover:bg-[var(--studio-violet-tint)] border border-[var(--studio-border)] text-left transition-colors"
              >
                <span className="text-xs font-semibold text-[var(--studio-text-strong)]">{vp.name}</span>
                <span className="text-[11px] text-[var(--studio-text-muted)]">{vp.genre}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* AI Vocal Studio (10 Non-Destructive Tools + Standalone Plugins) */}
      <AIVocalPanel
        track={activeTrack}
        bpm={project.bpm}
        lang={lang}
        audioAssets={audioAssets}
        isRecording={isRecording}
        micLevel={meters.micLevel}
        onTriggerRecord={handleRecordClick}
        onSaveProcessedVocal={(params) => {
          if (onSaveProcessedVocal) {
            onSaveProcessedVocal(params);
          } else {
            onBounceCompToTrack(params.trackId, params.processedAsset);
          }
        }}
      />

      {/* Multi-Take List & Comping Workbench */}
      <div className="rounded-xl studio-glass-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[var(--studio-text-strong)] flex items-center gap-2">
              <Layers className="w-4 h-4 text-[var(--studio-teal-text)]" />
              <span>Multi-Take Recording & {t.comping}</span>
            </h2>
            <p className="text-xs text-[var(--studio-text-muted)] mt-0.5">
              Record multiple takes or import vocals, slice best sections, and bounce them into a clean master vocal clip.
            </p>
          </div>

          {activeTrack && activeTrack.compRegions.length > 0 && (
            <button
              type="button"
              onClick={handleBounceComp}
              className="h-9 px-3.5 rounded-lg bg-[var(--studio-teal)] hover:bg-[var(--studio-teal-hover)] text-[var(--studio-teal-contrast)] text-xs font-bold flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Bounce Comp ({activeTrack.compRegions.length} slices)</span>
            </button>
          )}
        </div>

        {!activeTrack || activeTrack.takes.length === 0 ? (
          <div className="py-8 text-center text-xs text-[var(--studio-text-muted)] border border-dashed border-[var(--studio-border)] rounded-lg">
            No vocal takes recorded on {activeTrack?.name ?? 'this track'} yet. Click Record Vocal Take or import a WAV/MP3 stem.
          </div>
        ) : (
          <div className="space-y-2.5">
            {activeTrack.takes.map((take) => {
              const draft = compDrafts[take.id] ?? { startPct: 0, endPct: 100 };
              return (
                <div
                  key={take.id}
                  className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-3 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handlePreviewTake(take)}
                        className="w-8 h-8 rounded-md studio-btn-primary flex items-center justify-center"
                        aria-label={`Audition ${take.name}`}
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                      </button>
                      <div>
                        <div className="text-xs font-semibold text-[var(--studio-text-strong)]">{take.name}</div>
                        <div className="text-[11px] font-mono text-[var(--studio-text-muted)] tabular-nums">
                          {take.durationSec.toFixed(2)}s
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={() => onTrimVocalTake(activeTrack.id, take.id, draft.startPct, draft.endPct)}
                        className="h-8 px-2.5 rounded-md bg-[var(--studio-secondary-tint)] hover:opacity-90 border border-[var(--studio-secondary-border)] text-[var(--studio-blue-text)] text-xs font-medium flex items-center gap-1"
                        title="Trim take permanently to selected start/end range"
                      >
                        <Scissors className="w-3 h-3" />
                        <span>Trim</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onSplitVocalTake(
                            activeTrack.id,
                            take.id,
                            Math.round((draft.startPct + draft.endPct) / 2)
                          )
                        }
                        className="h-8 px-2.5 rounded-md bg-[var(--studio-secondary-tint)] hover:opacity-90 border border-[var(--studio-secondary-border)] text-[var(--studio-amber-text)] text-xs font-medium"
                        title="Split take in half at midpoint of selected range"
                      >
                        Split
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAddCompRegion(take)}
                        className="h-8 px-2.5 rounded-md bg-[var(--studio-teal-tint)] hover:opacity-90 border border-[var(--studio-teal-border)] text-[var(--studio-teal-text)] text-xs font-medium"
                      >
                        + Add Slice to Comp
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateTrack(activeTrack.id, {
                            takes: activeTrack.takes.filter((tk) => tk.id !== take.id),
                            compRegions: activeTrack.compRegions.filter((r) => r.takeId !== take.id),
                          })
                        }
                        aria-label={`Delete ${take.name}`}
                        className="w-8 h-8 rounded-md bg-[var(--studio-rec-bg)] text-[var(--studio-rec-text)] flex items-center justify-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Waveform Preview */}
                  <div className="h-12 bg-[var(--studio-canvas-bg)] rounded-md px-2 py-1 border border-[var(--studio-border)]">
                    <svg
                      viewBox={`0 0 ${Math.max(1, take.waveformPeaks.length)} 40`}
                      preserveAspectRatio="none"
                      className="w-full h-full"
                    >
                      {take.waveformPeaks.map((pk, idx) => {
                        const pct = (idx / Math.max(1, take.waveformPeaks.length)) * 100;
                        const inRange = pct >= draft.startPct && pct <= draft.endPct;
                        const h = Math.max(2, pk * 36);
                        return (
                          <rect
                            key={idx}
                            x={idx}
                            y={(40 - h) / 2}
                            width={0.75}
                            height={h}
                            fill={inRange ? 'var(--studio-teal)' : 'var(--studio-text-muted)'}
                          />
                        );
                      })}
                    </svg>
                  </div>

                  {/* Slice Start / End sliders for Comping */}
                  <div className="grid grid-cols-2 gap-3 text-[11px] font-mono text-[var(--studio-text-muted)]">
                    <label>
                      Slice Start {draft.startPct}%
                      <input
                        type="range"
                        min={0}
                        max={95}
                        value={draft.startPct}
                        onChange={(e) =>
                          setCompDrafts((prev) => ({
                            ...prev,
                            [take.id]: { ...draft, startPct: Number(e.target.value) },
                          }))
                        }
                        className="studio-slider w-full"
                      />
                    </label>
                    <label>
                      Slice End {draft.endPct}%
                      <input
                        type="range"
                        min={5}
                        max={100}
                        value={draft.endPct}
                        onChange={(e) =>
                          setCompDrafts((prev) => ({
                            ...prev,
                            [take.id]: { ...draft, endPct: Number(e.target.value) },
                          }))
                        }
                        className="studio-slider w-full"
                      />
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
});
