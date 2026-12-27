import {
  computeCompressorTransferDb,
  computeEq8TotalResponseDb,
  computeFormantShiftFreqs,
  extractEq8Bands,
  makeSaturationTransferCurve,
} from './dsp';
import { EFFECT_CATALOG } from './presets';
import { EffectCategory, EffectType } from './types';

export interface EffectCategoryTheme {
  accent: string;
  text: string;
  tint: string;
  border: string;
}

const CATEGORY_THEMES: Record<EffectCategory, EffectCategoryTheme> = {
  eq: {
    accent: 'var(--studio-blue)',
    text: 'var(--studio-blue-text)',
    tint: 'var(--studio-secondary-tint)',
    border: 'var(--studio-secondary-border)',
  },
  dynamics: {
    accent: 'var(--studio-violet-light)',
    text: 'var(--studio-violet-light)',
    tint: 'var(--studio-violet-tint)',
    border: 'var(--studio-accent-border)',
  },
  time: {
    accent: 'var(--studio-teal)',
    text: 'var(--studio-teal-text)',
    tint: 'var(--studio-teal-tint)',
    border: 'var(--studio-teal-border)',
  },
  modulation: {
    accent: 'var(--studio-play)',
    text: 'var(--studio-play-text)',
    tint: 'color-mix(in srgb, var(--studio-play) 14%, transparent)',
    border: 'color-mix(in srgb, var(--studio-play) 44%, transparent)',
  },
  vocal: {
    accent: 'var(--studio-track-vocal)',
    text: 'var(--studio-violet-light)',
    tint: 'color-mix(in srgb, var(--studio-track-vocal) 15%, transparent)',
    border: 'color-mix(in srgb, var(--studio-track-vocal) 46%, transparent)',
  },
  distortion: {
    accent: 'var(--studio-rec)',
    text: 'var(--studio-rec-text)',
    tint: 'color-mix(in srgb, var(--studio-rec) 14%, transparent)',
    border: 'color-mix(in srgb, var(--studio-rec) 46%, transparent)',
  },
};

export function getEffectCategoryTheme(category: EffectCategory): EffectCategoryTheme {
  return CATEGORY_THEMES[category] ?? CATEGORY_THEMES.eq;
}

export interface GraphicLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  dashed?: boolean;
  secondary?: boolean;
  opacity?: number;
}

export interface GraphicPath {
  d: string;
  fillArea?: boolean;
  secondary?: boolean;
  dashed?: boolean;
  strokeWidth?: number;
  opacity?: number;
}

export interface GraphicBar {
  x: number;
  y: number;
  width: number;
  height: number;
  rx?: number;
  secondary?: boolean;
  opacity?: number;
}

export interface GraphicCircle {
  cx: number;
  cy: number;
  r: number;
  secondary?: boolean;
  filled?: boolean;
  opacity?: number;
}

export interface EffectGraphicSpec {
  viewBox: string;
  lines: GraphicLine[];
  paths: GraphicPath[];
  bars: GraphicBar[];
  circles: GraphicCircle[];
}

const W = 120;
const H = 48;
const PAD_X = 6;
const PAD_Y = 6;
const INNER_W = W - PAD_X * 2;
const INNER_H = H - PAD_Y * 2;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function fmt(n: number): number {
  return Math.round(n * 10) / 10;
}

function resolveEffectDefaults(type: EffectType, params?: Record<string, number>): Record<string, number> {
  const spec = EFFECT_CATALOG.find((item) => item.type === type);
  const out: Record<string, number> = {};
  if (spec) {
    for (const p of spec.params) {
      out[p.key] = p.defaultValue;
    }
  }
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        out[k] = v;
      }
    }
  }
  return out;
}

export function serializeEffectGraphicParams(params?: Record<string, number>): string {
  if (!params) return '';
  const keys = Object.keys(params).sort();
  if (keys.length === 0) return '';
  return keys
    .map((k) => {
      const v = params[k];
      return `${k}:${typeof v === 'number' && Number.isFinite(v) ? v.toFixed(3) : '0'}`;
    })
    .join('|');
}

function buildPolylinePath(points: Array<[number, number]>): string {
  if (points.length === 0) return '';
  return points
    .map(([x, y], idx) => `${idx === 0 ? 'M' : 'L'} ${fmt(x)} ${fmt(y)}`)
    .join(' ');
}

function buildAreaUnderPath(points: Array<[number, number]>, baselineY: number): string {
  if (points.length === 0) return '';
  const first = points[0];
  const last = points[points.length - 1];
  return `${buildPolylinePath(points)} L ${fmt(last[0])} ${fmt(baselineY)} L ${fmt(first[0])} ${fmt(baselineY)} Z`;
}

function freqLogX(freq: number, minF = 20, maxF = 20000): number {
  const norm =
    Math.log10(clamp(freq, minF, maxF) / minF) / Math.log10(maxF / minF);
  return PAD_X + clamp(norm, 0, 1) * INNER_W;
}

