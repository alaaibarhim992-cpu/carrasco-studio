import React, { useEffect, useRef, useState } from 'react';
import { audioEngine } from '../core/audioEngine';
import { Language } from '../core/types';

const db = (v: number) => (v > 0.00001 ? `${(20 * Math.log10(v)).toFixed(1)} dB` : '—');
const level = (v: number) => (Number.isFinite(v) && v > -90 ? v.toFixed(1) : '—');

/** Live master spectrum, peak and loudness while the project plays. */
export const LiveAnalyzer: React.FC<{ lang: Language }> = ({ lang }) => {
  const ar = lang === 'ar';
  const canvas = useRef<HTMLCanvasElement>(null);
  const [stats, setStats] = useState({ peak: 0, rms: -100, lufs: -100, clipping: false });
  const held = useRef(0);

  useEffect(() => {
    let lastText = 0;
    // About 20 frames a second is enough to watch and easy on phones.
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      const m = audioEngine.getMeterSnapshot();
      const el = canvas.current;
      const g = el?.getContext('2d');
      if (el && g) {
        g.clearRect(0, 0, el.width, el.height);
        g.fillStyle = '#f97316';
        const bars = m.spectrum.length;
        const w = el.width / Math.max(1, bars);
        for (let i = 0; i < bars; i++) {
          const h = (m.spectrum[i] / 255) * el.height;
          g.fillRect(i * w, el.height - h, Math.max(1, w - 1), h);
        }
      }
      held.current = Math.max(held.current, m.peakL, m.peakR);
      if (Date.now() - lastText > 250) {
        lastText = Date.now();
        setStats({ peak: held.current, rms: m.rmsDb, lufs: m.lufs, clipping: m.clipping });
      }
    }, 50);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div dir={ar ? 'rtl' : 'ltr'} className="shrink-0 rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-2.5 flex flex-col gap-1.5">
      <span className="text-xs font-bold text-[var(--studio-text-strong)]">{ar ? 'محلل الصوت المباشر' : 'Live Audio Analyzer'}</span>
      <canvas ref={canvas} width={384} height={90} className="w-full h-24" dir="ltr" />
      <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--studio-text)]">
        <span>Peak: <b dir="ltr">{db(stats.peak)}</b></span>
        <span>RMS: <b dir="ltr">{level(stats.rms)}</b></span>
        <span>LUFS: <b dir="ltr">{level(stats.lufs)}</b></span>
        {stats.clipping && <span className="text-red-400 font-bold">{ar ? 'تشويش!' : 'Clipping!'}</span>}
        <button type="button" className="underline" onClick={() => { held.current = 0; }}>
          {ar ? 'تصفير الـ Peak' : 'Reset peak'}
        </button>
      </div>
    </div>
  );
};
