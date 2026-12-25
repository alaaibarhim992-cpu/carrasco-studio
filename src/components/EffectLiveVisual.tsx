import React, { useEffect, useMemo, useState } from 'react';
import { computeFormantShiftFreqs, makeSaturationTransferCurve } from '../core/dsp';
import { getEffectCategoryTheme } from '../core/effectGraphics';
import { EFFECT_CATALOG } from '../core/presets';
import { EffectType } from '../core/types';

/**
 * Parameter-reactive visualisations for the effects that used to show knobs only.
 * Every effect type gets its own picture of what it does to the sound, and the
 * picture is recomputed from the knob values, so turning a knob visibly changes it.
 */

export const LIVE_VISUAL_TYPES: EffectType[] = [
  'graphic-eq',
  'multiband-comp',
  'gate',
  'expander',
  'transient-shaper',
  'clipper',
  'chorus',
  'flanger',
  'phaser',
  'pitch-correction',
  'auto-pitch',
  'pitch-shifter',
  'formant-shifter',
  'doubler',
  'vocal-enhancer',
  'distortion',
  'ping-pong-delay',
  'stereo-imager',
];

export function hasLiveVisual(type: EffectType): boolean {
  return LIVE_VISUAL_TYPES.includes(type);
}

const W = 360;
const H = 120;
const L = 14;
const R = W - 14;
const T = 26;
const B = H - 16;
const MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace';

type Params = Record<string, number>;

