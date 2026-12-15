import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Play,
  Sliders,
  Sparkles,
  Square,
  VolumeX,
} from 'lucide-react';
import { RotaryKnob } from './RotaryKnob';
import { audioEngine, MeterSnapshot } from '../core/audioEngine';
import {
  buildMasterAnalysisReport,
  buildMixDiagnosticReport,
  measureStereoMetrics,
  renderMasteredPreviewBuffers,
  requestAudioMetricsExplanation,
} from '../core/ai/mixAndMasterAi';
import { AIAudioExplainResult, AIMasterReport, AIMixReport } from '../core/ai/types';
import { hexToRgba, readStudioCanvasPalette, useStudioThemeSignal } from '../core/theme';
import { Language, ProjectState, Track } from '../core/types';

/* -------------------------------------------------------------------------- */
/* AI Mixing Console Panel (Real Meter Signal + BS.1770-4 / True Peak Audit)  */
/* -------------------------------------------------------------------------- */

interface AIMixingPanelProps {
  project: ProjectState;
  lang: Language;
  meters?: MeterSnapshot;
  onSelectTrack?: (trackId: string) => void;
  onUpdateTrack?: (trackId: string, patch: Partial<Track>) => void;
  onApplyMixReport: (report: AIMixReport) => void;
}

export const AIMixingPanel: React.FC<AIMixingPanelProps> = ({
  project,
  lang,
  meters,
  onSelectTrack,
  onUpdateTrack,
  onApplyMixReport,
}) => {
  const theme = useStudioThemeSignal();
  const [busy, setBusy] = useState(false);
  const [explaining, setExplaining] = useState(false);
  const [report, setReport] = useState<AIMixReport | null>(null);
  const [aiExplain, setAiExplain] = useState<AIAudioExplainResult | null>(null);
  const [mixAbBuffers, setMixAbBuffers] = useState<{
    sampleRate: number;
    beforeL: Float32Array;
    beforeR: Float32Array;
    afterL: Float32Array;
    afterR: Float32Array;
    afterLufs: number;
    afterTruePeakDb: number;
  } | null>(null);
  const [playingMix, setPlayingMix] = useState(false);
  const [applied, setApplied] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [abView, setAbView] = useState<'A' | 'B'>('B');
  const [bypassPreview, setBypassPreview] = useState(false);
  const [mixWidth, setMixWidth] = useState(100);
  const [mixGlue, setMixGlue] = useState(50);
  const palette = readStudioCanvasPalette();
  const spectrumCanvasRef = useRef<HTMLCanvasElement>(null);
  const vectorCanvasRef = useRef<HTMLCanvasElement>(null);
  const mixSrcRef = useRef<AudioBufferSourceNode | null>(null);

  const bins = meters?.spectrum;
  const maxBinVal = bins ? bins.reduce((m, v) => (v > m ? v : m), 0) : 0;
  const hasLiveAudio =
    Boolean(meters) &&
    (maxBinVal > 2 || (meters?.peakL ?? 0) > 0.002 || (meters?.peakR ?? 0) > 0.002);

  const stopMixAudition = () => {
    if (mixSrcRef.current) {
      try {
        mixSrcRef.current.stop();
      } catch {
        // ignore already stopped
      }
      mixSrcRef.current = null;
    }
    setPlayingMix(false);
  };

  useEffect(() => {
    return () => {
      stopMixAudition();
    };
  }, []);

  const playMixAudition = async (side: 'A' | 'B', bypassed: boolean) => {
    if (!mixAbBuffers) return;
    stopMixAudition();
    const ctx = await audioEngine.ensureContext();
    const useDry = bypassed || side === 'A';
    const chL = useDry ? mixAbBuffers.beforeL : mixAbBuffers.afterL;
    const chR = useDry ? mixAbBuffers.beforeR : mixAbBuffers.afterR;
    const buf = ctx.createBuffer(2, chL.length, mixAbBuffers.sampleRate);
    buf.copyToChannel(new Float32Array(chL), 0);
    buf.copyToChannel(new Float32Array(chR), 1);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.onended = () => setPlayingMix(false);
    src.start(0);
    mixSrcRef.current = src;
    setPlayingMix(true);
  };

  const handleAnalyzeMix = async () => {
    stopMixAudition();
    setBusy(true);
    setApplied(false);
    setAiExplain(null);
    setErrorMsg('');
    try {
      const { master, trackAudios } = await audioEngine.renderOfflineMixWithStems(project, {
        maxBeats: 16,
        sampleRateOverride: 44100,
      });
      const next = buildMixDiagnosticReport(project, master, trackAudios);
      setReport(next);

      // Render a faithful A/B preview buffer applying recommended masterEffects + user Width/Glue knobs
      const previewReport: AIMasterReport = {
        summary: '',
        summaryAr: '',
        currentMetrics: next.masterMetrics,
        targetLufs: next.masterMetrics.lufs,
        targetCeilingDb: -1.0,
        recommendedExport: { sampleRate: 48000, bitDepth: 24 },
        masterEffects: (next.masterEffects ?? []).map((fx) => {
          if (fx.type === 'stereo-widener') {
            return { ...fx, params: { ...fx.params, width: mixWidth } };
          }
          if (fx.type === 'compressor') {
            return {
              ...fx,
              params: {
                ...fx.params,
                ratio: Number((1.5 + (mixGlue / 100) * 2.5).toFixed(1)),
              },
            };
          }
          return { ...fx, params: { ...fx.params } };
        }),
        masterVolume: project.masterVolume,
      };
      const renderedPreview = renderMasteredPreviewBuffers(
        master.left,
        master.right,
        master.sampleRate,
        previewReport
      );
      const afterMeas = measureStereoMetrics(
        renderedPreview.afterLeft,
        renderedPreview.afterRight,
        master.sampleRate
      );
      setMixAbBuffers({
        sampleRate: master.sampleRate,
        beforeL: master.left,
        beforeR: master.right,
        afterL: renderedPreview.afterLeft,
        afterR: renderedPreview.afterRight,
        afterLufs: afterMeas.lufs,
        afterTruePeakDb: afterMeas.truePeakDb ?? afterMeas.peakDb,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Mix analysis failed');
    } finally {
      setBusy(false);
    }
  };

  const handleExplainMix = async () => {
    if (!report) return;
    setExplaining(true);
    try {
      const res = await requestAudioMetricsExplanation({
        toolType: 'mix',
        metrics: report.masterMetrics,
        issues: report.issues.map((i) => (lang === 'ar' ? i.issueAr : i.issue)),
        genre: project.genre,
        lang,
      });
      setAiExplain(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'AI explanation failed');
    } finally {
      setExplaining(false);
    }
  };

  // Real live spectrum canvas (strictly displays "No signal" when idle, never fake waves)
  useEffect(() => {
    const canvas = spectrumCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const pal = readStudioCanvasPalette();

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = pal.canvasBg;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = pal.canvasGrid;
    ctx.lineWidth = 1;
    [0.2, 0.4, 0.6, 0.8].forEach((rx) => {
      ctx.beginPath();
      ctx.moveTo(w * rx, 0);
      ctx.lineTo(w * rx, h);
      ctx.stroke();
    });

    if (!hasLiveAudio || !bins) {
      ctx.fillStyle = pal.textMuted;
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(lang === 'ar' ? 'لا توجد إشارة (No signal)' : 'No signal — Press Play to inspect live spectrum', w / 2, h / 2);
      return;
    }

    const ptsCount = Math.min(48, bins.length);
    const atten = bypassPreview ? 0.6 : 1.0;

    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let i = 0; i < ptsCount; i++) {
      const idx = Math.min(bins.length - 1, Math.floor((i / ptsCount) * bins.length));
      const val = ((bins[idx] ?? 0) / 255) * atten;
      const x = (i / (ptsCount - 1)) * w;
      const y = Math.max(6, h - val * (h - 14) - 4);
      if (i === 0) ctx.lineTo(x, y);
      else {
        const prevX = ((i - 1) / (ptsCount - 1)) * w;
        const midX = (prevX + x) / 2;
        ctx.quadraticCurveTo(prevX, y, midX, y);
      }
    }
    ctx.lineTo(w, h);
    ctx.closePath();

    const g1 = ctx.createLinearGradient(0, 0, w, 0);
    g1.addColorStop(0, hexToRgba(pal.teal, bypassPreview ? 0.16 : 0.36));
    g1.addColorStop(0.5, hexToRgba(pal.blue, bypassPreview ? 0.14 : 0.28));
    g1.addColorStop(1, hexToRgba(pal.violet, bypassPreview ? 0.16 : 0.34));
    ctx.fillStyle = g1;
    ctx.fill();
    ctx.strokeStyle = bypassPreview ? pal.textMuted : pal.teal;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }, [bins, hasLiveAudio, bypassPreview, abView, theme, lang]);

  // Real live Stereo Vectorscope L/R Lissajous display (or honest "No signal")
  useEffect(() => {
    const canvas = vectorCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const pal = readStudioCanvasPalette();

    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const r = Math.min(cx, cy) - 4;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = pal.canvasBg;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = pal.canvasGrid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.72, 0, Math.PI * 2);
    ctx.moveTo(cx - r * 0.7, cy - r * 0.7);
    ctx.lineTo(cx + r * 0.7, cy + r * 0.7);
    ctx.moveTo(cx + r * 0.7, cy - r * 0.7);
    ctx.lineTo(cx - r * 0.7, cy + r * 0.7);
    ctx.stroke();

    const scope = meters?.masterStereoScope;
    const hasScopeSamples =
      hasLiveAudio &&
      Boolean(scope && scope.l.length > 0 && scope.r.length > 0);

    if (!hasScopeSamples || !scope) {
      ctx.fillStyle = pal.textMuted;
      ctx.font = '9px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('No signal', cx, cy);
      return;
    }

    const len = Math.min(scope.l.length, scope.r.length);
    for (let i = 0; i < len; i++) {
      const l = scope.l[i];
      const rightVal = scope.r[i];
      const mid = (l + rightVal) * 0.707;
      const side = (l - rightVal) * 0.707;
      const x = cx + Math.max(-1, Math.min(1, side)) * r;
      const y = cy - Math.max(-1, Math.min(1, mid)) * r;
      ctx.fillStyle = i % 3 === 0 ? pal.teal : pal.violetLight;
      ctx.fillRect(x, y, 2, 2);
    }
  }, [meters, hasLiveAudio, theme]);

  const buses: Array<{ id: Track['busTarget']; title: string; dot: string }> = [
    { id: 'drums', title: 'Drums | Bus', dot: palette.teal },
    { id: 'vocals', title: 'Vocals | Bus', dot: palette.trackDrums },
    { id: 'guitars', title: 'Guitars | Bus', dot: palette.play },
    { id: 'fx', title: 'FX | Bus', dot: palette.neonAccent },
    { id: 'music', title: 'Music | Bus', dot: palette.blue },
    { id: 'master', title: 'Master | Direct', dot: palette.violetLight },
  ];

  return (
    <div
      className="rounded-xl border border-[var(--studio-accent-border)] bg-[var(--studio-surface)] studio-hw-card p-3 space-y-3"
      data-testid="ai-mixing-panel"
    >
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg studio-btn-primary flex items-center justify-center">
            <Sliders className="w-4 h-4 text-[var(--studio-accent-contrast)]" />
          </div>
          <div>
            <h3 className="text-xs sm:text-sm font-bold text-[var(--studio-text-strong)] flex items-center gap-2">
              <span>
                {lang === 'ar'
                  ? 'مهندس المكس الذكي — تحليل الطيف والستيريو'
                  : 'CARRASCO AI Mixing Console & DSP Audit'}
              </span>
            </h3>
            <p className="text-[10px] text-[var(--studio-text-muted)]">
              {lang === 'ar'
                ? 'يقيس الشدة BS.1770-4 LUFS وTrue Peak والـ DC Offset والـ Clipping من الريندر الحقيقي.'
                : 'Audits ITU-R BS.1770-4 LUFS, 4x True Peak (dBTP), DC offset, & clipping from real renders.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              const nextAb = abView === 'A' ? 'B' : 'A';
              setAbView(nextAb);
              if (playingMix) playMixAudition(nextAb, bypassPreview);
            }}
            data-testid="ai-mix-ab-btn"
            className="h-8 px-2.5 rounded-lg bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[11px] font-mono text-[var(--studio-teal-text)]"
          >
            A / B: {abView === 'A' ? 'A (Dry)' : 'B (AI FX)'}
          </button>
          <button
            type="button"
            onClick={() => {
              const nextBypass = !bypassPreview;
              setBypassPreview(nextBypass);
              if (playingMix) playMixAudition(abView, nextBypass);
            }}
            data-testid="ai-mix-bypass-btn"
            className={`h-8 px-2.5 rounded-lg border text-[11px] font-semibold ${
              bypassPreview
                ? 'bg-[var(--studio-secondary-tint)] border-[var(--studio-meter-warn)] text-[var(--studio-amber-text)]'
                : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
            }`}
          >
            {bypassPreview ? 'Bypass ON' : 'Bypass'}
          </button>
          {mixAbBuffers && (
            <button
              type="button"
              onClick={() =>
                playingMix ? stopMixAudition() : playMixAudition(abView, bypassPreview)
              }
              className="h-8 px-2.5 rounded-lg bg-[var(--studio-secondary-tint)] border border-[var(--studio-secondary-border)] text-[11px] font-semibold text-[var(--studio-blue-text)] flex items-center gap-1"
            >
              {playingMix ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              <span>{playingMix ? 'Stop' : `Hear ${bypassPreview ? 'Bypass' : abView}`}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleAnalyzeMix}
            disabled={busy}
            data-testid="ai-mix-analyze-btn"
            className="h-8 px-3.5 rounded-lg studio-btn-primary disabled:opacity-50 text-xs font-bold flex items-center gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{busy ? 'Analyzing...' : lang === 'ar' ? 'تحليل المكس' : 'Analyze Full Mix'}</span>
          </button>
        </div>
      </div>

      {/* Main Visual Console Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5">
        {/* Left: Bus & Track Channel Rack */}
        <div className="lg:col-span-4 rounded-xl border border-[var(--studio-border)] bg-[var(--studio-bg)] p-2 space-y-1.5 max-h-[210px] overflow-y-auto studio-scroll">
          {buses.map((b) => {
            const busTracks = project.tracks.filter((t) => t.busTarget === b.id);
            if (busTracks.length === 0) return null;
            return (
              <div key={b.id} className="space-y-1">
                <div className="px-2 py-1 rounded-md bg-[var(--studio-elevated)] border border-[var(--studio-border)] flex items-center justify-between text-[11px] font-bold text-[var(--studio-text-strong)]">
                  <span className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: b.dot }} />
                    {b.title}
                  </span>
                  <span className="text-[10px] font-mono text-[var(--studio-text-muted)]">{busTracks.length} ch</span>
                </div>
                {busTracks.map((tr) => (
                  <div
                    key={tr.id}
                    onClick={() => onSelectTrack?.(tr.id)}
                    className={`px-2 py-1 rounded bg-[var(--studio-surface)] border flex items-center justify-between gap-2 text-[11px] cursor-pointer ${
                      project.selectedTrackId === tr.id
                        ? 'border-[var(--studio-violet)] text-[var(--studio-text-strong)]'
                        : 'border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:border-[var(--studio-accent-border)]'
                    }`}
                  >
                    <span className="truncate flex-1">{tr.name}</span>
                    <div className="flex items-center gap-1">
                      {onUpdateTrack && (
                        <>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onUpdateTrack(tr.id, { mute: !tr.mute });
                            }}
                            className={`w-5 h-5 rounded text-[9px] font-bold flex items-center justify-center ${
                              tr.mute ? 'bg-[var(--studio-meter-warn)] text-[var(--studio-teal-contrast)]' : 'bg-[var(--studio-bg)] text-[var(--studio-text-muted)]'
                            }`}
                          >
                            {tr.mute ? <VolumeX className="w-2.5 h-2.5" /> : 'M'}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onUpdateTrack(tr.id, { solo: !tr.solo });
                            }}
                            className={`w-5 h-5 rounded text-[9px] font-bold flex items-center justify-center ${
                              tr.solo ? 'bg-[var(--studio-secondary)] text-[var(--studio-accent-contrast)]' : 'bg-[var(--studio-bg)] text-[var(--studio-text-muted)]'
                            }`}
                          >
                            S
                          </button>
                        </>
                      )}
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{
                          backgroundColor:
                            (meters?.trackPeaks[tr.id] ?? 0) > 0.05 ? palette.teal : palette.textMuted,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            );
          })}
        </div>

        {/* Center/Right: Live Mixdown Spectrum Canvas + Width/Glue Knobs + Real Vectorscope */}
        <div className="lg:col-span-8 space-y-2">
          <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-canvas-bg)] p-2">
            <div className="flex items-center justify-between text-[10px] font-mono text-[var(--studio-text-muted)] mb-1 px-1">
              <span className="text-[var(--studio-teal-text)] font-bold">
                LIVE MIXDOWN SPECTRUM {bypassPreview ? '(BYPASSED)' : ''}
              </span>
              <span>
                {hasLiveAudio && meters
                  ? `LUFS ${meters.lufs.toFixed(1)} · Peak L ${Math.round(meters.peakL * 100)}%`
                  : lang === 'ar'
                  ? 'لا توجد إشارة حية'
                  : 'No live signal'}
              </span>
            </div>
            <canvas
              ref={spectrumCanvasRef}
              width={560}
              height={108}
              className="w-full h-24 rounded-lg"
            />
            <div className="flex justify-between text-[9px] font-mono text-[var(--studio-text-muted)] px-1 mt-0.5">
              <span>20Hz</span>
              <span>100Hz</span>
              <span>500Hz</span>
              <span>1kHz</span>
              <span>5kHz</span>
              <span>10kHz</span>
              <span>24kHz</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {/* Bus Knobs: Width & Glue */}
            <div className="sm:col-span-2 rounded-xl border border-[var(--studio-border)] bg-[var(--studio-bg)] p-2.5 flex items-center justify-around">
              <RotaryKnob
                label="Width"
                value={mixWidth}
                min={0}
                max={150}
                unit="%"
                size="md"
                color="var(--studio-teal)"
                onChange={setMixWidth}
              />
              <RotaryKnob
                label="Glue Comp"
                value={mixGlue}
                min={0}
                max={100}
                unit="%"
                size="md"
                color="var(--studio-violet)"
                onChange={setMixGlue}
              />
              <div className="text-[11px] font-mono space-y-1">
                <div className="text-[var(--studio-text-muted)]">Stereo Field</div>
                <div className="text-[var(--studio-teal-text)] font-bold">
                  {report ? `${report.masterMetrics.stereoWidthPct}%` : `${mixWidth}% Target`}
                </div>
                <div className="text-[var(--studio-text-muted)] text-[10px]">
                  {report
                    ? `Corr ${report.masterMetrics.stereoCorrelation}`
                    : hasLiveAudio && meters?.masterStereoScope
                    ? `Corr ${meters.masterStereoScope.correlation.toFixed(2)}`
                    : 'No signal'}
                </div>
              </div>
            </div>

            {/* Real-Time Stereo Vectorscope L/R */}
            <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-bg)] p-2 flex items-center justify-center gap-2">
              <canvas
                ref={vectorCanvasRef}
                width={82}
                height={82}
                className="w-18 h-18 rounded-full border border-[var(--studio-border)]"
              />
              <div className="text-[10px] font-mono text-[var(--studio-text-muted)] leading-tight">
                <div className="text-[var(--studio-text-strong)] font-bold">L / R</div>
                <div>Scope</div>
                <div className="text-[var(--studio-teal-text)]">
                  {hasLiveAudio ? `${mixWidth}%` : 'Idle'}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-[var(--studio-rec)]/40 bg-[var(--studio-rec-bg)] px-3 py-2 text-xs text-[var(--studio-rec-text)]">
          {errorMsg}
        </div>
      )}

      {report && (
        <div className="space-y-2.5 pt-1" data-testid="ai-mix-report">
          {/* Quantitative BS.1770-4 Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-[11px] font-mono">
            <div className="rounded-lg bg-[var(--studio-bg)] border border-[var(--studio-border)] p-2">
              <div className="text-[var(--studio-text-muted)]">LUFS / True Peak</div>
              <div className="text-[var(--studio-teal-text)] font-bold">
                {report.masterMetrics.lufs} / {report.masterMetrics.truePeakDb ?? report.masterMetrics.peakDb} dBTP
              </div>
            </div>
            <div className="rounded-lg bg-[var(--studio-bg)] border border-[var(--studio-border)] p-2">
              <div className="text-[var(--studio-text-muted)]">Short LUFS</div>
              <div className="text-[var(--studio-text-strong)] font-bold">
                {report.masterMetrics.shortTermLufs ?? report.masterMetrics.lufs} LUFS
              </div>
            </div>
            <div className="rounded-lg bg-[var(--studio-bg)] border border-[var(--studio-border)] p-2">
              <div className="text-[var(--studio-text-muted)]">Vocal / Beat</div>
              <div className="text-[var(--studio-text-strong)] font-bold">
                {report.vocalLevelDb ?? '—'} / {report.beatLevelDb ?? '—'} dB
              </div>
            </div>
            <div className="rounded-lg bg-[var(--studio-bg)] border border-[var(--studio-border)] p-2">
              <div className="text-[var(--studio-text-muted)]">Sub / Bass</div>
              <div className="text-[var(--studio-violet-light)] font-bold">
                {report.masterMetrics.subDb} / {report.masterMetrics.lowBassDb} dB
              </div>
            </div>
            <div className="rounded-lg bg-[var(--studio-bg)] border border-[var(--studio-border)] p-2">
              <div className="text-[var(--studio-text-muted)]">DC / Clips</div>
              <div
                className={`font-bold ${
                  (report.masterMetrics.clippedSamples ?? 0) > 0
                    ? 'text-[var(--studio-rec-text)]'
                    : 'text-[var(--studio-teal-text)]'
                }`}
              >
                {report.masterMetrics.dcOffset ?? 0} / {report.masterMetrics.clippedSamples ?? 0}
              </div>
            </div>
            <div className="rounded-lg bg-[var(--studio-bg)] border border-[var(--studio-border)] p-2">
              <div className="text-[var(--studio-text-muted)]">Stereo Corr</div>
              <div className="text-[var(--studio-teal-text)] font-bold">
                {report.masterMetrics.stereoCorrelation} ({report.masterMetrics.stereoWidthPct}%)
              </div>
            </div>
          </div>

          {/* Issues -> Cause -> Solution */}
          <div className="space-y-1.5">
            {report.issues.map((iss) => (
              <div
                key={iss.id}
                className={`rounded-lg border p-2.5 text-xs space-y-0.5 ${
                  iss.severity === 'critical'
                    ? 'border-[var(--studio-rec)]/45 bg-[var(--studio-rec-bg)]'
                    : iss.severity === 'warn'
                    ? 'border-[var(--studio-meter-warn)]/45 bg-[var(--studio-secondary-tint)]'
                    : 'border-[var(--studio-teal)]/35 bg-[var(--studio-teal)]/10'
                }`}
              >
                <div className="font-bold text-[var(--studio-text-strong)] flex items-center gap-1.5">
                  {iss.severity === 'good' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-[var(--studio-teal-text)] shrink-0" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 text-[var(--studio-amber-text)] shrink-0" />
                  )}
                  <span>{lang === 'ar' ? iss.issueAr : iss.issue}</span>
                </div>
                <div className="text-[11px] text-[var(--studio-text-secondary)]">
                  <strong>{lang === 'ar' ? 'السبب:' : 'Cause:'}</strong>{' '}
                  {lang === 'ar' ? iss.causeAr : iss.cause}
                </div>
                <div className="text-[11px] text-[var(--studio-teal-text)]">
                  <strong>{lang === 'ar' ? 'الحل:' : 'Solution:'}</strong>{' '}
                  {lang === 'ar' ? iss.solutionAr : iss.solution}
                </div>
              </div>
            ))}
          </div>

          {aiExplain && (
            <div className="rounded-lg border border-[var(--studio-accent-border)] bg-[var(--studio-well-bg)] p-2.5 space-y-1 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[var(--studio-text-strong)]">
                  {lang === 'ar' ? 'تفسير مهندس الذكاء الاصطناعي' : 'AI Mix Assessment'}
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[var(--studio-teal-text)]">
                  {aiExplain.sourceLabel}
                </span>
              </div>
              <p className="text-[var(--studio-text-secondary)]">{aiExplain.summary}</p>
              {aiExplain.actions.length > 0 && (
                <ul className="list-disc ps-4 text-[11px] text-[var(--studio-teal-text)]">
                  {aiExplain.actions.map((a, idx) => (
                    <li key={idx}>{a}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Apply & Explain Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-[var(--studio-text-muted)]">
              {lang === 'ar'
                ? 'التوصيات تطبق EQ وCompressor والماستر والمستويات بموافقتك.'
                : 'Applies calibrated Faders, Pan, Track EQ/Comp, and Master inserts.'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={explaining}
                onClick={handleExplainMix}
                className="h-9 px-3 rounded-lg bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-accent-border)] text-xs font-semibold text-[var(--studio-violet-light)] flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{explaining ? '...' : lang === 'ar' ? 'شرح بالـ AI' : 'Explain (AI)'}</span>
              </button>
              <button
                type="button"
                data-testid="ai-mix-apply-btn"
                onClick={() => {
                  onApplyMixReport(report);
                  setApplied(true);
                }}
                className="h-9 px-4 rounded-lg bg-[var(--studio-teal)] hover:brightness-110 text-[var(--studio-teal-contrast)] text-xs font-bold flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{lang === 'ar' ? 'تطبيق توصيات المكس' : 'Apply Recommendations'}</span>
              </button>
            </div>
          </div>

          {applied && (
            <div className="rounded-lg border border-[var(--studio-teal)]/35 bg-[var(--studio-teal)]/10 px-3 py-1.5 text-xs text-[var(--studio-teal-text)]">
              {lang === 'ar'
                ? 'تم تطبيق إعدادات المكس والماستر على المشروع بنجاح!'
                : 'Mix adjustments and protective master inserts applied cleanly.'}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* AI Mastering Panel (BS.1770-4 Targets + True Peak Ceiling + Real Chain)    */
/* -------------------------------------------------------------------------- */

interface AIMasteringPanelProps {
  project: ProjectState;
  lang: Language;
  onApplyMasterReport: (report: AIMasterReport) => void;
}

export const AIMasteringPanel: React.FC<AIMasteringPanelProps> = ({
  project,
  lang,
  onApplyMasterReport,
}) => {
  const [busy, setBusy] = useState(false);
  const [explaining, setExplaining] = useState(false);
  const [targetLufs, setTargetLufs] = useState<number>(-14);
  const [targetCeilingDb, setTargetCeilingDb] = useState<number>(-1.0);
  const [report, setReport] = useState<AIMasterReport | null>(null);
  const [aiExplain, setAiExplain] = useState<AIAudioExplainResult | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [abBuffers, setAbBuffers] = useState<{
    sampleRate: number;
    beforeL: Float32Array;
    beforeR: Float32Array;
    afterL: Float32Array;
    afterR: Float32Array;
    afterLufs: number;
    afterShortTermLufs: number;
    afterTruePeakDb: number;
    afterClippedSamples: number;
    afterDcOffset: number;
  } | null>(null);
  const [playingMode, setPlayingMode] = useState<'none' | 'before' | 'after'>('none');
  const [applied, setApplied] = useState(false);
  const activeSrcRef = useRef<AudioBufferSourceNode | null>(null);

  const stopPreview = () => {
    if (activeSrcRef.current) {
      try {
        activeSrcRef.current.stop();
      } catch {
        // ignore
      }
      activeSrcRef.current = null;
    }
    setPlayingMode('none');
  };

  useEffect(() => {
    return () => {
      stopPreview();
    };
  }, []);

  const playSide = async (mode: 'before' | 'after') => {
    if (!abBuffers) return;
    stopPreview();
    const ctx = await audioEngine.ensureContext();
    const chL = mode === 'before' ? abBuffers.beforeL : abBuffers.afterL;
    const chR = mode === 'before' ? abBuffers.beforeR : abBuffers.afterR;
    const buf = ctx.createBuffer(2, chL.length, abBuffers.sampleRate);
    buf.copyToChannel(new Float32Array(chL), 0);
    buf.copyToChannel(new Float32Array(chR), 1);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.onended = () => setPlayingMode('none');
    src.start(0);
    activeSrcRef.current = src;
    setPlayingMode(mode);
  };

  const handleAnalyzeMaster = async () => {
    stopPreview();
    setBusy(true);
    setApplied(false);
    setAiExplain(null);
    setErrorMsg('');
    try {
      const dryMasterProject: ProjectState = { ...project, masterEffects: [] };
      const rendered = await audioEngine.renderOfflineMix(dryMasterProject, undefined, {
        maxBeats: 16,
        sampleRateOverride: 44100,
      });
      const nextReport = buildMasterAnalysisReport(
        rendered.left,
        rendered.right,
        rendered.sampleRate,
        project.genre,
        { targetLufs, targetCeilingDb }
      );
      const preview = renderMasteredPreviewBuffers(
        rendered.left,
        rendered.right,
        rendered.sampleRate,
        nextReport
      );
      setReport(nextReport);
      setAbBuffers({
        sampleRate: rendered.sampleRate,
        beforeL: rendered.left,
        beforeR: rendered.right,
        afterL: preview.afterLeft,
        afterR: preview.afterRight,
        afterLufs: preview.afterMetrics.lufs,
        afterShortTermLufs: preview.afterMetrics.shortTermLufs ?? preview.afterMetrics.lufs,
        afterTruePeakDb: preview.afterMetrics.truePeakDb ?? preview.afterMetrics.peakDb,
        afterClippedSamples: preview.afterMetrics.clippedSamples ?? 0,
        afterDcOffset: preview.afterMetrics.dcOffset ?? 0,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Master analysis failed');
    } finally {
      setBusy(false);
    }
  };

  const handleExplainMaster = async () => {
    if (!report) return;
    setExplaining(true);
    setErrorMsg('');
    try {
      const res = await requestAudioMetricsExplanation({
        toolType: 'master',
        metrics: report.currentMetrics,
        targetLufs: report.targetLufs,
        targetCeilingDb: report.targetCeilingDb,
        genre: project.genre,
        lang,
      });
      setAiExplain(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'AI explanation failed');
    } finally {
      setExplaining(false);
    }
  };

  return (
    <div
      className="rounded-xl border border-[var(--studio-teal-border)] bg-[var(--studio-surface)] studio-hw-card p-4 space-y-3"
      data-testid="ai-mastering-panel"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-[var(--studio-text-strong)] flex items-center gap-2">
            <Activity className="w-4 h-4 text-[var(--studio-teal-text)]" />
            <span>
              {lang === 'ar'
                ? 'مهندس الماسترينج الذكي ومقارنة Before / After'
                : 'CARRASCO AI Mastering & A/B Loudness Audit'}
            </span>
          </h3>
          <p className="text-xs text-[var(--studio-text-muted)] mt-0.5">
            {lang === 'ar'
              ? 'قياس BS.1770-4 LUFS و4× True Peak والـ DC Offset مع سلسلة EQ + Compressor + Widener + Limiter.'
              : 'BS.1770-4 LUFS, 4x True Peak (dBTP), & DC Offset with real EQ + Comp + Widener + Limiter A/B.'}
          </p>
        </div>

        <button
          type="button"
          onClick={handleAnalyzeMaster}
          disabled={busy}
          data-testid="ai-master-analyze-btn"
          className="h-9 px-4 rounded-lg bg-[var(--studio-teal)] hover:brightness-110 disabled:opacity-50 text-[var(--studio-teal-contrast)] text-xs font-bold flex items-center gap-1.5"
        >
          <Sparkles className="w-4 h-4" />
          <span>{busy ? 'Analyzing...' : lang === 'ar' ? 'تحليل الماستر' : 'Analyze Master'}</span>
        </button>
      </div>

      {/* Target LUFS & Ceiling Controls */}
      <div className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-bg)] p-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-[var(--studio-text-secondary)]">
            {lang === 'ar' ? 'هدف الشدة (LUFS):' : 'Target LUFS:'}
          </span>
          {([-14, -11, -9] as const).map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setTargetLufs(preset)}
              className={`h-7 px-2.5 rounded-md font-mono font-bold border ${
                Math.abs(targetLufs - preset) < 0.25
                  ? 'bg-[var(--studio-teal)] border-[var(--studio-teal)] text-[var(--studio-teal-contrast)]'
                  : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
              }`}
            >
              {preset} {preset === -14 ? '(Stream)' : preset === -9 ? '(Club)' : ''}
            </button>
          ))}
          <div className="flex items-center gap-1.5">
            <input
              type="range"
              aria-label="Target LUFS"
              min={-20}
              max={-6}
              step={0.5}
              value={targetLufs}
              onChange={(e) => setTargetLufs(Number(e.target.value))}
              className="studio-slider w-24"
            />
            <span className="font-mono font-bold text-[var(--studio-teal-text)] w-14">
              {targetLufs.toFixed(1)}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="font-semibold text-[var(--studio-text-secondary)]">
            {lang === 'ar' ? 'سقف الحماية:' : 'Ceiling:'}
          </span>
          {([-1.0, -0.5, -0.3] as const).map((ceil) => (
            <button
              key={ceil}
              type="button"
              onClick={() => setTargetCeilingDb(ceil)}
              className={`h-7 px-2 rounded-md font-mono font-bold border ${
                Math.abs(targetCeilingDb - ceil) < 0.05
                  ? 'bg-[var(--studio-secondary)] border-[var(--studio-secondary-border)] text-[var(--studio-accent-contrast)]'
                  : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
              }`}
            >
              {ceil.toFixed(1)} dBTP
            </button>
          ))}
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-[var(--studio-rec)]/40 bg-[var(--studio-rec-bg)] px-3 py-2 text-xs text-[var(--studio-rec-text)]">
          {errorMsg}
        </div>
      )}

      {report && abBuffers && (
        <div className="space-y-3" data-testid="ai-master-report">
          <p className="text-xs text-[var(--studio-text-secondary)] leading-relaxed">
            {lang === 'ar' ? report.summaryAr : report.summary}
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs font-mono">
            <div className="rounded-lg bg-[var(--studio-bg)] border border-[var(--studio-border)] p-2.5">
              <div className="text-[10px] text-[var(--studio-text-muted)]">BEFORE LUFS / dBTP</div>
              <div className="text-[var(--studio-amber-text)] font-bold">
                {report.currentMetrics.lufs} / {report.currentMetrics.truePeakDb ?? report.currentMetrics.peakDb}
              </div>
              <div className="text-[10px] text-[var(--studio-text-muted)]">
                ST: {report.currentMetrics.shortTermLufs ?? report.currentMetrics.lufs}
              </div>
            </div>
            <div className="rounded-lg bg-[var(--studio-bg)] border border-[var(--studio-border)] p-2.5">
              <div className="text-[10px] text-[var(--studio-text-muted)]">AFTER LUFS / dBTP</div>
              <div className="text-[var(--studio-teal-text)] font-bold">
                {abBuffers.afterLufs} / {abBuffers.afterTruePeakDb}
              </div>
              <div className="text-[10px] text-[var(--studio-text-muted)]">
                ST: {abBuffers.afterShortTermLufs}
              </div>
            </div>
            <div className="rounded-lg bg-[var(--studio-bg)] border border-[var(--studio-border)] p-2.5">
              <div className="text-[10px] text-[var(--studio-text-muted)]">DYNAMIC RANGE</div>
              <div className="text-[var(--studio-blue-text)] font-bold">{report.currentMetrics.crestFactorDb} dB</div>
            </div>
            <div className="rounded-lg bg-[var(--studio-bg)] border border-[var(--studio-border)] p-2.5">
              <div className="text-[10px] text-[var(--studio-text-muted)]">DC OFFSET</div>
              <div className="text-[var(--studio-text-strong)] font-bold">
                {report.currentMetrics.dcOffset ?? 0}
              </div>
            </div>
            <div className="rounded-lg bg-[var(--studio-bg)] border border-[var(--studio-border)] p-2.5">
              <div className="text-[10px] text-[var(--studio-text-muted)]">CLIPPED SAMPLES</div>
              <div
                className={`font-bold ${
                  (report.currentMetrics.clippedSamples ?? 0) > 0
                    ? 'text-[var(--studio-rec-text)]'
                    : 'text-[var(--studio-teal-text)]'
                }`}
              >
                {report.currentMetrics.clippedSamples ?? 0} → {abBuffers.afterClippedSamples}
              </div>
            </div>
            <div className="rounded-lg bg-[var(--studio-bg)] border border-[var(--studio-border)] p-2.5">
              <div className="text-[10px] text-[var(--studio-text-muted)]">EXPORT SPEC</div>
              <div className="text-[var(--studio-text-strong)] font-bold">
                {report.recommendedExport.bitDepth}-bit / {report.recommendedExport.sampleRate / 1000}kHz
              </div>
            </div>
          </div>

          {aiExplain && (
            <div className="rounded-lg border border-[var(--studio-accent-border)] bg-[var(--studio-well-bg)] p-3 space-y-1 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[var(--studio-text-strong)]">
                  {lang === 'ar' ? 'تفسير القياسات بالذكاء الاصطناعي' : 'AI Mastering Advice'}
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[var(--studio-teal-text)]">
                  {aiExplain.sourceLabel}
                </span>
              </div>
              <p className="text-[var(--studio-text-secondary)]">{aiExplain.summary}</p>
              {aiExplain.actions.length > 0 && (
                <ul className="list-disc ps-4 text-[11px] text-[var(--studio-teal-text)]">
                  {aiExplain.actions.map((a, idx) => (
                    <li key={idx}>{a}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => (playingMode === 'before' ? stopPreview() : playSide('before'))}
                className={`h-9 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                  playingMode === 'before'
                    ? 'bg-[var(--studio-meter-warn)] text-[var(--studio-teal-contrast)]'
                    : 'bg-[var(--studio-elevated)] text-[var(--studio-text)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)]'
                }`}
              >
                {playingMode === 'before' ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>Before (Dry Mix)</span>
              </button>

              <button
                type="button"
                onClick={() => (playingMode === 'after' ? stopPreview() : playSide('after'))}
                className={`h-9 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                  playingMode === 'after'
                    ? 'bg-[var(--studio-teal)] text-[var(--studio-teal-contrast)]'
                    : 'bg-[var(--studio-secondary-tint)] text-[var(--studio-blue-text)] hover:brightness-110 border border-[var(--studio-secondary-border)]'
                }`}
              >
                {playingMode === 'after' ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>After (AI Master)</span>
              </button>

              <button
                type="button"
                disabled={explaining}
                onClick={handleExplainMaster}
                className="h-9 px-3 rounded-lg bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-accent-border)] text-xs font-semibold text-[var(--studio-violet-light)] flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{explaining ? '...' : lang === 'ar' ? 'شرح بالـ AI' : 'Explain Metrics (AI)'}</span>
              </button>
            </div>

            <button
              type="button"
              data-testid="ai-master-apply-btn"
              onClick={() => {
                onApplyMasterReport(report);
                setApplied(true);
              }}
              className="h-9 px-4 rounded-lg studio-btn-primary text-xs font-bold flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{lang === 'ar' ? 'تطبيق سلسلة الماستر' : 'Apply AI Master Chain'}</span>
            </button>
          </div>

          {applied && (
            <div className="rounded-lg border border-[var(--studio-teal)]/35 bg-[var(--studio-teal)]/10 px-3 py-2 text-xs text-[var(--studio-teal-text)]">
              {lang === 'ar'
                ? 'تم تطبيق EQ والضغط والستيريو والـ Limiter وإعدادات التصدير على قناة الماستر!'
                : 'AI Mastering Chain & 24-bit/48kHz export profile applied to Master Bus!'}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
