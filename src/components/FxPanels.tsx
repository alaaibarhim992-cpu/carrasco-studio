import React from 'react';
import { EffectInstance } from '../core/types';
import { ampBands, FX, FxType, shape, withDefaults } from '../core/fxDsp';
import { bandDb } from '../core/proFilters';
import { drag, T, useLive } from './FilterPanels';

type At = (u: number) => [number, number];
const path = (n: number, at: At) => Array.from({ length: n + 1 }, (_, i) => `${i ? 'L' : 'M'}${at(i / n).join(' ')}`).join('');
const cl = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const polar = (x: number, y: number, r: number, deg: number) =>
  `${x + r * Math.sin((deg * Math.PI) / 180)} ${y - r * Math.cos((deg * Math.PI) / 180)}`;

function Dial({ x, y, t, c, v, min, max, log, on }: {
  x: number; y: number; t: FxType; c: string; v: number; min: number; max: number; log: boolean; on: (v: number) => void;
}) {
  const u = cl(log ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min), 0, 1);
  const deg = -135 + u * 270;
  const arc = (to: number) => `M${polar(x, y, 44, -135)}A44 44 0 ${to > 45 ? 1 : 0} 1 ${polar(x, y, 44, to)}`;
  const hit = { 'data-drag': true, style: { touchAction: 'none' as const, cursor: 'ns-resize' }, onPointerDown: (e: React.PointerEvent) => drag(e, v, min, max, on, log) };
  if (t === 'megaphone') {
    const hy = y + 35 - u * 75;
    return (
      <g {...hit}>
        <rect x={x - 55} y={y - 55} width={110} height={110} fill="transparent" />
        <line x1={x} x2={x} y1={y - 45} y2={y + 45} stroke="#333" strokeWidth={10} strokeLinecap="round" />
        <line x1={x} x2={x} y1={hy} y2={y + 45} stroke={c} strokeWidth={6} />
        <rect x={x - 30} y={hy - 24} width={60} height={48} rx={6} fill="url(#metal)" stroke="#000" />
        <rect x={x - 30} y={hy - 24} width={60} height={8} rx={3} fill={c} />
      </g>
    );
  }
  let cap = <circle cx={x} cy={y} r={32} fill="url(#metal)" stroke="#000" strokeWidth={2} />;
  if (t === 'exciter') cap = <polygon points={Array.from({ length: 8 }, (_, i) => polar(x, y, 35, deg + i * 45)).join(' ')} fill="url(#silver)" stroke="#222" />;
  if (t === 'overdrive') cap = <polygon points={Array.from({ length: 32 }, (_, i) => polar(x, y, i % 4 < 2 ? 38 : 31, deg + i * 11.25)).join(' ')} fill="url(#metal)" stroke="#777" />;
  if (t === 'wave-shaper') cap = <rect x={x - 26} y={y - 36} width={52} height={72} rx={26} fill="url(#metal)" stroke="#000" strokeWidth={2} />;
  return (
    <g {...hit}>
      <circle cx={x} cy={y} r={52} fill="transparent" />
      <path d={arc(135)} fill="none" stroke="#2c2c30" strokeWidth={6} />
      <path d={arc(Math.max(-134, deg))} fill="none" stroke={c} strokeWidth={6} strokeLinecap="round" filter="url(#glow)" />
      {t === 'guitar-amp'
        ? <g transform={`rotate(${deg} ${x} ${y})`}>
          <path d={`M${x} ${y - 42}C${x + 8} ${y - 24} ${x + 32} ${y - 12} ${x + 30} ${y + 8}A30 30 0 1 1 ${x - 30} ${y + 8}C${x - 32} ${y - 12} ${x - 8} ${y - 24} ${x} ${y - 42}Z`} fill="#ecd3ae" stroke="#7a5c3a" strokeWidth={2} />
          <line x1={x} x2={x} y1={y - 34} y2={y - 8} stroke="#222" strokeWidth={4} />
        </g>
        : <>{cap}<path d={`M${polar(x, y, 10, deg)}L${polar(x, y, 30, deg)}`} stroke={c} strokeWidth={5} strokeLinecap="round" /></>}
    </g>
  );
}

