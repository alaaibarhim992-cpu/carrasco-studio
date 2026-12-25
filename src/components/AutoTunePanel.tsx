import React, { useEffect, useMemo, useRef } from 'react';
import {
  AUTOTUNE_NOTE_NAMES,
  AUTOTUNE_SCALES,
  getAutoTuneTelemetry,
  readAutoTuneParams,
  scalePitchClasses,
} from '../core/autotuneDsp';
import { RotaryKnob } from './RotaryKnob';
import { readStudioCanvasPalette, useStudioThemeSignal } from '../core/theme';
import { Language } from '../core/types';

interface AutoTunePanelProps {
  effectId: string;
  params: Record<string, number>;
  onChange: (patch: Record<string, number>) => void;
  isPlaying: boolean;
  /** Small static preview used on effect cards (no canvas, no animation loop). */
  compact?: boolean;
  lang: Language;
}

const HISTORY_MS = 4000;
const RANGE_SEMITONES = 8;

interface PitchPoint {
  t: number;
  inMidi: number;
  outMidi: number;
  tgtMidi: number;
  voiced: boolean;
}

function noteLabel(midi: number): string {
  const rounded = Math.round(midi);
  const frac = Math.abs(midi - rounded);
  if (frac > 0.2) {
    const lower = Math.floor(midi);
    const name = AUTOTUNE_NOTE_NAMES[((lower % 12) + 12) % 12];
    return `${name}${Math.floor(lower / 12) - 1}½`;
  }
  return `${AUTOTUNE_NOTE_NAMES[((rounded % 12) + 12) % 12]}${Math.floor(rounded / 12) - 1}`;
}

function hzToMidiSafe(hz: number): number {
  return 69 + 12 * Math.log2(hz / 440);
}

/** All scale notes (fractional MIDI numbers) that fall inside [lo, hi]. */
function scaleNotesInRange(pcs: number[], lo: number, hi: number): number[] {
  const out: number[] = [];
  const startOct = Math.floor(lo / 12) - 1;
  const endOct = Math.ceil(hi / 12) + 1;
  for (let oct = startOct; oct <= endOct; oct++) {
    for (const pc of pcs) {
      const m = oct * 12 + pc;
      if (m >= lo && m <= hi) out.push(m);
    }
  }
  return out.sort((a, b) => a - b);
}

/* ------------------------------------------------------------------ */
/* Static demo used for the card preview and the idle meter            */
/* ------------------------------------------------------------------ */
function buildDemo(pcs: number[], center: number, retune: number, humanize: number, amount: number) {
  const cands = scaleNotesInRange(pcs, center - 2, center + 9);
  const pick = (i: number) => cands[Math.min(cands.length - 1, Math.max(0, i % Math.max(1, cands.length)))] ?? center;
  const seq = [0, 2, 4, 2, 5, 3].map((i) => pick(Math.floor((i * Math.max(1, cands.length)) / 6) + (i % 2)));
  const bias = [0.38, -0.32, 0.28, -0.4, 0.33, -0.25];
  const n = 120;
  const tauSec = retune <= 0 ? 0.004 : Math.max(0.004, (retune * (1 + 2 * (humanize / 100))) / 1000);
  const alpha = 1 - Math.exp(-(1.2 / n) / tauSec);
  const hum = humanize / 100;
  const input: number[] = [];
  const out: number[] = [];
  const target: number[] = [];
  let cur = 0;
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const seg = Math.min(seq.length - 1, Math.floor(u * seq.length));
    const note = seq[seg];
    const inP = note + bias[seg] + 0.12 * Math.sin(2 * Math.PI * 7 * u) + 0.1 * Math.sin(2 * Math.PI * 1.3 * u);
    const desired = inP + (note + (inP - note) * hum * 0.6 - inP) * (amount / 100);
    if (i === 0) cur = inP;
    cur += alpha * (desired - cur);
    input.push(inP);
    target.push(note);
    out.push(cur);
  }
  return { input, out, target };
}

