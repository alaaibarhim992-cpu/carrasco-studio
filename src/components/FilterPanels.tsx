import React, { useEffect, useRef, useState } from 'react';
import { EffectInstance } from '../core/types';

const O = '#ff7414', G = '#a9a9ad', W = '#f2f2f2';
type P = Record<string, number>;
type Set_ = (patch: P) => void;

export const FILTER_TYPES = ['lowshelf', 'lowpass', 'highpass', 'bandpass'] as const;
const TYPE_LABELS = ['Low Shelf', 'Low Pass', 'High Pass', 'Band Pass'];
export const isFilterPanel = (t: string) =>
  ['auto-filter', 'resonant-filter', 'wahwah', 'mb-distortion'].includes(t);

export const T = ({ x, y, s = 18, c = G, a = 'middle', b, children }: {
  x: number; y: number; s?: number; c?: string; a?: 'start' | 'middle' | 'end'; b?: boolean; children: React.ReactNode;
}) => <text x={x} y={y} fontSize={s} fill={c} textAnchor={a} fontWeight={b ? 700 : 400}>{children}</text>;

// A finger on a control must never be taken over by page scrolling, or the drag stops after one step.
// Registered once for the whole page, so it works whatever window or wrapper the panel is in.
if (typeof document !== 'undefined') {
  const hold = (ev: TouchEvent) => {
    if (ev.cancelable && ev.target instanceof Element && ev.target.closest('[data-drag]')) ev.preventDefault();
  };
  document.addEventListener('touchstart', hold, { passive: false, capture: true });
  document.addEventListener('touchmove', hold, { passive: false, capture: true });
}

export function drag(e: React.PointerEvent, value: number, min: number, max: number, on: (v: number) => void, log = false) {
  e.preventDefault();
  const id = e.pointerId, x0 = e.clientX, y0 = e.clientY;
  const to = (v: number) => (log ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min));
  const t0 = to(value);
  let next = value, frame = 0;
  const flush = () => { frame = 0; on(next); };
  const move = (ev: PointerEvent) => {
    if (ev.pointerId !== id) return;
    // up or right raises the value; one update per screen frame keeps it smooth
    const t = Math.max(0, Math.min(1, t0 + (ev.clientX - x0 + y0 - ev.clientY) / 160));
    next = Math.round((log ? min * Math.pow(max / min, t) : min + t * (max - min)) * 100) / 100;
    if (!frame) frame = requestAnimationFrame(flush);
  };
  const up = (ev: PointerEvent) => {
    if (ev.pointerId !== id) return;
    if (frame) { cancelAnimationFrame(frame); flush(); }
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

/** Keeps a dragged control smooth: the panel redraws at once, the project is saved a few times a second. */
export function useLive(params: Record<string, number>, commit: (p: Record<string, number>) => void) {
  const [draft, setDraft] = useState<Record<string, number>>({});
  const pending = useRef<Record<string, number>>({});
  const timer = useRef(0);
  const latest = useRef(commit);
  latest.current = commit;
  const flush = () => {
    window.clearTimeout(timer.current);
    timer.current = 0;
    if (!Object.keys(pending.current).length) return;
    latest.current(pending.current);
    pending.current = {};
    setDraft({});
  };
  useEffect(() => flush, []);
  const set = (patch: Record<string, number>) => {
    pending.current = { ...pending.current, ...patch };
    setDraft(pending.current);
    if (!timer.current) timer.current = window.setTimeout(flush, 250);
  };
  return [{ ...params, ...draft }, set] as const;
}

/** Lets the panel fill the window width, and stops the page scrolling while a control is dragged. */
export function FitPanel({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const block = (ev: TouchEvent) => {
      if ((ev.target as Element).closest('[data-drag]')) ev.preventDefault();
    };
    el.addEventListener('touchstart', block, { passive: false });
    return () => el.removeEventListener('touchstart', block);
  }, []);
  return <div ref={ref} style={{ flex: '1 1 0', minHeight: 0, width: '100%', overflowY: 'auto' }}>{children}</div>;
}

