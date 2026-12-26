import React from 'react';
import { EffectInstance } from '../core/types';
import { MOD, modParams, wave } from '../core/modDsp';
import { drag, T, useLive } from './FilterPanels';

const path = (n: number, at: (u: number) => [number, number]) => Array.from({ length: n + 1 }, (_, i) => `${i ? 'L' : 'M'}${at(i / n).join(' ')}`).join('');
const at = (x: number, y: number, r: number, deg: number) => `${x + r * Math.sin((deg * Math.PI) / 180)} ${y - r * Math.cos((deg * Math.PI) / 180)}`;
const INK = '#3d3a48';

export function ModPanel({ effect, onParams, onChange, full }: {
  effect: EffectInstance; onParams: (p: Record<string, number>) => void; onChange: (fx: EffectInstance) => void; full?: boolean;
}) {
  const t = effect.type as string, spec = MOD[t], c = spec.color;
  const [live, set] = useLive(effect.params, onParams);
  const p = modParams(t, live);
  const ctl = (k: string) => spec.knobs.find((x) => x[0] === k)!;
  const fmt = (k: string) => `${Math.round(p[k] * 100) / 100} ${ctl(k)[5]}`;
  const hit = (k: string) => {
    const [, , min, max] = ctl(k);
    return { 'data-drag': true, style: { touchAction: 'none' as const, cursor: 'pointer' }, onPointerDown: (e: React.PointerEvent) => drag(e, p[k], min, max, (v) => set({ [k]: v }), min >= 20 || k === 'modfreq') };
  };
  const unit = (k: string) => {
    const [, , min, max] = ctl(k);
    const u = min >= 20 || k === 'modfreq' ? Math.log(p[k] / min) / Math.log(max / min) : (p[k] - min) / (max - min);
    return Math.max(0, Math.min(1, u));
  };
  const knob = (k: string, x: number, y: number, r = 36) => {
    const deg = -135 + unit(k) * 270, R = r + 12;
    const arc = (to: number) => `M${at(x, y, R, -135)}A${R} ${R} 0 ${to > 45 ? 1 : 0} 1 ${at(x, y, R, to)}`;
    return (
      <g key={k} {...hit(k)}>
        <T x={x} y={y - R - 16} s={15} c={INK}>{ctl(k)[1]}</T>
        <circle cx={x} cy={y} r={R + 8} fill="transparent" />
        <path d={arc(135)} fill="none" stroke="#ddd8de" strokeWidth={7} />
        <path d={arc(Math.max(-134, deg))} fill="none" stroke={c} strokeWidth={t === 'freq-mod' ? 14 : 7} strokeLinecap="round" />
        <circle cx={x} cy={y} r={r} fill={t === 'hx-dimension' ? '#1a2440' : t === 'tz-flanger' ? '#0f2a5c' : 'url(#cap)'} stroke="#cfc8cc" strokeWidth={3} />
        {t === 'tz-flanger' && [0, 120, 240].map((a) => <path key={a} d={`M${at(x, y, 11, deg + a)}L${at(x, y, 26, deg + a)}`} stroke="#eef" strokeWidth={10} strokeLinecap="round" />)}
        {t === 'leslie' && <path d={`M${x} ${y}L${at(x, y, r - 3, 145)}A${r - 3} ${r - 3} 0 0 1 ${at(x, y, r - 3, 215)}Z`} fill="#6b3d22" />}
        {t !== 'tz-flanger' && <path d={`M${at(x, y, t === 'leslie' ? 0 : 12, deg)}L${at(x, y, r - 5, deg)}`} stroke={t === 'hx-dimension' ? '#fff' : c} strokeWidth={4} strokeLinecap="round" />}
        <T x={x} y={y + R + 26} s={19} c={c} b>{fmt(k)}</T>
      </g>
    );
  };
  const choice = (x: number, y: number, w: number, h: number, cols: number) => spec.modes.map((name, i) => {
    const bx = x + (i % cols) * w, by = y + Math.floor(i / cols) * h, on = p.mode === i;
    return (
      <g key={name} style={{ cursor: 'pointer' }} onClick={() => set({ mode: i })}>
        <rect x={bx} y={by} width={w - 8} height={h - 8} rx={12} fill={on ? `${c}2b` : '#fff'} stroke={on ? c : '#ddd'} strokeWidth={2} />
        <T x={bx + w / 2 - 4} y={by + h / 2 + 1} s={14} c={on ? c : INK} b={on}>{name}</T>
      </g>
    );
  });
  const fill = (d: string, base: number, x0: number, x1: number) => <><path d={`${d}L${x1} ${base}L${x0} ${base}Z`} fill={c} fillOpacity={0.16} /><path d={d} fill="none" stroke={c} strokeWidth={4} /></>;
  const box = (x: number, y: number, w: number, h: number) => <rect x={x} y={y} width={w} height={h} rx={18} fill="#ffffffb0" stroke="#e4dfe4" />;

  let body: React.ReactNode;
  if (t === 'auto-pan') {
    const half = (p.depth / 100) * 470, arc = 'M80 265Q550 -35 1020 265';
    const lfo = ['sine', 'triangle', 'square', 'random'][p.mode];
    body = <>
      <path d={arc} fill="none" stroke={c} strokeWidth={6} opacity={0.6} />
      <T x={50} y={300} c={INK} b>L</T><T x={1050} y={300} c={INK} b>R</T><T x={550} y={300} s={14} c={INK}>CENTER</T>
      <circle r={38} fill="url(#ball)">
        <animate attributeName="cx" dur={`${1 / p.rate}s`} repeatCount="indefinite" values={Array.from({ length: 17 }, (_, i) => 550 + wave(lfo, i / 16) * half).join(';')} />
        <animate attributeName="cy" dur={`${1 / p.rate}s`} repeatCount="indefinite" values={Array.from({ length: 17 }, (_, i) => 115 + 150 * ((wave(lfo, i / 16) * half) / 470) ** 2).join(';')} />
      </circle>
      {knob('rate', 110, 405)}{knob('depth', 250, 405)}{knob('mix', 390, 405)}
      <T x={480} y={350} a="start" s={15} c={INK}>WAVEFORM</T>{choice(480, 365, 148, 90, 4)}
    </>;
  } else if (t === 'freq-mod') {
    body = <>
      {box(40, 65, 620, 415)}
      {Array.from({ length: 25 }, (_, i) => {
        const h = 210 * Math.exp(-(((i - 12) / (1.5 + p.index)) ** 2)) * (1 - 0.35 * Math.abs(Math.sin(i * p.index))) + 8;
        return <rect key={i} x={62 + i * 23} y={300 - h} width={15} height={h} rx={3} fill={c} opacity={0.4 + h / 360} />;
      })}
      {[0, 1, 2].map((k) => <path key={k} d={path(120, (u) => [50 + u * 600, 400 + Math.sin(u * 14 + k * 2.1 + p.index * Math.sin(u * 5)) * 45])} fill="none" stroke={c} strokeWidth={5 - k * 1.5} opacity={1 - k * 0.3} />)}
      {knob('carrier', 790, 170, 62)}{knob('modfreq', 970, 170, 62)}{knob('index', 800, 390)}{knob('mix', 960, 390)}
    </>;
  } else if (t === 'freq-shifter') {
    const sx = 200 + (p.shift / 1000) * 150;
    body = <>
      {box(40, 65, 1020, 230)}
      {Array.from({ length: 36 }, (_, i) => {
        const h = (j: number) => Math.max(10, 170 * Math.exp(-(((j - 13) / 9) ** 2)) + Math.sin(j * 7) * 9);
        return <g key={i}><rect x={70 + i * 22} y={280 - h(i)} width={15} height={h(i)} rx={6} fill={c} /><rect x={70 + i * 22} y={280 - h(i - p.shift / 70)} width={15} height={h(i - p.shift / 70)} rx={6} fill={c} opacity={0.25} /></g>;
      })}
      <T x={960} y={140} s={46} c={INK} b>{`${p.shift > 0 ? '+' : ''}${Math.round(p.shift)}`}</T><T x={960} y={175} c={c}>{p.shift >= 0 ? 'Hz ↑ UP' : 'Hz ↓ DOWN'}</T>
      <T x={200} y={350} s={15} c={INK}>SHIFT</T>
      <g {...hit('shift')}>
        <rect x={40} y={370} width={320} height={60} fill="transparent" /><rect x={50} y={388} width={300} height={24} rx={12} fill="#dde9e9" />
        <path d={`M200 400H${sx}`} stroke={c} strokeWidth={14} /><circle cx={sx} cy={400} r={24} fill="url(#cap)" stroke={c} strokeWidth={5} />
      </g>
      <T x={200} y={460} c={c} b>{fmt('shift')}</T>
      {['↓ DOWN', '↑ UP'].map((s, i) => (
        <g key={s} style={{ cursor: 'pointer' }} onClick={() => set({ shift: Math.abs(p.shift) * (i ? 1 : -1) })}>
          <rect x={400 + i * 130} y={375} width={122} height={52} rx={14} fill={(p.shift >= 0) === !!i ? c : '#fff'} stroke="#ccd" /><T x={461 + i * 130} y={408} c={(p.shift >= 0) === !!i ? '#fff' : INK}>{s}</T>
        </g>
      ))}
      {knob('feedback', 760, 405)}{knob('mix', 940, 405)}
    </>;
  } else if (t === 'hx-dimension') {
    body = <>
      {box(40, 65, 620, 415)}
      {Array.from({ length: 14 }, (_, i) => <ellipse key={i} cx={350} cy={260} rx={(60 + i * 14) * (0.35 + p.width / 130)} ry={40 + i * 8} fill="none" stroke={i % 2 ? '#3f9dff' : '#ff5fc0'} strokeWidth={3} opacity={0.6 - i * 0.03} transform={`rotate(${i * 5 - 30} 350 260)`} />)}
      <circle cx={350} cy={260} r={30} fill="url(#ball)" />
      <T x={75} y={265} c="#d24fd0" b>L</T><T x={625} y={265} c="#3f9dff" b>R</T><T x={350} y={455} s={14} c={INK}>MONO ── STEREO WIDTH ── WIDE</T>
      {choice(690, 70, 190, 90, 2)}
      {knob('width', 755, 390)}{knob('rate', 880, 390)}{knob('mix', 1005, 390)}
    </>;
  } else if (t === 'leslie') {
    const y = 370 - unit('rate') * 210;
    body = <>
      <path d="M50 120L270 95L320 130V450L75 465L50 445Z" fill="#b98a58" stroke="#6b3d22" strokeWidth={8} />
      <circle cx={168} cy={215} r={92} fill="#fbf1e0" stroke="#e0c9a0" strokeWidth={8} /><circle cx={180} cy={222} r={24} fill="#6b3d22" />
      {[0, 1, 2].map((i) => <circle key={i} cx={170} cy={218} r={106 + i * 9} fill="none" stroke={c} strokeWidth={2} strokeDasharray="90 60" opacity={0.6}><animateTransform attributeName="transform" type="rotate" from={`${i * 120} 170 218`} to={`${i * 120 + 360} 170 218`} dur={`${1 / p.rate}s`} repeatCount="indefinite" /></circle>)}
      <T x={400} y={125} s={15} c={INK}>SPEED</T>
      <g {...hit('rate')}>
        <rect x={350} y={140} width={100} height={260} fill="transparent" /><rect x={392} y={150} width={16} height={230} rx={8} fill="#5a3a22" />
        <circle cx={400} cy={y} r={27} fill="url(#gold)" stroke="#8a6228" strokeWidth={3} />
      </g>
      <T x={400} y={425} s={13} c={INK}>SLOW • CHORALE • FAST</T>
      {knob('rate', 540, 270)}{knob('drive', 675, 270)}{knob('balance', 810, 270)}{knob('mix', 945, 270)}
    </>;
  } else if (t === 'ring-mod') {
    const px = 50 + (Math.log(p.freq / 20) / Math.log(1000)) * 620;
    const d = path(150, (u) => [50 + u * 620, 300 - 200 * Math.exp(-(((50 + u * 620 - px) / 120) ** 2))]);
    body = <>
      {box(40, 65, 640, 250)}
      {[0, 2].map((k) => <path key={k} d={path(80, (u) => [50 + u * 620, 200 + Math.sin(u * 11 + k * 1.6) * 60])} fill="none" stroke={c} opacity={0.25} />)}
      {fill(d, 300, 50, 670)}<circle cx={px} cy={100} r={11} fill={c} />
      <T x={60} y={95} a="start" s={15} c={INK}>CARRIER × MODULATOR</T>
      {[830, 920].map((x) => <circle key={x} cx={x} cy={185} r={95} fill="none" stroke="url(#gold)" strokeWidth={18} />)}
      {knob('freq', 120, 405)}<T x={405} y={355} s={15} c={INK}>WAVEFORM</T>{choice(240, 375, 90, 80, 4)}{knob('tone', 720, 405)}{knob('mix', 900, 405)}
    </>;
  } else if (t === 'tz-flanger') {
    const ms = Math.max(0.1, Math.abs(p.manual * (1 - p.depth / 100) + (p.depth / 100) * 2.5));
    const d = path(300, (u) => {
      const f = 20 * Math.pow(1000, u);
      const mag = Math.hypot(1 + Math.cos((2 * Math.PI * f * ms) / 1000), Math.sin((2 * Math.PI * f * ms) / 1000)) / 2;
      return [60 + u * 760, 95 - Math.max(-36, 20 * Math.log10(mag + 1e-3)) * 5.5];
    });
    body = <>
      {box(40, 65, 800, 250)}{fill(d, 300, 60, 820)}<T x={60} y={88} a="start" s={14} c={INK}>COMB FILTER • THRU ZERO</T>
      {[[910, 180, 55], [1010, 120, 68]].map(([x, y, r]) => (
        <g key={x}><circle cx={x} cy={y} r={r} fill="#dfe7f5" stroke="#8aa0c0" strokeWidth={3} />
          {[0, 90, 180, 270].map((a) => <path key={a} d={`M${x} ${y}L${at(x, y, r - 9, a + 20)}A${r - 9} ${r - 9} 0 0 1 ${at(x, y, r - 9, a + 65)}Z`} fill="#10295a" />)}</g>
      ))}
      {['rate', 'depth', 'feedback', 'manual', 'mix'].map((k, i) => knob(k, 130 + i * 190, 405))}
    </>;
  } else {
    const kind = ['sine', 'triangle', 'square', 'saw', 'random'][p.mode], k = 1 + p.shape / 8;
    const env = (u: number) => Math.tanh(wave(kind, u * 2) * k) / Math.tanh(k);
    body = <>
      {box(40, 65, 1020, 240)}
      {Array.from({ length: 160 }, (_, i) => { const h = (1 - (p.depth / 200) * (1 - env(i / 160))) * 75 * Math.abs(Math.sin(i * 0.9)); return <path key={i} d={`M${60 + i * 6.1} ${185 - h}V${185 + h}`} stroke={c} strokeWidth={2} opacity={0.55} />; })}
      <path d={path(240, (u) => [60 + u * 975, 185 - env(u) * p.depth])} fill="none" stroke={c} strokeWidth={5} />
      <T x={1030} y={95} a="end" c={c}>{`LFO ${fmt('rate')}`}</T>
      <T x={50} y={340} a="start" s={15} c={INK}>WAVEFORM</T>{choice(40, 355, 110, 110, 5)}
      {['rate', 'depth', 'mix'].map((name, i) => {
        const x = 650 + i * 100, y = 440 - unit(name) * 80;
        return (
          <g key={name} {...hit(name)}>
            <rect x={x - 45} y={325} width={90} height={165} rx={20} fill="#ffffffb0" /><T x={x} y={345} s={14} c={INK}>{ctl(name)[1]}</T>
            <path d={`M${x} 360V440`} stroke="#dde5e0" strokeWidth={14} strokeLinecap="round" /><path d={`M${x} ${y}V440`} stroke={c} strokeWidth={14} strokeLinecap="round" />
            <circle cx={x} cy={y} r={18} fill="url(#cap)" stroke={c} strokeWidth={4} /><T x={x} y={480} s={15} c={c} b>{fmt(name)}</T>
          </g>
        );
      })}
      {knob('shape', 990, 405)}
    </>;
  }
  return (
    <svg viewBox="0 0 1100 500" direction="ltr" style={{ width: '100%', height: full ? '100%' : 'auto', display: 'block', userSelect: 'none', touchAction: full ? 'none' : 'auto', background: '#f5f1ef', border: `3px solid ${c}55`, borderRadius: 26 }}>
      <defs>
        <radialGradient id="cap" cx="0.4" cy="0.3"><stop offset="0" stopColor="#fff" /><stop offset="1" stopColor="#ddd5d3" /></radialGradient>
        <radialGradient id="ball" cx="0.35" cy="0.3"><stop offset="0" stopColor="#fff" /><stop offset="0.45" stopColor={c} /><stop offset="1" stopColor={c} /></radialGradient>
        <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#f6dcae" /><stop offset="0.5" stopColor="#b9743f" /><stop offset="1" stopColor="#ecc69a" /></linearGradient>
      </defs>
      <circle cx={40} cy={32} r={8} fill={c} /><T x={60} y={38} a="start" c={INK} b>{spec.name.toUpperCase()}</T>
      <T x={955} y={38} a="end" s={15} c={c}>CARRASCO AUDIO</T>
      <g style={{ cursor: 'pointer' }} onClick={() => onChange({ ...effect, enabled: !effect.enabled })}>
        <rect x={975} y={12} width={90} height={36} rx={18} fill={effect.enabled ? c : '#ccc'} /><T x={1020} y={36} c="#fff" b>{effect.enabled ? 'ON' : 'OFF'}</T>
      </g>
      {body}
    </svg>
  );
}
