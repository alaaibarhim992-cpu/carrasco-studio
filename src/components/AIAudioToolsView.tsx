import React, { useRef, useState } from 'react';
import { LiveAnalyzer } from './LiveAnalyzer';
import {
  Activity,
  AudioLines,
  Info,
  Music2,
  Play,
  Plus,
  Sparkles,
  Upload,
} from 'lucide-react';
import { audioEngine } from '../core/audioEngine';
import { detectTempoInWorker } from '../core/audio/tempoDetectorClient';
import { decodeAudioBlob } from '../core/audioProcessing';
import { analyzeAudioAssetFull, separateStemsDsp } from '../core/ai/audioToolsAi';
import { requestAudioMetricsExplanation } from '../core/ai/mixAndMasterAi';
import { AIAudioAnalysisResult, AIAudioExplainResult } from '../core/types';
import { AudioAssetRecord, Language, MidiNote } from '../core/types';
import { computeWaveformPeaks } from '../core/wavEncoder';
import { isDesktopApp } from '../desktop/apiBase';
import { openDesktopFiles } from '../desktop/fileBridge';

interface AIAudioToolsViewProps {
  audioAssets: Record<string, AudioAssetRecord>;
  bpm: number;
  lang: Language;
  onImportMidiToPianoRoll: (notes: MidiNote[], detectedBpm: number, title: string) => void;
  onSaveStemAssetToPlaylist: (asset: AudioAssetRecord, trackName: string) => void;
  onApplyDetectedBpm: (bpm: number) => void;
}