export function Knob({ x, y, r = 34, v, min, max, on, log, c = O }: {
  x: number; y: number; r?: number; v: number; min: number; max: number; on: (v: number) => void; log?: boolean; c?: string;
}) {
  const t = log ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min);
  const pt = (deg: number, rad: number) =>
    [x + rad * Math.sin((deg * Math.PI) / 180), y - rad * Math.cos((deg * Math.PI) / 180)];
  const arc = (to: number) => {
    const R = r + 8, [x1, y1] = pt(-135, R), [x2, y2] = pt(to, R);
    return `M${x1} ${y1}A${R} ${R} 0 ${to + 135 > 180 ? 1 : 0} 1 ${x2} ${y2}`;
  };
  const deg = -135 + Math.max(0.001, Math.min(1, t)) * 270;
  const [px, py] = pt(deg, r - 6), [qx, qy] = pt(deg, r / 3);
  return (
    <g data-drag style={{ touchAction: 'none', cursor: 'ns-resize' }} onPointerDown={(e) => drag(e, v, min, max, on, log)}>
      <circle cx={x} cy={y} r={r + 16} fill="transparent" />
      <path d={arc(135)} fill="none" stroke="#333" strokeWidth={5} />
      <path d={arc(deg)} fill="none" stroke={c} strokeWidth={5} strokeLinecap="round" />
      <circle cx={x} cy={y} r={r} fill="#2b2b2e" stroke="#555" />
      <line x1={qx} y1={qy} x2={px} y2={py} stroke={c} strokeWidth={4} strokeLinecap="round" />
    </g>
  );
}

export function Graph({ x, y, w, h, f0, f1, db, dbs, ticks }: {
  x: number; y: number; w: number; h: number; f0: number; f1: number;
  db: (f: number) => number; dbs: number[]; ticks: number[];
}) {
  const fx = (f: number) => x + (Math.log(f / f0) / Math.log(f1 / f0)) * w;
  const fy = (d: number) => y + ((12 - Math.max(-12, Math.min(12, d))) / 24) * h;
  const line = Array.from({ length: 101 }, (_, i) => {
    const f = f0 * Math.pow(f1 / f0, i / 100);
    return `${i ? 'L' : 'M'}${x + (i / 100) * w} ${fy(db(f))}`;
  }).join('');
  return (
    <g>
      {dbs.map((d) => (
        <g key={d}>
          <line x1={x} x2={x + w} y1={fy(d)} y2={fy(d)} stroke="#444" strokeDasharray="5 5" />
          <T x={x - 10} y={fy(d) + 6} a="end">{d > 0 ? `+${d}` : d}</T>
        </g>
      ))}
      {ticks.map((f) => (
        <g key={f}>
          <line x1={fx(f)} x2={fx(f)} y1={y} y2={y + h} stroke="#383838" strokeDasharray="5 5" />
          <T x={fx(f)} y={y + h + 26}>{f >= 1000 ? `${f / 1000}k` : f}</T>
        </g>
      ))}
      <path d={`${line}L${x + w} ${y + h}L${x} ${y + h}Z`} fill="url(#fp-fill)" />
      <path d={line} fill="none" stroke={O} strokeWidth={4} />
    </g>
  );
}

export const Meter = ({ x, y, lit }: { x: number; y: number; lit: number }) => (
  <g>{Array.from({ length: 12 }, (_, i) => (
    <rect key={i} x={x} y={y + i * 11} width={30} height={7} fill={i >= 12 - lit ? O : '#333'} />
  ))}</g>
);

const oct = (a: number, b: number) => Math.log2(a / b);