const CompactPreview: React.FC<{ params: Record<string, number>; lang: Language }> = ({ params, lang }) => {
  const pr = readAutoTuneParams(params);
  const pcs = scalePitchClasses(pr.key, pr.scale);
  const center = 60 + pr.key + 2;
  const demo = buildDemo(pcs, center, pr.retune, pr.humanize, pr.amount);
  const W = 360;
  const Hh = 96;
  const yOf = (m: number) => Hh / 2 - ((m - center) / RANGE_SEMITONES) * (Hh / 2 - 8);
  const xOf = (i: number) => 10 + (i / (demo.input.length - 1)) * (W - 20);
  const toPath = (arr: number[]) => arr.map((v, i) => `${i === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)} ${yOf(v).toFixed(1)}`).join(' ');
  const lines = scaleNotesInRange(pcs, center - RANGE_SEMITONES, center + RANGE_SEMITONES);
  const sc = AUTOTUNE_SCALES[pr.scale] ?? AUTOTUNE_SCALES[0];
  return (
    <svg viewBox={`0 0 ${W} ${Hh}`} className="w-full h-full block" preserveAspectRatio="xMidYMid meet">
      <text x={10} y={11} fontSize={8} fill="var(--studio-canvas-label)" fontFamily="ui-monospace, monospace">
        AUTO-TUNE · {AUTOTUNE_NOTE_NAMES[pr.key]} {lang === 'ar' ? sc.nameAr : sc.name}
      </text>
      {lines.map((m) => (
        <line key={m} x1={10} x2={W - 10} y1={yOf(m)} y2={yOf(m)} stroke="var(--studio-violet-light)" strokeOpacity={0.22} strokeWidth={0.8} />
      ))}
      <path d={toPath(demo.input)} fill="none" stroke="var(--studio-canvas-label)" strokeOpacity={0.8} strokeWidth={1.2} />
      <path d={toPath(demo.out)} fill="none" stroke="var(--studio-teal)" strokeWidth={2.4} strokeLinejoin="round" />
    </svg>
  );
};