/** The hardware picture beside the graph. */
function Art({ t, c }: { t: FxType; c: string }) {
  if (t === 'guitar-amp') return (
    <g>
      <rect x={780} y={70} width={270} height={95} rx={8} fill="#1b1512" stroke="#8a6a48" strokeWidth={3} />
      <T x={835} y={103} s={24} c="#ecd3ae" b>Carrasco</T><T x={835} y={122} s={11} c="#ecd3ae">GUITAR AMP</T>
      {[0, 1, 2, 3].map((i) => <rect key={i} x={910 + i * 32} y={82} width={20} height={48} rx={10} fill="#5a0d0d" stroke={c} filter="url(#glow)" />)}
      {Array.from({ length: 11 }, (_, i) => <circle key={i} cx={800 + i * 23} cy={148} r={6} fill="#cbb08a" />)}
      <rect x={770} y={170} width={290} height={140} rx={8} fill="#2a1f17" stroke="#8a6a48" strokeWidth={3} />
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <circle key={i} cx={810 + (i % 4) * 70} cy={207 + Math.floor(i / 4) * 66} r={29} fill="#0e0b09" stroke="#5a4533" strokeWidth={4} />)}
    </g>
  );
  if (t === 'megaphone') return (
    <g>
      <path d="M800 160L930 75Q985 185 930 295L800 215Z" fill="url(#metal)" stroke={c} strokeWidth={3} />
      <ellipse cx={942} cy={185} rx={40} ry={112} fill="#111" stroke={c} strokeWidth={10} filter="url(#glow)" />
      <ellipse cx={942} cy={185} rx={14} ry={32} fill="url(#metal)" />
      <rect x={755} y={155} width={55} height={65} rx={14} fill="url(#metal)" stroke="#555" />
      <path d="M820 220L850 228L870 310L832 314Z" fill="#222" stroke={c} strokeWidth={2} />
      {[0, 1, 2].map((i) => <path key={i} d={`M${1000 + i * 22} ${140 - i * 14}Q${1030 + i * 24} 185 ${1000 + i * 22} ${230 + i * 14}`} fill="none" stroke={c} strokeWidth={5} strokeLinecap="round" />)}
    </g>
  );
  return (
    <g transform="rotate(14 915 190)">
      <path d="M865 250V115Q865 65 915 65T965 115V250Z" fill={c} fillOpacity={0.18} stroke="#d9c4ff" strokeWidth={3} />
      {[120, 145, 170, 195, 220].map((y) => <line key={y} x1={882} x2={948} y1={y} y2={y} stroke={c} strokeWidth={5} filter="url(#glow)" />)}
      <path d="M895 100V240M935 100V240" stroke="#8a7aa0" strokeWidth={4} />
      <rect x={855} y={250} width={120} height={24} rx={5} fill="url(#silver)" /><rect x={865} y={274} width={100} height={34} fill="url(#metal)" />
    </g>
  );
}