function AutoFilter({ p, set }: { p: P; set: Set_ }) {
  const type = Math.round(p.filterType ?? 0), freq = p.freq ?? 120, gain = p.gain ?? 6;
  const res = p.res ?? 18, q = p.q ?? 0.71, drive = p.drive ?? 12;
  const db = (f: number) => {
    const o = oct(f, freq), bump = (res / 100) * 9 * Math.exp(-o * o * q * 3);
    if (type === 0) return gain / (1 + Math.exp(o * 4)) + bump;
    if (type === 3) return -10 * Math.log10(1 + Math.pow(o * q * 2, 2)) + bump;
    return -10 * Math.log10(1 + Math.pow(2, (type === 1 ? o : -o) * 4)) + bump;
  };
  return (
    <>
      <rect x={20} y={20} width={1060} height={370} rx={26} fill="#151517" stroke="#3a3a3d" />
      <T x={48} y={66} a="start">TYPE</T>
      <g style={{ cursor: 'pointer' }} onClick={() => set({ filterType: (type + 1) % 4 })}>
        <rect x={45} y={84} width={150} height={46} rx={9} fill="#1d1d20" stroke="#555" />
        <T x={60} y={114} a="start" c={W}>{TYPE_LABELS[type]}</T>
        <T x={175} y={112} c={W}>▾</T>
      </g>
      <Knob x={80} y={200} r={28} v={freq} min={20} max={20000} log on={(v) => set({ freq: v })} />
      <T x={130} y={195} a="start">FREQ</T><T x={130} y={220} a="start" c={W}>{Math.round(freq)} Hz</T>
      <Knob x={80} y={300} r={28} v={gain} min={-12} max={12} on={(v) => set({ gain: v })} />
      <T x={130} y={295} a="start">GAIN</T><T x={130} y={320} a="start" c={W}>{gain.toFixed(1)} dB</T>
      <Graph x={265} y={75} w={500} h={260} f0={20} f1={20000} db={db} dbs={[12, 6, 0, -6, -12]}
        ticks={[20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]} />
      <Knob x={830} y={180} r={26} v={res} min={0} max={100} on={(v) => set({ res: v })} />
      <T x={920} y={175}>RES</T><T x={920} y={200} c={W}>{Math.round(res)}%</T>
      <T x={830} y={252}>Q</T><Knob x={830} y={300} r={26} v={q} min={0.1} max={10} log on={(v) => set({ q: v })} />
      <T x={830} y={368} c={W}>{q.toFixed(2)}</T>
      <T x={920} y={252}>DRIVE</T><Knob x={920} y={300} r={26} v={drive} min={0} max={100} on={(v) => set({ drive: v })} />
      <T x={920} y={368} c={W}>{Math.round(drive)}%</T>
      <T x={1025} y={66}>OUT</T><Meter x={1010} y={90} lit={8} /><T x={1025} y={250}>dB</T>
      <T x={48} y={500} a="start" s={82} c={W} b>Auto Filter</T>
      <circle cx={60} cy={550} r={12} fill={O} /><T x={90} y={561} a="start" s={32} c={O} b>EQ</T>
    </>
  );
}

function Resonant({ p, set }: { p: P; set: Set_ }) {
  const freq = p.freq ?? 1020, res = p.res ?? 42, drive = p.drive ?? 3.2, mix = p.mix ?? 80;
  const db = (f: number) => -10 + (10 + res * 0.22) / (1 + Math.pow(oct(f, freq) * (0.6 + res / 60), 2));
  const knobs = [
    { k: 'freq', l: 'FREQ', v: freq, min: 20, max: 20000, log: true, s: freq >= 1000 ? `${(freq / 1000).toFixed(2)} kHz` : `${Math.round(freq)} Hz` },
    { k: 'res', l: 'RES', v: res, min: 0, max: 100, s: `${Math.round(res)}%` },
    { k: 'drive', l: 'DRIVE', v: drive, min: 0, max: 18, s: `${drive.toFixed(1)} dB` },
    { k: 'mix', l: 'MIX', v: mix, min: 0, max: 100, s: `${Math.round(mix)}%` },
  ];
  return (
    <>
      <T x={55} y={55} a="start" b>FILTER</T>
      <circle cx={925} cy={49} r={9} fill={O} /><T x={1045} y={55} a="end" b>RESONANT</T>
      <Graph x={90} y={80} w={955} h={190} f0={20} f1={20000} db={db} dbs={[12, 6, 0, -6, -12]} ticks={[20, 100, 1000, 10000, 20000]} />
      {knobs.map((n, i) => (
        <g key={n.k}>
          <T x={150 + i * 215} y={345} b>{n.l}</T>
          <Knob x={150 + i * 215} y={410} v={n.v} min={n.min} max={n.max} log={n.log} on={(v) => set({ [n.k]: v })} />
          <T x={150 + i * 215} y={488} c={O}>{n.s}</T>
        </g>
      ))}
      <T x={1000} y={340} b>OUT</T><Meter x={985} y={355} lit={5} />
      <line x1={0} x2={1100} y1={515} y2={515} stroke="#333" />
      <T x={55} y={580} a="start" s={56} c={W} b>Resonant Filter</T>
      <rect x={55} y={598} width={120} height={5} fill={O} />
      <circle cx={65} cy={632} r={9} fill={O} /><T x={88} y={641} a="start" s={26} c={O} b>EQ</T>
      <path d="M920 545V640L1010 575V635Z" fill="none" stroke={O} strokeWidth={4} />
      <path d="M945 585L1010 635L945 650V610L1005 550" fill="none" stroke="#555" strokeWidth={4} />
    </>
  );
}