/* ------------------------------------------------------------------ */
/* Live scrolling pitch meter                                          */
/* ------------------------------------------------------------------ */
const PitchMeter: React.FC<{
  effectId: string;
  keyRoot: number;
  scaleIdx: number;
  isPlaying: boolean;
  lang: Language;
}> = ({ effectId, keyRoot, scaleIdx, isPlaying, lang }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const historyRef = useRef<PitchPoint[]>([]);
  const centerRef = useRef<number>(60 + keyRoot + 2);
  const liveRef = useRef({ keyRoot, scaleIdx, isPlaying, lang });
  liveRef.current = { keyRoot, scaleIdx, isPlaying, lang };
  const theme = useStudioThemeSignal();
  const palette = useMemo(() => readStudioCanvasPalette(), [theme]);
  const paletteRef = useRef(palette);
  paletteRef.current = palette;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    let raf = 0;
    let lastFrame = 0;
    let lastStamp = -1;

    const loop = (ts: number) => {
      raf = requestAnimationFrame(loop);
      if (ts - lastFrame < 33) return;
      lastFrame = ts;

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(40, Math.round(rect.width));
      const h = Math.max(40, Math.round(rect.height));
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const { keyRoot: kr, scaleIdx: sIdx, isPlaying: playing, lang: lg } = liveRef.current;
      const pal = paletteRef.current;
      const now = performance.now();
      const hist = historyRef.current;

      const tele = getAutoTuneTelemetry(effectId);
      if (tele && tele.updatedAt !== lastStamp) {
        lastStamp = tele.updatedAt;
        if (tele.voiced && tele.hz > 0) {
          const inMidi = hzToMidiSafe(tele.hz);
          const outMidi = hzToMidiSafe(Math.max(1, tele.outHz));
          const tgtMidi = hzToMidiSafe(Math.max(1, tele.targetHz));
          hist.push({ t: tele.updatedAt, inMidi, outMidi, tgtMidi, voiced: true });
          centerRef.current += 0.08 * (inMidi - centerRef.current);
        } else {
          hist.push({ t: tele.updatedAt, inMidi: 0, outMidi: 0, tgtMidi: 0, voiced: false });
        }
      }
      while (hist.length > 0 && now - hist[0].t > HISTORY_MS + 400) hist.shift();

      const pcs = scalePitchClasses(kr, sIdx);
      const isChromatic = AUTOTUNE_SCALES[sIdx]?.id === 'chromatic';
      const center = centerRef.current;
      const yOf = (m: number) => h / 2 - ((m - center) / RANGE_SEMITONES) * (h / 2 - 12);
      const xOf = (t: number) => w - ((now - t) / HISTORY_MS) * w;

      ctx.clearRect(0, 0, w, h);

      // note grid: out-of-scale semitones faint, in-scale notes solid with labels
      const lo = center - RANGE_SEMITONES - 1;
      const hi = center + RANGE_SEMITONES + 1;
      if (!isChromatic) {
        ctx.setLineDash([2, 4]);
        ctx.strokeStyle = pal.canvasGrid;
        ctx.globalAlpha = 0.35;
        ctx.lineWidth = 1;
        for (let m = Math.ceil(lo); m <= Math.floor(hi); m++) {
          ctx.beginPath();
          ctx.moveTo(0, yOf(m));
          ctx.lineTo(w, yOf(m));
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }
      ctx.globalAlpha = 1;
      ctx.font = '10px ui-monospace, monospace';
      ctx.textBaseline = 'middle';
      scaleNotesInRange(pcs, lo, hi).forEach((m) => {
        const y = yOf(m);
        if (y < 6 || y > h - 6) return;
        ctx.strokeStyle = pal.violetLight;
        ctx.globalAlpha = 0.28;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = pal.canvasLabel;
        ctx.textAlign = 'right';
        ctx.fillText(noteLabel(m), w - 4, y - 7);
      });
      ctx.globalAlpha = 1;

      const strokeSeries = (key: 'inMidi' | 'outMidi' | 'tgtMidi', color: string, width: number, dash: number[]) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.setLineDash(dash);
        let open = false;
        let prevT = 0;
        ctx.beginPath();
        for (let i = 0; i < hist.length; i++) {
          const pt = hist[i];
          if (!pt.voiced || pt.t - prevT > 160) {
            open = false;
          }
          if (pt.voiced) {
            const x = xOf(pt.t);
            const y = yOf(pt[key]);
            if (!open) {
              ctx.moveTo(x, y);
              open = true;
            } else {
              ctx.lineTo(x, y);
            }
          }
          prevT = pt.t;
        }
        ctx.stroke();
        ctx.setLineDash([]);
      };

      strokeSeries('tgtMidi', pal.violetLight, 1.2, [3, 4]);
      strokeSeries('inMidi', pal.canvasLabel, 1.6, []);
      strokeSeries('outMidi', pal.teal, 2.8, []);

      const fresh = tele && now - tele.updatedAt < 500;
      const latest = hist.length > 0 ? hist[hist.length - 1] : undefined;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.font = 'bold 12px ui-monospace, monospace';
      if (fresh && latest && latest.voiced) {
        const nearest = Math.round(latest.inMidi);
        const cents = Math.round((latest.inMidi - nearest) * 100);
        ctx.fillStyle = pal.text;
        ctx.fillText(`${noteLabel(latest.inMidi)} ${cents >= 0 ? '+' : ''}${cents}¢  →  ${noteLabel(latest.tgtMidi)}`, 8, 16);
      } else {
        ctx.font = '11px ui-monospace, monospace';
        ctx.fillStyle = pal.canvasLabel;
        ctx.globalAlpha = 0.9;
        const msg = playing
          ? lg === 'ar'
            ? 'لا يوجد صوت غنائي واضح...'
            : 'No clear pitch detected...'
          : lg === 'ar'
            ? 'شغّل الصوت لتشوف الطبقة لحظياً'
            : 'Press play to see live pitch';
        ctx.fillText(msg, 8, 16);
        ctx.globalAlpha = 1;
      }

      ctx.font = '9px ui-monospace, monospace';
      ctx.fillStyle = pal.canvasLabel;
      ctx.textAlign = 'left';
      ctx.fillText(lg === 'ar' ? 'رمادي = الصوت الأصلي · أخضر = بعد التصحيح' : 'grey = raw voice · colour = corrected', 8, h - 6);
    };

    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [effectId]);

  return <canvas ref={canvasRef} className="absolute inset-0 w-full h-full block" />;
};

