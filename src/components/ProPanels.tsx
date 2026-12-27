import React, { useState } from 'react';
import { EffectInstance } from '../core/types';
import { bandDb, EQ5, EQ8, filterSpec, formants } from '../core/proFilters';
import { FxPanel } from './FxPanels';
import { LofiPanel } from './LofiPanels';
import { isLofi } from '../core/lofiDsp';
import { ModPanel } from './ModPanels';
import { isMod } from '../core/modDsp';
import { SpacePanel } from './SpacePanels';
import { isSpace } from '../core/spaceDsp';
import { UtilPanel } from './UtilPanels';
import { isUtil } from '../core/utilDsp';
import { PitchPanel } from './PitchPanels';
import { isPitch } from '../core/pitchDsp';
import { AuraPanel } from './AuraPanels';
import { isAura } from '../core/auraDsp';
import { RhythmPanel } from './RhythmPanels';
import { isRhythm } from '../core/rhythmDsp';
import { isFx } from '../core/fxDsp';
import { drag, Graph, Knob, Meter, T, useLive } from './FilterPanels';

const O = '#ff8a1f', GOLD = '#f0b45a', BLUE = '#35d0f0', W = '#f2f2f2';
type P = Record<string, number>;
const hz = (f: number) => (f >= 1000 ? `${(f / 1000).toFixed(2)} kHz` : `${Math.round(f)} Hz`);
const dB = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`;
const pct = (v: number) => `${Math.round(v)}%`;
const TICKS = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];

export function ProPanel({ effect, onParams: commit, onChange, full }: {
  effect: EffectInstance; onParams: (p: P) => void; onChange: (fx: EffectInstance) => void; full?: boolean;
}) {
  const [band, setBand] = useState(2);
  const [p, onParams] = useLive(effect.params, commit);
  const t = effect.type as string, spec = filterSpec(t, p);
  if (isRhythm(t)) return <RhythmPanel effect={effect} onParams={commit} onChange={onChange} full={full} />;
  if (isAura(t)) return <AuraPanel effect={effect} onParams={commit} onChange={onChange} full={full} />;
  if (isPitch(t)) return <PitchPanel effect={effect} onParams={commit} onChange={onChange} full={full} />;
  if (isUtil(t)) return <UtilPanel effect={effect} onParams={commit} onChange={onChange} full={full} />;
  if (isSpace(t)) return <SpacePanel effect={effect} onParams={commit} onChange={onChange} full={full} />;
  if (isMod(t)) return <ModPanel effect={effect} onParams={commit} onChange={onChange} full={full} />;
  if (isLofi(t)) return <LofiPanel effect={effect} onParams={commit} onChange={onChange} full={full} />;
  if (isFx(t)) return <FxPanel effect={effect} onParams={commit} onChange={onChange} full={full} />;
  const accent = ['eq-5', 'biquad-filter', 'formant-filter'].includes(t) ? GOLD : O;

  // shorter graph in the plugin window so the controls fit on a phone held sideways
  const H = full ? 180 : 300, up = `translate(0 ${H - 300})`;
  const K = (x: number, y: number, k: string, label: string, def: number, min: number, max: number,
    fmt: (v: number) => string, log = false, c = accent) => (
    <g key={k}>
      <T x={x} y={y - 55} b>{label}</T>
      <Knob x={x} y={y} r={32} c={c} v={p[k] ?? def} min={min} max={max} log={log} on={(v) => onParams({ [k]: v })} />
      <T x={x} y={y + 68} c={c}>{fmt(p[k] ?? def)}</T>
    </g>
  );
  const Seg = (x: number, y: number, w: number, items: (string | number)[], sel: number, on: (i: number) => void, c = accent) =>
    items.map((label, i) => (
      <g key={label} style={{ cursor: 'pointer' }} onClick={() => on(i)}>
        <rect x={x + i * w} y={y} width={w - 4} height={40} rx={8} fill={i === sel ? '#3a2408' : '#1b1b1e'} stroke={i === sel ? c : '#48484c'} />
        <T x={x + i * w + w / 2 - 2} y={y + 26} s={15} c={i === sel ? c : '#aaa'}>{label}</T>
      </g>
    ));
  const total = (f: number) => spec.parallel.length
    ? 20 * Math.log10(spec.parallel.reduce((a, b) => a + b.g * Math.pow(10, bandDb(b, f) / 20), 1e-6))
    : spec.series.reduce((a, b) => a + bandDb(b, f), 0);
  const graph = (w: number, db = total) => (
    <Graph x={80} y={100} w={w} h={H} f0={20} f1={20000} db={db} dbs={[12, 6, 0, -6, -12]} ticks={TICKS} />
  );
  const dot = (f: number, label: string, i: number, k: string, v: number, w = 960) => {
    const x = 80 + (Math.log(f / 20) / Math.log(1000)) * w;
    const y = 100 + ((12 - Math.max(-12, Math.min(12, total(f)))) / 24) * H;
    return (
      <g key={label} data-drag style={{ touchAction: 'none', cursor: 'pointer' }}
        onPointerDown={(e) => { setBand(i); if (k) drag(e, v, -12, 12, (n) => onParams({ [k]: n })); }}>
        <circle cx={x} cy={y} r={26} fill="transparent" />
        <circle cx={x} cy={y} r={13} fill="#201408" stroke={accent} strokeWidth={4} />
        <T x={x} y={y - 22} c={accent}>{label}</T>
      </g>
    );
  };

  let title = '', name = '', body: React.ReactNode = null;
  if (t === 'eq-5') {
    title = 'PARAMETRIC EQ  |  5-BAND PRECISION';
    name = 'Parametric EQ';
    const b = spec.series[band] ?? spec.series[2];
    const kind = ['lowshelf', 'peaking', 'highshelf'].indexOf(b.type);
    body = (
      <>
        {graph(960)}
        {spec.series.map((s, i) => dot(s.f, String(i + 1), i, `g${i}`, s.g))}
        <g transform={up}>
        {Seg(40, 505, 80, ['1', '2', '3', '4', '5'], band, setBand)}
        {K(520, 540, `f${band}`, 'FREQ', EQ5[band] ?? 800, 20, 20000, hz, true)}
        {K(630, 540, `g${band}`, 'GAIN', 0, -12, 12, dB)}
        {K(740, 540, `q${band}`, 'Q', 1.4, 0.1, 10, (v) => v.toFixed(2), true)}
        {Seg(820, 520, 86, ['Lo Shelf', 'Peaking', 'Hi Shelf'], kind, (i) => onParams({ [`t${band}`]: i }))}
        </g>
      </>
    );
  } else if (t === 'eq-8') {
    title = '8 BAND EQUALIZER  |  PRECISION SERIES';
    name = '8 Band Equalizer';
    body = (
      <>
        {graph(960)}
        <g transform={up}>
        {EQ8.map((f, i) => {
          const g = p[`g${i}`] ?? 0, x = 65 + i * 105;
          return (
            <g key={f} data-drag style={{ touchAction: 'none', cursor: 'ns-resize' }} onPointerDown={(e) => drag(e, g, -12, 12, (n) => onParams({ [`g${i}`]: n }))}>
              <rect x={x - 40} y={440} width={80} height={220} fill="transparent" />
              <T x={x} y={462} s={16} c={W}>{f >= 1000 ? `${f / 1000} kHz` : `${f} Hz`}</T>
              <line x1={x} x2={x} y1={485} y2={625} stroke="#555" strokeWidth={5} />
              <rect x={x - 16} y={545 - g * 5} width={32} height={20} rx={4} fill={O} />
              <T x={x} y={658} s={16} c={O}>{dB(g)}</T>
            </g>
          );
        })}
        {K(945, 510, 'q', 'Q', 1, 0.3, 6, (v) => v.toFixed(2), true)}
        {K(1040, 510, 'mix', 'MIX', 100, 0, 100, pct)}
        <g style={{ cursor: 'pointer' }} onClick={() => onParams(Object.fromEntries(EQ8.map((_, i) => [`g${i}`, 0])))}>
          <rect x={940} y={610} width={105} height={40} rx={8} fill="#1b1b1e" stroke="#666" /><T x={992} y={636}>RESET</T>
        </g>
        </g>
      </>
    );
  } else if (t === 'biquad-filter') {
    title = 'BIQUAD FILTER';
    name = 'Biquad Filter';
    const mode = Math.round(p.mode ?? 4);
    body = (
      <>
        {graph(960)}
        {dot(spec.series[0].f, '●', 0, mode > 3 ? 'gain' : '', p.gain ?? 4)}
        {Seg(215, 25, 106, ['LOW PASS', 'HIGH PASS', 'BAND PASS', 'NOTCH', 'PEAKING', 'HI SHELF'], mode, (i) => onParams({ mode: i }))}
        <g transform={up}>
        {K(160, 540, 'freq', 'FREQ', 1200, 20, 20000, hz, true)}
        {K(420, 540, 'q', 'Q', 0.71, 0.1, 10, (v) => v.toFixed(2), true)}
        {K(680, 540, 'gain', 'GAIN', 4, -12, 12, dB)}
        {K(940, 540, 'mix', 'MIX', 100, 0, 100, pct)}
        </g>
      </>
    );
  } else if (t === 'multi-filter') {
    title = 'FILTER  •  CUTOFF  •  RESONANCE  •  DRIVE';
    name = 'Filter';
    const lfo = Array.from({ length: 61 }, (_, i) => `${800 + i * 4},${320 - Math.sin(i / 5) * 18 * ((p.mod ?? 0) / 100)}`).join(' ');
    body = (
      <>
        {graph(660)}
        <T x={785} y={110} a="start">TYPE</T>
        {Seg(785, 125, 72, ['LP', 'BP', 'HP', 'NOTCH'], Math.round(p.mode ?? 0), (i) => onParams({ mode: i }))}
        <T x={785} y={205} a="start">SLOPE</T>
        {Seg(785, 220, 96, ['12 dB', '24 dB', '48 dB'], [12, 24, 48].indexOf(p.slope ?? 24), (i) => onParams({ slope: [12, 24, 48][i] }))}
        <T x={800} y={295} a="start" s={15}>MODULATION</T><polyline points={lfo} fill="none" stroke={O} strokeWidth={3} />
        <g transform={up}>
        {K(90, 540, 'freq', 'CUTOFF', 1240, 20, 20000, hz, true)}
        {K(270, 540, 'res', 'RESONANCE', 40, 0, 100, pct)}
        {K(450, 540, 'drive', 'DRIVE', 0, 0, 18, dB)}
        {K(630, 540, 'mix', 'MIX', 100, 0, 100, pct)}
        {K(810, 540, 'mod', 'MOD', 0, 0, 100, pct)}
        {K(990, 540, 'rate', 'RATE', 0.5, 0.05, 10, (v) => `${v.toFixed(2)} Hz`, true)}
        </g>
      </>
    );
  } else if (t === 'formant-filter') {
    title = 'FORMANT FILTER';
    name = 'Formant';
    const fs = formants(p), v = p.vowel ?? 0;
    body = (
      <>
        {graph(960)}
        {fs.map((f, i) => dot(f, `F${i + 1}`, i, '', 0))}
        <T x={1040} y={88} a="end" c={GOLD} s={16}>{fs.map((f, i) => `F${i + 1} ${Math.round(f)} Hz`).join('    ')}</T>
        <g transform={up}>
        <T x={60} y={470} a="start">VOWEL MORPH</T>
        <rect x={50} y={490} width={520} height={90} rx={45} fill="#1a1206" stroke={GOLD} />
        <circle cx={110 + v * 100} cy={535} r={38} fill="none" stroke={GOLD} strokeWidth={4} />
        {['A', 'E', 'I', 'O', 'U'].map((l, i) => (
          <g key={l} style={{ cursor: 'pointer' }} onClick={() => onParams({ vowel: i })}>
            <circle cx={110 + i * 100} cy={535} r={40} fill="transparent" /><T x={110 + i * 100} y={547} s={34} c={W}>{l}</T>
          </g>
        ))}
        {K(690, 540, 'shift', 'SHIFT', 0, -12, 12, (n) => `${n.toFixed(1)} st`)}
        {K(840, 540, 'res', 'RESONANCE', 68, 0, 100, pct)}
        {K(990, 540, 'mix', 'MIX', 100, 0, 100, pct)}
        </g>
      </>
    );
  } else if (t === 'lp-hp') {
    title = 'FILTER  |  DUAL';
    name = 'Low Pass High Pass';
    const half = (from: number) => (f: number) => spec.series.slice(from, from + 4).reduce((a, b) => a + bandDb(b, f), 0);
    const side = (x: number, pre: string, label: string, f: number, r: number, s: number, c: string) => (
      <>
        <T x={x + 180} y={462} c={c} b>{`${label}  ${p[`${pre}s`] ?? s} dB/OCT`}</T>
        {K(x + 100, 540, `${pre}f`, 'FREQ', f, 20, 20000, hz, true, c)}
        {K(x + 260, 540, `${pre}r`, 'RES', r, 0, 100, pct, false, c)}
        {Seg(x + 70, 625, 56, [12, 24, 48], [12, 24, 48].indexOf(p[`${pre}s`] ?? s), (i) => onParams({ [`${pre}s`]: [12, 24, 48][i] }), c)}
      </>
    );
    body = (
      <>
        {graph(960, half(0))}
        <g style={{ filter: 'hue-rotate(165deg)' }}>{graph(960, half(4))}</g>
        <g transform={up}>
        {side(70, 'lp', 'LOW PASS', 8000, 18, 12, O)}
        {side(650, 'hp', 'HIGH PASS', 90, 12, 24, BLUE)}
        </g>
      </>
    );
  } else {
    title = 'FILTER  •  RESONANT';
    name = 'Resonant Filter';
    body = (
      <>
        {graph(660)}
        {[0, 1, 2].map((i) => <ellipse key={i} cx={915} cy={290} rx={130 - i * 14} ry={38 - i * 7} fill="none" stroke={O} opacity={0.6} />)}
        <path d="M800 290C870 290 885 120 915 120S960 290 1030 290" fill="url(#pp)" stroke={O} strokeWidth={4} />
        {Seg(775, 370, 96, ['LOWPASS', 'BANDPASS', 'HIGHPASS'], Math.round(p.mode ?? 1), (i) => onParams({ mode: i }))}
        <g transform={up}>
        {K(150, 540, 'freq', 'FREQ', 1020, 20, 20000, hz, true)}
        {K(370, 540, 'res', 'RES', 42, 0, 100, pct)}
        {K(590, 540, 'drive', 'DRIVE', 3.2, 0, 18, dB)}
        {K(810, 540, 'mix', 'MIX', 80, 0, 100, pct)}
        <T x={1000} y={485}>OUT</T><Meter x={985} y={500} lit={5} />
        </g>
      </>
    );
  }

  return (
    <svg viewBox={full ? (t === 'biquad-filter' ? '0 0 1100 570' : '0 70 1100 500') : '0 0 1100 800'} direction="ltr" style={{ width: '100%', height: full ? 'auto' : '100%', display: 'block', flexShrink: 0, userSelect: 'none', background: '#0f0f11', border: `2px solid ${accent}`, borderRadius: 20, boxShadow: `0 0 18px ${accent}55` }}>
      <defs>
        <linearGradient id="pp" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={accent} stopOpacity="0.7" /><stop offset="1" stopColor={accent} stopOpacity="0" />
        </linearGradient>
        <linearGradient id="fp-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={accent} stopOpacity="0.45" /><stop offset="1" stopColor={accent} stopOpacity="0" />
        </linearGradient>
      </defs>
      {<T x={40} y={50} a="start" b>{title}</T>}
      <T x={1060} y={50} a="end" b c={accent}>CARRASCO AUDIO</T>
      {body}
      <line x1={0} x2={1100} y1={690} y2={690} stroke="#333" />
      <T x={40} y={750} a="start" s={52} c={W} b>{name}</T>
      <circle cx={50} cy={777} r={8} fill={accent} /><T x={70} y={784} a="start" c={accent}>{t === 'formant-filter' ? 'Vocal' : 'EQ'}</T>
      <g style={{ cursor: 'pointer' }} onClick={() => onChange({ ...effect, enabled: !effect.enabled })}>
        <rect x={950} y={720} width={110} height={48} rx={24} fill="#1b1b1e" stroke="#555" />
        <circle cx={978} cy={744} r={9} fill={effect.enabled ? accent : '#555'} /><T x={1022} y={750} c={W}>{effect.enabled ? 'ON' : 'OFF'}</T>
      </g>
    </svg>
  );
}
