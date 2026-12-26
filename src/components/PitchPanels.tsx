import React from 'react';
import { EffectInstance } from '../core/types';
import { PITCH, pitchParams, WAVES } from '../core/pitchDsp';
import { drag, T, useLive } from './FilterPanels';

const path = (n: number, at: (u: number) => [number, number]) => Array.from({ length: n + 1 }, (_, i) => `${i ? 'L' : 'M'}${at(i / n).join(' ')}`).join('');
const at = (x: number, y: number, r: number, deg: number) => `${x + r * Math.sin((deg * Math.PI) / 180)} ${y - r * Math.cos((deg * Math.PI) / 180)}`;
const GOLD = '#e8bd7a', VIOLET = '#a678ff', TEAL = '#4fd8cf', ROSE = '#e064b0';
const COLORS = [VIOLET, TEAL, GOLD, ROSE, GOLD];
const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function PitchPanel({ effect, onParams, onChange, full }: {
  effect: EffectInstance; onParams: (p: Record<string, number>) => void; onChange: (fx: EffectInstance) => void; full?: boolean;
}) {
  const t = effect.type as string, spec = PITCH[t];
  const [live, set] = useLive(effect.params, onParams);
  const p = pitchParams(t, live);
  const harm = t === 'harmonizer';
  const wave = (y: number, amp: number, f: number, color: string, shift = 0) => (
    <g key={`${y}${color}`} fill="none" stroke={color}>{[10, 3].map((w) => <path key={w} strokeWidth={w} opacity={w > 4 ? 0.18 : 1} d={path(160, (u) => [60 + u * 980, y + Math.sin(u * f + shift) * amp * Math.sin(u * Math.PI)])} />)}</g>
  );
  const button = (x: number, y: number, w: number, h: number, label: string, on: boolean, click: () => void, color = GOLD) => (
    <g key={label} style={{ cursor: 'pointer' }} onClick={click}>
      <rect x={x} y={y} width={w} height={h} rx={10} fill={on ? `${color}33` : '#15121f'} stroke={on ? color : '#4a4260'} strokeWidth={2} />
      <T x={x + w / 2} y={y + h / 2 + 5} s={14} c={on ? color : '#cfc8dd'} b={on}>{label}</T>
    </g>
  );

  let art: React.ReactNode;
  if (t === 'detune') {
    art = <>{wave(185, 60, 17, GOLD)}{wave(185, 60, 17 + p.fine / 25, TEAL, 0.6)}{wave(185, 55, 17 - p.fine / 25, VIOLET, -0.6)}</>;
  } else if (harm) {
    art = <>{wave(105, 24, 14, GOLD)}{wave(185, 26, 14 * Math.pow(2, p.v1 / 24), VIOLET)}{wave(262, 26, 14 * Math.pow(2, p.v2 / 24), TEAL)}
      <T x={60} y={82} a="start" s={14} c={GOLD}>INPUT</T><T x={60} y={162} a="start" s={14} c={VIOLET}>VOICE 1</T><T x={60} y={240} a="start" s={14} c={TEAL}>VOICE 2</T></>;
  } else if (t === 'repsycho') {
    art = <>{[0, -3, -7, -12].map((s, i) => {
      const x = 70 + i * 245, st = Math.round(p.tune + (p.mode ? s : 0));
      return <g key={s}>
        {Array.from({ length: 40 }, (_, k) => { const h = 75 * Math.exp(-k / (3 + p.decay / 25)) * (0.35 + Math.abs(Math.sin(k * 7.3))); return <path key={k} d={`M${x + 20 + k * 5} ${150 - h}V${150 + h}`} stroke={COLORS[[2, 3, 0, 1][i]]} strokeWidth={3} />; })}
        <rect x={x + 50} y={250} width={120} height={46} rx={8} fill="#1c1530" stroke={COLORS[[2, 3, 0, 1][i]]} /><T x={x + 110} y={280} c="#fff">{`${st > 0 ? '+' : ''}${st} st`}</T>
      </g>;
    })}</>;
  } else if (t === 'shepard') {
    art = <>{wave(185, 45, 22, VIOLET)}{wave(185, 30, 13, TEAL, 2)}
      {Array.from({ length: 36 }, (_, i) => { const a = i * 20, r = 40 + i * 2.6; return <path key={i} d={`M${at(330, 185, r, a)}A${r} ${r} 0 0 1 ${at(330, 185, r, a + 18)}`} fill="none" stroke={COLORS[Math.floor(i / 12) % 3]} strokeWidth={18} opacity={0.4 + i / 60} />; })}
      <g><circle cx={330} cy={185} r={10} fill={GOLD} /><animateTransform attributeName="transform" type="rotate" from="0 330 185" to={`${p.mode ? -360 : 360} 330 185`} dur={`${1 / p.rate}s`} repeatCount="indefinite" /></g></>;
  } else if (t === 'sub-bass') {
    art = <>{wave(215, 60, 19 * Math.pow(2, p.tune / 24), VIOLET)}{wave(95, 12, 190, '#888')}</>;
  } else {
    art = <>{wave(185, 70, 11, TEAL)}{wave(185, 55, 11 * Math.pow(2, p.tune / 24), VIOLET, p.glide / 60)}{wave(185, 40, 16, GOLD, 3)}</>;
  }
  const count = spec.knobs.length, left = harm ? 300 : 40, step = (1060 - left) / count;
  return (
    <svg viewBox="0 0 1100 520" direction="ltr" style={{ width: '100%', height: full ? '100%' : 'auto', display: 'block', userSelect: 'none', touchAction: full ? 'none' : 'auto', background: '#0c0a14', border: `3px solid ${GOLD}`, borderRadius: 18 }}>
      <text x={34} y={46} fontSize={34} fontStyle="italic" fontFamily="serif" fill={GOLD}>{spec.name}</text>
      <g style={{ cursor: 'pointer' }} onClick={() => onChange({ ...effect, enabled: !effect.enabled })}>
        <circle cx={1060} cy={32} r={21} fill="#15121f" stroke={effect.enabled ? GOLD : '#555'} strokeWidth={3} /><T x={1060} y={39} c={effect.enabled ? GOLD : '#666'}>⏻</T>
      </g>
      <rect x={34} y={62} width={1032} height={250} rx={16} fill="#100c1f" stroke="#6b573a" />
      {art}
      {harm
        ? spec.modes.map((m, i) => button(310 + (i % 5) * 112, 10 + Math.floor(i / 5) * 26, 106, 23, m, p.mode === i, () => set({ mode: i })))
        : t === 'sub-bass'
          ? spec.modes.map((m, i) => button(590 + i * 116, 76, 108, 50, m, p.mode === i, () => set({ mode: i }), COLORS[[2, 0, 0, 1][i]]))
          : spec.modes.map((m, i) => button(t === 'detune' ? 620 + i * 86 : 560 + i * 130, 14, t === 'detune' ? 80 : 122, 36, m, p.mode === i, () => set({ mode: i }), VIOLET))}
      {t === 'sub-bass' && button(330, 14, 150, 36, `TYPE: ${WAVES[p.wave]}`, true, () => set({ wave: (p.wave + 1) % 4 }))}
      {harm && <g>
        {KEYS.map((k, i) => { const [x, y] = at(155, 410, 80, i * 30).split(' ').map(Number); return <g key={k} style={{ cursor: 'pointer' }} onClick={() => set({ key: i })}><circle cx={x} cy={y} r={19} fill={p.key === i ? GOLD : '#1c1530'} /><T x={x} y={y + 5} s={14} c={p.key === i ? '#111' : '#ddd'}>{k}</T></g>; })}
        <T x={155} y={418} s={30} c={VIOLET} b>{KEYS[p.key]}</T>
      </g>}
      {spec.knobs.map(([k, label, min, max, , unit], i) => {
        const x = left + step * (i + 0.5), y = 408, color = COLORS[i];
        const u = Math.max(0, Math.min(1, (p[k] - min) / (max - min))), deg = -135 + u * 270;
        const arc = (to: number) => `M${at(x, y, 52, -135)}A52 52 0 ${to > 45 ? 1 : 0} 1 ${at(x, y, 52, to)}`;
        return (
          <g key={k} data-drag style={{ touchAction: 'none', cursor: 'ns-resize' }} onPointerDown={(e) => drag(e, p[k], min, max, (v) => set({ [k]: v }))}>
            <T x={x} y={338} s={15} c="#f0e6d0">{label}</T>
            <circle cx={x} cy={y} r={62} fill="transparent" />
            <path d={arc(135)} fill="none" stroke="#2a2340" strokeWidth={8} />
            <path d={arc(Math.max(-134, deg))} fill="none" stroke={color} strokeWidth={8} strokeLinecap="round" />
            <circle cx={x} cy={y} r={40} fill="#07060c" stroke={GOLD} strokeWidth={4} />
            <path d={`M${at(x, y, 14, deg)}L${at(x, y, 36, deg)}`} stroke="#fff" strokeWidth={5} strokeLinecap="round" />
            <rect x={x - 62} y={474} width={124} height={34} rx={12} fill="#15121f" stroke={color} />
            <T x={x} y={498} s={17} c={color}>{`${Math.round(p[k] * 10) / 10} ${unit}`}</T>
          </g>
        );
      })}
    </svg>
  );
}