export function FxPanel({ effect, onParams, onChange, full }: {
  effect: EffectInstance; onParams: (p: Record<string, number>) => void; onChange: (fx: EffectInstance) => void; full?: boolean;
}) {
  const t = effect.type as FxType, spec = FX[t], c = spec.color;
  const [live, set] = useLive(effect.params, onParams);
  const p = withDefaults(t, live);
  const art = t === 'guitar-amp' || t === 'megaphone' || t === 'overdrive';
  const gr = t === 'pro-clipper' ? Math.max(0, p.drive - p.thr) : t === 'pro-comp' ? -p.thr * (1 - 1 / p.ratio) : 0;
  const right = art ? 730 : t === 'pro-clipper' || t === 'pro-comp' ? 950 : t === 'wave-shaper' ? 700 : 1060;
  const L = 40, W = right - L;
  const glow = (d: string, w = 4) => <path d={d} fill="none" stroke={c} strokeWidth={w} filter="url(#glow)" />;
  const area = (d: string, base: number) => <path d={`${d}L${right} ${base}L${L} ${base}Z`} fill="url(#fade)" />;
  const dash = (y: number, label: string, col = c) => (
    <g><line x1={L + 130} x2={right} y1={y} y2={y} stroke={col} strokeDasharray="10 8" /><T x={L + 10} y={y + 5} a="start" s={15} c={col}>{label}</T></g>
  );
  const noise = (u: number) => 0.22 + 0.16 * Math.abs(Math.sin(u * 397) * Math.cos(u * 131)) + Math.pow(Math.max(0, Math.sin(u * Math.PI * 11)), 4);
  const curve = (db: (f: number) => number) => path(150, (u) => [L + u * W, 190 - cl(db(20 * Math.pow(1000, u)), -18, 17) * 6.5]);

  let graph: React.ReactNode;
  if (t === 'pro-clipper') {
    const thr = Math.pow(10, p.thr / 20), ty = 190 - thr * 105;
    const body = (lim: number) => [-1, 1].map((s) => path(260, (u) => [L + u * W, 190 + s * Math.min(lim, noise(u) * Math.sin(u * Math.PI) * 100 * (1 + p.drive / 24))]).slice(1));
    const fill = (lim: number) => { const [a, b] = body(lim); return `M${a}L${b.split('L').reverse().join('L')}Z`; };
    graph = <>
      <path d={fill(120)} fill="#8884" />
      <path d={fill(190 - ty)} fill={c} fillOpacity={0.75} stroke={c} filter="url(#glow)" />
      {dash(78, `CEILING ${p.ceil.toFixed(1)} dB`)}{dash(ty, `THRESHOLD ${p.thr.toFixed(1)} dB`, '#bbb')}
    </>;
  } else if (t === 'pro-comp') {
    const X = (db: number) => L + ((db + 60) / 60) * W, Y = (db: number) => 295 - ((db + 60) / 60) * 225;
    const out = (db: number) => {
      const o = db - p.thr, k = p.knee || 0.01;
      return 2 * o < -k ? db : 2 * o > k ? p.thr + o / p.ratio : db + ((1 / p.ratio - 1) * (o + k / 2) ** 2) / (2 * k);
    };
    const d = path(100, (u) => [X(u * 60 - 60), Y(out(u * 60 - 60))]);
    graph = <>
      {area(d, 295)}<line x1={L} y1={295} x2={right} y2={70} stroke="#666" strokeDasharray="8 8" />{glow(d, 5)}
      <line x1={X(p.thr)} x2={X(p.thr)} y1={70} y2={295} stroke={c} strokeDasharray="6 6" />
      <circle cx={X(p.thr)} cy={Y(out(p.thr))} r={12} fill={c} stroke="#fff" strokeWidth={4} />
      <T x={L + 12} y={95} a="start" c={c}>{`THRESHOLD ${p.thr.toFixed(1)} dB   ${p.ratio.toFixed(1)} : 1`}</T>
    </>;
  } else if (t === 'ott') {
    const d = path(200, (u) => [L + u * W, 230 - Math.abs(Math.sin(u * Math.PI * 3)) * (20 + p.depth * 0.9)]);
    graph = <>
      {[['LOW', '20 - 250 Hz'], ['MID', '250 Hz - 4k Hz'], ['HIGH', '4k - 20k Hz']].map(([n, r], i) => (
        <g key={n}>
          <rect x={L + (i * W) / 3} y={60} width={W / 3} height={250} fill={c} fillOpacity={i === 1 ? 0.25 : 0.1} stroke="#553" />
          <T x={L + ((i + 0.5) * W) / 3} y={85} b>{n}</T><T x={L + ((i + 0.5) * W) / 3} y={106} s={14}>{r}</T>
          {Array.from({ length: 10 }, (_, k) => <rect key={k} x={L + ((i + 1) * W) / 3 - 38} y={135 + k * 9} width={20} height={6} fill={k >= 10 - p.depth / 12 ? c : '#222'} />)}
        </g>
      ))}
      {area(d, 310)}{glow(d, 5)}
    </>;
  } else if (t === 'sidechain') {
    const len = 60000 / p.bpm;
    const env = (ms: number) => (ms < p.att ? ms / p.att : Math.exp(-(ms - p.att) / (p.rel / 2)));
    const d = path(400, (u) => [L + u * W, 150 + env((u * 4 * len) % len) * p.amount * 6.5]);
    graph = <>
      {area(d, 150)}{glow(d)}
      {[0, 1, 2, 3].map((i) => <line key={i} x1={L + 4 + (i * W) / 4} x2={L + 4 + (i * W) / 4} y1={75} y2={150} stroke={c} strokeWidth={6} filter="url(#glow)" />)}
      {['1/4', '1/2', '3/4', '1 Bar'].map((s, i) => <T key={s} x={L + ((i + 0.5) * W) / 4} y={303} s={15}>{s}</T>)}
      <T x={right - 12} y={90} a="end" c={c}>{`DUCKING  ${p.amount.toFixed(1)} dB`}</T>
    </>;
  } else if (t === 'exciter') {
    const h = (u: number) => 8 + u * u * 70 + (p.amount / 100) * 150 / (1 + Math.exp((Math.log(p.freq / 20) / Math.log(1000) - u) * 9));
    const d = path(80, (u) => [L + u * W, 295 - h(u)]);
    const fx = L + (Math.log(p.freq / 20) / Math.log(1000)) * W;
    graph = <>
      {Array.from({ length: 44 }, (_, i) => <rect key={i} x={L + 4 + (i * W) / 44} y={302 - h(i / 44)} width={W / 70} height={h(i / 44) - 6} fill={c} opacity={0.3 + i / 63} />)}
      {glow(d)}<line x1={fx} x2={fx} y1={65} y2={300} stroke={c} strokeDasharray="7 6" />
      <circle cx={fx} cy={295 - h((fx - L) / W)} r={11} fill="#fff" stroke={c} strokeWidth={5} />
    </>;
  } else if (t === 'guitar-amp' || t === 'megaphone') {
    const d = curve(t === 'guitar-amp'
      ? (f) => ampBands(p).reduce((a, b) => a + bandDb(b, f), 0)
      : (f) => Math.max(-18, bandDb({ type: 'bandpass', f: p.tone, q: p.tone / p.bw, g: 0 }, f) * 1.4 + 14));
    graph = <>
      {[100, 1000, 10000].map((f) => <T key={f} x={L + (Math.log(f / 20) / Math.log(1000)) * W} y={303} s={14}>{f < 1000 ? f : `${f / 1000}k`}</T>)}
      <line x1={L} x2={right} y1={190} y2={190} stroke="#444" />{area(d, 310)}{glow(d, 5)}
    </>;
  } else if (t === 'overdrive') {
    const amp = (u: number) => {
      const k = 1 + u * (p.drive / 12);
      return (Math.tanh((0.2 + 0.8 * Math.abs(Math.sin(u * Math.PI * 6))) * k * 0.9) / Math.tanh(k * 0.9)) * (55 + u * 40);
    };
    const top = path(240, (u) => [L + u * W, 195 - amp(u)]), bot = path(240, (u) => [L + (1 - u) * W, 195 + amp(1 - u)]);
    graph = <>
      <path d={`${top}L${bot.slice(1)}Z`} fill={c} fillOpacity={0.55} stroke="#f4d0ff" strokeWidth={2} filter="url(#glow)" />
      <T x={L + 20} y={85} a="start" s={15}>CLEAN</T><T x={L + W / 2} y={85} s={15}>→ SOFT CLIPPING</T><T x={right - 20} y={85} a="end" s={15} c={c}>SATURATED</T>
    </>;
  } else {
    const sine = (u: number) => Math.sin(u * Math.PI * 9) * 0.9;
    const tr = path(100, (u) => [730 + u * 320, 185 - cl(shape(t, p, u * 2 - 1), -1.1, 1.1) * 100]);
    graph = <>
      <path d={path(200, (u) => [L + u * W, 120 - sine(u) * 36])} fill="none" stroke="#dfe" strokeWidth={2} />
      {glow(path(300, (u) => [L + u * W, 235 - cl(shape(t, p, sine(u)), -1.1, 1.1) * 55]), 5)}
      <T x={L + 12} y={85} a="start" s={14}>INPUT</T><T x={L + 12} y={302} a="start" s={14}>OUTPUT</T>
      <rect x={720} y={60} width={340} height={250} rx={10} fill="#101613" stroke="#333" />
      <line x1={730} y1={285} x2={1050} y2={85} stroke="#666" strokeDasharray="6 6" />{glow(tr, 5)}
      <T x={735} y={82} a="start" s={14}>TRANSFER CURVE</T>
    </>;
  }
  const count = spec.knobs.length;
  const span = t === 'pro-clipper' || t === 'sidechain' ? 830 : t === 'ott' || t === 'megaphone' ? 960 : 1040;
  const step = span / count;
  return (
    <svg viewBox="0 0 1100 500" direction="ltr" style={{ width: '100%', height: full ? '100%' : 'auto', maxHeight: '100%', display: 'block', userSelect: 'none', background: '#0e0e11', border: `2px solid ${c}`, borderRadius: 22, boxShadow: `0 0 20px ${c}66` }}>
      <defs>
        <linearGradient id="metal" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#55555c" /><stop offset="1" stopColor="#141417" /></linearGradient>
        <linearGradient id="silver" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#eef" /><stop offset="1" stopColor="#445" /></linearGradient>
        <linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={c} stopOpacity="0.6" /><stop offset="1" stopColor={c} stopOpacity="0.05" /></linearGradient>
        <filter id="glow" filterUnits="userSpaceOnUse" x="0" y="0" width="1100" height="500"><feDropShadow dx="0" dy="0" stdDeviation="4" floodColor={c} /></filter>
      </defs>
      <circle cx={40} cy={32} r={7} fill={c} /><T x={60} y={38} a="start" b>{spec.name.toUpperCase()}</T>
      <T x={955} y={38} a="end" c={c} b>▼ CARRASCO AUDIO</T>
      <g style={{ cursor: 'pointer' }} onClick={() => onChange({ ...effect, enabled: !effect.enabled })}>
        <rect x={975} y={12} width={90} height={36} rx={18} fill="#1b1b1e" stroke="#555" />
        <T x={1020} y={36} c={effect.enabled ? c : '#777'}>{effect.enabled ? '● ON' : 'OFF'}</T>
      </g>
      <rect x={L} y={60} width={W} height={250} rx={10} fill="#131318" stroke="#333" />
      {graph}
      {art && <Art t={t} c={c} />}
      {(t === 'pro-clipper' || t === 'pro-comp') && <g>
        <T x={1012} y={82} b>GR</T>
        {Array.from({ length: 18 }, (_, i) => <rect key={i} x={992} y={95 + i * 11} width={40} height={8} fill={i < gr ? c : '#252529'} />)}
        <T x={1012} y={312} c={c}>{`-${gr.toFixed(1)} dB`}</T>
      </g>}
      {spec.knobs.map(([k, label, min, max, , unit], i) => {
        const x = 30 + step * (i + 0.5);
        return (
          <g key={k}>
            <T x={x} y={338} s={16}>{label}</T>
            <Dial x={x} y={405} t={t} c={c} v={p[k]} min={min} max={max} log={unit === 'Hz'} on={(v) => set({ [k]: v })} />
            <T x={x} y={485} s={19} c={c}>{`${Math.round(p[k] * 10) / 10} ${unit}`}</T>
          </g>
        );
      })}
      {t === 'pro-clipper' && spec.modes.map((m, i) => (
        <g key={m} style={{ cursor: 'pointer' }} onClick={() => set({ mode: i })}>
          <rect x={880 + i * 90} y={380} width={90} height={52} rx={26} fill={p.mode === i ? c : '#1b1b1e'} stroke={c} />
          <T x={925 + i * 90} y={412} c={p.mode === i ? '#111' : '#aaa'} b>{m}</T>
        </g>
      ))}
      {t === 'wave-shaper' && <g style={{ cursor: 'pointer' }} onClick={() => set({ mode: (p.mode + 1) % 3 })}>
        <rect x={470} y={14} width={160} height={34} rx={17} fill="#16211c" stroke={c} /><T x={550} y={37} c={c}>{`${spec.modes[p.mode]} ▾`}</T>
      </g>}
      {t === 'sidechain' && <g fill="none" stroke={c} strokeWidth={14} filter="url(#glow)">
        <rect x={890} y={400} width={100} height={46} rx={23} transform="rotate(-35 940 423)" /><rect x={945} y={366} width={100} height={46} rx={23} transform="rotate(-35 995 389)" />
      </g>}
    </svg>
  );
}
