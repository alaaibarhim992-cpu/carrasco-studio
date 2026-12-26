import React from 'react';
import { EffectInstance } from '../core/types';
import { ampBands, FX, FxType, shape, withDefaults } from '../core/fxDsp';
import { bandDb } from '../core/proFilters';
import { Knob, T } from './FilterPanels';

const path = (n: number, at: (u: number) => [number, number]) =>
  Array.from({ length: n + 1 }, (_, i) => `${i ? 'L' : 'M'}${at(i / n).join(' ')}`).join('');

export function FxPanel({ effect, onParams, onChange, full }: {
  effect: EffectInstance; onParams: (p: Record<string, number>) => void; onChange: (fx: EffectInstance) => void; full?: boolean;
}) {
  const t = effect.type as FxType, spec = FX[t], c = spec.color, p = withDefaults(t, effect.params);
  const line = (d: string, w = 4, o = 1) => <path d={d} fill="none" stroke={c} strokeWidth={w} opacity={o} />;
  let graph: React.ReactNode;
  if (t === 'pro-comp') {
    const out = (db: number) => {
      const over = db - p.thr, k = p.knee || 0.01;
      if (2 * over < -k) return db;
      if (2 * over > k) return p.thr + over / p.ratio;
      return db + ((1 / p.ratio - 1) * Math.pow(over + k / 2, 2)) / (2 * k);
    };
    graph = <>{line('M50 360L1050 80', 1, 0.4)}{line(path(100, (u) => [50 + u * 1000, 360 - ((out(u * 60 - 60) + 60) / 60) * 280]))}</>;
  } else if (t === 'guitar-amp' || t === 'megaphone') {
    const db = (f: number) => t === 'guitar-amp'
      ? ampBands(p).reduce((a, b) => a + bandDb(b, f), 0)
      : bandDb({ type: 'bandpass', f: p.tone, q: p.tone / p.bw, g: 0 }, f);
    graph = line(path(150, (u) => [50 + u * 1000, 220 - Math.max(-24, Math.min(18, db(20 * Math.pow(1000, u)))) * 6]));
  } else if (t === 'exciter') {
    graph = Array.from({ length: 40 }, (_, i) => {
      const f = 20 * Math.pow(1000, i / 39);
      const h = 12 + (i / 39) * 60 + (f > p.freq ? (p.amount / 100) * Math.min(190, Math.log2(f / p.freq) * 90) : 0);
      return <rect key={i} x={55 + i * 25} y={360 - h} width={15} height={h} fill={c} opacity={f > p.freq ? 1 : 0.35} />;
    });
  } else if (t === 'ott' || t === 'sidechain') {
    graph = t === 'ott'
      ? ['LOW  20-250 Hz', 'MID  250-4k Hz', 'HIGH  4k-20k Hz'].map((l, i) => (
        <g key={l}>
          <rect x={50 + i * 333} y={80} width={333} height={280} fill={c} opacity={i === 1 ? 0.22 : 0.1} />
          <T x={216 + i * 333} y={110}>{l}</T>
          {line(path(40, (u) => [50 + i * 333 + u * 333, 290 - Math.sin(u * Math.PI) * (40 + p.depth)]))}
        </g>
      ))
      : line(path(400, (u) => {
        const len = 60000 / p.bpm, ms = (u * 4 * len) % len;
        const env = ms < p.att ? ms / p.att : Math.exp(-(ms - p.att) / (p.rel / 2));
        return [50 + u * 1000, 130 + env * p.amount * 9];
      }));
  } else {
    // waveform: the input grows from left to right so the clipping is visible
    const wave = (u: number) => Math.sin(u * Math.PI * 14) * (0.15 + u * 0.85);
    graph = (
      <>
        {line(path(300, (u) => [50 + u * 1000, 220 - wave(u) * 130]), 2, 0.3)}
        {line(path(300, (u) => [50 + u * 1000, 220 - Math.max(-1.05, Math.min(1.05, shape(t, p, wave(u)))) * 130]))}
      </>
    );
  }
  const step = 1000 / spec.knobs.length;
  return (
    <svg viewBox="0 0 1100 520" direction="ltr" style={{ width: '100%', height: full ? 'auto' : '100%', display: 'block', flexShrink: 0, userSelect: 'none', background: '#0f0f11', border: `2px solid ${c}`, borderRadius: 20 }}>
      <circle cx={50} cy={40} r={9} fill={c} /><T x={72} y={47} a="start" b>{spec.name.toUpperCase()}</T>
      {spec.modes.map((m, i) => (
        <g key={m} style={{ cursor: 'pointer' }} onClick={() => onParams({ mode: i })}>
          <rect x={430 + i * 130} y={20} width={122} height={40} rx={20} fill={p.mode === i ? c : '#1b1b1e'} stroke={c} />
          <T x={491 + i * 130} y={46} c={p.mode === i ? '#111' : '#ccc'}>{m}</T>
        </g>
      ))}
      <g style={{ cursor: 'pointer' }} onClick={() => onChange({ ...effect, enabled: !effect.enabled })}>
        <rect x={960} y={20} width={95} height={40} rx={20} fill="#1b1b1e" stroke="#555" />
        <T x={1007} y={46} c={effect.enabled ? c : '#777'}>{effect.enabled ? '● ON' : 'OFF'}</T>
      </g>
      <rect x={50} y={80} width={1000} height={280} rx={10} fill="#15151a" stroke="#333" />
      {graph}
      {spec.knobs.map(([k, label, min, max, , unit], i) => (
        <g key={k}>
          <T x={50 + step * (i + 0.5)} y={390} s={16}>{label}</T>
          <Knob x={50 + step * (i + 0.5)} y={440} r={30} c={c} v={p[k]} min={min} max={max} log={unit === 'Hz'} on={(v) => onParams({ [k]: v })} />
          <T x={50 + step * (i + 0.5)} y={505} c={c}>{`${Math.round(p[k] * 10) / 10} ${unit}`}</T>
        </g>
      ))}
    </svg>
  );
}