function Wah({ p, set, on, toggle }: { p: P; set: Set_; on: boolean; toggle: () => void }) {
  const [fav, setFav] = useState(false);
  const freq = p.freq ?? 1200, rate = p.rate ?? 0.4, depth = p.depth ?? 65, mix = p.mix ?? 100;
  const db = (f: number) => -12 + 19 / (1 + Math.pow(oct(f, freq) / 2, 4));
  const pos = Math.log(freq / 300) / Math.log(3000 / 300);
  const px = 160 + (Math.log(500 / 100) / Math.log(100)) * 500;
  return (
    <>
      <circle cx={40} cy={38} r={9} fill={O} /><T x={68} y={45} a="start" c={W} b>WAH WAH</T>
      <T x={930} y={46} s={26}>⚙</T><T x={1000} y={46} s={26}>?</T><T x={1060} y={44} s={28}>•••</T>
      <line x1={0} x2={1100} y1={75} y2={75} stroke="#333" />
      <Graph x={160} y={125} w={500} h={290} f0={100} f1={10000} db={db} dbs={[12, 6, 0, -6, -12]} ticks={[100, 200, 500, 1000, 2000, 5000, 10000]} />
      <line x1={px} x2={px} y1={125 + ((12 - db(500)) / 24) * 290} y2={415} stroke={O} strokeDasharray="7 6" />
      <circle cx={px} cy={125 + ((12 - db(500)) / 24) * 290} r={11} fill={O} stroke="#ffd2a8" strokeWidth={3} />
      <T x={410} y={485}>FREQUENCY (Hz)</T>
      <T x={705} y={125}>HIGH</T><T x={705} y={425}>LOW</T>
      <g data-drag style={{ touchAction: 'none', cursor: 'ns-resize' }} onPointerDown={(e) => drag(e, freq, 300, 3000, (v) => set({ freq: v }), true)}>
        <rect x={680} y={140} width={50} height={260} fill="transparent" />
        <line x1={705} x2={705} y1={145} y2={395} stroke="#777" strokeWidth={4} />
        <rect x={690} y={385 - pos * 240} width={30} height={20} rx={3} fill={O} />
      </g>
      <path d="M780 215L930 100L1020 140L870 260Z" fill="#232326" stroke={O} strokeWidth={8} strokeLinejoin="round" />
      <path d="M815 212L935 122M835 222L955 132M855 232L975 142" stroke="#777" strokeWidth={5} />
      <path d="M775 235L870 285L1025 165V195L870 310L775 260Z" fill="#3a3a3e" stroke="#888" />
      {([['rate', 'RATE', rate, 0.05, 8, `${rate.toFixed(2)} Hz`], ['depth', 'DEPTH', depth, 0, 100, `${Math.round(depth)}%`],
        ['mix', 'MIX', mix, 0, 100, `${Math.round(mix)}%`]] as const).map(([k, l, v, min, max, s], i) => (
        <g key={k}>
          <Knob x={795 + i * 110} y={370} v={v} min={min} max={max} on={(n) => set({ [k]: n })} />
          <T x={795 + i * 110} y={440}>{l}</T><T x={795 + i * 110} y={468} c={O}>{s}</T>
        </g>
      ))}
      <g style={{ cursor: 'pointer' }} onClick={toggle}>
        <T x={820} y={525}>OFF</T><rect x={855} y={505} width={70} height={28} rx={14} fill="#333" />
        <circle cx={on ? 911 : 869} cy={519} r={14} fill={on ? O : '#888'} /><T x={960} y={525}>ON</T>
      </g>
      <line x1={0} x2={1100} y1={550} y2={550} stroke="#333" />
      <circle cx={45} cy={610} r={11} fill={O} /><T x={78} y={626} a="start" s={50} c={O} b>WahWah</T>
      <line x1={340} x2={340} y1={580} y2={645} stroke="#444" />
      <path d="M385 630V600M400 630V585M415 630V608M430 630V595" stroke={O} strokeWidth={6} />
      <T x={470} y={621} s={26}>EQ</T>
      <g style={{ cursor: 'pointer' }} onClick={() => setFav(!fav)}>
        <rect x={820} y={585} width={190} height={55} rx={9} fill="transparent" stroke="#555" />
        <T x={915} y={620} c={fav ? O : G}>{fav ? '★' : '☆'} FAVORITE</T>
      </g>
      <T x={1055} y={615} s={28}>•••</T>
    </>
  );
}

