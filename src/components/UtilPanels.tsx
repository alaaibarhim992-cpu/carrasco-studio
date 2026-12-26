import React from 'react';
import { EffectInstance } from '../core/types';
import { tube, UTIL, utilParams } from '../core/utilDsp';
import { drag, T, useLive } from './FilterPanels';

const path = (n: number, at: (u: number) => [number, number]) => Array.from({ length: n + 1 }, (_, i) => `${i ? 'L' : 'M'}${at(i / n).join(' ')}`).join('');
const at = (x: number, y: number, r: number, deg: number) => `${x + r * Math.sin((deg * Math.PI) / 180)} ${y - r * Math.cos((deg * Math.PI) / 180)}`;
const OPTIONS: Record<string, string[]> = { slope: ['6 dB', '12 dB', '18 dB'], pad: ['PAD 0 dB', 'PAD -20 dB'], tube: ['TRIODE', 'PENTODE'], solo: ['SOLO OFF', 'LOW', 'MID', 'HIGH'], invert: ['0°', '180°'], two: ['3-BAND', '2-BAND'] };

export function UtilPanel({ effect, onParams, onChange, full }: {
  effect: EffectInstance; onParams: (p: Record<string, number>) => void; onChange: (fx: EffectInstance) => void; full?: boolean;
}) {
  const t = effect.type as string, spec = UTIL[t];
  const [live, set] = useLive(effect.params, onParams);
  const p = utilParams(t, live);
  const dark = t === 'splitter', vintage = t === 'dc-offset' || t === 'simple-amp';
  const ink = dark ? '#e6e8ec' : '#2c261e', bg = dark ? '#2a2d31' : vintage ? '#e9e0c9' : '#eef0f2';
  const colors = ['#4fd6ff', '#ffc94a', '#c77dff', '#5cff8a'];

  const scope = (x: number, y: number, w: number, h: number) => <rect x={x} y={y} width={w} height={h} rx={14} fill={t === 'simple-amp' ? '#231008' : t === 'dc-offset' ? '#10261c' : '#1d2126'} stroke="url(#brass)" strokeWidth={6} />;
  const meter = (x: number, db: number, label: string) => (
    <g>
      <circle cx={x} cy={185} r={118} fill="#1c1a18" /><circle cx={x} cy={185} r={100} fill="#f6e7bd" />
      <path d={`M${at(x, 215, 95, -48)}A95 95 0 0 1 ${at(x, 215, 95, 48)}`} fill="none" stroke="#333" strokeWidth={3} />
      <path d={`M${at(x, 215, 95, 22)}A95 95 0 0 1 ${at(x, 215, 95, 48)}`} fill="none" stroke="#c22" strokeWidth={7} />
      <path d={`M${x} 225L${at(x, 225, 100, Math.max(-48, Math.min(48, db * 2.4)))}`} stroke="#111" strokeWidth={4} />
      <T x={x} y={255} s={14} c="#222" b>{label}</T>
    </g>
  );

  let art: React.ReactNode;
  if (t === 'dc-offset') {
    const wave = (off: number, amp: number) => path(200, (u) => [60 + u * 600, 185 - off - Math.sin(u * Math.PI * 8) * amp]);
    art = <>
      {scope(40, 65, 640, 240)}
      {[105, 145, 185, 225, 265].map((y) => <line key={y} x1={60} x2={660} y1={y} y2={y} stroke="#2e5a45" />)}
      <path d={wave(p.trim / 3, 90)} fill="none" stroke="#d8d860" strokeWidth={2} />
      <path d={wave(0, 65 * Math.min(1, p.mix / 100 + 0.3))} fill="none" stroke="#6cffab" strokeWidth={4} />
      <circle cx={890} cy={185} r={118} fill="#10261c" stroke="url(#brass)" strokeWidth={8} />
      <path d={path(200, (u) => [890 + Math.sin(u * 2 * Math.PI) * 70, 185 - Math.sin(u * 2 * Math.PI + (p.phase * Math.PI) / 180) * 70])} fill="none" stroke="#6cffab" strokeWidth={3} />
    </>;
  } else if (t === 'simple-amp') {
    art = <>
      {meter(165, p.input - (p.pad ? 20 : 0), 'INPUT')}{meter(935, p.output + p.drive, 'OUTPUT')}
      {scope(335, 65, 430, 240)}
      <rect x={365} y={105} width={70} height={160} rx={35} fill="#ff8a3022" stroke="#d9a070" strokeWidth={3} />
      {[140, 215].map((y) => <circle key={y} cx={400} cy={y} r={6 + p.drive} fill="#ffb050" />)}
      {Array.from({ length: 9 }, (_, i) => <rect key={i} x={470 + i * 30} y={285 - (170 * p.drive) / 10 / (1 + i * 0.35)} width={20} height={(170 * p.drive) / 10 / (1 + i * 0.35)} fill="#e0582a" opacity={0.7} />)}
      <path d={path(100, (u) => [470 + u * 265, 185 - tube(p, u * 2 - 1) * 110])} fill="none" stroke="#ffd27a" strokeWidth={5} />
    </>;
  } else if (t === 'splitter') {
    const X = (f: number) => 60 + (Math.log(f / 20) / Math.log(1000)) * 960;
    const cuts = p.two ? [20, p.low, 20000] : [20, p.low, p.high, 20000];
    art = <>
      {scope(40, 65, 1020, 240)}
      {cuts.slice(0, -1).map((lo, i) => {
        const hi = cuts[i + 1], col = colors[p.two && i ? 1 : [0, 2, 1][i]], muted = p.solo && p.solo !== i + 1;
        const d = path(120, (u) => {
          const f = 20 * Math.pow(1000, u);
          const mag = (i ? 1 / (1 + Math.pow(lo / f, 4)) : 1) * (i < cuts.length - 2 ? 1 / (1 + Math.pow(f / hi, 4)) : 1);
          return [X(f), 285 - mag * 160];
        });
        return <g key={i} opacity={muted ? 0.2 : 1}><path d={`${d}L1020 285L60 285Z`} fill={col} fillOpacity={0.12} /><path d={d} fill="none" stroke={col} strokeWidth={4} /></g>;
      })}
      {cuts.slice(1, -1).map((f) => <g key={f}><line x1={X(f)} x2={X(f)} y1={80} y2={285} stroke="#fff6" strokeDasharray="6 5" /><T x={X(f)} y={98} s={15} c="#fff">{`${Math.round(f)} Hz`}</T></g>)}
    </>;
  } else {
    const w = p.mono ? 0 : p.width / 100, shift = p.pan / 100;
    art = <>
      {scope(40, 65, 320, 240)}
      <path d="M80 85L320 285M320 85L80 285M200 75V295M50 185H350" stroke="#667" />
      {[0, 1, 2, 3].map((i) => <ellipse key={i} cx={200 + shift * 80} cy={185} rx={Math.max(2, (20 + i * 9) * w)} ry={95 - i * 9} fill="none" stroke="#e8e27a" opacity={0.7} transform={`rotate(${25 + shift * 30 + i * 4} 200 185)`} />)}
      {scope(390, 65, 670, 240)}
      {[['MID', p.ms > 0 ? 1 - p.ms / 100 : 1], ['SIDE', (p.ms < 0 ? 1 + p.ms / 100 : 1) * w / 2], ['OUT', p.mute ? 0 : Math.min(1, Math.pow(10, p.output / 40) * 0.6)]].map(([name, v], i) => (
        <g key={name}><T x={420} y={130 + i * 65} a="start" c="#dde">{name}</T><rect x={490} y={112 + i * 65} width={540} height={24} fill="#333a" /><rect x={490} y={112 + i * 65} width={540 * Number(v)} height={24} fill="#b9c4cc" /></g>
      ))}
    </>;
  }
  const step = 1020 / spec.knobs.length;
  return (
    <svg viewBox="0 0 1100 520" direction="ltr" style={{ width: '100%', height: full ? '100%' : 'auto', display: 'block', userSelect: 'none', touchAction: full ? 'none' : 'auto', background: bg, border: `4px solid ${vintage ? '#7a5332' : '#8c9298'}`, borderRadius: 16 }}>
      <defs>
        <radialGradient id="knob" cx="0.4" cy="0.3"><stop offset="0" stopColor={t === 'dc-offset' ? '#776' : '#fff'} /><stop offset="1" stopColor={t === 'dc-offset' ? '#1c1a17' : t === 'simple-amp' ? '#a88a50' : '#9aa0a8'} /></radialGradient>
        <linearGradient id="brass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#e8d6a8" /><stop offset="0.5" stopColor="#7d6a45" /><stop offset="1" stopColor="#c9b785" /></linearGradient>
      </defs>
      <T x={40} y={40} a="start" c={ink} b>{spec.name.toUpperCase()}</T>
      <T x={950} y={40} a="end" s={15} c={ink}>CARRASCO AUDIO LABS</T>
      <g style={{ cursor: 'pointer' }} onClick={() => onChange({ ...effect, enabled: !effect.enabled })}>
        <rect x={970} y={14} width={95} height={36} rx={18} fill="#222" /><T x={1017} y={38} c={effect.enabled ? '#ffc25a' : '#777'}>{effect.enabled ? '● ON' : 'OFF'}</T>
      </g>
      {art}
      {spec.knobs.map(([k, label, min, max], i) => {
        const x = 40 + step * (i + 0.5), y = 390, log = k === 'low' || k === 'high';
        const u = Math.max(0, Math.min(1, log ? Math.log(p[k] / min) / Math.log(max / min) : (p[k] - min) / (max - min)));
        const deg = -135 + u * 270, col = dark ? colors[i] : ink;
        return (
          <g key={k} data-drag style={{ touchAction: 'none', cursor: 'ns-resize' }} onPointerDown={(e) => drag(e, p[k], min, max, (v) => set({ [k]: v }), log)}>
            <T x={x} y={326} s={14} c={ink} b>{label}</T>
            <circle cx={x} cy={y} r={56} fill="transparent" />
            {Array.from({ length: 11 }, (_, n) => <path key={n} d={`M${at(x, y, 42, -135 + n * 27)}L${at(x, y, 50, -135 + n * 27)}`} stroke={-135 + n * 27 <= deg && dark ? col : ink} strokeWidth={2} />)}
            <circle cx={x} cy={y} r={36} fill="url(#knob)" stroke="#3338" strokeWidth={3} />
            <path d={`M${at(x, y, 10, deg)}L${at(x, y, 33, deg)}`} stroke={dark ? col : t === 'dc-offset' ? '#fff' : '#222'} strokeWidth={5} strokeLinecap="round" />
            <T x={x} y={465} s={19} c={col} b>{`${Math.round(p[k] * 10) / 10}`}</T>
          </g>
        );
      })}
      {spec.switches.map(([k, label, , max], i) => {
        const x = 550 + (i - (spec.switches.length - 1) / 2) * 190, on = p[k] > 0.5;
        const text = OPTIONS[k] && !(t === 'utility') ? OPTIONS[k][Math.round(p[k])] : label;
        return (
          <g key={k} style={{ cursor: 'pointer' }} onClick={() => set({ [k]: (Math.round(p[k]) + 1) % (max + 1) })}>
            <rect x={x - 85} y={478} width={170} height={36} rx={8} fill={on ? '#e8a33a' : dark ? '#41454b' : '#d6d0c0'} stroke="#555" />
            <T x={x} y={502} s={15} c={on ? '#111' : ink} b>{text}</T>
          </g>
        );
      })}
    </svg>
  );
}
