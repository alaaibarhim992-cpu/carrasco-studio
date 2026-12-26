import React from 'react';
import { EffectInstance } from '../core/types';
import { LOFI, lofiParams } from '../core/lofiDsp';
import { drag, T, useLive } from './FilterPanels';

const path = (n: number, at: (u: number) => [number, number]) => Array.from({ length: n + 1 }, (_, i) => `${i ? 'L' : 'M'}${at(i / n).join(' ')}`).join('');
const rnd = (i: number) => Math.abs(Math.sin(i * 91.7) * 43758.5) % 1;
const at = (x: number, y: number, r: number, deg: number) => `${x + r * Math.sin((deg * Math.PI) / 180)} ${y - r * Math.cos((deg * Math.PI) / 180)}`;

function Dial({ x, y, t, c, v, min, max, on }: { x: number; y: number; t: string; c: string; v: number; min: number; max: number; on: (v: number) => void }) {
  const log = min >= 300;
  const u = Math.max(0, Math.min(1, log ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min)));
  const deg = -135 + u * 270;
  const arc = (to: number) => `M${at(x, y, 44, -135)}A44 44 0 ${to > 45 ? 1 : 0} 1 ${at(x, y, 44, to)}`;
  const star = (n: number, a: number, b: number) => Array.from({ length: n }, (_, i) => at(x, y, i % 2 ? b : a, deg + (i * 360) / n)).join(' ');
  const tick = <path d={`M${at(x, y, t === 'hx-bitcrusher' ? -24 : 8, deg)}L${at(x, y, 28, deg)}`} stroke={c} strokeWidth={5} strokeLinecap="round" />;
  return (
    <g data-drag style={{ touchAction: 'none', cursor: 'ns-resize' }} onPointerDown={(e) => drag(e, v, min, max, on, log)}>
      <circle cx={x} cy={y} r={54} fill="transparent" />
      <path d={arc(135)} fill="none" stroke="#2a2a30" strokeWidth={6} />
      <path d={arc(Math.max(-134, deg))} fill="none" stroke={c} strokeWidth={t === 'dither' ? 14 : 6} strokeDasharray={t === 'bitcrusher' ? '9 3' : undefined} />
      {t === 'bitcrusher' ? <path d={`M${x - 20} ${y - 34}h40v7h8v7h7v40h-7v7h-8v7h-40v-7h-8v-7h-7v-40h7v-7h8Z`} fill="#17171b" stroke="#444" />
        : t === 'degrade' ? <><polygon points={star(16, 38, 22)} fill="#8a5a2c" stroke={c} /><circle cx={x} cy={y} r={15} fill="#151008" stroke={c} /></>
          : <circle cx={x} cy={y} r={33} fill="#17171b" stroke="#555" strokeWidth={2} />}
      {t === 'decimator' && <polygon points={`${x},${y - 30} ${x + 27},${y + 17} ${x - 27},${y + 17}`} fill="#4a4a50" />}
      {t === 'vinyl' && [26, 20, 14].map((r) => <circle key={r} cx={x} cy={y} r={r} fill="none" stroke="#333" />)}
      {t === 'vinyl' && <circle cx={x} cy={y} r={6} fill={c} />}
      {t === 'hx-bitcrusher' && <path d={`M${at(x, y, 24, deg + 90)}L${at(x, y, -24, deg + 90)}`} stroke={c} strokeWidth={5} />}
      {tick}
    </g>
  );
}