function MbDist({ p, set }: { p: P; set: Set_ }) {
  const bands = [['lowGain', 'LOW', '20 - 150 Hz', -2.4], ['lowMidGain', 'LOW MID', '150 - 800 Hz', 1.8],
    ['highMidGain', 'HIGH MID', '800 - 4k Hz', 4.2], ['highGain', 'HIGH', '4k - 20k Hz', 2.7]] as const;
  const amp = (i: number) => {
    const band = Math.min(3, Math.floor(i / 50));
    const env = Math.pow(Math.abs(Math.sin(i * 0.16)), 3) * 0.85 + 0.12;
    return env * 62 * Math.pow(10, (p[bands[band][0]] ?? bands[band][3]) / 40) * Math.min(1, i / 25, (200 - i) / 25);
  };
  const side = (dir: number) => Array.from({ length: 201 }, (_, i) => `${40 + i * 4},${340 + dir * amp(i)}`);
  return (
    <>
      <T x={40} y={50} a="start" b>MULTIBAND DISTORTION</T>
      <path d="M838 30H856L864 50L872 30H890L872 66H856Z" fill={O} /><T x={1070} y={55} a="end" b>CARRASCO AUDIO</T>
      {bands.map(([k, l, range, d], i) => (
        <g key={k}>
          <rect x={40 + i * 200} y={180} width={200} height={320} fill={i === 2 ? '#3a1c08' : i ? '#1f140d' : '#121214'} stroke="#3a3a3d" />
          <T x={140 + i * 200} y={125} b>{l}</T><T x={140 + i * 200} y={155}>{range}</T>
          <Knob x={900} y={130 + i * 120} r={30} v={p[k] ?? d} min={-12} max={12} on={(v) => set({ [k]: v })} />
          <T x={955} y={125 + i * 120} a="start" s={17}>{l}</T><T x={955} y={148 + i * 120} a="start" s={17}>GAIN</T>
          <T x={900} y={190 + i * 120} c={O}>{(p[k] ?? d).toFixed(1)} dB</T>
        </g>
      ))}
      <polygon points={[...side(-1), ...side(1).reverse()].join(' ')} fill={O} fillOpacity={0.55} stroke={O} />
      {[[40, '20'], [240, '150'], [440, '800'], [640, '4k'], [820, '20k Hz']].map(([x, l]) => <T key={l} x={Number(x)} y={528}>{l}</T>)}
      <line x1={0} x2={1100} y1={560} y2={560} stroke="#333" />
      <circle cx={90} cy={645} r={38} fill={O} stroke="#6b320b" strokeWidth={8} />
      <T x={170} y={655} a="start" s={62} c={W} b><tspan fill={O}>MB</tspan> Distortion</T>
      <circle cx={180} cy={692} r={8} fill={O} /><T x={200} y={701} a="start" s={26} c={O}>Distortion</T>
      <line x1={680} x2={680} y1={580} y2={710} stroke="#444" />
      {['MULTIBAND DISTORTION', 'DRIVE & PER-BAND GAIN', 'ANALOG-STYLE SOUND'].map((s, i) => (
        <g key={s}><T x={720} y={608 + i * 40} c={O}>◆</T><T x={750} y={608 + i * 40} a="start" b>{s}</T></g>
      ))}
      <T x={500} y={50}>DRIVE {Math.round(p.drive ?? 35)}%</T>
      <Knob x={620} y={44} r={18} v={p.drive ?? 35} min={0} max={100} on={(v) => set({ drive: v })} />
    </>
  );
}

export function FilterPanel({ effect, onParams: commit, onChange, full }: {
  effect: EffectInstance; onParams: Set_; onChange: (fx: EffectInstance) => void; full?: boolean;
}) {
  const [p, onParams] = useLive(effect.params, commit);
  return (
    <svg viewBox={full ? (effect.type === 'auto-filter' ? '0 25 1100 370' : effect.type === 'wahwah' ? '0 80 1100 465' : '0 0 1100 560')
      : `0 0 1100 ${effect.type === 'mb-distortion' ? 750 : effect.type === 'auto-filter' ? 600 : 670}`} direction="ltr"
      style={{ width: '100%', height: full ? 'auto' : '100%', display: 'block', flexShrink: 0, background: '#121214', borderRadius: 16, border: '1px solid #3a3a3d', userSelect: 'none' }}>
      <defs>
        <linearGradient id="fp-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={O} stopOpacity="0.45" /><stop offset="1" stopColor={O} stopOpacity="0" />
        </linearGradient>
      </defs>
      {effect.type === 'auto-filter' && <AutoFilter p={p} set={onParams} />}
      {effect.type === 'resonant-filter' && <Resonant p={p} set={onParams} />}
      {effect.type === 'wahwah' && <Wah p={p} set={onParams} on={effect.enabled} toggle={() => onChange({ ...effect, enabled: !effect.enabled })} />}
      {effect.type === 'mb-distortion' && <MbDist p={p} set={onParams} />}
    </svg>
  );
}
