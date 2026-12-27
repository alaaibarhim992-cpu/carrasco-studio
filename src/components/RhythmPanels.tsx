import React, { useEffect, useRef } from 'react';
import { EffectInstance } from '../core/types';
import { beatClock, curveDb, CYCLE_NAMES, CYCLES, LFO_SHAPES, RHYTHM, rhythmParams } from '../core/rhythmDsp';
import { drag, T, useLive } from './FilterPanels';

const path = (n: number, at: (u: number) => [number, number]) => Array.from({ length: n + 1 }, (_, i) => `${i ? 'L' : 'M'}${at(i / n).join(' ')}`).join('');
const at = (x: number, y: number, r: number, deg: number) => `${x + r * Math.sin((deg * Math.PI) / 180)} ${y - r * Math.cos((deg * Math.PI) / 180)}`;
const GOLD = '#f2c46a', CYAN = '#2fd0ff', COPPER = '#e8a98a';

export function RhythmPanel({ effect, onParams, onChange, full }: {
  effect: EffectInstance; onParams: (p: Record<string, number>) => void; onChange: (fx: EffectInstance) => void; full?: boolean;
}) {
  const t = effect.type as string, spec = RHYTHM[t], on = effect.enabled;
  const [live, set] = useLive(effect.params, onParams);
  const p = rhythmParams(t, live);
  const c = t === 'beat-repeat' ? GOLD : t === 'trance-gate' ? CYAN : COPPER;
  const cursor = useRef<SVGGElement>(null);
  const cycle = t === 'volume-shaper' ? CYCLES[p.rate | 0] : t === 'trance-gate' ? 16 * [1, 0.25, 0.125, 0.0625][Math.round(p.rate)] : 4;
  const span = t === 'volume-shaper' ? [90, 960] : [60, 980];

  // the moving marker follows the song position (only in the open window)
  useEffect(() => {
    if (!full || !on) return;
    let frame = 0;
    const tick = (ms: number) => {
      const beat = beatClock.beat() ?? (ms / 60000) * beatClock.bpm();
      const u = ((beat / cycle) % 1 + 1) % 1;
      const el = cursor.current;
      if (el) {
        if (t === 'trance-gate') el.setAttribute('transform', `translate(0 ${-Math.floor(u * 16) * 22})`);
        else if (t === 'beat-repeat') el.setAttribute('transform', `rotate(${u * 360} 550 295)`);
        else el.setAttribute('transform', `translate(${u * span[1]} 0)`);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [full, on, cycle, t]);

  const range = (k: string) => spec.knobs.find((x) => x[0] === k)!;
  const hit = (k: string, min: number, max: number) => ({
    'data-drag': true, style: { touchAction: 'none' as const, cursor: 'pointer' },
    onPointerDown: (e: React.PointerEvent) => drag(e, p[k], min, max, (v) => set({ [k]: v })),
  });
  const text = (k: string) => {
    const v = p[k], n = Math.round(v);
    if (k === 'interval') return ['1/4', '1/2', '1 BAR'][n];
    if (k === 'grid') return ['8TH', '16TH', '32ND', '64TH'][n];
    if (k === 'pitch') return `${v.toFixed(1)} st`;
    if (k === 'attack') return `${n} ms`;
    if (k === 'shape') return ['SOFT', 'PUNCH', 'SQUARE'][n];
    if (k === 'rate') return t === 'trance-gate' ? ['1/4', '1/16', '1/32', '1/64'][n] : CYCLE_NAMES[n];
    return `${n}%`;
  };
  const knob = (k: string, x: number, y: number, r: number) => {
    const [, label, min, max] = range(k);
    const deg = -135 + ((p[k] - min) / (max - min)) * 270, hex = t === 'beat-repeat';
    const poly = (radius: number, sides: number, turn: number) => Array.from({ length: sides }, (_, i) => at(x, y, radius, turn + (i * 360) / sides)).join(' ');
    return (
      <g key={k} {...hit(k, min, max)}>
        <T x={x} y={y - r - 26} s={16} c="#c9c9cf">{label}</T>
        {hex && k !== 'mix' && <polygon points={poly(r + 24, 6, 90)} fill="#141414" stroke="#6a5830" />}
        <circle cx={x} cy={y} r={r + 22} fill="transparent" />
        <path d={`M${at(x, y, r + 9, -135)}A${r + 9} ${r + 9} 0 ${deg > 45 ? 1 : 0} 1 ${at(x, y, r + 9, Math.max(-134, deg))}`} fill="none" stroke={c} strokeWidth={6} strokeLinecap="round" />
        {hex ? <polygon points={poly(r, k === 'mix' ? 12 : 8, deg + 22)} fill={k === 'mix' ? 'url(#gold)' : 'url(#steel)'} stroke={c} />
          : <circle cx={x} cy={y} r={r} fill="url(#steel)" stroke={t === 'trance-gate' ? '#dfe6ee' : c} strokeWidth={4} />}
        <path d={`M${at(x, y, r * 0.45, deg)}L${at(x, y, r - 5, deg)}`} stroke="#fff" strokeWidth={5} strokeLinecap="round" />
        <T x={x} y={y + r + 40} s={21} c={c} b>{text(k)}</T>
      </g>
    );
  };
  const chip = (x: number, y: number, w: number, label: string, active: boolean, click: () => void) => (
    <g key={label} style={{ cursor: 'pointer' }} onClick={click}>
      <rect x={x} y={y} width={w} height={42} rx={9} fill={active ? `${c}33` : '#1a1a1e'} stroke={active ? c : '#4a4a50'} /><T x={x + w / 2} y={y + 27} s={15} c={active ? c : '#bbb'} b={active}>{label}</T>
    </g>
  );

  let body: React.ReactNode;
  if (t === 'beat-repeat') {
    body = <>
      <circle cx={550} cy={295} r={125} fill="none" stroke={c} strokeWidth={5} opacity={0.55}>{full && on && <animate attributeName="opacity" values="0.25;0.9;0.25" dur={`${60 / beatClock.bpm()}s`} repeatCount="indefinite" />}</circle>
      <g ref={cursor}><circle cx={550} cy={170} r={9} fill="#fff" /></g>
      {knob('mix', 550, 295, 95)}{knob('interval', 550, 90, 36)}{knob('chance', 270, 170, 48)}{knob('grid', 830, 170, 48)}{knob('decay', 300, 390, 48)}{knob('pitch', 800, 390, 48)}
      <rect x={40} y={420} width={160} height={70} rx={10} fill="#151515" stroke="#444" /><T x={120} y={462} s={22}>{`${Math.round(beatClock.bpm())} BPM`}</T>
    </>;
  } else if (t === 'trance-gate') {
    body = <>
      <T x={170} y={100} s={15}>GATE SEQUENCE</T>
      {Array.from({ length: 16 }, (_, i) => (
        <g key={i} {...hit(`s${i}`, 0, 100)}>
          <rect x={40} y={450 - i * 22} width={260} height={21} fill="#0f1824" />
          <T x={55} y={466 - i * 22} s={13} c={CYAN}>{i + 1}</T><rect x={75} y={453 - i * 22} width={p[`s${i}`] * 2.1} height={15} fill={CYAN} />
        </g>
      ))}
      <g ref={cursor}><rect x={38} y={449} width={264} height={23} fill="none" stroke="#fff" strokeWidth={2} /></g>
      <g {...hit('amount', 5, 100)}>
        <rect x={330} y={110} width={320} height={330} rx={16} fill="url(#plate)" stroke={CYAN} strokeWidth={3} />
        <T x={490} y={160} c="#1c222b" b>GATE • STEP AMOUNT</T>
        <rect x={360} y={260} width={260} height={28} rx={6} fill="#161b22" />
        <rect x={360 + (p.amount / 100) * 232} y={205} width={30} height={140} rx={6} fill="url(#steel)" stroke="#dde" /><circle cx={375 + (p.amount / 100) * 232} cy={325} r={5} fill={CYAN} />
        <T x={490} y={410} s={24} c="#1c222b" b>{text('amount')}</T>
      </g>
      {['rate', 'depth', 'shape'].map((k, i) => knob(k, 740 + i * 135, 180, 40))}{knob('mix', 807, 370, 40)}{knob('attack', 942, 370, 40)}
      <T x={490} y={482} s={15} c={CYAN}>{`SYNCED TO PROJECT TEMPO ${Math.round(beatClock.bpm())} BPM`}</T>
    </>;
  } else {
    const Y = (db: number) => 140 - db * 6.5;
    const line = (off: number) => path(200, (u) => [90 + u * 960, Y(curveDb(p, u) * (p.amount / 100)) + off]);
    body = <>
      <path d={`${line(-45)}${path(100, (u) => [1050 - u * 960, Y(curveDb(p, 1 - u) * (p.amount / 100))]).replace('M', 'L')}Z`} fill="url(#copper)" />
      <path d={line(38)} fill="none" stroke="#6a6a70" strokeWidth={40} opacity={0.45} />
      <path d={line(0)} fill="none" stroke="#ffe7d8" strokeWidth={5} />
      <line x1={90} x2={1050} y1={140} y2={140} stroke="#666" strokeDasharray="5 6" /><T x={55} y={145} s={14}>0dB</T>
      <g ref={cursor}><line x1={90} x2={90} y1={70} y2={285} stroke="#fff" strokeWidth={2} opacity={0.8} /></g>
      {[0, 1, 2, 3, 4].map((i) => (
        <g key={i} {...hit(`p${i}`, -24, 6)}><circle cx={90 + i * 240} cy={Y(p[`p${i}`] * (p.amount / 100))} r={30} fill="transparent" /><circle cx={90 + i * 240} cy={Y(p[`p${i}`] * (p.amount / 100))} r={12} fill="#2a2224" stroke="#fff" strokeWidth={3} /></g>
      ))}
      {['amount', 'rate', 'smooth', 'offset', 'mix'].map((k, i) => knob(k, 150 + i * 200, 370, 36))}
      {Object.entries(LFO_SHAPES).map(([name, pts], i) => chip(40 + i * 105, 460, 98, name, pts.every((v, n) => Math.abs(v - p[`p${n}`]) < 0.1), () => set(Object.fromEntries(pts.map((v, n) => [`p${n}`, v])))))}
      {chip(690, 460, 180, 'SMOOTH CURVE', p.smooth > 60, () => set({ smooth: p.smooth > 60 ? 10 : 80 }))}
      {chip(890, 460, 170, '↻ RESET SHAPE', false, () => set({ p0: 0, p1: 0, p2: 0, p3: 0, p4: 0 }))}
    </>;
  }
  return (
    <svg viewBox="0 0 1100 520" direction="ltr" style={{ width: '100%', height: full ? '100%' : 'auto', display: 'block', userSelect: 'none', touchAction: full ? 'none' : 'auto', background: t === 'trance-gate' ? '#060c14' : '#101013', border: `3px solid ${c}`, borderRadius: 18 }}>
      <defs>
        <radialGradient id="steel" cx="0.4" cy="0.3"><stop offset="0" stopColor="#8a8a92" /><stop offset="1" stopColor="#141417" /></radialGradient>
        <radialGradient id="gold" cx="0.4" cy="0.3"><stop offset="0" stopColor="#ffe9b0" /><stop offset="1" stopColor="#8a6420" /></radialGradient>
        <linearGradient id="plate" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#d9dde3" /><stop offset="1" stopColor="#7e858f" /></linearGradient>
        <linearGradient id="copper" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f6cdb6" /><stop offset="1" stopColor="#8a5340" stopOpacity="0.6" /></linearGradient>
      </defs>
      <text x={36} y={48} fontSize={32} fontFamily="serif" letterSpacing={3} fill={c}>{spec.name.toUpperCase()}</text>
      <g style={{ cursor: 'pointer' }} onClick={() => onChange({ ...effect, enabled: !on })}>
        <circle cx={1055} cy={36} r={23} fill="#17171b" stroke={on ? c : '#555'} strokeWidth={3} /><T x={1055} y={43} c={on ? c : '#666'}>⏻</T>
      </g>
      {body}
    </svg>
  );
}