interface VProps {
  p: Params;
  acc: string;
  txt: string;
  dim: string;
  animate: boolean;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function n1(v: number): string {
  return (Math.round(v * 10) / 10).toString();
}

function pathFrom(pts: Array<[number, number]>): string {
  return pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${n1(pt[0])} ${n1(pt[1])}`).join(' ');
}

function areaFrom(pts: Array<[number, number]>, baseY: number): string {
  if (pts.length === 0) return '';
  const last = pts[pts.length - 1];
  return `${pathFrom(pts)} L${n1(last[0])} ${n1(baseY)} L${n1(pts[0][0])} ${n1(baseY)} Z`;
}

function dbToLin(db: number): number {
  return Math.pow(10, db / 20);
}

function linToDb(lin: number): string | number {
  return 20 * Math.log10(Math.max(1e-9, lin));
}

function fmtSigned(v: number, digits = 1, unit = ''): string {
  const s = v.toFixed(digits);
  return `${v > 0 ? '+' : ''}${s}${unit}`;
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const handler = () => setReduced(mq.matches);
    if (typeof mq.addEventListener === 'function') mq.addEventListener('change', handler);
    return () => {
      if (typeof mq.removeEventListener === 'function') mq.removeEventListener('change', handler);
    };
  }, []);
  return reduced;
}

const Lbl: React.FC<{
  x: number;
  y: number;
  fill: string;
  anchor?: 'start' | 'middle' | 'end';
  size?: number;
  opacity?: number;
  children: React.ReactNode;
}> = ({ x, y, fill, anchor = 'start', size = 8, opacity = 0.9, children }) => (
  <text x={x} y={y} fill={fill} fontSize={size} fontFamily={MONO} textAnchor={anchor} opacity={opacity}>
    {children}
  </text>
);

function Header({ title, readout, dim, txt }: { title: string; readout?: string; dim: string; txt: string }) {
  return (
    <g>
      <Lbl x={L} y={14} fill={dim} size={8} opacity={0.85}>
        {title}
      </Lbl>
      {readout ? (
        <Lbl x={R} y={14} fill={txt} anchor="end" size={9} opacity={1}>
          {readout}
        </Lbl>
      ) : null}
    </g>
  );
}

function GridH({ ys, dim }: { ys: number[]; dim: string }) {
  return (
    <g>
      {ys.map((y, i) => (
        <line key={i} x1={L} x2={R} y1={y} y2={y} stroke={dim} strokeOpacity={0.16} strokeWidth={0.7} />
      ))}
    </g>
  );
}

/* ------------------------------------------------------------------ */
/* 5-band graphic EQ: input spectrum vs output spectrum                */
/* ------------------------------------------------------------------ */
function GraphicEqVisual({ p, acc, txt, dim }: VProps) {
  const bands = [60, 250, 1000, 4000, 12000];
  const gains = [p.b60, p.b250, p.b1k, p.b4k, p.b12k].map((v) => clamp(v ?? 0, -12, 12));
  const logSpan = Math.log10(20000) - Math.log10(20);
  const xOf = (f: number) => L + ((Math.log10(f) - Math.log10(20)) / logSpan) * (R - L);
  const yOf = (db: number) => B - ((clamp(db, -42, 10) + 42) / 52) * (B - T);
  const base = (f: number) => -9 - 4.2 * Math.log2(f / 120) + 3 * Math.sin(Math.log2(f) * 2.1);
  const resp = (f: number) =>
    gains.reduce((s, g, i) => s + g * Math.exp(-0.5 * Math.pow(Math.log2(f / bands[i]) / 0.9, 2)), 0);

  const inPts: Array<[number, number]> = [];
  const outPts: Array<[number, number]> = [];
  for (let i = 0; i <= 90; i++) {
    const f = Math.pow(10, Math.log10(20) + (i / 90) * logSpan);
    inPts.push([xOf(f), yOf(base(f))]);
    outPts.push([xOf(f), yOf(base(f) + resp(f))]);
  }
  const labels = ['60', '250', '1k', '4k', '12k'];
  return (
    <g>
      <Header title="GRAPHIC EQ · SPECTRUM" readout="IN vs OUT" dim={dim} txt={txt} />
      <GridH ys={[T, (T + B) / 2, B]} dim={dim} />
      <path d={areaFrom(outPts, B)} fill={acc} fillOpacity={0.2} />
      <path d={pathFrom(inPts)} fill="none" stroke={dim} strokeOpacity={0.7} strokeWidth={1.2} strokeDasharray="3 3" />
      <path d={pathFrom(outPts)} fill="none" stroke={acc} strokeWidth={2.2} strokeLinejoin="round" />
      {bands.map((f, i) => {
        const x = xOf(f);
        const y = yOf(base(f) + resp(f));
        const g = gains[i];
        return (
          <g key={f}>
            <line x1={x} x2={x} y1={y} y2={B} stroke={acc} strokeOpacity={0.25} strokeDasharray="2 3" />
            <circle cx={x} cy={y} r={4} fill="var(--studio-canvas-bg)" stroke={acc} strokeWidth={1.6} />
            <Lbl x={x} y={y - 8} fill={txt} anchor="middle" size={8}>
              {fmtSigned(g, 1)}
            </Lbl>
            <Lbl x={x} y={H - 4} fill={dim} anchor="middle" size={8}>
              {labels[i]}
            </Lbl>
          </g>
        );
      })}
    </g>
  );
}

/* ------------------------------------------------------------------ */
/* Multiband compressor: three level bars with thresholds             */
/* ------------------------------------------------------------------ */
function MultibandVisual({ p, acc, txt, dim }: VProps) {
  const ratio = clamp(p.ratio ?? 3.5, 1.5, 12);
  const thr = [p.lowThresh ?? -20, p.midThresh ?? -18, p.highThresh ?? -16].map((v) => clamp(v, -42, 0));
  const levels = [-9, -12, -8];
  const names = ['LOW', 'MID', 'HIGH'];
  const sub = ['< 200 Hz', '200–2.5k', '> 2.5k'];
  const yOf = (db: number) => B - ((clamp(db, -42, 0) + 42) / 42) * (B - T);
  const colW = (R - L) / 3;
  const totalGr: number[] = [];
  return (
    <g>
      <Header title="MULTIBAND · LEVEL vs THRESHOLD" readout={`${ratio.toFixed(1)}:1`} dim={dim} txt={txt} />
      {levels.map((lv, i) => {
        const cx = L + colW * (i + 0.5);
        const gr = lv > thr[i] ? (lv - thr[i]) * (1 - 1 / ratio) : 0;
        totalGr.push(gr);
        const out = lv - gr;
        const bw = 54;
        return (
          <g key={names[i]}>
            <rect x={cx - bw / 2} y={T} width={bw} height={B - T} rx={3} fill={dim} fillOpacity={0.08} />
            <rect x={cx - bw / 2} y={yOf(lv)} width={bw} height={B - yOf(lv)} rx={3} fill={dim} fillOpacity={0.3} />
            {gr > 0.05 ? (
              <rect x={cx - bw / 2} y={yOf(lv)} width={bw} height={yOf(out) - yOf(lv)} fill="var(--studio-rec)" fillOpacity={0.55} />
            ) : null}
            <rect x={cx - bw / 2 + 12} y={yOf(out)} width={bw - 24} height={B - yOf(out)} rx={2} fill={acc} fillOpacity={0.9} />
            <line x1={cx - bw / 2 - 6} x2={cx + bw / 2 + 6} y1={yOf(thr[i])} y2={yOf(thr[i])} stroke={txt} strokeWidth={1.4} strokeDasharray="4 3" />
            <path d={`M${n1(cx + bw / 2 + 6)} ${n1(yOf(thr[i]))} l7 -4 v8 z`} fill={txt} />
            <Lbl x={cx} y={yOf(lv) - 4} fill="var(--studio-rec-text)" anchor="middle" size={8}>
              {gr > 0.05 ? `GR -${gr.toFixed(1)}` : 'OK'}
            </Lbl>
            <Lbl x={cx} y={H - 4} fill={dim} anchor="middle" size={8}>
              {names[i]} {sub[i]}
            </Lbl>
          </g>
        );
      })}
    </g>
  );
}

/* ------------------------------------------------------------------ */
/* Noise gate: waveform bars before/after                              */
/* ------------------------------------------------------------------ */
const GATE_DEMO_DB = [
  -60, -55, -48, -30, -12, -8, -7, -9, -10, -13, -18, -24, -33, -41, -47, -50, -44, -39, -37, -38, -41, -50, -52, -55, -49,
  -30, -14, -9, -6, -8, -12, -16, -21, -28, -36, -45, -52, -54, -53, -50, -47, -45, -20, -10, -7, -6, -9, -14, -20, -30, -42,
  -52, -56, -58, -57, -59,
];

function GateVisual({ p, acc, txt, dim }: VProps) {
  const thr = clamp(p.threshold ?? -45, -70, -10);
  const floorDb = 20 * Math.log10(Math.max(0.01, 1 - clamp(p.reduction ?? 0.85, 0, 1)));
  const mid = (T + B) / 2;
  const half = (B - T) / 2;
  const n = GATE_DEMO_DB.length;
  const bw = (R - L) / n;
  const r = (db: number) => clamp((db + 70) / 70, 0, 1);
  let g = 0;
  let closedCount = 0;
  const bars = GATE_DEMO_DB.map((db, i) => {
    const target = db < thr ? floorDb : 0;
    g += 0.6 * (target - g);
    if (db < thr) closedCount++;
    const out = db + g;
    return { x: L + i * bw, inH: r(db) * half, outH: r(out) * half };
  });
  const ty = r(thr) * half;
  return (
    <g>
      <Header title="NOISE GATE · WAVEFORM" readout={`${closedCount} closed`} dim={dim} txt={txt} />
      <line x1={L} x2={R} y1={mid} y2={mid} stroke={dim} strokeOpacity={0.25} strokeWidth={0.7} />
      {bars.map((b, i) => (
        <g key={i}>
          <rect x={b.x + 0.4} y={mid - b.inH} width={Math.max(1, bw - 0.9)} height={b.inH * 2} rx={0.8} fill={dim} fillOpacity={0.3} />
          <rect x={b.x + 0.4} y={mid - b.outH} width={Math.max(1, bw - 0.9)} height={b.outH * 2} rx={0.8} fill={acc} fillOpacity={0.92} />
        </g>
      ))}
      <line x1={L} x2={R} y1={mid - ty} y2={mid - ty} stroke={txt} strokeWidth={1.2} strokeDasharray="4 3" />
      <line x1={L} x2={R} y1={mid + ty} y2={mid + ty} stroke={txt} strokeWidth={1.2} strokeDasharray="4 3" />
      <Lbl x={R} y={mid - ty - 3} fill={txt} anchor="end" size={8}>
        {thr.toFixed(0)} dB
      </Lbl>
      <Lbl x={L} y={H - 4} fill={dim} size={8}>
        grey = input · colour = output
      </Lbl>
    </g>
  );
}

/* ------------------------------------------------------------------ */
/* Expander: transfer curve                                            */
/* ------------------------------------------------------------------ */
function ExpanderVisual({ p, acc, txt, dim }: VProps) {
  const thrDb = clamp(p.threshold ?? -30, -60, -6);
  const range = clamp(p.range ?? 0.45, 0.1, 0.9);
  const threshLin = dbToLin(thrDb);
  const minGain = Math.max(0.05, 1 - Math.min(0.95, range));
  const x0 = L + 14;
  const x1 = R - 14;
  const xOf = (db: number) => x0 + ((db + 60) / 60) * (x1 - x0);
  const yOf = (db: number) => B - ((clamp(db, -60, 0) + 60) / 60) * (B - T);
  const pts: Array<[number, number]> = [];
  const ident: Array<[number, number]> = [];
  for (let i = 0; i <= 80; i++) {
    const inDb = -60 + (i / 80) * 60;
    const lin = dbToLin(inDb);
    let gain = 1;
    if (lin < threshLin) gain = Math.max(minGain, Math.pow(lin / Math.max(1e-6, threshLin), 1.5 * Math.max(0.2, range)));
    const outDb = inDb + 20 * Math.log10(Math.max(1e-6, gain));
    pts.push([xOf(inDb), yOf(outDb)]);
    ident.push([xOf(inDb), yOf(inDb)]);
  }
  const redAt = (() => {
    const lin = dbToLin(thrDb - 12);
    const gain = Math.max(minGain, Math.pow(lin / Math.max(1e-6, threshLin), 1.5 * Math.max(0.2, range)));
    return 20 * Math.log10(Math.max(1e-6, gain));
  })();
  return (
    <g>
      <Header title="EXPANDER · IN → OUT" readout={`${redAt.toFixed(1)} dB @ thr-12`} dim={dim} txt={txt} />
      <GridH ys={[T, (T + B) / 2, B]} dim={dim} />
      <path d={`${pathFrom(ident)}`} fill="none" stroke={dim} strokeOpacity={0.55} strokeWidth={1.2} strokeDasharray="3 3" />
      <path d={`${pathFrom(pts)} L${n1(xOf(0))} ${n1(yOf(0))} ${pathFrom([...ident].reverse()).replace('M', 'L')} Z`} fill={acc} fillOpacity={0.18} />
      <path d={pathFrom(pts)} fill="none" stroke={acc} strokeWidth={2.4} strokeLinejoin="round" />
      <line x1={xOf(thrDb)} x2={xOf(thrDb)} y1={T} y2={B} stroke={txt} strokeWidth={1.2} strokeDasharray="4 3" />
      <circle cx={xOf(thrDb)} cy={yOf(thrDb)} r={4} fill="var(--studio-canvas-bg)" stroke={txt} strokeWidth={1.6} />
      <Lbl x={xOf(thrDb) + 5} y={T + 8} fill={txt} size={8}>
        {thrDb.toFixed(0)} dB
      </Lbl>
      <Lbl x={L} y={H - 4} fill={dim} size={8}>
        quiet parts are pushed down
      </Lbl>
    </g>
  );
}

/* ------------------------------------------------------------------ */
/* Transient shaper: a drum hit before/after                           */
/* ------------------------------------------------------------------ */
function TransientVisual({ p, acc, txt, dim }: VProps) {
  const attack = clamp(p.attack ?? 4, -12, 12);
  const sustain = clamp(p.sustain ?? 0, -12, 12);
  const gA = clamp(1 + (attack / 10) * 1.4, 0.25, 2.6);
  const gS = clamp(1 + (sustain / 12) * 0.45, 0.25, 2.6);
  const mid = (T + B) / 2;
  const half = (B - T) / 2 - 1;
  const u0 = 0.16;
  const N = 260;
  const inPts: Array<[number, number]> = [];
  const outPts: Array<[number, number]> = [];
  const attackEnvTop: Array<[number, number]> = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    let env = 0.03;
    if (u >= u0) env = 0.9 * Math.exp(-(u - u0) / 0.045) + 0.42 * Math.exp(-(u - u0) / 0.3);
    env = Math.min(1, env);
    const carrier = Math.sin(2 * Math.PI * 30 * u + 0.8 * Math.sin(2 * Math.PI * 3 * u));
    const x = L + u * (R - L);
    const inV = env * carrier;
    const wA = u >= u0 ? Math.exp(-(u - u0) / 0.05) : 0;
    const gain = wA * gA + (1 - wA) * (u >= u0 ? gS : 1);
    const outV = clamp(inV * gain, -1, 1);
    inPts.push([x, mid - inV * half]);
    outPts.push([x, mid - outV * half]);
    attackEnvTop.push([x, mid - clamp(env * gain, 0, 1) * half]);
  }
  const xHit = L + u0 * (R - L);
  return (
    <g>
      <Header title="TRANSIENT SHAPER · DRUM HIT" readout={`ATT ${fmtSigned(attack, 1)}  SUS ${fmtSigned(sustain, 1)}`} dim={dim} txt={txt} />
      <line x1={L} x2={R} y1={mid} y2={mid} stroke={dim} strokeOpacity={0.25} strokeWidth={0.7} />
      <path d={pathFrom(inPts)} fill="none" stroke={dim} strokeOpacity={0.55} strokeWidth={1} />
      <path d={pathFrom(outPts)} fill="none" stroke={acc} strokeWidth={1.4} strokeLinejoin="round" />
      <path d={pathFrom(attackEnvTop)} fill="none" stroke={txt} strokeOpacity={0.75} strokeWidth={1.2} strokeDasharray="3 3" />
      <rect x={xHit} y={T - 2} width={(R - L) * 0.1} height={B - T + 4} fill={acc} fillOpacity={0.1} />
      <Lbl x={xHit + 2} y={H - 4} fill={txt} size={8}>
        ATTACK
      </Lbl>
      <Lbl x={xHit + (R - L) * 0.32} y={H - 4} fill={txt} size={8}>
        SUSTAIN
      </Lbl>
    </g>
  );
}

/* ------------------------------------------------------------------ */
/* Soft clipper: sine wave being squashed                              */
/* ------------------------------------------------------------------ */
function ClipperVisual({ p, acc, txt, dim }: VProps) {
  const driveDb = clamp(p.drive ?? 3, 0, 18);
  const ceilDb = clamp(p.ceiling ?? -0.5, -12, 0);
  const drive = dbToLin(driveDb);
  const ceil = dbToLin(ceilDb);
  const mid = (T + B) / 2;
  const half = (B - T) / 2 - 2;
  const amp = 0.85;
  const inPts: Array<[number, number]> = [];
  const outPts: Array<[number, number]> = [];
  const N = 240;
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const s = Math.sin(2 * Math.PI * 2.5 * u) * amp;
    const x = L + u * (R - L);
    inPts.push([x, mid - s * half]);
    outPts.push([x, mid - Math.tanh(s * drive * 1.0) * ceil * half]);
  }
  const cy = ceil * half;
  const peakIn = linToDb(amp);
  const typedPeak = typeof peakIn === 'number' ? peakIn : 0;
  return (
    <g>
      <Header title="SOFT CLIPPER · WAVEFORM" readout={`DRIVE +${driveDb.toFixed(1)}  CEIL ${ceilDb.toFixed(1)} dB`} dim={dim} txt={txt} />
      <line x1={L} x2={R} y1={mid} y2={mid} stroke={dim} strokeOpacity={0.25} strokeWidth={0.7} />
      <rect x={L} y={mid - cy} width={R - L} height={cy * 2} fill={acc} fillOpacity={0.06} />
      <path d={pathFrom(inPts)} fill="none" stroke={dim} strokeOpacity={0.6} strokeWidth={1.2} strokeDasharray="3 3" />
      <path d={pathFrom(outPts)} fill="none" stroke={acc} strokeWidth={2.4} strokeLinejoin="round" />
      <line x1={L} x2={R} y1={mid - cy} y2={mid - cy} stroke={txt} strokeWidth={1.2} strokeDasharray="4 3" />
      <line x1={L} x2={R} y1={mid + cy} y2={mid + cy} stroke={txt} strokeWidth={1.2} strokeDasharray="4 3" />
      <Lbl x={R} y={mid - cy - 3} fill={txt} anchor="end" size={8}>
        ceiling {ceilDb.toFixed(1)} dB
      </Lbl>
      <Lbl x={L} y={H - 4} fill={dim} size={8}>
        input peak {typedPeak.toFixed(1)} dB
      </Lbl>
    </g>
  );
}

/* ------------------------------------------------------------------ */
/* Chorus: detuned voices + LFO                                        */
/* ------------------------------------------------------------------ */
function ChorusVisual({ p, acc, txt, dim, animate }: VProps) {
  const rate = clamp(p.rate ?? 1.2, 0.1, 6);
  const depth = clamp(p.depth ?? 50, 0, 100) / 100;
  const mix = clamp(p.mix ?? 35, 0, 100) / 100;
  const top = T;
  const botWave = B - 22;
  const mid = (top + botWave) / 2;
  const half = (botWave - top) / 2 - 1;
  const N = 200;
  const cycles = rate * 2;
  const voice = (phase: number, sign: number): Array<[number, number]> => {
    const pts: Array<[number, number]> = [];
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const mod = depth * 1.3 * Math.sin(2 * Math.PI * cycles * u + phase) * sign;
      pts.push([L + u * (R - L), mid - Math.sin(2 * Math.PI * 3.2 * u + mod) * half * 0.9]);
    }
    return pts;
  };
  const lfoMid = B - 8;
  const lfo: Array<[number, number]> = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    lfo.push([L + u * (R - L), lfoMid - Math.sin(2 * Math.PI * cycles * u) * 7]);
  }
  const wetOp = 0.25 + 0.75 * mix;
  return (
    <g>
      <Header title="CHORUS · VOICES + LFO" readout={`${rate.toFixed(1)} Hz · ${Math.round(depth * 100)}%`} dim={dim} txt={txt} />
      <path d={pathFrom(voice(0, 0))} fill="none" stroke={dim} strokeOpacity={0.55} strokeWidth={1.2} />
      <path d={pathFrom(voice(0, 1))} fill="none" stroke={acc} strokeOpacity={wetOp} strokeWidth={1.8} />
      <path d={pathFrom(voice(2.1, -1))} fill="none" stroke={txt} strokeOpacity={wetOp} strokeWidth={1.8} />
      <path d={pathFrom(voice(4.2, 1))} fill="none" stroke={acc} strokeOpacity={wetOp * 0.7} strokeWidth={1.4} />
      <line x1={L} x2={R} y1={lfoMid} y2={lfoMid} stroke={dim} strokeOpacity={0.2} strokeWidth={0.7} />
      <path d={pathFrom(lfo)} fill="none" stroke={txt} strokeWidth={1.4} />
      {animate ? (
        <line x1={L} x2={L} y1={T - 2} y2={B + 2} stroke={txt} strokeOpacity={0.8} strokeWidth={1}>
          <animate attributeName="x1" values={`${L};${R}`} dur="2s" repeatCount="indefinite" />
          <animate attributeName="x2" values={`${L};${R}`} dur="2s" repeatCount="indefinite" />
        </line>
      ) : null}
    </g>
  );
}

/* ------------------------------------------------------------------ */
/* Flanger + Phaser: swept frequency response                          */
/* ------------------------------------------------------------------ */
function sweepPath(
  fn: (f: number) => number,
  xOf: (f: number) => number,
  yOf: (db: number) => number,
  n = 140
): string {
  const pts: Array<[number, number]> = [];
  const logSpan = Math.log10(20000) - Math.log10(20);
  for (let i = 0; i <= n; i++) {
    const f = Math.pow(10, Math.log10(20) + (i / n) * logSpan);
    pts.push([xOf(f), yOf(fn(f))]);
  }
  return pathFrom(pts);
}

function FlangerVisual({ p, acc, txt, dim, animate }: VProps) {
  const rate = clamp(p.rate ?? 0.7, 0.1, 5);
  const depth = clamp(p.depth ?? 55, 0, 100) / 100;
  const fb = clamp(p.feedback ?? 40, 0, 80) / 100;
  const mix = clamp(p.mix ?? 35, 0, 100) / 100;
  const logSpan = Math.log10(20000) - Math.log10(20);
  const xOf = (f: number) => L + ((Math.log10(f) - Math.log10(20)) / logSpan) * (R - L);
  const yOf = (db: number) => B - ((clamp(db, -30, 12) + 30) / 42) * (B - T);
  const tauAt = (s: number) => (0.0008 + depth * 0.0042 * s) * 1; // seconds
  const response = (tau: number) => (f: number) => {
    const w = 2 * Math.PI * f * tau;
    const zr = Math.cos(w);
    const zi = -Math.sin(w);
    const dr = 1 - fb * zr;
    const di = -fb * zi;
    const den = dr * dr + di * di;
    const wr = (zr * dr + zi * di) / den;
    const wi = (zi * dr - zr * di) / den;
    const re = 1 + mix * wr;
    const im = mix * wi;
    const mag = Math.sqrt(re * re + im * im);
    const norm = 1 + mix;
    return 20 * Math.log10(Math.max(1e-3, mag / norm)) + 3;
  };
  const dMin = sweepPath(response(tauAt(0)), xOf, yOf);
  const dMax = sweepPath(response(tauAt(1)), xOf, yOf);
  const dMid = sweepPath(response(tauAt(0.5)), xOf, yOf);
  const durSec = 1 / rate;
  return (
    <g>
      <Header title="FLANGER · COMB FILTER SWEEP" readout={`${rate.toFixed(1)} Hz · fb ${Math.round(fb * 100)}%`} dim={dim} txt={txt} />
      <GridH ys={[T, yOf(0), B]} dim={dim} />
      <path d={dMin} fill="none" stroke={dim} strokeOpacity={0.4} strokeWidth={1} strokeDasharray="3 3" />
      <path d={dMax} fill="none" stroke={dim} strokeOpacity={0.4} strokeWidth={1} strokeDasharray="3 3" />
      <path d={animate ? dMid : dMid} fill="none" stroke={acc} strokeWidth={2.2} strokeLinejoin="round">
        {animate ? (
          <animate
            attributeName="d"
            dur={`${durSec.toFixed(2)}s`}
            repeatCount="indefinite"
            values={`${dMin};${dMax};${dMin}`}
            calcMode="spline"
            keyTimes="0;0.5;1"
            keySplines="0.45 0 0.55 1;0.45 0 0.55 1"
          />
        ) : null}
      </path>
      {[100, 1000, 10000].map((f) => (
        <Lbl key={f} x={xOf(f)} y={H - 4} fill={dim} anchor="middle" size={8}>
          {f >= 1000 ? `${f / 1000}k` : f}
        </Lbl>
      ))}
    </g>
  );
}

function PhaserVisual({ p, acc, txt, dim, animate }: VProps) {
  const center = clamp(p.freq ?? 900, 200, 4000);
  const rate = clamp(p.rate ?? 0.8, 0.1, 6);
  const depth = clamp(p.depth ?? 60, 0, 100) / 100;
  const logSpan = Math.log10(20000) - Math.log10(20);
  const xOf = (f: number) => L + ((Math.log10(f) - Math.log10(20)) / logSpan) * (R - L);
  const yOf = (db: number) => B - ((clamp(db, -36, 4) + 36) / 40) * (B - T);
  const fcAt = (s: number) => center * Math.pow(2, depth * 1.6 * s);
  const response = (fc: number) => (f: number) => {
    const phi = -8 * Math.atan(f / fc);
    return 20 * Math.log10(Math.max(1e-3, Math.abs(Math.cos(phi / 2))));
  };
  const dLo = sweepPath(response(fcAt(-1)), xOf, yOf);
  const dHi = sweepPath(response(fcAt(1)), xOf, yOf);
  const dMid = sweepPath(response(fcAt(0)), xOf, yOf);
  const x1 = xOf(fcAt(-1));
  const x2 = xOf(fcAt(1));
  const durSec = 1 / rate;
  return (
    <g>
      <Header title="PHASER · NOTCH SWEEP" readout={`${Math.round(center)} Hz · ${rate.toFixed(1)} Hz`} dim={dim} txt={txt} />
      <GridH ys={[T, yOf(0), B]} dim={dim} />
      <rect x={Math.min(x1, x2)} y={T} width={Math.abs(x2 - x1)} height={B - T} fill={acc} fillOpacity={0.08} />
      <path d={dLo} fill="none" stroke={dim} strokeOpacity={0.4} strokeWidth={1} strokeDasharray="3 3" />
      <path d={dHi} fill="none" stroke={dim} strokeOpacity={0.4} strokeWidth={1} strokeDasharray="3 3" />
      <path d={dMid} fill="none" stroke={acc} strokeWidth={2.4} strokeLinejoin="round">
        {animate ? (
          <animate
            attributeName="d"
            dur={`${durSec.toFixed(2)}s`}
            repeatCount="indefinite"
            values={`${dLo};${dHi};${dLo}`}
            calcMode="spline"
            keyTimes="0;0.5;1"
            keySplines="0.45 0 0.55 1;0.45 0 0.55 1"
          />
        ) : null}
      </path>
      <Lbl x={Math.min(x1, x2)} y={T + 8} fill={txt} size={8}>
        sweep range
      </Lbl>
      {[100, 1000, 10000].map((f) => (
        <Lbl key={f} x={xOf(f)} y={H - 4} fill={dim} anchor="middle" size={8}>
          {f >= 1000 ? `${f / 1000}k` : f}
        </Lbl>
      ))}
    </g>
  );
}

/* ------------------------------------------------------------------ */
/* Pitch correction (natural): wobbly voice snapping to note lines     */
/* ------------------------------------------------------------------ */
function simulatePitch(retunePct: number, humanizePct: number) {
  const n = 130;
  const notes = [0, 2, 4, 2, 5, 3];
  const bias = [0.38, -0.32, 0.28, -0.4, 0.33, -0.25];
  const tau = 0.3 * Math.pow(0.013, Math.pow(clamp(retunePct, 0, 100) / 100, 0.7));
  const dt = 1.2 / n;
  const alpha = 1 - Math.exp(-dt / tau);
  const hum = clamp(humanizePct, 0, 100) / 100;
  const input: number[] = [];
  const target: number[] = [];
  const out: number[] = [];
  let cur = 0;
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const seg = Math.min(notes.length - 1, Math.floor(u * notes.length));
    const note = notes[seg];
    const inP = note + bias[seg] + 0.12 * Math.sin(2 * Math.PI * 7 * u) + 0.1 * Math.sin(2 * Math.PI * 1.3 * u);
    const desired = note + (inP - note) * hum * 0.6;
    if (i === 0) cur = inP;
    cur += alpha * (desired - cur);
    input.push(inP);
    target.push(note);
    out.push(cur);
  }
  return { input, target, out, tauMs: tau * 1000 };
}

function PitchCorrectionVisual({ p, acc, txt, dim }: VProps) {
  const retune = clamp(p.retune ?? 65, 0, 100);
  const humanize = clamp(p.humanize ?? 25, 0, 100);
  const sim = simulatePitch(retune, humanize);
  const yOf = (st: number) => B - ((st + 1.5) / 7.5) * (B - T);
  const xOf = (i: number) => L + (i / (sim.input.length - 1)) * (R - L);
  const inPts = sim.input.map((v, i): [number, number] => [xOf(i), yOf(v)]);
  const outPts = sim.out.map((v, i): [number, number] => [xOf(i), yOf(v)]);
  const stepPts: Array<[number, number]> = [];
  sim.target.forEach((v, i) => {
    stepPts.push([xOf(i), yOf(v)]);
  });
  return (
    <g>
      <Header title="PITCH CORRECTION · VOICE vs NOTES" readout={`~${Math.round(sim.tauMs)} ms`} dim={dim} txt={txt} />
      {[-1, 0, 1, 2, 3, 4, 5, 6].map((st) => (
        <line key={st} x1={L} x2={R} y1={yOf(st)} y2={yOf(st)} stroke={dim} strokeOpacity={0.14} strokeWidth={0.7} />
      ))}
      <path d={pathFrom(stepPts)} fill="none" stroke={txt} strokeOpacity={0.35} strokeWidth={1} strokeDasharray="2 3" />
      <path d={pathFrom(inPts)} fill="none" stroke={dim} strokeOpacity={0.8} strokeWidth={1.3} />
      <path d={pathFrom(outPts)} fill="none" stroke={acc} strokeWidth={2.6} strokeLinejoin="round" strokeLinecap="round" />
      <Lbl x={L} y={H - 4} fill={dim} size={8}>
        grey = raw voice
      </Lbl>
      <Lbl x={R} y={H - 4} fill={acc} anchor="end" size={8}>
        colour = corrected
      </Lbl>
    </g>
  );
}

/* ------------------------------------------------------------------ */
/* Auto-Pitch: tuner gauge + air shelf                                 */
/* ------------------------------------------------------------------ */
function AutoPitchVisual({ p, acc, txt, dim }: VProps) {
  const tight = clamp(p.amount ?? 82, 0, 100) / 100;
  const bright = clamp(p.bright ?? 3, -6, 10);
  const before = 34;
  const after = before * (1 - tight);
  const cx = 104;
  const cy = B + 8;
  const rad = 66;
  const ang = (cents: number) => ((clamp(cents, -50, 50) / 50) * 58 * Math.PI) / 180;
  const pt = (a: number, r: number): [number, number] => [cx + Math.sin(a) * r, cy - Math.cos(a) * r];
  const arc = (a0: number, a1: number, r: number) => {
    const s = pt(a0, r);
    const e = pt(a1, r);
    return `M${n1(s[0])} ${n1(s[1])} A${r} ${r} 0 0 1 ${n1(e[0])} ${n1(e[1])}`;
  };
  const needle = (cents: number, w: number, color: string, op: number) => {
    const e = pt(ang(cents), rad - 4);
    return <line x1={cx} y1={cy} x2={e[0]} y2={e[1]} stroke={color} strokeWidth={w} strokeOpacity={op} strokeLinecap="round" />;
  };
  const sx0 = 214;
  const sx1 = R;
  const yShelf = (db: number) => B - ((clamp(db, -8, 12) + 8) / 20) * (B - T - 6);
  const shelf: Array<[number, number]> = [];
  const logSpan = Math.log10(20000) - Math.log10(500);
  for (let i = 0; i <= 50; i++) {
    const f = Math.pow(10, Math.log10(500) + (i / 50) * logSpan);
    const s = 1 / (1 + Math.exp(-(Math.log2(f / 8500) * 2.2)));
    shelf.push([sx0 + (i / 50) * (sx1 - sx0), yShelf(bright * s)]);
  }
  return (
    <g>
      <Header title="AUTO-PITCH · TUNER + AIR" readout={`${Math.round(tight * 100)}% tight`} dim={dim} txt={txt} />
      <path d={arc(-ang(50), ang(50), rad)} fill="none" stroke={dim} strokeOpacity={0.35} strokeWidth={1.4} />
      <path d={arc(-ang(8), ang(8), rad)} fill="none" stroke="var(--studio-play)" strokeWidth={5} strokeOpacity={0.75} />
      {[-50, -25, 0, 25, 50].map((c) => {
        const a = ang(c);
        const s = pt(a, rad - 3);
        const e = pt(a, rad + 4);
        return <line key={c} x1={s[0]} y1={s[1]} x2={e[0]} y2={e[1]} stroke={dim} strokeOpacity={0.7} strokeWidth={1} />;
      })}
      {needle(before, 1.6, dim, 0.7)}
      {needle(after, 2.8, acc, 1)}
      <circle cx={cx} cy={cy} r={4} fill={acc} />
      <Lbl x={cx} y={T + 10} fill={txt} anchor="middle" size={9}>
        {fmtSigned(before, 0)}¢ → {fmtSigned(after, 0)}¢
      </Lbl>
      <GridH ys={[yShelf(0)]} dim={dim} />
      <rect x={sx0} y={T} width={sx1 - sx0} height={B - T} fill="none" stroke={dim} strokeOpacity={0.15} />
      <path d={areaFrom(shelf, yShelf(0))} fill={acc} fillOpacity={0.2} />
      <path d={pathFrom(shelf)} fill="none" stroke={acc} strokeWidth={2} />
      <Lbl x={sx0 + 4} y={T + 9} fill={txt} size={8}>
        AIR {fmtSigned(bright, 1)} dB
      </Lbl>
      <Lbl x={sx0} y={H - 4} fill={dim} size={8}>
        grey before · colour after
      </Lbl>
    </g>
  );
}

/* ------------------------------------------------------------------ */
/* Pitch shifter: harmonic ladders                                     */
/* ------------------------------------------------------------------ */
function PitchShifterVisual({ p, acc, txt, dim }: VProps) {
  const st = clamp(p.semitones ?? 0, -12, 12);
  const mix = clamp(p.mix ?? 100, 0, 100) / 100;
  const ratio = Math.pow(2, st / 12);
  const f0 = 200;
  const maxHz = 3400;
  const xOf = (f: number) => L + (f / maxHz) * (R - L);
  const midY = (T + B) / 2 + 6;
  const hOf = (k: number) => (B - T - 10) * 0.9 * Math.pow(1 / k, 0.75);
  const ks = [1, 2, 3, 4, 5, 6, 7, 8];
  const a = xOf(f0);
  const b = xOf(f0 * ratio);
  return (
    <g>
      <Header title="PITCH SHIFTER · HARMONICS" readout={`${fmtSigned(st, 0)} st · ×${ratio.toFixed(3)}`} dim={dim} txt={txt} />
      <line x1={L} x2={R} y1={B} y2={B} stroke={dim} strokeOpacity={0.3} />
      {ks.map((k) => (
        <rect key={`o${k}`} x={xOf(f0 * k) - 1.5} y={B - hOf(k)} width={3} height={hOf(k)} rx={1} fill={dim} fillOpacity={0.45 * (1 - 0.6 * mix) + 0.15} />
      ))}
      {ks.map((k) => {
        const x = xOf(f0 * ratio * k);
        if (x > R) return null;
        return <rect key={`s${k}`} x={x - 2} y={B - hOf(k)} width={4} height={hOf(k)} rx={1.2} fill={acc} fillOpacity={0.25 + 0.7 * mix} />;
      })}
      {Math.abs(st) > 0.4 ? (
        <g>
          <path d={`M${n1(a)} ${n1(midY - 18)} Q${n1((a + b) / 2)} ${n1(midY - 38)} ${n1(b)} ${n1(midY - 18)}`} fill="none" stroke={txt} strokeWidth={1.6} />
          <path d={`M${n1(b)} ${n1(midY - 18)} l${b > a ? -5 : 5} -4 m${b > a ? 5 : -5} 4 l${b > a ? -5 : 5} 4`} fill="none" stroke={txt} strokeWidth={1.6} />
        </g>
      ) : null}
      {[500, 1000, 2000, 3000].map((f) => (
        <Lbl key={f} x={xOf(f)} y={H - 4} fill={dim} anchor="middle" size={8}>
          {f >= 1000 ? `${f / 1000}k` : f}
        </Lbl>
      ))}
    </g>
  );
}

/* ------------------------------------------------------------------ */
/* Formant shifter: spectral envelope sliding                          */
/* ------------------------------------------------------------------ */
function FormantShifterVisual({ p, acc, txt, dim }: VProps) {
  const shift = clamp(p.shift ?? 0, -12, 12);
  const body = clamp(p.body ?? 1.5, -6, 8);
  const base = computeFormantShiftFreqs(0);
  const moved = computeFormantShiftFreqs(shift);
  const logMin = Math.log10(100);
  const logSpan = Math.log10(7000) - logMin;
  const xOf = (f: number) => L + ((Math.log10(f) - logMin) / logSpan) * (R - L);
  const yOf = (v: number) => B - clamp(v, 0, 1) * (B - T - 4);
  const env = (freqs: number[], bodyDb: number) => (f: number) => {
    let v = 0.06;
    freqs.forEach((fc, i) => {
      const w = [0.34, 0.32, 0.3][i] ?? 0.3;
      v += [0.9, 0.7, 0.5][i] * Math.exp(-0.5 * Math.pow(Math.log2(f / fc) / w, 2));
    });
    v += (bodyDb / 8) * 0.25 * (1 / (1 + Math.pow(f / 220, 2)));
    return v / 1.5;
  };
  const eBase = env(base, 0);
  const eMoved = env(moved, body);
  const basePts: Array<[number, number]> = [];
  const movedPts: Array<[number, number]> = [];
  for (let i = 0; i <= 100; i++) {
    const f = Math.pow(10, logMin + (i / 100) * logSpan);
    basePts.push([xOf(f), yOf(eBase(f))]);
    movedPts.push([xOf(f), yOf(eMoved(f))]);
  }
  const harmonics: number[] = [];
  for (let k = 1; k * 140 < 7000; k++) harmonics.push(k * 140);
  return (
    <g>
      <Header title="FORMANT SHIFTER · VOCAL TRACT" readout={`${fmtSigned(shift, 1)} st · body ${fmtSigned(body, 1)} dB`} dim={dim} txt={txt} />
      {harmonics.map((f) => (
        <line key={f} x1={xOf(f)} x2={xOf(f)} y1={B} y2={yOf(eMoved(f))} stroke={acc} strokeOpacity={0.5} strokeWidth={1.2} />
      ))}
      <path d={areaFrom(movedPts, B)} fill={acc} fillOpacity={0.14} />
      <path d={pathFrom(basePts)} fill="none" stroke={dim} strokeOpacity={0.7} strokeWidth={1.2} strokeDasharray="3 3" />
      <path d={pathFrom(movedPts)} fill="none" stroke={acc} strokeWidth={2.3} strokeLinejoin="round" />
      {moved.map((fc, i) => (
        <g key={i}>
          <circle cx={xOf(fc)} cy={yOf(eMoved(fc))} r={3.2} fill="var(--studio-canvas-bg)" stroke={txt} strokeWidth={1.4} />
          <Lbl x={xOf(fc)} y={yOf(eMoved(fc)) - 6} fill={txt} anchor="middle" size={8}>
            F{i + 1}
          </Lbl>
        </g>
      ))}
      {[200, 1000, 5000].map((f) => (
        <Lbl key={f} x={xOf(f)} y={H - 4} fill={dim} anchor="middle" size={8}>
          {f >= 1000 ? `${f / 1000}k` : f}
        </Lbl>
      ))}
    </g>
  );
}

/* ------------------------------------------------------------------ */
/* Doubler: three lanes with delayed copies                            */
/* ------------------------------------------------------------------ */
function DoublerVisual({ p, acc, txt, dim, animate }: VProps) {
  const spread = clamp(p.spread ?? 22, 6, 45);
  const rate = clamp(p.rate ?? 1.1, 0.2, 4);
  const depth = clamp(p.depth ?? 40, 0, 100) / 100;
  const mix = clamp(p.mix ?? 38, 0, 100) / 100;
  const px = (spread / 45) * 78;
  const x0 = (L + R) / 2 - 20;
  const lanes = [T + 10, (T + B) / 2, B - 10];
  const burst = (xc: number, yc: number, amp: number, color: string, op: number, key: string) => {
    const pts: Array<[number, number]> = [];
    for (let i = 0; i <= 60; i++) {
      const u = i / 60;
      const win = Math.sin(Math.PI * u);
      pts.push([xc - 30 + u * 60, yc - Math.sin(2 * Math.PI * 7 * u) * win * amp]);
    }
    return <path key={key} d={pathFrom(pts)} fill="none" stroke={color} strokeOpacity={op} strokeWidth={1.7} strokeLinejoin="round" />;
  };
  const wob = depth * px * 0.22;
  const wetOp = 0.3 + 0.7 * mix;
  return (
    <g>
      <Header title="DOUBLER · DELAYED COPIES" readout={`${spread.toFixed(0)} ms · ${Math.round(depth * 100)}% mod`} dim={dim} txt={txt} />
      {lanes.map((y, i) => (
        <g key={i}>
          <line x1={L + 12} x2={R} y1={y} y2={y} stroke={dim} strokeOpacity={0.18} strokeWidth={0.7} />
          <Lbl x={L} y={y + 3} fill={dim} size={8}>
            {['L', 'C', 'R'][i]}
          </Lbl>
        </g>
      ))}
      {burst(x0 - px, lanes[0], 8, acc, wetOp, 'l')}
      {wob > 0.5 ? burst(x0 - px - wob, lanes[0], 8, acc, wetOp * 0.35, 'lg') : null}
      {burst(x0, lanes[1], 8, dim, 0.85, 'c')}
      {burst(x0 + px, lanes[2], 8, txt, wetOp, 'r')}
      {wob > 0.5 ? burst(x0 + px + wob, lanes[2], 8, txt, wetOp * 0.35, 'rg') : null}
      <line x1={x0 - px} x2={x0 - px} y1={lanes[0] - 10} y2={lanes[2] + 10} stroke={acc} strokeOpacity={0.35} strokeDasharray="2 3" />
      <line x1={x0} x2={x0} y1={lanes[0] - 10} y2={lanes[2] + 10} stroke={dim} strokeOpacity={0.35} strokeDasharray="2 3" />
      <line x1={x0 + px} x2={x0 + px} y1={lanes[0] - 10} y2={lanes[2] + 10} stroke={txt} strokeOpacity={0.35} strokeDasharray="2 3" />
      <Lbl x={x0 + px + 6} y={lanes[1] + 3} fill={txt} size={8}>
        +{spread.toFixed(0)} ms
      </Lbl>
      <Lbl x={x0 - px - 6} y={lanes[1] + 3} fill={acc} anchor="end" size={8}>
        -{spread.toFixed(0)} ms
      </Lbl>
      {animate ? (
        <circle cx={R - 12} cy={lanes[1]} r={2.6} fill={txt}>
          <animate attributeName="cy" values={`${lanes[0]};${lanes[2]};${lanes[0]}`} dur={`${(1 / rate).toFixed(2)}s`} repeatCount="indefinite" />
        </circle>
      ) : null}
    </g>
  );
}

/* ------------------------------------------------------------------ */
/* Vocal enhancer: warmth / clarity / air                              */
/* ------------------------------------------------------------------ */
function VocalEnhancerVisual({ p, acc, txt, dim }: VProps) {
  const warmth = clamp(p.warmth ?? 2.5, -6, 8);
  const clarity = clamp(p.clarity ?? 4, -6, 10);
  const air = clamp(p.air ?? 3.5, -6, 10);
  const logMin = Math.log10(60);
  const logSpan = Math.log10(18000) - logMin;
  const xOf = (f: number) => L + ((Math.log10(f) - logMin) / logSpan) * (R - L);
  const yOf = (db: number) => B - ((clamp(db, -8, 12) + 8) / 20) * (B - T);
  const bell = (f: number, fc: number, g: number, bw: number) => g * Math.exp(-0.5 * Math.pow(Math.log2(f / fc) / bw, 2));
  const shelf = (f: number, fc: number, g: number) => g / (1 + Math.exp(-Math.log2(f / fc) * 2.6));
  const total = (f: number) => bell(f, 200, warmth, 0.9) + bell(f, 3500, clarity, 0.75) + shelf(f, 10000, air);
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= 110; i++) {
    const f = Math.pow(10, logMin + (i / 110) * logSpan);
    pts.push([xOf(f), yOf(total(f))]);
  }
  const bands = [
    { f: 200, v: warmth, name: 'WARMTH', col: 'var(--studio-rec-text)' },
    { f: 3500, v: clarity, name: 'CLARITY', col: 'var(--studio-play-text)' },
    { f: 11000, v: air, name: 'AIR', col: 'var(--studio-blue-text)' },
  ];
  return (
    <g>
      <Header title="VOCAL ENHANCER · TONE" readout="3 BANDS" dim={dim} txt={txt} />
      <GridH ys={[T, yOf(0), B]} dim={dim} />
      {bands.map((b) => (
        <rect key={b.name} x={xOf(b.f) - 16} y={T} width={32} height={B - T} fill={b.col} fillOpacity={0.07} />
      ))}
      <path d={areaFrom(pts, yOf(0))} fill={acc} fillOpacity={0.2} />
      <path d={pathFrom(pts)} fill="none" stroke={acc} strokeWidth={2.4} strokeLinejoin="round" />
      {bands.map((b) => (
        <g key={`t${b.name}`}>
          <circle cx={xOf(b.f)} cy={yOf(total(b.f))} r={4} fill="var(--studio-canvas-bg)" stroke={b.col} strokeWidth={1.8} />
          <Lbl x={xOf(b.f)} y={H - 4} fill={b.col} anchor="middle" size={8} opacity={1}>
            {b.name} {fmtSigned(b.v, 1)}
          </Lbl>
        </g>
      ))}
    </g>
  );
}

/* ------------------------------------------------------------------ */
/* Harmonic distortion: waveform + harmonic spectrum                   */
/* ------------------------------------------------------------------ */
const DIST_MODE_NAMES = ['TAPE', 'TUBE', 'SOFT CLIP', 'HARD FUZZ', 'BITCRUSH'];

function DistortionVisual({ p, acc, txt, dim }: VProps) {
  const mode = Math.round(clamp(p.distType ?? 2, 0, 4));
  const drive = clamp(p.drive ?? 45, 0, 100);
  const tone = clamp(p.tone ?? 5500, 1200, 18000);
  const mix = clamp(p.mix ?? 60, 0, 100) / 100;
  const outLin = dbToLin(clamp(p.outputGain ?? 0, -12, 12));
  const curve = makeSaturationTransferCurve(mode, drive);
  const shape = (x: number) => {
    const pos = ((clamp(x, -1, 1) + 1) / 2) * (curve.length - 1);
    const i0 = Math.floor(pos);
    const i1 = Math.min(curve.length - 1, i0 + 1);
    const f = pos - i0;
    return curve[i0] * (1 - f) + curve[i1] * f;
  };
  const amp = 0.85;
  const N = 512;
  const ys = new Array<number>(N);
  for (let i = 0; i < N; i++) {
    const x = amp * Math.sin((2 * Math.PI * i) / N);
    ys[i] = x * (1 - mix) + shape(x) * mix;
  }
  const harmonics: number[] = [];
  const KMAX = 12;
  for (let k = 1; k <= KMAX; k++) {
    let a = 0;
    let b = 0;
    for (let i = 0; i < N; i++) {
      const ang = (2 * Math.PI * k * i) / N;
      a += ys[i] * Math.cos(ang);
      b += ys[i] * Math.sin(ang);
    }
    const mag = (2 / N) * Math.sqrt(a * a + b * b);
    const att = 1 / Math.sqrt(1 + Math.pow((220 * k) / tone, 2));
    harmonics.push(mag * att * outLin);
  }
  let hSq = 0;
  for (let k = 1; k < KMAX; k++) hSq += harmonics[k] * harmonics[k];
  const thd = (Math.sqrt(hSq) / Math.max(1e-6, harmonics[0])) * 100;

  const dbOf = (m: number) => 20 * Math.log10(Math.max(1e-5, m));
  const barTop = (db: number) => B - ((clamp(db, -60, 6) + 60) / 66) * (B - T);
  const bx0 = 142;
  const bw = (R - bx0) / KMAX;

  const wmid = (T + B) / 2;
  const whalf = (B - T) / 2 - 3;
  const wx0 = L;
  const wx1 = 108;
  const inPts: Array<[number, number]> = [];
  const outPts: Array<[number, number]> = [];
  for (let i = 0; i <= 100; i++) {
    const u = i / 100;
    const x = amp * Math.sin(2 * Math.PI * 1.5 * u);
    const y = x * (1 - mix) + shape(x) * mix;
    const px = wx0 + u * (wx1 - wx0);
    inPts.push([px, wmid - x * whalf]);
    outPts.push([px, wmid - clamp(y * outLin, -1.1, 1.1) * whalf]);
  }
  return (
    <g>
      <Header title={`DISTORTION · ${DIST_MODE_NAMES[mode]}`} readout={`THD ${thd.toFixed(thd >= 100 ? 0 : 1)}%`} dim={dim} txt={txt} />
      <line x1={wx0} x2={wx1} y1={wmid} y2={wmid} stroke={dim} strokeOpacity={0.25} strokeWidth={0.7} />
      <path d={pathFrom(inPts)} fill="none" stroke={dim} strokeOpacity={0.55} strokeWidth={1.1} strokeDasharray="3 3" />
      <path d={pathFrom(outPts)} fill="none" stroke={acc} strokeWidth={2.2} strokeLinejoin="round" />
      <Lbl x={(wx0 + wx1) / 2} y={H - 4} fill={dim} anchor="middle" size={8}>
        waveform
      </Lbl>
      <line x1={bx0 - 8} x2={bx0 - 8} y1={T} y2={B} stroke={dim} strokeOpacity={0.2} />
      {[-20, -40].map((db) => (
        <g key={db}>
          <line x1={bx0} x2={R} y1={barTop(db)} y2={barTop(db)} stroke={dim} strokeOpacity={0.15} strokeWidth={0.7} />
          <Lbl x={bx0 - 11} y={barTop(db) + 3} fill={dim} anchor="end" size={7}>
            {db}
          </Lbl>
        </g>
      ))}
      {harmonics.map((m, i) => {
        const k = i + 1;
        const top = barTop(dbOf(m));
        const color = k === 1 ? 'var(--studio-text)' : k % 2 === 0 ? 'var(--studio-teal-text)' : 'var(--studio-rec-text)';
        return (
          <g key={k}>
            <rect x={bx0 + i * bw + 1.5} y={top} width={Math.max(2, bw - 3)} height={Math.max(0.5, B - top)} rx={1.2} fill={color} fillOpacity={k === 1 ? 0.95 : 0.85} />
            <Lbl x={bx0 + i * bw + bw / 2} y={H - 4} fill={dim} anchor="middle" size={7}>
              {k}
            </Lbl>
          </g>
        );
      })}
      <Lbl x={R} y={T + 8} fill="var(--studio-teal-text)" anchor="end" size={7}>
        even = warm
      </Lbl>
      <Lbl x={R} y={T + 17} fill="var(--studio-rec-text)" anchor="end" size={7}>
        odd = edge
      </Lbl>
    </g>
  );
}

/* ------------------------------------------------------------------ */
/* Ping-pong delay: echoes bouncing between left and right             */
/* ------------------------------------------------------------------ */
function PingPongVisual({ p, acc, txt, dim, animate }: VProps) {
  const ms = clamp(p.effectiveMs ?? p.timeMs ?? 280, 30, 1200);
  const fb = clamp(p.feedback ?? 42, 0, 88) / 100;
  const lp = clamp(p.filterHz ?? 4400, 500, 14000);
  const mix = clamp(p.mix ?? 30, 0, 100) / 100;
  const laneL = T + 10;
  const laneR = B - 8;
  const laneC = (laneL + laneR) / 2;
  const taps = 7;
  const x0 = L + 30;
  const dx = (R - 14 - x0) / taps;
  const toneBright = clamp(Math.log2(lp / 500) / Math.log2(14000 / 500), 0, 1);
  const pts: Array<[number, number]> = [[x0, laneC]];
  const echoes: Array<{ x: number; y: number; amp: number; left: boolean; k: number }> = [];
  for (let k = 1; k <= taps; k++) {
    const left = k % 2 === 1;
    const amp = Math.pow(fb, k - 1) * (0.35 + 0.65 * mix);
    const x = x0 + k * dx;
    const y = left ? laneL : laneR;
    pts.push([x, y]);
    echoes.push({ x, y, amp, left, k });
  }
  const motion = pathFrom(pts);
  return (
    <g>
      <Header title="PING-PONG · STEREO BOUNCE" readout={`${Math.round(ms)} ms · fb ${Math.round(fb * 100)}%`} dim={dim} txt={txt} />
      {[laneL, laneC, laneR].map((y, i) => (
        <g key={i}>
          <line x1={L + 12} x2={R} y1={y} y2={y} stroke={dim} strokeOpacity={i === 1 ? 0.12 : 0.22} strokeWidth={0.7} strokeDasharray={i === 1 ? '2 4' : undefined} />
          <Lbl x={L} y={y + 3} fill={dim} size={8}>
            {['L', 'C', 'R'][i]}
          </Lbl>
        </g>
      ))}
      <path d={motion} fill="none" stroke={acc} strokeOpacity={0.45} strokeWidth={1.3} strokeLinejoin="round" />
      <circle cx={x0} cy={laneC} r={7} fill={dim} fillOpacity={0.55} />
      <Lbl x={x0} y={laneC + 3} fill="var(--studio-canvas-bg)" anchor="middle" size={7} opacity={1}>
        DRY
      </Lbl>
      {echoes.map((e) => {
        const r = 2.6 + 7 * e.amp;
        const color = e.left ? acc : txt;
        const op = Math.max(0.22, e.amp) * (0.55 + 0.45 * toneBright);
        return (
          <g key={e.k}>
            <circle cx={e.x} cy={e.y} r={r + 4} fill="none" stroke={color} strokeOpacity={op * 0.5} strokeWidth={1} />
            <circle cx={e.x} cy={e.y} r={r} fill={color} fillOpacity={op} />
            <Lbl x={e.x} y={H - 4} fill={dim} anchor="middle" size={7}>
              {Math.round(e.k * ms)}
            </Lbl>
          </g>
        );
      })}
      <Lbl x={L} y={H - 4} fill={dim} size={7}>
        ms
      </Lbl>
      <Lbl x={R} y={T + 2} fill={txt} anchor="end" size={7}>
        LP {lp >= 1000 ? `${(lp / 1000).toFixed(1)}k` : lp}
      </Lbl>
      {animate ? (
        <circle r={3.2} fill="var(--studio-canvas-bg)" stroke={txt} strokeWidth={1.4}>
          <animateMotion dur="2.6s" repeatCount="indefinite" path={motion} />
        </circle>
      ) : null}
    </g>
  );
}

/* ------------------------------------------------------------------ */
/* Stereo imager: soundstage fan + width per frequency                 */
/* ------------------------------------------------------------------ */
function StereoImagerVisual({ p, acc, txt, dim }: VProps) {
  const master = clamp(p.width ?? 100, 0, 200) / 100;
  const mono = (p.monoCheck ?? 0) >= 0.5;
  const lowW = mono ? 0 : clamp(p.lowWidth ?? 50, 0, 150) * master;
  const highW = mono ? 0 : clamp(p.highWidth ?? 145, 0, 200) * master;
  const bal = clamp(p.balance ?? 0, -100, 100) / 100;
  const cx = 82;
  const baseY = B + 2;
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const pt = (deg: number, r: number): [number, number] => [cx + Math.sin(rad(deg)) * r, baseY - Math.cos(rad(deg)) * r];
  const half = (w: number) => clamp((w / 100) * 38, 0, 86);
  const centerDeg = bal * 22;
  const sector = (w: number, r: number) => {
    const h = half(w);
    const a0 = centerDeg - h;
    const a1 = centerDeg + h;
    const s = pt(a0, r);
    const e = pt(a1, r);
    if (h < 0.8) return `M${n1(cx)} ${n1(baseY)} L${n1(pt(centerDeg, r)[0])} ${n1(pt(centerDeg, r)[1])}`;
    return `M${n1(cx)} ${n1(baseY)} L${n1(s[0])} ${n1(s[1])} A${r} ${r} 0 0 1 ${n1(e[0])} ${n1(e[1])} Z`;
  };
  const rHigh = 74;
  const rLow = 44;
  const spkL = pt(-46, 80);
  const spkR = pt(46, 80);

  const fx0 = 196;
  const fx1 = R;
  const logSpan = Math.log10(20000) - Math.log10(20);
  const xF = (f: number) => fx0 + ((Math.log10(f) - Math.log10(20)) / logSpan) * (fx1 - fx0);
  const yW = (w: number) => B - (clamp(w, 0, 200) / 200) * (B - T - 4);
  const prof: Array<[number, number]> = [];
  for (let i = 0; i <= 60; i++) {
    const f = Math.pow(10, Math.log10(20) + (i / 60) * logSpan);
    const s = 1 / (1 + Math.pow(250 / f, 4));
    prof.push([xF(f), yW(lowW + (highW - lowW) * s)]);
  }
  return (
    <g>
      <Header title="STEREO IMAGER · LOW vs HIGH" readout={mono ? 'MONO' : `${Math.round(lowW)}% | ${Math.round(highW)}%`} dim={dim} txt={txt} />
      <path d={`M${n1(pt(-90, rHigh + 4)[0])} ${n1(baseY)} L${n1(pt(90, rHigh + 4)[0])} ${n1(baseY)}`} stroke={dim} strokeOpacity={0.3} strokeWidth={0.8} />
      <path d={sector(highW, rHigh)} fill={txt} fillOpacity={mono ? 0 : 0.18} stroke={txt} strokeWidth={1.3} strokeLinejoin="round" />
      <path d={sector(lowW, rLow)} fill={acc} fillOpacity={mono ? 0 : 0.38} stroke={acc} strokeWidth={1.6} strokeLinejoin="round" />
      <circle cx={cx} cy={baseY} r={3.2} fill={dim} />
      <rect x={spkL[0] - 5} y={spkL[1] - 4} width={10} height={8} rx={2} fill={dim} fillOpacity={0.55} />
      <rect x={spkR[0] - 5} y={spkR[1] - 4} width={10} height={8} rx={2} fill={dim} fillOpacity={0.55} />
      <Lbl x={spkL[0]} y={spkL[1] - 7} fill={dim} anchor="middle" size={7}>
        L
      </Lbl>
      <Lbl x={spkR[0]} y={spkR[1] - 7} fill={dim} anchor="middle" size={7}>
        R
      </Lbl>
      <Lbl x={cx} y={H - 4} fill={dim} anchor="middle" size={7}>
        <tspan fill={acc}>LOW</tspan> inner · <tspan fill={txt}>HIGH</tspan> outer
      </Lbl>
      <line x1={fx0 - 10} x2={fx0 - 10} y1={T} y2={B} stroke={dim} strokeOpacity={0.2} />
      <line x1={fx0} x2={fx1} y1={yW(100)} y2={yW(100)} stroke={dim} strokeOpacity={0.4} strokeWidth={0.9} strokeDasharray="3 3" />
      <Lbl x={fx1} y={yW(100) - 3} fill={dim} anchor="end" size={7}>
        100%
      </Lbl>
      <path d={areaFrom(prof, B)} fill={acc} fillOpacity={0.2} />
      <path d={pathFrom(prof)} fill="none" stroke={acc} strokeWidth={2.2} strokeLinejoin="round" />
      <line x1={xF(250)} x2={xF(250)} y1={T} y2={B} stroke={txt} strokeOpacity={0.5} strokeDasharray="3 3" />
      <Lbl x={xF(250)} y={T + 6} fill={txt} anchor="middle" size={7}>
        250 Hz
      </Lbl>
      {[100, 1000, 10000].map((f) => (
        <Lbl key={f} x={xF(f)} y={H - 4} fill={dim} anchor="middle" size={7}>
          {f >= 1000 ? `${f / 1000}k` : f}
        </Lbl>
      ))}
    </g>
  );
}

const RENDERERS: Partial<Record<EffectType, React.FC<VProps>>> = {
  'graphic-eq': GraphicEqVisual,
  'multiband-comp': MultibandVisual,
  gate: GateVisual,
  expander: ExpanderVisual,
  'transient-shaper': TransientVisual,
  clipper: ClipperVisual,
  chorus: ChorusVisual,
  flanger: FlangerVisual,
  phaser: PhaserVisual,
  'pitch-correction': PitchCorrectionVisual,
  'auto-pitch': AutoPitchVisual,
  'pitch-shifter': PitchShifterVisual,
  'formant-shifter': FormantShifterVisual,
  doubler: DoublerVisual,
  'vocal-enhancer': VocalEnhancerVisual,
  distortion: DistortionVisual,
  'ping-pong-delay': PingPongVisual,
  'stereo-imager': StereoImagerVisual,
};

export interface EffectLiveVisualProps {
  type: EffectType;
  params: Params;
  enabled?: boolean;
  /** Moving elements (LFO sweeps). Keep false for small card thumbnails. */
  animate?: boolean;
  className?: string;
}

export const EffectLiveVisual: React.FC<EffectLiveVisualProps> = React.memo(
  ({ type, params, enabled = true, animate = false, className = '' }) => {
    const reduced = usePrefersReducedMotion();
    const meta = EFFECT_CATALOG.find((c) => c.type === type);
    const theme = getEffectCategoryTheme(meta?.category ?? 'eq');
    const merged = useMemo(() => {
      const out: Params = {};
      meta?.params.forEach((pm) => {
        out[pm.key] = pm.defaultValue;
      });
      Object.keys(params ?? {}).forEach((k) => {
        const v = params[k];
        if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
      });
      return out;
    }, [meta, params]);

    const Renderer = RENDERERS[type];
    if (!Renderer) return null;

    return (
      <div
        dir="ltr"
        aria-hidden="true"
        data-testid={`effect-live-visual-${type}`}
        className={`relative w-full overflow-hidden rounded-lg border select-none ${className}`}
        style={{
          backgroundColor: 'var(--studio-canvas-bg)',
          borderColor: enabled ? theme.border : 'var(--studio-border)',
          opacity: enabled ? 1 : 0.5,
        }}
      >
        <div
          className="absolute inset-0 pointer-events-none"
          style={{ background: `radial-gradient(circle at 50% 40%, ${theme.tint} 0%, transparent 80%)`, opacity: 0.9 }}
        />
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" className="relative block w-full h-full">
          <Renderer
            p={merged}
            acc={theme.accent}
            txt={theme.text}
            dim="var(--studio-canvas-label)"
            animate={animate && enabled && !reduced}
          />
        </svg>
      </div>
    );
  }
);

EffectLiveVisual.displayName = 'EffectLiveVisual';
