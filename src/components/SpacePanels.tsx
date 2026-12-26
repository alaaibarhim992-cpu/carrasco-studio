import React from 'react';
import { EffectInstance } from '../core/types';
import { SPACE, spaceParams } from '../core/spaceDsp';
import { drag, T, useLive } from './FilterPanels';

const rnd = (i: number) => Math.abs(Math.sin(i * 91.7) * 43758.5) % 1;
const at = (x: number, y: number, r: number, deg: number) => `${x + r * Math.sin((deg * Math.PI) / 180)} ${y - r * Math.cos((deg * Math.PI) / 180)}`;

export function SpacePanel({ effect, onParams, onChange, full }: {
  effect: EffectInstance; onParams: (p: Record<string, number>) => void; onChange: (fx: EffectInstance) => void; full?: boolean;
}) {
  const t = effect.type as string, spec = SPACE[t], c = spec.color, amb = t === 'ambience';
  const [live, set] = useLive(effect.params, onParams);
  const p = spaceParams(t, live);

  const knobs = spec.knobs.map(([k, label, min, max, , unit], i) => {
    const x = 120 + i * 215, y = 385, log = min >= 30;
    const u = Math.max(0, Math.min(1, log ? Math.log(p[k] / min) / Math.log(max / min) : (p[k] - min) / (max - min)));
    const deg = -135 + u * 270;
    const arc = (to: number) => `M${at(x, y, 50, -135)}A50 50 0 ${to > 45 ? 1 : 0} 1 ${at(x, y, 50, to)}`;
    const text = unit === 'Hz' ? `${(p[k] / 1000).toFixed(1)} kHz` : `${unit === 's' ? p[k].toFixed(1) : Math.round(p[k])} ${unit}`;
    return (
      <g key={k} data-drag style={{ touchAction: 'none', cursor: 'ns-resize' }} onPointerDown={(e) => drag(e, p[k], min, max, (v) => set({ [k]: v }), log)}>
        <circle cx={x} cy={y} r={62} fill="transparent" />
        <path d={arc(135)} fill="none" stroke="#23233a" strokeWidth={7} />
        <path d={arc(Math.max(-134, deg))} fill="none" stroke={c} strokeWidth={7} strokeLinecap="round" />
        <circle cx={x} cy={y} r={38} fill={amb ? 'url(#orb)' : '#12141c'} stroke="url(#chrome)" strokeWidth={6} />
        <path d={`M${at(x, y, 8, deg)}L${at(x, y, 32, deg)}`} stroke={amb ? '#fff' : c} strokeWidth={4} strokeLinecap="round" />
        <T x={x} y={462} s={15}>{label}</T><T x={x} y={488} s={20} c={c}>{text}</T>
      </g>
    );
  });

  let art: React.ReactNode;
  if (amb) {
    const wide = 0.55 + p.size / 220, rings = Math.round(6 + p.decay * 2);
    art = <>
      {Array.from({ length: 90 }, (_, i) => <circle key={i} cx={20 + rnd(i) * 1060} cy={60 + rnd(i + 5) * 190} r={rnd(i + 9) * 1.8} fill="#cfc8ff" opacity={0.6} />)}
      {Array.from({ length: rings }, (_, i) => <ellipse key={i} cx={550} cy={262} rx={(i + 1) * (430 / rings) * wide} ry={(i + 1) * (62 / rings)} fill="none" stroke={c} strokeWidth={2} opacity={(1 - i / rings) * (1 - p.damping / 200) + 0.1} />)}
      {[1, 0.78, 0.52, 0.24].map((k) => <path key={k} d={`M${550 - 440 * wide} 265C${550 - 440 * wide * k} ${-20} ${550 + 440 * wide * k} ${-20} ${550 + 440 * wide} 265`} fill="none" stroke="url(#chrome)" strokeWidth={5} opacity={0.85} />)}
      <ellipse cx={550} cy={266} rx={455 * wide} ry={66} fill="none" stroke="url(#chrome)" strokeWidth={5} />
      <circle cx={550} cy={262} r={9} fill="#fff"><animate attributeName="r" values="6;16;6" dur={`${p.decay}s`} repeatCount="indefinite" /></circle>
    </>;
  } else {
    const px = (ms: number) => 70 + ms * 0.9;
    art = <>
      <rect x={30} y={62} width={1040} height={260} rx={16} fill="#07140f" stroke="url(#chrome)" strokeWidth={3} />
      {[0, 125, 250, 500].map((ms) => <g key={ms}><line x1={px(ms)} x2={px(ms)} y1={80} y2={290} stroke="#2a4a38" strokeDasharray="4 5" /><T x={px(ms)} y={312} s={14}>{`${ms} ms`}</T></g>)}
      {Array.from({ length: 10 }, (_, n) => {
        const x = px(p.time * n), h = 100 * Math.pow(p.feedback / 100, n);
        return x < 800 && h > 2 ? Array.from({ length: 13 }, (_, i) => {
          const a = h * (1 - Math.abs(i - 6) / 8) * (0.5 + rnd(i) * 0.5);
          return <path key={`${n}-${i}`} d={`M${x - 24 + i * 4} ${185 - a}V${185 + a}`} stroke={n ? '#3ddc8a' : c} strokeWidth={2} />;
        }) : null;
      })}
      <path d="M850 240L990 120A48 48 0 0 1 1035 195L895 290A55 55 0 0 1 850 240Z" fill="none" stroke="#3ddc8a" strokeWidth={6} />
      {[[890, 235, 52], [1005, 150, 38]].map(([x, y, r]) => (
        <g key={x}>
          <circle cx={x} cy={y} r={r} fill="#111" stroke="url(#chrome)" strokeWidth={6} />
          <g stroke={c} strokeWidth={6}>{[0, 60, 120].map((a) => <path key={a} d={`M${at(x, y, r - 8, a)}L${at(x, y, r - 8, a + 180)}`} />)}
            <animateTransform attributeName="transform" type="rotate" from={`0 ${x} ${y}`} to={`360 ${x} ${y}`} dur={`${Math.max(0.6, p.time / 180)}s`} repeatCount="indefinite" /></g>
          <circle cx={x} cy={y} r={10} fill="#3ddc8a" />
        </g>
      ))}
    </>;
  }
  return (
    <svg viewBox="0 0 1100 500" direction="ltr" style={{ width: '100%', height: full ? '100%' : 'auto', display: 'block', userSelect: 'none', touchAction: full ? 'none' : 'auto', background: amb ? '#08061c' : '#0c0e14', border: `3px solid ${c}`, borderRadius: 22 }}>
      <defs>
        <radialGradient id="orb" cx="0.35" cy="0.3"><stop offset="0" stopColor="#b9b0ff" /><stop offset="0.4" stopColor="#32269a" /><stop offset="1" stopColor="#0a0730" /></radialGradient>
        <linearGradient id="chrome" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff" /><stop offset="0.35" stopColor="#555a70" /><stop offset="0.65" stopColor={c} /><stop offset="1" stopColor="#c8ccd8" /></linearGradient>
      </defs>
      {art}
      <T x={40} y={40} a="start" b>{spec.name.toUpperCase()}</T>
      <T x={955} y={40} a="end" s={15} c={c}>CARRASCO AUDIO</T>
      <g style={{ cursor: 'pointer' }} onClick={() => onChange({ ...effect, enabled: !effect.enabled })}>
        <rect x={975} y={14} width={90} height={36} rx={18} fill="#1b1b28" stroke="#666" /><T x={1020} y={38} c={effect.enabled ? c : '#777'}>{effect.enabled ? '● ON' : 'OFF'}</T>
      </g>
      {knobs}
    </svg>
  );
}