export function LofiPanel({ effect, onParams, onChange, full }: {
  effect: EffectInstance; onParams: (p: Record<string, number>) => void; onChange: (fx: EffectInstance) => void; full?: boolean;
}) {
  const t = effect.type as string, spec = LOFI[t], c = spec.color;
  const [live, set] = useLive(effect.params, onParams);
  const p = lofiParams(t, live);
  const side = t === 'dither' || t === 'vinyl';
  const W = t === 'dither' ? 680 : t === 'vinyl' ? 560 : 1020, R = 40 + W, H = side && t === 'vinyl' ? 210 : side ? 415 : 250;
  const bits = Math.round(p.bits ?? 8), q = Math.pow(2, Math.min(bits, 7) - 1);
  const glow = (d: string, w = 4) => <g fill="none" stroke={c}><path d={d} strokeWidth={w * 3} opacity={0.18} /><path d={d} strokeWidth={w} /></g>;

  let graph: React.ReactNode;
  if (t === 'bitcrusher' || t === 'hx-bitcrusher') {
    const mid = 40 + W * 0.45, n = Math.round(t === 'bitcrusher' ? 90 / Math.sqrt(p.down) : 12 + p.rate / 800), bw = (R - mid) / n;
    graph = <>
      {glow(path(200, (u) => [40 + u * (mid - 40), 185 - Math.sin(u * Math.PI * 8) * 50]))}
      <line x1={mid} x2={mid} y1={65} y2={305} stroke={c} strokeDasharray="7 6" />
      {Array.from({ length: n }, (_, i) => {
        const v = Math.round((Math.sin(i * (40 / n) * 1.3) * 0.6 + rnd(i) * 0.5 - 0.2) * q) / q;
        return <rect key={i} x={mid + i * bw} y={185 - Math.max(0, v) * 100 - 8} width={bw + 0.5} height={Math.abs(v) * 100 + 16} fill={c} opacity={0.55 + rnd(i + 7) * 0.45} />;
      })}
      <T x={R - 15} y={90} a="end" c={c}>{t === 'bitcrusher' ? `${bits} BIT` : `${bits} BIT · ${(p.rate / 1000).toFixed(3)} kHz`}</T>
    </>;
  } else if (t === 'decimator') {
    const n = Math.round(20 + p.rate / 250);
    const pt = (u: number): [number, number] => [40 + u * W, 185 - Math.sin(u * 40) * 55 - (u > 0.2 ? (rnd(Math.round(u * n)) - 0.5) * p.alias * 1.3 : 0)];
    graph = <>{glow(path(n, pt), 3)}{Array.from({ length: 28 }, (_, i) => { const [x, y] = pt(Math.round((i / 28) * n) / n); return <circle key={i} cx={x} cy={y} r={6} fill="#111" stroke={c} strokeWidth={3} />; })}</>;
  } else if (t === 'degrade') {
    const wave = (u: number) => Math.abs(Math.sin(u * 34)) * 75 * (1 - u * 0.5);
    const rough = (u: number) => wave(u) * (1 + (rnd(Math.round(u * 300)) - 0.5) * (u * p.amount) / 40);
    graph = <>
      <path d={path(300, (u) => [40 + u * W, 185 - rough(u)]) + path(300, (u) => [40 + (1 - u) * W, 185 + rough(1 - u)]).replace('M', 'L') + 'Z'} fill={c} fillOpacity={0.6} stroke={c} />
      {Array.from({ length: Math.round(p.noise * 2.5) }, (_, i) => <circle key={i} cx={40 + W * (1 - rnd(i) * rnd(i) * 0.7)} cy={90 + rnd(i + 3) * 190} r={1 + rnd(i + 5) * 3} fill={c} />)}
      <T x={60} y={90} a="start" s={15}>CLEAN</T><T x={R - 20} y={90} a="end" s={15}>DEGRADED</T>
    </>;
  } else if (t === 'dither') {
    const stairs = path(12, (u) => [50 + u * 660, 270 - Math.round(u * 12) * 15]).replace(/L([\d.]+) ([\d.]+)/g, 'H$1V$2');
    const curve = (u: number): [number, number] => [50 + u * 660, 270 - 170 / (1 + Math.exp((0.5 - u) * 8))];
    graph = <>
      {Array.from({ length: Math.round(40 + p.amount * 4) }, (_, i) => { const [x, y] = curve(rnd(i)); return <circle key={i} cx={x} cy={y + (rnd(i + 9) - 0.5) * 80} r={1.5} fill={c} />; })}
      <path d={stairs} fill="none" stroke="#aab" strokeWidth={2} />{glow(path(80, curve))}
      {glow(path(120, (u) => [50 + u * 660, 355 + Math.exp(-Math.pow((u - 0.5) * 3.5, 2)) * p.shaping * 0.8]))}
      <T x={60} y={90} a="start" s={15}>QUANTIZED</T><T x={700} y={90} a="end" s={15} c={c}>DITHERED</T><T x={60} y={320} a="start" s={15}>NOISE SHAPING</T>
    </>;
  } else {
    graph = <>
      {glow(path(280, (u) => { const i = Math.round(u * 280); const spike = rnd(i) > 1 - p.crackle / 500 ? 60 : 8; return [40 + u * W, 165 + (rnd(i + 1) - 0.5) * 2 * spike]; }), 2)}
      <T x={60} y={90} a="start" c={c} b>CRACKLE</T><T x={60} y={112} a="start" s={14}>DUST • POP • SURFACE NOISE</T>
      <circle cx={850} cy={265} r={195} fill="#0b0a09" stroke={c} strokeWidth={4} />
      {[170, 150, 130, 110, 90].map((r) => <circle key={r} cx={850} cy={265} r={r} fill="none" stroke="#3a2f22" />)}
      <circle cx={850} cy={265} r={68} fill={c} /><T x={850} y={245} c="#221">VINYL</T><T x={850} y={232 + 75} s={13} c="#221">33⅓ RPM</T><circle cx={850} cy={265} r={8} fill="#332" />
      <circle cx={1035} cy={100} r={38} fill="#b98d55" stroke="#553" strokeWidth={5} />
      <path d="M1035 100L1010 210L915 300" fill="none" stroke="#d8c4a0" strokeWidth={11} strokeLinecap="round" /><rect x={890} y={292} width={44} height={26} rx={4} fill="#222" stroke={c} transform="rotate(-42 912 305)" />
    </>;
  }
  const spot = (i: number): [number, number] => t === 'dither' ? [800, 120 + i * 110] : t === 'vinyl' ? [110 + i * 140, 385] : [40 + (1020 / spec.knobs.length) * (i + 0.5), 405];
  return (
    <svg viewBox="0 0 1100 500" direction="ltr" style={{ width: '100%', height: full ? '100%' : 'auto', display: 'block', userSelect: 'none', touchAction: full ? 'none' : 'auto', background: '#0d0d10', border: `2px solid ${c}`, borderRadius: 22 }}>
      <circle cx={40} cy={32} r={7} fill={c} /><T x={60} y={38} a="start" b>{spec.name.toUpperCase()}</T>
      <T x={955} y={38} a="end" c={c} b>● LO-FI</T>
      <g style={{ cursor: 'pointer' }} onClick={() => onChange({ ...effect, enabled: !effect.enabled })}>
        <rect x={975} y={12} width={90} height={36} rx={18} fill="#1b1b1e" stroke="#555" /><T x={1020} y={36} c={effect.enabled ? c : '#777'}>{effect.enabled ? '● ON' : 'OFF'}</T>
      </g>
      {t !== 'vinyl' && <rect x={40} y={60} width={W} height={H} rx={10} fill="#121217" stroke="#333" />}
      {graph}
      {spec.knobs.map(([k, label, min, max, , unit], i) => {
        const [x, y] = spot(i), value = `${unit === 'bit' ? Math.round(p[k]) : Math.round(p[k] * 10) / 10} ${unit}`;
        const tx = t === 'dither' ? x + 70 : x, a = t === 'dither' ? 'start' : 'middle';
        return (
          <g key={k}>
            <T x={tx} y={t === 'dither' ? y - 8 : y - 62} a={a} s={16}>{label}</T>
            <Dial x={x} y={y} t={t} c={c} v={p[k]} min={min} max={max} on={(v) => set({ [k]: v })} />
            <T x={tx} y={t === 'dither' ? y + 20 : y + 80} a={a} s={19} c={c}>{value}</T>
          </g>
        );
      })}
    </svg>
  );
}
