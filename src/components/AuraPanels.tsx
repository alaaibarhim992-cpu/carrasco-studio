import React from 'react';
import { EffectInstance } from '../core/types';
import { AURA, auraParams } from '../core/auraDsp';
import { drag, T, useLive } from './FilterPanels';

const path = (n: number, at: (u: number) => [number, number]) => Array.from({ length: n + 1 }, (_, i) => `${i ? 'L' : 'M'}${at(i / n).join(' ')}`).join('');
const at = (x: number, y: number, r: number, deg: number) => `${x + r * Math.sin((deg * Math.PI) / 180)} ${y - r * Math.cos((deg * Math.PI) / 180)}`;
const GOLD = '#eac189', TEAL = '#4fdccf', VIOLET = '#a982ff', ROSE = '#ef8f83';

export function AuraPanel({ effect, onParams, onChange, full }: {
  effect: EffectInstance; onParams: (p: Record<string, number>) => void; onChange: (fx: EffectInstance) => void; full?: boolean;
}) {
  const t = effect.type as string, spec = AURA[t], on = effect.enabled;
  const [live, set] = useLive(effect.params, onParams);
  const p = auraParams(t, live);
  const moving = full && on; // only the open window animates, to save the phone
  const info = (k: string) => spec.knobs.find((c) => c[0] === k)!;
  const unit = (k: string) => {
    const [, , min, max] = info(k);
    return Math.max(0, Math.min(1, k === 'freq' && min > 30 ? Math.log(p[k] / min) / Math.log(max / min) : (p[k] - min) / (max - min)));
  };
  const text = (k: string) => k === 'pan' ? (Math.round(p.pan) === 0 ? 'C' : `${p.pan < 0 ? 'L' : 'R'} ${Math.round(Math.abs(p.pan))}`)
    : k === 'output' && p[k] <= -59.5 ? '-∞ dB' : `${Math.round(p[k] * 10) / 10} ${info(k)[5]}`;
  const hit = (k: string) => {
    const [, , min, max] = info(k);
    return { 'data-drag': true, style: { touchAction: 'none' as const, cursor: 'pointer' }, onPointerDown: (e: React.PointerEvent) => drag(e, p[k], min, max, (v) => set({ [k]: v }), k === 'freq' && min > 30) };
  };
  const pill = (x: number, y: number, k: string, c: string) => (
    <><T x={x} y={y} s={18} c="#f3eadb">{info(k)[1]}</T><rect x={x - 62} y={y + 12} width={124} height={36} rx={18} fill="#14121c" stroke={c} /><T x={x} y={y + 37} c={c}>{text(k)}</T></>
  );
  const knob = (k: string, x: number, y: number, r: number, c: string) => {
    const deg = -135 + unit(k) * 270, R = r + 20;
    const arc = (to: number) => `M${at(x, y, R, -135)}A${R} ${R} 0 ${to > 45 ? 1 : 0} 1 ${at(x, y, R, to)}`;
    return (
      <g key={k} {...hit(k)}>
        <circle cx={x} cy={y} r={R + 14} fill="transparent" />
        <circle cx={x} cy={y} r={R + 12} fill="none" stroke={c} strokeDasharray="2 9" strokeWidth={5} opacity={0.5}>
          {moving && <animateTransform attributeName="transform" type="rotate" from={`0 ${x} ${y}`} to={`360 ${x} ${y}`} dur="24s" repeatCount="indefinite" />}
        </circle>
        <path d={arc(135)} fill="none" stroke="#2b2838" strokeWidth={10} />
        <path d={arc(Math.max(-134, deg))} fill="none" stroke={c} strokeWidth={10} strokeLinecap="round" />
        <circle cx={x} cy={y} r={r} fill="url(#steel)" stroke="url(#gold)" strokeWidth={8} />
        <path d={`M${at(x, y, r * 0.4, deg)}L${at(x, y, r - 6, deg)}`} stroke="#fff" strokeWidth={5} strokeLinecap="round" />
        {pill(x, y + R + 36, k, c)}
      </g>
    );
  };
  /** A wave that scrolls sideways; the path is two periods wide so the loop is seamless. */
  const flow = (y: number, amp: number, c: string, sec: number, x = 40, w = 1020) => (
    <svg key={`${y}${c}${x}`} x={x} y={y - amp - 6} width={w} height={amp * 2 + 12}>
      <g>
        {moving && <animateTransform attributeName="transform" type="translate" from="0 0" to={`${-w} 0`} dur={`${sec}s`} repeatCount="indefinite" />}
        {[1, 0.55].map((k) => <path key={k} d={path(160, (u) => [u * w * 2, amp + 6 + Math.sin(u * Math.PI * 12) * amp * k])} fill="none" stroke={c} strokeWidth={2} opacity={k} />)}
      </g>
    </svg>
  );
  const hslider = (k: string, x: number, y: number, w: number, c: string) => (
    <g {...hit(k)}>
      <rect x={x - 20} y={y - 45} width={w + 40} height={90} fill="transparent" />
      <rect x={x} y={y - 22} width={w} height={44} rx={22} fill={`${c}44`} stroke={c} />
      <circle cx={x + unit(k) * w} cy={y} r={34} fill="url(#steel)" stroke="url(#gold)" strokeWidth={5} />
    </g>
  );
  const vslider = (k: string, x: number, c: string) => (
    <g {...hit(k)}>
      <rect x={x - 60} y={170} width={120} height={350} rx={60} fill="#ffffff10" stroke={c} />
      <path d={`M${x} 210V410`} stroke="#33303f" strokeWidth={14} strokeLinecap="round" /><path d={`M${x} ${410 - unit(k) * 200}V410`} stroke={c} strokeWidth={14} strokeLinecap="round" />
      <rect x={x - 32} y={392 - unit(k) * 200} width={64} height={36} rx={16} fill="url(#steel)" stroke="url(#gold)" strokeWidth={4} />
      {pill(x, 450, k, c)}
    </g>
  );
  const chip = (x: number, y: number, w: number, label: string, active: boolean, click: () => void, c: string) => (
    <g key={label} style={{ cursor: 'pointer' }} onClick={click}>
      <rect x={x} y={y} width={w} height={46} rx={16} fill={active ? `${c}40` : '#17151f'} stroke={active ? c : '#4a4658'} strokeWidth={2} />
      <T x={x + w / 2} y={y + 29} c={active ? '#fff' : '#b9b3c6'} b={active}>{label}</T>
    </g>
  );

  let body: React.ReactNode;
  if (t === 'aura-dc') {
    const order = [1, 2, 3, 4][p.slope];
    const curve = path(160, (u) => { const f = 2 * Math.pow(50, u); return [70 + u * 540, 180 - Math.max(-24, -10 * Math.log10(1 + Math.pow(p.freq / f, 2 * order))) * 7]; });
    const cx = 70 + (Math.log(p.freq / 2) / Math.log(50)) * 540;
    body = <>
      <rect x={40} y={130} width={600} height={390} rx={20} fill="#12101a" stroke="url(#gold)" strokeWidth={2} />
      <path d={`${curve}L610 350L70 350Z`} fill={TEAL} fillOpacity={0.14} /><path d={curve} fill="none" stroke={GOLD} strokeWidth={4} />
      <line x1={cx} x2={cx} y1={150} y2={350} stroke={GOLD} strokeDasharray="6 6" />
      <circle cx={cx} cy={201} r={8} fill="#fff">{moving && <animate attributeName="r" values="6;12;6" dur="1.6s" repeatCount="indefinite" />}</circle>
      <T x={80} y={390} a="start" s={14} c={ROSE}>BEFORE</T>{flow(440, 30, ROSE, 6, 70, 250)}<line x1={70} x2={320} y1={420} y2={420} stroke="#888" strokeDasharray="5 5" />
      <T x={360} y={390} a="start" s={14} c={TEAL}>AFTER</T>{flow(450, 40, TEAL, 6, 360, 250)}<line x1={360} x2={610} y1={450} y2={450} stroke="#888" strokeDasharray="5 5" />
      {knob('freq', 780, 240, 68, TEAL)}
      {['6', '12', '18', '24'].map((s, i) => chip(905, 160 + i * 56, 150, `${s} dB/oct`, p.slope === i, () => set({ slope: i }), VIOLET))}
      <T x={880} y={445} s={18} c="#f3eadb">{`Output  ${text('output')}`}</T>{hslider('output', 720, 495, 320, VIOLET)}
    </>;
  } else if (t === 'aura-amp') {
    body = <>
      <path d="M200 520C160 260 330 140 500 200S720 300 830 210S1090 180 1070 400S920 540 800 470S520 420 420 500S230 560 200 520Z" fill="url(#blob)">
        {moving && <animate attributeName="opacity" values="0.6;1;0.6" dur="5s" repeatCount="indefinite" />}
      </path>
      {flow(150, 30, TEAL, 7, 230, 430)}
      {vslider('input', 110, GOLD)}
      {knob('gain', 390, 285, 72, TEAL)}
      {hslider('pan', 590, 300, 200, VIOLET)}<T x={570} y={360} c={VIOLET}>L</T><T x={810} y={360} c={ROSE}>R</T>{pill(690, 420, 'pan', VIOLET)}
      {knob('output', 955, 285, 68, ROSE)}
    </>;
  } else if (t === 'aura-splitter') {
    const x = 60 + unit('freq') * 750;
    const band = (s: number) => path(120, (u) => [40 + u * 790, 215 + s * 95 * Math.tanh(Math.abs(40 + u * 790 - x) / 210)]);
    body = <>
      <rect x={40} y={100} width={790} height={230} rx={60} fill="#11131e" stroke="url(#gold)" />
      {flow(215, 40, TEAL, 5, 60, Math.max(40, x - 60))}{flow(215, 40, VIOLET, 3, x, Math.max(40, 810 - x))}
      {[-1, 1].map((s) => <path key={s} d={band(s)} fill="none" stroke="url(#split)" strokeWidth={5} />)}
      <g {...hit('freq')}><line x1={x} x2={x} y1={105} y2={325} stroke={GOLD} strokeDasharray="4 4" /><circle cx={x} cy={215} r={34} fill="url(#steel)" stroke="url(#gold)" strokeWidth={6} /></g>
      {['Low', 'All', 'High'].map((s, i) => chip(880, 110 + i * 62, 170, s, p.band === i, () => set({ band: i }), [TEAL, GOLD, ROSE][i]))}
      {chip(40, 385, 150, ['Stereo', 'Mono', 'L=Low R=High'][p.mode], true, () => set({ mode: (p.mode + 1) % 3 }), VIOLET)}<T x={115} y={465} s={18} c="#f3eadb">Mode</T>
      {knob('freq', 320, 410, 50, TEAL)}{knob('level', 520, 410, 50, ROSE)}{knob('env', 725, 410, 50, VIOLET)}{knob('gain', 950, 410, 50, GOLD)}
    </>;
  } else {
    body = <>
      {knob('gain', 190, 260, 70, GOLD)}
      {hslider('pan', 370, 250, 240, VIOLET)}<T x={345} y={310} c={VIOLET}>L</T><T x={635} y={310} c={ROSE}>R</T>{pill(490, 345, 'pan', VIOLET)}
      {knob('width', 760, 260, 70, TEAL)}
      {([['invert', 'Ø Phase Invert', GOLD], ['mono', '∿ Mono', VIOLET], ['swap', '⇄ Swap L/R', TEAL]] as const).map(([k, l, c], i) => chip(890, 175 + i * 66, 180, l, p[k] > 0.5, () => set({ [k]: p[k] > 0.5 ? 0 : 1 }), c))}
      <rect x={120} y={445} width={860} height={90} rx={18} fill="#12101a" stroke="#5c5266" />
      {flow(490, 34 * Math.min(1, (100 + p.gain * 4) / 100 + 0.1), GOLD, 4, 140, 400)}{flow(490, 8 + (p.mono ? 0 : p.width / 7), p.width > 100 ? TEAL : VIOLET, 3, 560, 400)}
    </>;
  }
  return (
    <svg viewBox="0 0 1100 560" direction="ltr" style={{ width: '100%', height: full ? '100%' : 'auto', display: 'block', userSelect: 'none', touchAction: full ? 'none' : 'auto', background: '#0b0a12', border: `3px solid ${GOLD}`, borderRadius: 20 }}>
      <defs>
        <radialGradient id="steel" cx="0.4" cy="0.3"><stop offset="0" stopColor="#6d6a7c" /><stop offset="1" stopColor="#0a090f" /></radialGradient>
        <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fbe9c8" /><stop offset="0.5" stopColor="#8a6a44" /><stop offset="1" stopColor="#eac189" /></linearGradient>
        <linearGradient id="blob" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor={TEAL} stopOpacity="0.28" /><stop offset="0.5" stopColor={VIOLET} stopOpacity="0.35" /><stop offset="1" stopColor={ROSE} stopOpacity="0.3" /></linearGradient>
        <linearGradient id="split" gradientUnits="userSpaceOnUse" x1="40" y1="0" x2="830" y2="0"><stop offset="0" stopColor={TEAL} /><stop offset="0.5" stopColor={GOLD} /><stop offset="1" stopColor={ROSE} /></linearGradient>
      </defs>
      {flow(48, 22, `${VIOLET}88`, 14)}{flow(60, 16, `${GOLD}77`, 10)}
      <text x={36} y={62} fontSize={46} fontFamily="serif" fill="#f5e6cd">{spec.name}</text>
      <g style={{ cursor: 'pointer' }} onClick={() => onChange({ ...effect, enabled: !on })}>
        <circle cx={1055} cy={48} r={26} fill="#15131d" stroke={on ? TEAL : '#555'} strokeWidth={3} /><T x={1055} y={56} s={22} c={on ? TEAL : '#666'}>⏻</T>
      </g>
      {body}
    </svg>
  );
}