/* ------------------------------------------------------------------ */
/* Panel                                                               */
/* ------------------------------------------------------------------ */
export const AutoTunePanel: React.FC<AutoTunePanelProps> = ({ effectId, params, onChange, isPlaying, compact = false, lang }) => {
  const pr = readAutoTuneParams(params);
  const ar = lang === 'ar';

  const chipBase = 'h-7 min-w-[28px] px-1.5 rounded-md text-[11px] font-semibold border touch-hit-44';
  const chipOn = 'bg-[var(--studio-teal)] border-[var(--studio-teal)] text-[var(--studio-teal-contrast)]';
  const chipOff = 'bg-[var(--studio-bg)] border-[var(--studio-border)] text-[var(--studio-text-secondary)]';

  const knobs = (
    <div className="grid grid-cols-5 gap-1 place-items-center">
      <RotaryKnob
        label={ar ? 'سرعة التصحيح' : 'Retune'}
        value={pr.retune}
        min={0}
        max={400}
        step={1}
        defaultValue={25}
        size="fx"
        color="var(--studio-teal)"
        formatValue={(v) => (v <= 0 ? 'HARD' : `${Math.round(v)} ms`)}
        onChange={(v) => onChange({ retune: v })}
      />
      <RotaryKnob
        label={ar ? 'إنسانية' : 'Humanize'}
        value={pr.humanize}
        min={0}
        max={100}
        step={1}
        defaultValue={20}
        unit="%"
        size="fx"
        color="var(--studio-violet-light)"
        onChange={(v) => onChange({ humanize: v })}
      />
      <RotaryKnob
        label={ar ? 'الكمية' : 'Amount'}
        value={pr.amount}
        min={0}
        max={100}
        step={1}
        defaultValue={100}
        unit="%"
        size="fx"
        color="var(--studio-violet-light)"
        onChange={(v) => onChange({ amount: v })}
      />
      <RotaryKnob
        label={ar ? 'نقل' : 'Transpose'}
        value={pr.transpose}
        min={-12}
        max={12}
        step={1}
        defaultValue={0}
        unit="st"
        size="fx"
        bipolar
        color="var(--studio-blue)"
        onChange={(v) => onChange({ transpose: v })}
      />
      <RotaryKnob
        label="Mix"
        value={pr.mix}
        min={0}
        max={100}
        step={1}
        defaultValue={100}
        unit="%"
        size="fx"
        color="var(--studio-blue)"
        onChange={(v) => onChange({ mix: v })}
      />
    </div>
  );

  if (compact) {
    return (
      <div className="flex-1 min-h-0 flex flex-col justify-between gap-1.5 rounded-xl border border-[var(--studio-border)] studio-glass-card p-2">
        <div className="flex-1 min-h-[70px]">
          <CompactPreview params={params} lang={lang} />
        </div>
        {knobs}
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2 rounded-xl border border-[var(--studio-border)] studio-glass-card p-2.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <div className="flex items-center gap-1">
          <span className="text-[10px] font-mono text-[var(--studio-text-muted)] mr-0.5">{ar ? 'المفتاح' : 'KEY'}</span>
          <div className="flex flex-wrap gap-1">
            {AUTOTUNE_NOTE_NAMES.map((name, i) => (
              <button
                key={name}
                type="button"
                onClick={() => onChange({ key: i })}
                aria-pressed={pr.key === i}
                className={`${chipBase} ${pr.key === i ? chipOn : chipOff}`}
              >
                {name}
              </button>
            ))}
          </div>
        </div>
        <label className="flex items-center gap-1.5">
          <span className="text-[10px] font-mono text-[var(--studio-text-muted)]">{ar ? 'السلم / المقام' : 'SCALE'}</span>
          <select
            value={pr.scale}
            onChange={(e) => onChange({ scale: Number(e.target.value) })}
            className="h-7 rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] text-[11px] px-1.5 text-[var(--studio-text)]"
          >
            {AUTOTUNE_SCALES.map((sc, i) => (
              <option key={sc.id} value={i}>
                {ar ? sc.nameAr : sc.name}
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onChange({ retune: 40, humanize: 35, amount: 85 })}
            className="h-7 px-2 rounded-md text-[11px] font-semibold border border-[var(--studio-border)] bg-[var(--studio-bg)] text-[var(--studio-text-secondary)]"
          >
            {ar ? 'طبيعي' : 'Natural'}
          </button>
          <button
            type="button"
            onClick={() => onChange({ retune: 0, humanize: 0, amount: 100 })}
            className="h-7 px-2 rounded-md text-[11px] font-semibold border border-[var(--studio-border)] bg-[var(--studio-bg)] text-[var(--studio-text-secondary)]"
          >
            {ar ? 'هارد (روبوت)' : 'Hard tune'}
          </button>
        </div>
      </div>

      <div className="relative flex-1 min-h-[100px] rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas-bg)] overflow-hidden">
        <PitchMeter effectId={effectId} keyRoot={pr.key} scaleIdx={pr.scale} isPlaying={isPlaying} lang={lang} />
      </div>

      {knobs}
    </div>
  );
};