export function buildEffectGraphic(
  type: EffectType,
  rawParams?: Record<string, number>,
  enabled = true
): EffectGraphicSpec {
  const p = resolveEffectDefaults(type, rawParams);
  const lines: GraphicLine[] = [];
  const paths: GraphicPath[] = [];
  const bars: GraphicBar[] = [];
  const circles: GraphicCircle[] = [];
  const baseOpacity = enabled ? 1 : 0.45;

  switch (type) {
    case 'parametric-eq': {
      const midY = H / 2;
      lines.push({ x1: PAD_X, y1: midY, x2: W - PAD_X, y2: midY, dashed: true, opacity: 0.45 });
      const bands = extractEq8Bands(p);
      const pts: Array<[number, number]> = [];
      const steps = 28;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const freq = 20 * Math.pow(1000, t);
        const db = clamp(computeEq8TotalResponseDb(bands, freq, 48000), -18, 18);
        const x = PAD_X + t * INNER_W;
        const y = midY - (db / 18) * (INNER_H * 0.46);
        pts.push([x, y]);
      }
      paths.push({ d: buildAreaUnderPath(pts, midY), fillArea: true, opacity: 0.24 * baseOpacity });
      paths.push({ d: buildPolylinePath(pts), strokeWidth: 2, opacity: baseOpacity });
      for (const b of bands) {
        if (!b.enabled) continue;
        const bx = freqLogX(b.freq);
        const by = midY - (clamp(b.gain, -18, 18) / 18) * (INNER_H * 0.44);
        circles.push({ cx: fmt(bx), cy: fmt(by), r: 1.9, filled: true, opacity: baseOpacity });
      }
      break;
    }

    case 'graphic-eq': {
      const midY = H / 2;
      lines.push({ x1: PAD_X, y1: midY, x2: W - PAD_X, y2: midY, dashed: true, opacity: 0.45 });
      const gains = [p.b60 ?? 0, p.b250 ?? 0, p.b1k ?? 0, p.b4k ?? 0, p.b12k ?? 0];
      const pts: Array<[number, number]> = [];
      gains.forEach((g, idx) => {
        const cx = PAD_X + ((idx + 0.5) / gains.length) * INNER_W;
        const cy = midY - (clamp(g, -12, 12) / 12) * (INNER_H * 0.42);
        lines.push({ x1: fmt(cx), y1: PAD_Y, x2: fmt(cx), y2: H - PAD_Y, opacity: 0.28 });
        const barH = Math.max(2, Math.abs(cy - midY));
        bars.push({
          x: fmt(cx - 2),
          y: fmt(Math.min(cy, midY)),
          width: 4,
          height: fmt(barH),
          rx: 1.5,
          opacity: 0.48 * baseOpacity,
        });
        circles.push({ cx: fmt(cx), cy: fmt(cy), r: 2.5, filled: true, opacity: baseOpacity });
        pts.push([cx, cy]);
      });
      paths.push({ d: buildPolylinePath(pts), strokeWidth: 1.75, opacity: baseOpacity });
      break;
    }

    case 'compressor': {
      const thresh = p.threshold ?? -18;
      const ratio = Math.max(1, p.ratio ?? 4);
      const knee = p.knee ?? 6;
      const makeup = p.makeup ?? 3;
      lines.push({ x1: PAD_X, y1: H - PAD_Y, x2: W - PAD_X, y2: PAD_Y, dashed: true, opacity: 0.35 });
      const pts: Array<[number, number]> = [];
      for (let db = -48; db <= 0; db += 3) {
        const outDb = clamp(computeCompressorTransferDb(db, thresh, ratio, knee, makeup), -48, 0);
        const x = PAD_X + ((db + 48) / 48) * INNER_W;
        const y = H - PAD_Y - ((outDb + 48) / 48) * INNER_H;
        pts.push([x, y]);
      }
      paths.push({ d: buildAreaUnderPath(pts, H - PAD_Y), fillArea: true, opacity: 0.2 * baseOpacity });
      paths.push({ d: buildPolylinePath(pts), strokeWidth: 2, opacity: baseOpacity });
      const tx = PAD_X + ((clamp(thresh, -48, 0) + 48) / 48) * INNER_W;
      const ty = H - PAD_Y - ((clamp(thresh + makeup, -48, 0) + 48) / 48) * INNER_H;
      circles.push({ cx: fmt(tx), cy: fmt(ty), r: 2.6, secondary: true, filled: true, opacity: baseOpacity });
      break;
    }

    case 'multiband-comp': {
      const bands = [p.lowThresh ?? -20, p.midThresh ?? -18, p.highThresh ?? -16];
      const ratio = Math.max(1.5, p.ratio ?? 3.5);
      const colW = INNER_W / 3;
      bands.forEach((thr, idx) => {
        const bx = PAD_X + idx * colW + 3;
        const bw = colW - 6;
        const normThr = clamp((thr + 42) / 42, 0.1, 0.95);
        const topY = H - PAD_Y - normThr * INNER_H;
        const ratioPull = clamp((ratio - 1) / 11, 0.1, 0.7);
        const activeH = Math.max(6, (H - PAD_Y - topY) * (1 - ratioPull * 0.25));
        bars.push({
          x: fmt(bx),
          y: fmt(H - PAD_Y - activeH),
          width: fmt(bw),
          height: fmt(activeH),
          rx: 2,
          opacity: 0.38 * baseOpacity,
        });
        lines.push({
          x1: fmt(bx),
          y1: fmt(topY),
          x2: fmt(bx + bw),
          y2: fmt(topY),
          secondary: true,
          opacity: baseOpacity,
        });
        if (idx > 0) {
          lines.push({
            x1: fmt(PAD_X + idx * colW),
            y1: PAD_Y,
            x2: fmt(PAD_X + idx * colW),
            y2: H - PAD_Y,
            dashed: true,
            opacity: 0.35,
          });
        }
      });
      break;
    }

    case 'limiter': {
      const thresh = p.threshold ?? -3;
      const ceiling = p.ceiling ?? -0.3;
      const drive = p.inputGain ?? 2.5;
      const ceilY = PAD_Y + clamp(-ceiling / 12, 0.04, 0.6) * INNER_H;
      lines.push({ x1: PAD_X, y1: fmt(ceilY), x2: W - PAD_X, y2: fmt(ceilY), dashed: true, secondary: true, opacity: 0.75 });
      const pts: Array<[number, number]> = [];
      for (let i = 0; i <= 20; i++) {
        const db = -24 + (i / 20) * 24;
        const driven = db + drive;
        const out = driven > thresh ? Math.min(ceiling, thresh + (driven - thresh) * 0.05) : Math.min(ceiling, driven);
        const x = PAD_X + (i / 20) * INNER_W;
        const y = H - PAD_Y - clamp((out + 24) / 24, 0, 1) * (H - PAD_Y - ceilY + 2);
        pts.push([x, Math.max(ceilY, y)]);
      }
      paths.push({ d: buildAreaUnderPath(pts, H - PAD_Y), fillArea: true, opacity: 0.22 * baseOpacity });
      paths.push({ d: buildPolylinePath(pts), strokeWidth: 2.1, opacity: baseOpacity });
      break;
    }

    case 'gate': {
      const thr = clamp(p.threshold ?? -45, -70, -10);
      const range = clamp(p.reduction ?? 0.85, 0.1, 1);
      const normThr = (thr + 70) / 60;
      const gx = PAD_X + normThr * INNER_W;
      const gy = H - PAD_Y - normThr * INNER_H;
      const floorY = H - PAD_Y - (1 - range) * (H - PAD_Y - gy) * 0.4;
      const pts: Array<[number, number]> = [
        [PAD_X, floorY],
        [Math.max(PAD_X + 6, gx - 5), floorY],
        [gx, gy],
        [W - PAD_X, PAD_Y],
      ];
      lines.push({ x1: fmt(gx), y1: PAD_Y, x2: fmt(gx), y2: H - PAD_Y, dashed: true, opacity: 0.4 });
      paths.push({ d: buildAreaUnderPath(pts, H - PAD_Y), fillArea: true, opacity: 0.2 * baseOpacity });
      paths.push({ d: buildPolylinePath(pts), strokeWidth: 2, opacity: baseOpacity });
      circles.push({ cx: fmt(gx), cy: fmt(gy), r: 2.6, secondary: true, filled: true, opacity: baseOpacity });
      break;
    }

    case 'expander': {
      const thr = clamp(p.threshold ?? -30, -60, -6);
      const depth = clamp(p.range ?? 0.45, 0.1, 0.9);
      const normThr = (thr + 60) / 54;
      const ex = PAD_X + normThr * INNER_W;
      const ey = H - PAD_Y - normThr * INNER_H;
      lines.push({ x1: PAD_X, y1: H - PAD_Y, x2: W - PAD_X, y2: PAD_Y, dashed: true, opacity: 0.35 });
      const lowY = Math.min(H - PAD_Y, ey + (1 - depth * 0.5) * (H - PAD_Y - ey));
      const d = `M ${fmt(PAD_X)} ${fmt(lowY)} Q ${fmt(ex * 0.85)} ${fmt(ey + 6)} ${fmt(ex)} ${fmt(ey)} L ${fmt(W - PAD_X)} ${fmt(PAD_Y)}`;
      paths.push({ d, strokeWidth: 2, opacity: baseOpacity });
      circles.push({ cx: fmt(ex), cy: fmt(ey), r: 2.5, filled: true, opacity: baseOpacity });
      break;
    }

    case 'transient-shaper': {
      const atk = clamp(p.attack ?? 4, -12, 12);
      const sus = clamp(p.sustain ?? 0, -12, 12);
      const baseLineY = H - PAD_Y - 4;
      lines.push({ x1: PAD_X, y1: baseLineY, x2: W - PAD_X, y2: baseLineY, opacity: 0.35 });
      const peakY = clamp(18 - (atk / 12) * 11, PAD_Y, H - 14);
      const tailY = clamp(29 - (sus / 12) * 9, PAD_Y + 4, H - PAD_Y - 4);
      const pts: Array<[number, number]> = [
        [PAD_X, baseLineY],
        [PAD_X + 10, peakY],
        [PAD_X + 24, tailY],
        [PAD_X + 54, tailY + (baseLineY - tailY) * 0.22],
        [W - PAD_X, baseLineY - 2],
      ];
      paths.push({ d: buildAreaUnderPath(pts, baseLineY), fillArea: true, opacity: 0.24 * baseOpacity });
      paths.push({ d: buildPolylinePath(pts), strokeWidth: 2, opacity: baseOpacity });
      circles.push({ cx: fmt(PAD_X + 10), cy: fmt(peakY), r: 2.5, secondary: true, filled: true, opacity: baseOpacity });
      break;
    }

    case 'saturation': {
      const distType = Math.round(p.distType ?? 0);
      const drive = p.drive ?? 28;
      const curve = makeSaturationTransferCurve(distType, drive);
      const midY = H / 2;
      lines.push({ x1: PAD_X, y1: midY, x2: W - PAD_X, y2: midY, dashed: true, opacity: 0.35 });
      lines.push({ x1: W / 2, y1: PAD_Y, x2: W / 2, y2: H - PAD_Y, dashed: true, opacity: 0.35 });
      const pts: Array<[number, number]> = [];
      for (let i = 0; i < curve.length; i += 48) {
        const x = PAD_X + (i / (curve.length - 1)) * INNER_W;
        const y = midY - clamp(curve[i], -1, 1) * (INNER_H * 0.44);
        pts.push([x, y]);
      }
      pts.push([W - PAD_X, midY - clamp(curve[curve.length - 1], -1, 1) * (INNER_H * 0.44)]);
      paths.push({ d: buildPolylinePath(pts), strokeWidth: 2.1, opacity: baseOpacity });
      circles.push({ cx: W / 2, cy: midY, r: 2.2, secondary: true, filled: true, opacity: baseOpacity });
      break;
    }

    case 'distortion': {
      const distType = Math.round(p.distType ?? 2);
      const drive = p.drive ?? 45;
      const curve = makeSaturationTransferCurve(distType, drive);
      const midY = H / 2;
      lines.push({ x1: PAD_X, y1: midY, x2: W - PAD_X, y2: midY, dashed: true, opacity: 0.35 });
      const pts: Array<[number, number]> = [];
      const harmPts: Array<[number, number]> = [];
      for (let i = 0; i < 24; i++) {
        const t = i / 23;
        const idx = Math.min(curve.length - 1, Math.round(t * (curve.length - 1)));
        const x = PAD_X + t * INNER_W;
        const y = midY - clamp(curve[idx], -1, 1) * (INNER_H * 0.44);
        pts.push([x, y]);
        const clippedSine = clamp(Math.sin(t * Math.PI * 3) * (1 + (drive / 100) * 1.8), -0.85, 0.85);
        harmPts.push([x, midY - clippedSine * (INNER_H * 0.38)]);
      }
      paths.push({ d: buildPolylinePath(harmPts), secondary: true, strokeWidth: 1.3, opacity: 0.55 * baseOpacity });
      paths.push({ d: buildPolylinePath(pts), strokeWidth: 2.1, opacity: baseOpacity });
      break;
    }

    case 'clipper': {
      const driveDb = p.drive ?? 3;
      const ceilingDb = p.ceiling ?? -0.5;
      const midY = H / 2;
      const ceilAmp = clamp(Math.pow(10, ceilingDb / 20), 0.25, 0.98);
      const driveScale = Math.pow(10, clamp(driveDb, 0, 18) / 20);
      const ceilSpan = ceilAmp * (INNER_H * 0.44);
      lines.push({ x1: PAD_X, y1: fmt(midY - ceilSpan), x2: W - PAD_X, y2: fmt(midY - ceilSpan), dashed: true, secondary: true, opacity: 0.75 });
      lines.push({ x1: PAD_X, y1: fmt(midY + ceilSpan), x2: W - PAD_X, y2: fmt(midY + ceilSpan), dashed: true, secondary: true, opacity: 0.75 });
      const pts: Array<[number, number]> = [];
      for (let i = 0; i <= 36; i++) {
        const t = i / 36;
        const raw = Math.sin(t * Math.PI * 3) * 0.85 * driveScale;
        const clipped = clamp(raw, -ceilAmp, ceilAmp);
        const x = PAD_X + t * INNER_W;
        const y = midY - clipped * (INNER_H * 0.44);
        pts.push([x, y]);
      }
      paths.push({ d: buildPolylinePath(pts), strokeWidth: 2, opacity: baseOpacity });
      break;
    }

    case 'reverb': {
      const preDelay = clamp(p.preDelay ?? 16, 0, 120);
      const decay = clamp(p.decay ?? 1.8, 0.3, 5);
      const xStart = PAD_X + 4 + (preDelay / 120) * 18;
      const baseline = H - PAD_Y;
      lines.push({ x1: fmt(xStart), y1: baseline, x2: fmt(xStart), y2: PAD_Y + 2, secondary: true, opacity: baseOpacity });
      const pts: Array<[number, number]> = [];
      for (let i = 0; i <= 22; i++) {
        const t = i / 22;
        const x = xStart + t * (W - PAD_X - xStart);
        const y = baseline - Math.exp(-t * (4.2 / decay)) * (INNER_H - 4);
        pts.push([x, y]);
      }
      paths.push({ d: buildAreaUnderPath(pts, baseline), fillArea: true, opacity: 0.25 * baseOpacity });
      paths.push({ d: buildPolylinePath(pts), strokeWidth: 2, opacity: baseOpacity });
      break;
    }

    case 'delay': {
      const fb = clamp((p.feedback ?? 35) / 100, 0.05, 0.88);
      const count = 7;
      const step = INNER_W / count;
      for (let i = 0; i < count; i++) {
        const amp = Math.pow(fb, i);
        const barH = Math.max(4, amp * (INNER_H - 2));
        bars.push({
          x: fmt(PAD_X + i * step + 3),
          y: fmt(H - PAD_Y - barH),
          width: fmt(Math.max(4, step - 6)),
          height: fmt(barH),
          rx: 2,
          opacity: clamp(0.3 + amp * 0.7, 0.3, 1) * baseOpacity,
        });
      }
      break;
    }

    case 'ping-pong-delay': {
      const fb = clamp((p.feedback ?? 42) / 100, 0.05, 0.88);
      const midY = H / 2;
      lines.push({ x1: PAD_X, y1: midY, x2: W - PAD_X, y2: midY, dashed: true, opacity: 0.45 });
      const count = 6;
      const step = INNER_W / count;
      const zig: Array<[number, number]> = [];
      for (let i = 0; i < count; i++) {
        const amp = Math.pow(fb, i);
        const h = Math.max(4, amp * (INNER_H * 0.42));
        const cx = PAD_X + i * step + step / 2;
        const isR = i % 2 === 1;
        bars.push({
          x: fmt(cx - 3.5),
          y: fmt(isR ? midY + 1 : midY - 1 - h),
          width: 7,
          height: fmt(h),
          rx: 2,
          secondary: isR,
          opacity: clamp(0.35 + amp * 0.65, 0.35, 1) * baseOpacity,
        });
        zig.push([cx, isR ? midY + h : midY - h]);
      }
      paths.push({ d: buildPolylinePath(zig), strokeWidth: 1.2, opacity: 0.55 * baseOpacity });
      break;
    }

    case 'stereo-widener': {
      const width = clamp(p.width ?? 135, 0, 200) / 100;
      const bal = clamp(p.balance ?? 0, -100, 100) / 100;
      const cx = W / 2 + bal * 14;
      const cy = H / 2;
      const rx = clamp(12 + width * 16, 6, INNER_W * 0.46);
      const ry = clamp(15 - width * 2, 7, 17);
      lines.push({ x1: PAD_X, y1: cy, x2: W - PAD_X, y2: cy, dashed: true, opacity: 0.35 });
      lines.push({ x1: cx, y1: PAD_Y, x2: cx, y2: H - PAD_Y, dashed: true, opacity: 0.35 });
      const d = `M ${fmt(cx)} ${fmt(cy - ry)} C ${fmt(cx + rx * 0.65)} ${fmt(cy - ry)}, ${fmt(cx + rx)} ${fmt(cy - ry * 0.4)}, ${fmt(cx + rx)} ${fmt(cy)} C ${fmt(cx + rx)} ${fmt(cy + ry * 0.4)}, ${fmt(cx + rx * 0.65)} ${fmt(cy + ry)}, ${fmt(cx)} ${fmt(cy + ry)} C ${fmt(cx - rx * 0.65)} ${fmt(cy + ry)}, ${fmt(cx - rx)} ${fmt(cy + ry * 0.4)}, ${fmt(cx - rx)} ${fmt(cy)} C ${fmt(cx - rx)} ${fmt(cy - ry * 0.4)}, ${fmt(cx - rx * 0.65)} ${fmt(cy - ry)}, ${fmt(cx)} ${fmt(cy - ry)} Z`;
      paths.push({ d, fillArea: true, opacity: 0.2 * baseOpacity });
      paths.push({ d, strokeWidth: 1.9, opacity: baseOpacity });
      circles.push({ cx: fmt(cx), cy: fmt(cy), r: 2.2, secondary: true, filled: true, opacity: baseOpacity });
      break;
    }

    case 'stereo-imager': {
      const lowW = clamp(p.lowWidth ?? 50, 0, 150) / 150;
      const highW = clamp(p.highWidth ?? 145, 0, 200) / 200;
      const cx = W / 2;
      const cy = H / 2;
      const outerRx = clamp(16 + highW * 28, 12, INNER_W * 0.46);
      const innerRx = clamp(6 + lowW * 16, 5, outerRx - 4);
      const arcOuter = `M ${fmt(cx - outerRx)} ${fmt(cy)} Q ${fmt(cx)} ${fmt(PAD_Y - 2)} ${fmt(cx + outerRx)} ${fmt(cy)} Q ${fmt(cx)} ${fmt(H - PAD_Y + 2)} ${fmt(cx - outerRx)} ${fmt(cy)} Z`;
      const arcInner = `M ${fmt(cx - innerRx)} ${fmt(cy)} Q ${fmt(cx)} ${fmt(cy - 9)} ${fmt(cx + innerRx)} ${fmt(cy)} Q ${fmt(cx)} ${fmt(cy + 9)} ${fmt(cx - innerRx)} ${fmt(cy)} Z`;
      paths.push({ d: arcOuter, fillArea: true, opacity: 0.16 * baseOpacity });
      paths.push({ d: arcOuter, strokeWidth: 1.8, opacity: baseOpacity });
      paths.push({ d: arcInner, secondary: true, strokeWidth: 1.6, opacity: 0.85 * baseOpacity });
      lines.push({ x1: fmt(cx), y1: PAD_Y, x2: fmt(cx), y2: H - PAD_Y, dashed: true, opacity: 0.4 });
      break;
    }

    case 'chorus': {
      const rate = clamp(p.rate ?? 1.2, 0.1, 6);
      const depth = clamp(p.depth ?? 50, 0, 100) / 100;
      const midY = H / 2;
      const amp = 6 + depth * (INNER_H * 0.34);
      const cycles = 1.6 + (rate / 6) * 2.2;
      const p1: Array<[number, number]> = [];
      const p2: Array<[number, number]> = [];
      for (let i = 0; i <= 32; i++) {
        const t = i / 32;
        const x = PAD_X + t * INNER_W;
        p1.push([x, midY - Math.sin(t * Math.PI * 2 * cycles) * amp]);
        p2.push([x, midY - Math.sin(t * Math.PI * 2 * cycles + 1.1) * amp * 0.85]);
      }
      paths.push({ d: buildPolylinePath(p2), secondary: true, strokeWidth: 1.6, opacity: 0.72 * baseOpacity });
      paths.push({ d: buildPolylinePath(p1), strokeWidth: 2, opacity: baseOpacity });
      break;
    }

    case 'flanger': {
      const depth = clamp(p.depth ?? 55, 0, 100) / 100;
      const fb = clamp(p.feedback ?? 40, 0, 80) / 80;
      const notches = 4 + Math.round(fb * 2);
      const pts: Array<[number, number]> = [];
      for (let i = 0; i <= 40; i++) {
        const t = i / 40;
        const x = PAD_X + t * INNER_W;
        const comb = Math.pow(Math.abs(Math.cos(t * Math.PI * notches)), 0.7);
        const y = H - PAD_Y - (1 - depth * (1 - comb)) * (INNER_H - 2);
        pts.push([x, y]);
      }
      paths.push({ d: buildAreaUnderPath(pts, H - PAD_Y), fillArea: true, opacity: 0.2 * baseOpacity });
      paths.push({ d: buildPolylinePath(pts), strokeWidth: 1.9, opacity: baseOpacity });
      break;
    }

    case 'phaser': {
      const center = clamp(p.freq ?? 900, 200, 4000);
      const depth = clamp(p.depth ?? 60, 0, 100) / 100;
      const centerShift = ((center - 200) / 3800) * 0.3;
      const notchTs = [0.16, 0.36, 0.58, 0.8].map((t) => clamp(t + (centerShift - 0.12), 0.1, 0.92));
      const pts: Array<[number, number]> = [];
      for (let i = 0; i <= 44; i++) {
        const t = i / 44;
        let dip = 0;
        for (const nt of notchTs) {
          const dist = (t - nt) / 0.055;
          dip += Math.exp(-dist * dist);
        }
        const y = PAD_Y + 4 + clamp(dip, 0, 1) * (depth * 0.85 + 0.15) * (INNER_H - 8);
        pts.push([PAD_X + t * INNER_W, y]);
      }
      paths.push({ d: buildPolylinePath(pts), strokeWidth: 2, opacity: baseOpacity });
      notchTs.forEach((nt) => {
        circles.push({
          cx: fmt(PAD_X + nt * INNER_W),
          cy: fmt(PAD_Y + 4 + (depth * 0.85 + 0.15) * (INNER_H - 8)),
          r: 1.8,
          secondary: true,
          filled: true,
          opacity: baseOpacity,
        });
      });
      break;
    }

    case 'doubler': {
      const spread = clamp(p.spread ?? 22, 6, 45);
      const depth = clamp(p.depth ?? 40, 0, 100) / 100;
      const offset = 12 + (spread / 45) * 28;
      const cx = W / 2;
      bars.push({ x: fmt(cx - 4), y: PAD_Y + 2, width: 8, height: INNER_H - 4, rx: 3, opacity: baseOpacity });
      const sideH = Math.max(12, (INNER_H - 8) * (0.58 + depth * 0.32));
      const sideY = (H - sideH) / 2;
      bars.push({ x: fmt(cx - offset - 3), y: fmt(sideY), width: 6, height: fmt(sideH), rx: 2.5, secondary: true, opacity: 0.78 * baseOpacity });
      bars.push({ x: fmt(cx + offset - 3), y: fmt(sideY), width: 6, height: fmt(sideH), rx: 2.5, secondary: true, opacity: 0.78 * baseOpacity });
      paths.push({
        d: `M ${fmt(cx - offset)} ${fmt(sideY)} Q ${fmt(cx)} ${fmt(PAD_Y - 1)} ${fmt(cx + offset)} ${fmt(sideY)}`,
        dashed: true,
        strokeWidth: 1.3,
        opacity: 0.65 * baseOpacity,
      });
      break;
    }

    case 'de-esser': {
      const targetFreq = clamp(p.freq ?? 6500, 3000, 11000);
      const amt = clamp(p.amount ?? 6, 0, 18);
      const sx = PAD_X + ((targetFreq - 2000) / 10000) * INNER_W;
      const baseLine = PAD_Y + 10;
      const dipY = clamp(baseLine + (amt / 18) * (INNER_H - 12), baseLine + 4, H - PAD_Y - 2);
      lines.push({ x1: PAD_X, y1: baseLine, x2: W - PAD_X, y2: baseLine, dashed: true, opacity: 0.35 });
      const d = `M ${PAD_X} ${baseLine} L ${fmt(Math.max(PAD_X + 8, sx - 20))} ${baseLine} Q ${fmt(sx)} ${fmt(dipY)} ${fmt(Math.min(W - PAD_X - 8, sx + 20))} ${baseLine} L ${W - PAD_X} ${baseLine}`;
      paths.push({ d: `${d} L ${W - PAD_X} ${baseLine} Z`, fillArea: true, secondary: true, opacity: 0.25 * baseOpacity });
      paths.push({ d, strokeWidth: 2, opacity: baseOpacity });
      circles.push({ cx: fmt(sx), cy: fmt((baseLine + dipY) / 2 + 2), r: 2.3, secondary: true, filled: true, opacity: baseOpacity });
      break;
    }

    case 'pitch-correction': {
      const retune = clamp(p.retune ?? 65, 0, 100) / 100;
      const humanize = clamp(p.humanize ?? 25, 0, 100) / 100;
      [14, 24, 34].forEach((ry) => {
        lines.push({ x1: PAD_X, y1: ry, x2: W - PAD_X, y2: ry, dashed: true, opacity: 0.28 });
      });
      const vib = humanize * 3.5;
      const slope = Math.max(2, (1 - retune) * 14);
      const d = `M ${PAD_X} 34 L ${PAD_X + 20} ${34 - vib * 0.4} C ${PAD_X + 24 + slope} 34, ${PAD_X + 34 - slope} 14, ${PAD_X + 38} 14 L ${PAD_X + 68} ${14 + vib * 0.4} C ${PAD_X + 74} 14, ${PAD_X + 80} 24, ${PAD_X + 86} 24 L ${W - PAD_X} 24`;
      paths.push({ d, strokeWidth: 2, opacity: baseOpacity });
      circles.push({ cx: PAD_X + 38, cy: 14, r: 2.2, secondary: true, filled: true, opacity: baseOpacity });
      circles.push({ cx: PAD_X + 86, cy: 24, r: 2.2, secondary: true, filled: true, opacity: baseOpacity });
      break;
    }

    case 'auto-pitch': {
      const amount = clamp(p.amount ?? 82, 0, 100) / 100;
      const bright = clamp(p.bright ?? 3, -6, 10);
      const snap = 1 + (1 - amount) * 8;
      const stepLevels = [34, 15, 25, 11];
      const segW = INNER_W / stepLevels.length;
      const pts: Array<[number, number]> = [];
      stepLevels.forEach((lvl, idx) => {
        const y = clamp(lvl - bright * 0.25, PAD_Y + 2, H - PAD_Y - 2);
        const x0 = PAD_X + idx * segW;
        const x1 = PAD_X + (idx + 1) * segW;
        pts.push([x0 + (idx === 0 ? 0 : snap), y]);
        pts.push([x1, y]);
      });
      paths.push({ d: buildAreaUnderPath(pts, H - PAD_Y), fillArea: true, opacity: 0.18 * baseOpacity });
      paths.push({ d: buildPolylinePath(pts), strokeWidth: 2.2, opacity: baseOpacity });
      break;
    }

    case 'autotune': {
      const retune = clamp(p.retune ?? 25, 0, 400);
      const amount = clamp(p.amount ?? 100, 0, 100) / 100;
      const snap = 1 + (retune / 400) * 10;
      const stepLevels = [34, 17, 26, 12];
      const segW = INNER_W / stepLevels.length;
      const pts: Array<[number, number]> = [];
      stepLevels.forEach((lvl, idx) => {
        const wobble = (1 - amount) * (idx % 2 === 0 ? 5 : -5);
        const y = clamp(lvl + wobble, PAD_Y + 2, H - PAD_Y - 2);
        const x0 = PAD_X + idx * segW;
        const x1 = PAD_X + (idx + 1) * segW;
        pts.push([x0 + (idx === 0 ? 0 : snap), y]);
        pts.push([x1, y]);
      });
      paths.push({ d: buildAreaUnderPath(pts, H - PAD_Y), fillArea: true, opacity: 0.18 * baseOpacity });
      paths.push({ d: buildPolylinePath(pts), strokeWidth: 2.2, opacity: baseOpacity });
      break;
    }

    case 'pitch-shifter': {
      const semis = clamp(p.semitones ?? 0, -12, 12);
      const mix = clamp(p.mix ?? 100, 0, 100) / 100;
      const baseY = H / 2 + 2;
      const shiftedY = clamp(baseY - (semis / 12) * 14, PAD_Y + 3, H - PAD_Y - 3);
      lines.push({ x1: PAD_X + 6, y1: baseY, x2: W - PAD_X - 6, y2: baseY, dashed: true, opacity: 0.55 });
      const d = `M ${PAD_X + 10} ${fmt(baseY)} C ${PAD_X + 36} ${fmt(baseY)}, ${PAD_X + 42} ${fmt(shiftedY)}, ${W - PAD_X - 10} ${fmt(shiftedY)}`;
      paths.push({ d, strokeWidth: 2, opacity: (0.45 + mix * 0.55) * baseOpacity });
      circles.push({ cx: PAD_X + 10, cy: fmt(baseY), r: 2.5, filled: true, opacity: 0.75 * baseOpacity });
      circles.push({ cx: W - PAD_X - 10, cy: fmt(shiftedY), r: 2.8, secondary: true, filled: true, opacity: baseOpacity });
      break;
    }

    case 'formant-shifter': {
      const shift = p.shift ?? 0;
      const body = clamp(p.body ?? 1.5, -6, 8);
      const formants = computeFormantShiftFreqs(shift);
      const baseline = H - PAD_Y;
      const pts: Array<[number, number]> = [];
      for (let i = 0; i <= 40; i++) {
        const t = i / 40;
        const freq = 150 + t * 4850;
        let amp = (body + 6) * 0.025 * Math.exp(-Math.pow((freq - 300) / 280, 2));
        formants.forEach((ff, idx) => {
          const weight = idx === 0 ? 0.92 : idx === 1 ? 0.78 : 0.62;
          amp += weight * Math.exp(-Math.pow((freq - ff) / (260 + idx * 180), 2));
        });
        const y = clamp(baseline - amp * (INNER_H * 0.76), PAD_Y + 2, baseline);
        pts.push([PAD_X + t * INNER_W, y]);
      }
      paths.push({ d: buildAreaUnderPath(pts, baseline), fillArea: true, opacity: 0.24 * baseOpacity });
      paths.push({ d: buildPolylinePath(pts), strokeWidth: 2, opacity: baseOpacity });
      formants.forEach((ff) => {
        const fx = PAD_X + clamp((ff - 150) / 4850, 0.05, 0.95) * INNER_W;
        lines.push({ x1: fmt(fx), y1: baseline, x2: fmt(fx), y2: PAD_Y + 6, dashed: true, secondary: true, opacity: 0.45 });
      });
      break;
    }

    case 'vocal-enhancer': {
      const warmth = clamp(p.warmth ?? 2.5, -6, 8);
      const clarity = clamp(p.clarity ?? 4, -6, 10);
      const air = clamp(p.air ?? 3.5, -6, 10);
      const midY = H * 0.58;
      lines.push({ x1: PAD_X, y1: midY, x2: W - PAD_X, y2: midY, dashed: true, opacity: 0.35 });
      const pts: Array<[number, number]> = [];
      for (let i = 0; i <= 32; i++) {
        const t = i / 32;
        const wBump = warmth * Math.exp(-Math.pow((t - 0.18) / 0.12, 2));
        const cBump = clarity * Math.exp(-Math.pow((t - 0.56) / 0.15, 2));
        const aBump = air * (1 / (1 + Math.exp(-(t - 0.76) * 14)));
        const boost = (wBump + cBump + aBump) * 1.35;
        const y = clamp(midY - boost, PAD_Y + 2, H - PAD_Y - 2);
        pts.push([PAD_X + t * INNER_W, y]);
      }
      paths.push({ d: buildAreaUnderPath(pts, midY), fillArea: true, opacity: 0.24 * baseOpacity });
      paths.push({ d: buildPolylinePath(pts), strokeWidth: 2, opacity: baseOpacity });
      circles.push({ cx: fmt(PAD_X + 0.18 * INNER_W), cy: fmt(clamp(midY - warmth * 1.35, PAD_Y + 2, H - PAD_Y - 2)), r: 2, filled: true, opacity: baseOpacity });
      circles.push({ cx: fmt(PAD_X + 0.56 * INNER_W), cy: fmt(clamp(midY - clarity * 1.35, PAD_Y + 2, H - PAD_Y - 2)), r: 2.2, secondary: true, filled: true, opacity: baseOpacity });
      circles.push({ cx: fmt(PAD_X + 0.88 * INNER_W), cy: fmt(clamp(midY - air * 1.3, PAD_Y + 2, H - PAD_Y - 2)), r: 2, filled: true, opacity: baseOpacity });
      break;
    }

    default: {
      // Effects without a hand-drawn graphic get an illustrative one for their family.
      // Knob values move it; the type name keeps every effect's shape distinct.
      const spec = EFFECT_CATALOG.find((e) => e.type === type);
      if (!spec) break;
      const knob = (i: number) => {
        const q = spec.params[i];
        if (!q || q.max === q.min) return 0.5;
        return clamp(((p[q.key] ?? q.defaultValue) - q.min) / (q.max - q.min), 0, 1);
      };
      let hash = 0;
      for (const ch of type) hash = (hash * 31 + ch.charCodeAt(0)) % 9973;
      const seed = hash / 9973;
      const midY = H / 2;
      const amp = INNER_H * 0.42;
      const curve = (fn: (t: number) => number, steps = 48): Array<[number, number]> =>
        Array.from({ length: steps + 1 }, (_, i) => {
          const t = i / steps;
          return [PAD_X + t * INNER_W, midY - clamp(fn(t), -1, 1) * amp] as [number, number];
        });
      const draw = (pts: Array<[number, number]>, secondary = false) =>
        paths.push({ d: buildPolylinePath(pts), strokeWidth: secondary ? 1.4 : 2.1, secondary, opacity: baseOpacity });
      lines.push({ x1: PAD_X, y1: midY, x2: W - PAD_X, y2: midY, dashed: true, opacity: 0.35 });

      const lofi = /crush|decimator|degrade|dither|vinyl/.test(type);
      if (spec.category === 'eq') {
        const centre = 0.2 + 0.6 * knob(0);
        const width = 0.08 + 0.14 * seed;
        draw(curve((t) => (knob(1) - 0.35) * 1.4 * Math.exp(-Math.pow((t - centre) / width, 2)) + (seed - 0.5) * (t - 0.5) - (knob(2) * 0.6) * Math.pow(t, 4)));
      } else if (spec.category === 'dynamics') {
        const knee = 0.25 + 0.5 * knob(0);
        const slope = 0.1 + 0.6 * seed * (1 - knob(1) * 0.7);
        draw(curve((t) => -0.9 + 1.8 * (t < knee ? t : knee + (t - knee) * slope)));
      } else if (lofi) {
        const levels = 2 + Math.round(seed * 6 + knob(0) * 4);
        draw(curve((t) => (Math.round(Math.sin(t * Math.PI * (3 + seed * 3)) * levels) / levels) * (0.5 + 0.4 * knob(1)), 72));
        for (let i = 0; i < 5; i++) {
          circles.push({ cx: fmt(PAD_X + ((seed * 7 + i * 0.213) % 1) * INNER_W), cy: fmt(midY - (((i * 0.37 + seed) % 1) - 0.5) * amp * 1.6), r: 1.2, filled: true, opacity: baseOpacity });
        }
      } else if (spec.category === 'distortion') {
        const drive = 1.5 + knob(0) * 6 + seed * 3;
        draw(curve((t) => Math.tanh((t * 2 - 1 + (knob(1) - 0.5) * 0.3) * drive) * (0.7 + 0.25 * seed)));
      } else if (spec.category === 'time') {
        const count = 6 + (hash % 7);
        const slot = INNER_W / count;
        for (let i = 0; i < count; i++) {
          const decay = Math.pow(0.55 + 0.4 * knob(1), i);
          const gate = 0.55 + 0.45 * Math.abs(Math.sin((i + 1) * (1 + seed * 4 + knob(0))));
          const h = Math.max(2, decay * gate * INNER_H * 0.8);
          bars.push({ x: fmt(PAD_X + i * slot + slot * 0.2), y: fmt(midY - h / 2), width: fmt(slot * 0.6), height: fmt(h), rx: 1, secondary: i % 2 === 1, opacity: baseOpacity });
        }
      } else if (spec.category === 'modulation') {
        const cycles = 1.5 + knob(0) * 3 + seed * 2;
        const depth = 0.3 + 0.6 * knob(1);
        draw(curve((t) => Math.sin(t * Math.PI * 2 * cycles) * depth));
        draw(curve((t) => Math.sin(t * Math.PI * 2 * cycles + Math.PI * (0.4 + seed)) * depth * 0.6), true);
      } else {
        const ratio = 1.2 + seed * 1.6 + knob(0) * 0.5;
        draw(curve((t) => Math.sin(t * Math.PI * 5) * (0.3 + 0.3 * knob(1))), true);
        draw(curve((t) => Math.sin(t * Math.PI * 5 * ratio) * (0.45 + 0.35 * knob(2))));
      }
      break;
    }
  }

  return {
    viewBox: `0 0 ${W} ${H}`,
    lines,
    paths,
    bars,
    circles,
  };
}

export function getEffectGraphicSignature(
  type: EffectType,
  params?: Record<string, number>,
  enabled = true
): string {
  const spec = buildEffectGraphic(type, params, enabled);
  return JSON.stringify(spec);
}