export const AIAudioToolsView: React.FC<AIAudioToolsViewProps> = React.memo(({
  audioAssets,
  lang,
  onImportMidiToPianoRoll,
  onSaveStemAssetToPlaylist,
  onApplyDetectedBpm,
}) => {
  const assetList = Object.values(audioAssets);
  const [selectedAssetId, setSelectedAssetId] = useState<string>(assetList[0]?.id ?? '');
  const [uploadedAsset, setUploadedAsset] = useState<AudioAssetRecord | null>(null);
  const [analysis, setAnalysis] = useState<AIAudioAnalysisResult | null>(null);
  const [stems, setStems] = useState<{
    vocals: AudioAssetRecord;
    instrumental: AudioAssetRecord;
    drums: AudioAssetRecord;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [explaining, setExplaining] = useState(false);
  const [aiExplain, setAiExplain] = useState<AIAudioExplainResult | null>(null);
  const [statusMsg, setStatusMsg] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const activeAsset = uploadedAsset ?? audioAssets[selectedAssetId] ?? assetList[0];

  const handleUpload = async (file: File) => {
    setBusy(true);
    try {
      const buf = await decodeAudioBlob(file);
      const ch0 = new Float32Array(buf.getChannelData(0));
      const ch1 =
        buf.numberOfChannels > 1 ? new Float32Array(buf.getChannelData(1)) : new Float32Array(ch0);
      const rec: AudioAssetRecord = {
        id: `tool-up-${Date.now().toString(36)}`,
        name: file.name,
        sampleRate: buf.sampleRate,
        channels: [ch0, ch1],
        durationSec: buf.duration,
        peaks: computeWaveformPeaks(ch0, 140),
        createdAt: Date.now(),
      };
      setUploadedAsset(rec);
      setAnalysis(null);
      setStems(null);
      setStatusMsg(
        lang === 'ar' ? `تم تحميل الملف "${file.name}" للتحليل.` : `Loaded "${file.name}" for DSP analysis.`
      );
    } catch {
      setStatusMsg(lang === 'ar' ? 'تعذر فك تشفير الملف الصوتي.' : 'Could not decode audio file.');
    } finally {
      setBusy(false);
    }
  };

  const handleAnalyzeFull = async () => {
    if (!activeAsset || !activeAsset.channels?.[0]?.length) return;
    setBusy(true);
    setAiExplain(null);
    try {
      const tempo = await detectTempoInWorker(activeAsset);
      const res = analyzeAudioAssetFull(
        activeAsset.channels[0],
        activeAsset.channels[1] ?? activeAsset.channels[0],
        activeAsset.sampleRate,
        tempo
      );
      setAnalysis(res);
      const bpmMsg =
        res.bpm !== null
          ? `${res.bpm} BPM`
          : lang === 'ar'
          ? 'التيمبو غير مؤكد'
          : 'Tempo uncertain';
      setStatusMsg(
        lang === 'ar'
          ? `تم تحليل الصوت: ${bpmMsg} · ${res.keyLabel} · ${res.lufs ?? '-'} LUFS · ${res.transcribedNotes.length} نوتة MIDI.`
          : `Analyzed: ${bpmMsg} · ${res.keyLabel} · ${res.lufs ?? '-'} LUFS · ${res.transcribedNotes.length} MIDI notes extracted.`
      );
    } finally {
      setBusy(false);
    }
  };

  const handleExplainAnalysis = async () => {
    if (!analysis) return;
    setExplaining(true);
    try {
      const explained = await requestAudioMetricsExplanation({
        toolType: 'audio-tools',
        metrics: {
          bpm: analysis.bpm ?? undefined,
          keyLabel: analysis.keyLabel,
          dynamicRangeDb: analysis.dynamicRangeDb,
          peakDb: analysis.peakDb,
          lufs: analysis.lufs,
          shortTermLufs: analysis.shortTermLufs,
          truePeakDb: analysis.truePeakDb,
          dcOffset: analysis.dcOffset,
          clippedSamples: analysis.clippedSamples,
        },
        issues:
          (analysis.clippedSamples ?? 0) > 0
            ? [`${analysis.clippedSamples} clipped samples detected`]
            : [],
        lang,
      });
      setAiExplain(explained);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Failed to explain metrics');
    } finally {
      setExplaining(false);
    }
  };

  const handleSeparateStems = () => {
    if (!activeAsset || !activeAsset.channels?.[0]?.length) return;
    setBusy(true);
    try {
      const chL = activeAsset.channels[0];
      const chR = activeAsset.channels[1] ?? chL;
      const out = separateStemsDsp(chL, chR, activeAsset.sampleRate);
      const ts = Date.now().toString(36);
      setStems({
        vocals: {
          id: `stem-voc-${ts}`,
          name: `${activeAsset.name} [DSP Vocals]`,
          sampleRate: activeAsset.sampleRate,
          channels: [out.vocalsL, out.vocalsR],
          durationSec: activeAsset.durationSec,
          peaks: computeWaveformPeaks(out.vocalsL, 140),
          createdAt: Date.now(),
        },
        instrumental: {
          id: `stem-inst-${ts}`,
          name: `${activeAsset.name} [DSP Instrumental]`,
          sampleRate: activeAsset.sampleRate,
          channels: [out.instrumentalL, out.instrumentalR],
          durationSec: activeAsset.durationSec,
          peaks: computeWaveformPeaks(out.instrumentalL, 140),
          createdAt: Date.now(),
        },
        drums: {
          id: `stem-drm-${ts}`,
          name: `${activeAsset.name} [DSP Drums]`,
          sampleRate: activeAsset.sampleRate,
          channels: [out.drumsL, out.drumsR],
          durationSec: activeAsset.durationSec,
          peaks: computeWaveformPeaks(out.drumsL, 140),
          createdAt: Date.now(),
        },
      });
      setStatusMsg(
        lang === 'ar'
          ? 'تم فصل التراكات محلياً عبر مرشحات Mid/Side & Frequency DSP.'
          : 'Separated Vocals, Instrumental, and Drums via local Mid/Side & Frequency DSP filters.'
      );
    } finally {
      setBusy(false);
    }
  };

  const playAsset = async (asset: AudioAssetRecord) => {
    if (!asset.channels?.[0]?.length) return;
    const ctx = await audioEngine.ensureContext();
    const buf = ctx.createBuffer(
      Math.max(1, asset.channels.length),
      asset.channels[0].length,
      asset.sampleRate
    );
    asset.channels.forEach((c, idx) => {
      const copy = new Float32Array(c.length);
      copy.set(c);
      buf.copyToChannel(copy, idx);
    });
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start(0);
  };

  return (
    <div
      className="flex-1 h-full min-h-0 overflow-y-auto studio-scroll bg-[var(--studio-bg)] p-3 md:p-4 space-y-4"
      data-testid="ai-audio-tools-view"
    >
      <LiveAnalyzer lang={lang} />

      {/* Header + File Selection */}
      <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-[var(--studio-text-strong)] flex items-center gap-2">
              <AudioLines className="w-4 h-4 text-[var(--studio-teal-text)]" />
              <span>
                {lang === 'ar'
                  ? 'أدوات تحليل الصوت بالذكاء الاصطناعي و Audio-to-MIDI'
                  : 'AI Audio Tools: BPM, Key, Chords, Audio-to-MIDI & DSP Stems'}
              </span>
            </h2>
            <p className="text-xs text-[var(--studio-text-muted)] mt-0.5">
              {lang === 'ar'
                ? 'ارفع أي ملف WAV/MP3 أو اختر تسجيلاً من المشروع لاستخراج السرعة والمقام والكوردات وتحويله لـ MIDI.'
                : 'Analyze any imported WAV/MP3 or project vocal take for BPM, Key, Chords, Audio-to-MIDI, and DSP Stems.'}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <input
              ref={fileRef}
              type="file"
              accept="audio/*,.wav,.mp3"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleUpload(f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={async () => {
                if (isDesktopApp()) {
                  const picked = await openDesktopFiles({
                    title: 'Open Audio File for Analysis',
                    filterName: 'Audio Files',
                    extensions: ['wav', 'mp3', 'm4a', 'aac', 'ogg', 'flac'],
                  });
                  if (picked[0]) await handleUpload(picked[0]);
                  return;
                }
                fileRef.current?.click();
              }}
              className="h-9 px-3 rounded-lg studio-btn-primary text-xs font-semibold flex items-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'رفع ملف صوتي' : 'Upload WAV/MP3'}</span>
            </button>

            {assetList.length > 0 && (
              <select
                aria-label="Project Audio Asset"
                value={uploadedAsset ? '' : selectedAssetId}
                onChange={(e) => {
                  setUploadedAsset(null);
                  setSelectedAssetId(e.target.value);
                }}
                className="h-9 rounded-lg bg-[var(--studio-elevated)] border border-[var(--studio-border)] px-2.5 text-xs text-[var(--studio-text-strong)]"
              >
                {assetList.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.durationSec.toFixed(1)}s)
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Action Strip */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!activeAsset || busy}
            onClick={handleAnalyzeFull}
            data-testid="ai-tools-analyze-btn"
            className="h-9 px-4 rounded-lg bg-[var(--studio-teal)] hover:brightness-110 disabled:opacity-45 text-[var(--studio-teal-contrast)] text-xs font-bold flex items-center gap-1.5"
          >
            <Sparkles className="w-4 h-4" />
            <span>
              {lang === 'ar' ? 'تحليل BPM + المقام + الكوردات + MIDI' : 'Detect BPM, Key, Chords & Audio-to-MIDI'}
            </span>
          </button>

          <button
            type="button"
            disabled={!activeAsset || busy}
            onClick={handleSeparateStems}
            data-testid="ai-tools-stems-btn"
            className="h-9 px-4 rounded-lg bg-[var(--studio-secondary)] hover:bg-[var(--studio-secondary-hover)] disabled:opacity-45 text-xs font-bold text-[var(--studio-accent-contrast)] flex items-center gap-1.5"
          >
            <Activity className="w-4 h-4" />
            <span>{lang === 'ar' ? 'فصل التراكات (DSP محلي)' : 'Local DSP Stem Separation'}</span>
          </button>

          {!activeAsset && (
            <span className="text-xs text-[var(--studio-text-muted)]">
              {lang === 'ar'
                ? 'ارفع ملفاً صوتياً أو سجّل فوكالاً في استوديو الفوكال للبدء.'
                : 'Upload an audio file or record a vocal take first to analyze.'}
            </span>
          )}
        </div>

        {/* Honest Local DSP Disclosure */}
        <div className="rounded-lg border border-[var(--studio-secondary-border)] bg-[var(--studio-secondary-tint)] p-2.5 text-[11px] text-[var(--studio-blue-text)] flex items-start gap-2">
          <Info className="w-4 h-4 shrink-0 mt-0.5 text-[var(--studio-blue-text)]" />
          <span>
            {lang === 'ar'
              ? 'ملاحظة تقنية: كشف الـ BPM والمقام والكوردات وتحويل Audio-to-MIDI وفصل التراكات يعمل بالكامل على جهازك باستخدام خوارزميات معالجة الإشارة الرقمية (DSP / Mid-Side / Chromagram) مجاناً وبدون إنترنت.'
              : 'Transparency Note: BPM, Key, Chords, Audio-to-MIDI, and Stem Separation run 100% locally offline via real DSP algorithms (Onset Autocorrelation, Goertzel Chromagram, Mid/Side Center Isolation).'}
          </span>
        </div>
      </div>

      {/* Analysis Results Card */}
      {analysis && (
        <div
          className="rounded-xl border border-[var(--studio-teal-border)] bg-[var(--studio-surface)] studio-hw-card p-4 space-y-3"
          data-testid="ai-tools-analysis-card"
        >
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-mono">
            <div className="rounded-lg bg-[var(--studio-well-bg)] border border-[var(--studio-border)] p-3">
              <div className="text-[10px] text-[var(--studio-text-muted)]">TEMPO (BPM)</div>
              {analysis.bpm !== null && analysis.tempo?.confidence !== 'low' ? (
                <>
                  <div
                    data-testid="ai-tools-bpm-value"
                    className="text-lg font-bold text-[var(--studio-teal-text)]"
                  >
                    {analysis.bpm} BPM
                  </div>
                  <div className="text-[10px] text-[var(--studio-text-muted)] mb-1">
                    {analysis.tempo?.confidence === 'high'
                      ? lang === 'ar'
                        ? 'ثقة عالية'
                        : 'High confidence'
                      : lang === 'ar'
                      ? 'ثقة متوسطة'
                      : 'Medium confidence'}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="ai-tools-apply-bpm-btn"
                      onClick={() => onApplyDetectedBpm(analysis.bpm!)}
                      className="text-[10px] font-bold text-[var(--studio-blue-text)] hover:underline"
                    >
                      {lang === 'ar' ? 'تطبيق على المشروع' : 'Set Project BPM'}
                    </button>
                    {analysis.bpm * 0.5 >= 40 && (
                      <button
                        type="button"
                        onClick={() => onApplyDetectedBpm(Math.round(analysis.bpm! * 5) / 10)}
                        className="text-[10px] text-[var(--studio-text-secondary)] hover:underline"
                      >
                        1/2 ({(Math.round(analysis.bpm * 5) / 10).toFixed(1)})
                      </button>
                    )}
                    {analysis.bpm * 2 <= 240 && (
                      <button
                        type="button"
                        onClick={() => onApplyDetectedBpm(Math.round(analysis.bpm! * 20) / 10)}
                        className="text-[10px] text-[var(--studio-text-secondary)] hover:underline"
                      >
                        2x ({(Math.round(analysis.bpm * 20) / 10).toFixed(1)})
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div
                    data-testid="ai-tools-bpm-value"
                    className="text-sm font-bold text-[var(--studio-amber-text)] mt-0.5"
                  >
                    {lang === 'ar' ? 'التيمبو غير مؤكد' : 'Tempo uncertain'}
                  </div>
                  {analysis.tempo?.candidates && analysis.tempo.candidates.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {analysis.tempo.candidates.slice(0, 2).map((c) => (
                        <button
                          key={c.bpm}
                          type="button"
                          onClick={() => onApplyDetectedBpm(c.bpm)}
                          className="text-[10px] text-[var(--studio-blue-text)] hover:underline"
                        >
                          ~{c.bpm} BPM
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
            <div className="rounded-lg bg-[var(--studio-well-bg)] border border-[var(--studio-border)] p-3">
              <div className="text-[10px] text-[var(--studio-text-muted)]">DETECTED KEY / MAQAM</div>
              <div className="text-sm font-bold text-[var(--studio-text-strong)] mt-0.5">{analysis.keyLabel}</div>
              <div className="text-[10px] text-[var(--studio-text-muted)]">
                Fit {Math.round(analysis.keyConfidence * 100)}%
              </div>
            </div>
            <div className="rounded-lg bg-[var(--studio-well-bg)] border border-[var(--studio-border)] p-3">
              <div className="text-[10px] text-[var(--studio-text-muted)]">DYNAMICS / PEAK</div>
              <div className="text-sm font-bold text-[var(--studio-violet-light)]">
                DR {analysis.dynamicRangeDb} dB · {analysis.peakDb} dB
              </div>
            </div>
            <div className="rounded-lg bg-[var(--studio-well-bg)] border border-[var(--studio-border)] p-3">
              <div className="text-[10px] text-[var(--studio-text-muted)]">AUDIO-TO-MIDI</div>
              <div className="text-sm font-bold text-[var(--studio-blue-text)]">
                {analysis.transcribedNotes.length} notes
              </div>
              {analysis.transcribedNotes.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    onImportMidiToPianoRoll(
                      analysis.transcribedNotes,
                      analysis.bpm ?? 120,
                      `MIDI (${activeAsset?.name ?? 'Audio'})`
                    )
                  }
                  className="mt-1 px-2 py-0.5 rounded studio-btn-primary text-[10px] font-bold flex items-center gap-1"
                >
                  <Music2 className="w-3 h-3" />
                  <span>{lang === 'ar' ? 'فتح في Piano Roll' : 'Open in Piano Roll'}</span>
                </button>
              )}
            </div>
          </div>

          {/* BS.1770-4 Loudness, True Peak dBTP, DC Offset, & Clipped Samples */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
            <div className="rounded-lg bg-[var(--studio-bg)] border border-[var(--studio-border)] p-2.5">
              <div className="text-[10px] text-[var(--studio-text-muted)]">INTEGRATED LUFS</div>
              <div className="font-bold text-[var(--studio-teal-text)]">
                {analysis.lufs ?? '—'} LUFS
              </div>
              <div className="text-[10px] text-[var(--studio-text-muted)]">
                Short: {analysis.shortTermLufs ?? '—'}
              </div>
            </div>
            <div className="rounded-lg bg-[var(--studio-bg)] border border-[var(--studio-border)] p-2.5">
              <div className="text-[10px] text-[var(--studio-text-muted)]">TRUE PEAK (4x)</div>
              <div
                className={`font-bold ${
                  (analysis.truePeakDb ?? -96) > -0.8
                    ? 'text-[var(--studio-rec-text)]'
                    : 'text-[var(--studio-teal-text)]'
                }`}
              >
                {analysis.truePeakDb ?? analysis.peakDb} dBTP
              </div>
              <div className="text-[10px] text-[var(--studio-text-muted)]">Sample: {analysis.peakDb} dBFS</div>
            </div>
            <div className="rounded-lg bg-[var(--studio-bg)] border border-[var(--studio-border)] p-2.5">
              <div className="text-[10px] text-[var(--studio-text-muted)]">DC OFFSET</div>
              <div className="font-bold text-[var(--studio-text-strong)]">
                {analysis.dcOffset ?? 0}
              </div>
            </div>
            <div className="rounded-lg bg-[var(--studio-bg)] border border-[var(--studio-border)] p-2.5">
              <div className="text-[10px] text-[var(--studio-text-muted)]">CLIPPED SAMPLES</div>
              <div
                className={`font-bold ${
                  (analysis.clippedSamples ?? 0) > 0
                    ? 'text-[var(--studio-rec-text)]'
                    : 'text-[var(--studio-teal-text)]'
                }`}
              >
                {analysis.clippedSamples ?? 0}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={explaining}
              onClick={handleExplainAnalysis}
              data-testid="ai-tools-explain-btn"
              className="h-8 px-3 rounded-lg bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-accent-border)] text-xs font-semibold text-[var(--studio-violet-light)] flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {explaining
                  ? lang === 'ar'
                    ? 'جارٍ التحليل...'
                    : 'Explaining...'
                  : lang === 'ar'
                  ? 'شرح الأرقام بالذكاء الاصطناعي'
                  : 'Explain Metrics (AI)'}
              </span>
            </button>
          </div>

          {aiExplain && (
            <div className="rounded-lg border border-[var(--studio-accent-border)] bg-[var(--studio-well-bg)] p-3 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[var(--studio-text-strong)]">
                  {lang === 'ar' ? 'تفسير القياسات الصوتية' : 'Audio Metrics Assessment'}
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[var(--studio-teal-text)]">
                  {aiExplain.sourceLabel}
                </span>
              </div>
              <p className="text-[var(--studio-text-secondary)] leading-relaxed">{aiExplain.summary}</p>
              {aiExplain.actions.length > 0 && (
                <ul className="list-disc ps-4 space-y-0.5 text-[11px] text-[var(--studio-teal-text)]">
                  {aiExplain.actions.map((a, idx) => (
                    <li key={idx}>{a}</li>
                  ))}
                </ul>
              )}
              {aiExplain.warnings.length > 0 && (
                <div className="text-[11px] text-[var(--studio-amber-text)]">
                  {aiExplain.warnings.join(' · ')}
                </div>
              )}
            </div>
          )}

          {/* Detected Chords Timeline */}
          {analysis.chords.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-bold text-[var(--studio-text-secondary)]">
                {lang === 'ar' ? 'تسلسل الكوردات المكتشفة:' : 'Detected Chord Progression Timeline:'}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {analysis.chords.map((c, idx) => (
                  <div
                    key={idx}
                    className="rounded-md border border-[var(--studio-border)] bg-[var(--studio-well-bg)] px-2.5 py-1.5 text-xs font-mono"
                  >
                    <span className="text-[var(--studio-teal-text)] font-bold">{c.symbol}</span>{' '}
                    <span className="text-[var(--studio-text-muted)] text-[10px]">
                      {c.startSec}s–{c.endSec}s
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Separated Stems */}
      {stems && (
        <div
          className="rounded-xl border border-[var(--studio-secondary-border)] bg-[var(--studio-surface)] studio-hw-card p-4 space-y-2.5"
          data-testid="ai-tools-stems-card"
        >
          <div className="text-xs font-bold text-[var(--studio-text-strong)]">
            {lang === 'ar'
              ? 'التراكات المفصولة (معاينة أو إضافة لـ Playlist)'
              : 'Local DSP Separated Stems (Preview or Add to Playlist)'}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {(
              [
                ['DSP Vocals (Center Band)', stems.vocals],
                ['DSP Instrumental (Sides + Low)', stems.instrumental],
                ['DSP Drums (Transient + Sub)', stems.drums],
              ] as Array<[string, AudioAssetRecord]>
            ).map(([label, stem]) => (
              <div
                key={stem.id}
                className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-well-bg)] p-3 flex flex-col justify-between gap-2"
              >
                <div>
                  <div className="text-xs font-bold text-[var(--studio-text-strong)]">{label}</div>
                  <div className="text-[11px] font-mono text-[var(--studio-text-muted)]">
                    {stem.durationSec.toFixed(1)}s
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => playAsset(stem)}
                    className="h-8 px-2.5 rounded bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs text-[var(--studio-text-strong)] flex items-center gap-1"
                  >
                    <Play className="w-3 h-3 text-[var(--studio-teal-text)]" />
                    <span>Preview</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSaveStemAssetToPlaylist(stem, label)}
                    className="h-8 px-2.5 rounded bg-[var(--studio-teal)] hover:brightness-110 text-[var(--studio-teal-contrast)] text-xs font-bold flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Add Track</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {statusMsg && (
        <div className="rounded-lg border border-[var(--studio-teal-border)] bg-[var(--studio-teal-tint)] px-3 py-2 text-xs text-[var(--studio-teal-text)]">
          {statusMsg}
        </div>
      )}
    </div>
  );
});
