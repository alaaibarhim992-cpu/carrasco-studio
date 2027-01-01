import React from 'react';
import { CanonicalInstrumentId, InstrumentId } from '../../core/types';
import { resolveInstrumentId } from '../../core/instruments/registry';

interface Props {
  instrumentId: InstrumentId | CanonicalInstrumentId | string;
  className?: string;
  color?: string;
}

/** Large, filled silhouettes that read as the real instrument shape on cards. */
export const InstrumentIllustration: React.FC<Props> = ({
  instrumentId,
  className = 'w-full h-full',
  color = 'currentColor',
}) => {
  const id = resolveInstrumentId(instrumentId) as string;

  return (
    <svg
      viewBox="0 0 120 80"
      className={className}
      fill={color}
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      data-instrument-illustration={id}
    >
      {renderSilhouette(id)}
    </svg>
  );
};

function renderSilhouette(id: string): React.ReactNode {
  switch (id) {
    // —— Keys ——
    case 'grand-piano':
      return (
        <>
          <path d="M12 52 V28c0-10 8-18 20-18 12 0 16 8 26 14 8 5 16 7 16 16v12H12Z" opacity="0.95" />
          <rect x="12" y="48" width="62" height="6" rx="1" opacity="0.5" />
          {[22, 34, 46, 58].map((x) => (
            <rect key={x} x={x} y="50" width="3.2" height="12" rx="0.6" opacity="0.85" />
          ))}
          <line x1="18" y1="58" x2="18" y2="68" stroke={undefined} opacity="0.7" />
          <rect x="16" y="66" width="4" height="2" rx="1" opacity="0.7" />
          <rect x="66" y="66" width="4" height="2" rx="1" opacity="0.7" />
          <path d="M18 58v10M68 58v10" stroke="currentColor" strokeWidth="2" fill="none" opacity="0.7" />
        </>
      );
    case 'electric-piano':
      return (
        <>
          <rect x="14" y="22" width="92" height="36" rx="5" opacity="0.92" />
          <rect x="18" y="28" width="84" height="10" rx="2" opacity="0.35" />
          {[26, 38, 50, 62, 74, 86].map((x) => (
            <rect key={x} x={x} y="40" width="4" height="14" rx="0.8" opacity="0.9" />
          ))}
          <circle cx="24" cy="32" r="2.2" opacity="0.55" />
          <circle cx="34" cy="32" r="2.2" opacity="0.55" />
          <circle cx="44" cy="32" r="2.2" opacity="0.55" />
        </>
      );
    case 'wurlitzer':
      return (
        <>
          <path d="M18 30l8-10h68l8 10v28H18V30Z" opacity="0.95" />
          <rect x="22" y="42" width="76" height="4" opacity="0.4" />
          {[32, 48, 64, 80].map((x) => (
            <rect key={x} x={x} y="46" width="4" height="12" rx="0.8" opacity="0.9" />
          ))}
          <path d="M28 58 L22 70 M92 58 L98 70" stroke="currentColor" strokeWidth="3" fill="none" opacity="0.75" />
        </>
      );
    case 'hammond-organ':
      return (
        <>
          <rect x="16" y="16" width="88" height="48" rx="4" opacity="0.92" />
          {[28, 40, 52, 64, 76, 88].map((x, i) => (
            <rect key={x} x={x} y={20} width="4" height={10 + (i % 3) * 3} rx="1" opacity="0.85" />
          ))}
          <rect x="20" y="40" width="80" height="3" opacity="0.35" />
          <rect x="20" y="50" width="80" height="8" rx="1" opacity="0.5" />
        </>
      );
    case 'pipe-organ':
      return (
        <>
          <rect x="20" y="52" width="80" height="14" rx="2" opacity="0.9" />
          {[
            [26, 28, 8],
            [38, 18, 10],
            [52, 12, 12],
            [68, 20, 10],
            [82, 30, 8],
          ].map(([x, y, w]) => (
            <rect key={x} x={x} y={y} width={w} height={52 - y} rx="1.5" opacity="0.92" />
          ))}
        </>
      );
    case 'harpsichord':
      return (
        <>
          <path d="M16 54V24c0-6 10-10 18-8l52 12c3 1 4 3 4 6v20H16Z" opacity="0.95" />
          <path d="M28 24 L88 42" stroke="currentColor" strokeWidth="1.5" fill="none" opacity="0.45" />
          <rect x="16" y="46" width="74" height="4" opacity="0.4" />
          <path d="M30 54v12M76 54v12" stroke="currentColor" strokeWidth="2.5" fill="none" opacity="0.7" />
        </>
      );
    case 'clavichord':
      return (
        <>
          <rect x="12" y="26" width="96" height="28" rx="3" opacity="0.92" />
          <rect x="18" y="32" width="84" height="2" opacity="0.4" />
          <rect x="18" y="38" width="84" height="2" opacity="0.35" />
          {[28, 48, 68, 88].map((x) => (
            <rect key={x} x={x} y="42" width="3.5" height="10" rx="0.6" opacity="0.85" />
          ))}
        </>
      );
    case 'celesta':
      return (
        <>
          <rect x="22" y="18" width="76" height="44" rx="4" opacity="0.92" />
          <path d="M60 28l4 8 9 3-9 3-4 8-4-8-9-3 9-3z" opacity="0.55" />
          <rect x="22" y="50" width="76" height="4" opacity="0.4" />
          <path d="M36 54v10M84 54v10" stroke="currentColor" strokeWidth="2.5" fill="none" opacity="0.7" />
        </>
      );
    case 'accordion':
      return (
        <>
          <rect x="14" y="18" width="18" height="44" rx="3" opacity="0.95" />
          <rect x="88" y="18" width="18" height="44" rx="3" opacity="0.95" />
          {[36, 44, 52, 60, 68, 76].map((x) => (
            <rect key={x} x={x} y="22" width="5" height="36" rx="1" opacity="0.75" />
          ))}
          <circle cx="23" cy="30" r="3" opacity="0.5" />
          <circle cx="97" cy="40" r="3" opacity="0.5" />
        </>
      );
    case 'harmonium':
      return (
        <>
          <rect x="18" y="24" width="84" height="36" rx="3" opacity="0.92" />
          <rect x="24" y="30" width="72" height="8" rx="1" opacity="0.4" />
          {[30, 42, 54, 66, 78].map((x) => (
            <rect key={x} x={x} y="42" width="4" height="14" rx="0.7" opacity="0.85" />
          ))}
          <rect x="40" y="18" width="40" height="8" rx="2" opacity="0.7" />
        </>
      );

    // —— Strings ——
    case 'violin':
    case 'viola':
      return (
        <>
          <ellipse cx="52" cy="48" rx="16" ry="22" opacity="0.95" />
          <ellipse cx="52" cy="28" rx="11" ry="14" opacity="0.9" />
          <rect x="50" y="8" width="4" height="22" rx="1" opacity="0.95" />
          <path d="M48 10c8-6 16-4 20 2" stroke="currentColor" strokeWidth="2" fill="none" opacity="0.8" />
          <circle cx="52" cy="40" r="3" opacity="0.35" />
          <path d="M44 36c4 6 12 6 16 0" stroke="currentColor" strokeWidth="1.5" fill="none" opacity="0.5" />
        </>
      );
    case 'cello':
    case 'double-bass':
      return (
        <>
          <ellipse cx="58" cy="50" rx={id === 'double-bass' ? 18 : 15} ry={id === 'double-bass' ? 24 : 20} opacity="0.95" />
          <ellipse cx="58" cy="28" rx="12" ry="14" opacity="0.9" />
          <rect x="56" y="6" width="4" height="24" rx="1" opacity="0.95" />
          <path d="M54 8c10-8 20-4 24 4" stroke="currentColor" strokeWidth="2.2" fill="none" opacity="0.8" />
          <rect x="56" y="68" width="4" height="8" rx="1" opacity="0.8" />
        </>
      );
    case 'string-ensemble':
      return (
        <>
          {[0, 1, 2].map((i) => (
            <g key={i} transform={`translate(${i * 18},0)`} opacity={0.85 - i * 0.15}>
              <ellipse cx="34" cy="48" rx="10" ry="16" />
              <ellipse cx="34" cy="30" rx="7" ry="10" />
              <rect x="32.5" y="12" width="3" height="18" rx="0.8" />
            </g>
          ))}
        </>
      );
    case 'harp':
      return (
        <>
          <path d="M30 70 V18c0-6 8-10 16-8 28 6 44 28 44 52H30Z" opacity="0.35" />
          <path d="M34 68 V22c22 4 38 24 40 46" stroke="currentColor" strokeWidth="3" fill="none" opacity="0.95" />
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <line
              key={i}
              x1={38 + i * 5}
              y1={24 + i * 2}
              x2={38 + i * 5}
              y2={66}
              stroke="currentColor"
              strokeWidth="1.2"
              opacity={0.55}
            />
          ))}
        </>
      );
    case 'acoustic-guitar':
    case 'nylon-guitar':
    case 'electric-guitar':
    case 'electric-bass':
    case 'banjo':
    case 'ukulele':
    case 'oud': {
      const isBass = id === 'electric-bass';
      const isBanjo = id === 'banjo';
      const isUke = id === 'ukulele';
      const isOud = id === 'oud';
      const bodyRx = isUke ? 14 : isBass ? 16 : 18;
      const bodyRy = isUke ? 18 : isBass ? 20 : 22;
      return (
        <>
          {isBanjo || isOud ? (
            <circle cx="48" cy="48" r={isOud ? 20 : 18} opacity="0.95" />
          ) : (
            <ellipse cx="48" cy="48" rx={bodyRx} ry={bodyRy} opacity="0.95" />
          )}
          {!isBanjo && <circle cx="48" cy="48" r="6" opacity="0.3" />}
          <rect x="46" y="8" width={isBass ? 5 : 4} height={isUke ? 28 : 34} rx="1.5" opacity="0.95" />
          <rect x="42" y="6" width={isBass ? 12 : 10} height="8" rx="2" opacity="0.9" />
          {id === 'electric-guitar' && (
            <rect x="40" y="42" width="16" height="6" rx="1" opacity="0.45" />
          )}
        </>
      );
    }

    // —— Eastern ——
    case 'qanun':
      return (
        <>
          <path d="M16 28h88v32c0 4-6 8-14 8H30c-8 0-14-4-14-8V28Z" opacity="0.92" />
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <line
              key={i}
              x1={24 + i * 10}
              y1={32}
              x2={24 + i * 10}
              y2={60}
              stroke="currentColor"
              strokeWidth="1.3"
              opacity="0.55"
            />
          ))}
        </>
      );
    case 'ney':
    case 'flute':
    case 'clarinet':
    case 'oboe':
    case 'bassoon':
    case 'mizmar':
      return (
        <>
          <rect x="18" y="36" width="84" height={id === 'bassoon' ? 10 : 7} rx="3.5" opacity="0.95" />
          {[30, 42, 54, 66, 78].map((x) => (
            <circle key={x} cx={x} cy="39.5" r="1.8" opacity="0.45" />
          ))}
          {id === 'clarinet' || id === 'oboe' ? (
            <path d="M18 40 L10 48 L18 44Z" opacity="0.9" />
          ) : (
            <circle cx="18" cy="39.5" r="3.5" opacity="0.7" />
          )}
        </>
      );
    case 'tabla':
    case 'darbuka':
      return (
        <>
          <ellipse cx="60" cy="28" rx="22" ry="8" opacity="0.95" />
          <path d="M38 28 v28c0 10 10 16 22 16s22-6 22-16V28" opacity="0.85" />
          <ellipse cx="60" cy="28" rx="14" ry="5" opacity="0.35" />
        </>
      );
    case 'daf':
    case 'riq':
      return (
        <>
          <circle cx="60" cy="40" r="28" opacity="0.25" />
          <circle cx="60" cy="40" r="24" fill="none" stroke="currentColor" strokeWidth="5" opacity="0.95" />
          <circle cx="60" cy="40" r="16" opacity="0.2" />
          {id === 'riq' &&
            [0, 1, 2, 3, 4, 5].map((i) => {
              const a = (i / 6) * Math.PI * 2;
              return (
                <circle
                  key={i}
                  cx={60 + Math.cos(a) * 24}
                  cy={40 + Math.sin(a) * 24}
                  r="2.5"
                  opacity="0.7"
                />
              );
            })}
        </>
      );
    case 'plucks':
      return (
        <>
          <ellipse cx="55" cy="48" rx="16" ry="20" opacity="0.95" />
          <rect x="53" y="12" width="4" height="30" rx="1" opacity="0.95" />
          <rect x="48" y="10" width="14" height="8" rx="2" opacity="0.9" />
        </>
      );

    // —— Winds / Brass ——
    case 'saxophone':
      return (
        <>
          <path
            d="M40 12c0 0 4 8 4 18 0 10-2 16-2 24 0 12 14 22 28 18 8-2 12-10 10-18"
            stroke="currentColor"
            strokeWidth="8"
            fill="none"
            strokeLinecap="round"
            opacity="0.95"
          />
          <rect x="36" y="8" width="10" height="8" rx="2" opacity="0.9" />
          <circle cx="78" cy="52" r="8" opacity="0.35" />
        </>
      );
    case 'bagpipes':
      return (
        <>
          <ellipse cx="50" cy="44" rx="22" ry="20" opacity="0.92" />
          <rect x="68" y="16" width="5" height="36" rx="2" opacity="0.9" />
          <rect x="78" y="20" width="4" height="30" rx="2" opacity="0.8" />
          <rect x="86" y="24" width="4" height="26" rx="2" opacity="0.7" />
          <path d="M40 30c-12-4-18 8-12 16" stroke="currentColor" strokeWidth="4" fill="none" opacity="0.85" />
        </>
      );
    case 'trumpet':
    case 'trombone':
    case 'tuba':
    case 'french-horn':
    case 'brass-section':
      if (id === 'french-horn') {
        return (
          <>
            <circle cx="58" cy="42" r="20" fill="none" stroke="currentColor" strokeWidth="7" opacity="0.95" />
            <circle cx="58" cy="42" r="10" fill="none" stroke="currentColor" strokeWidth="4" opacity="0.7" />
            <path d="M78 42 L100 30" stroke="currentColor" strokeWidth="5" strokeLinecap="round" opacity="0.9" />
          </>
        );
      }
      if (id === 'tuba') {
        return (
          <>
            <ellipse cx="55" cy="48" rx="24" ry="18" opacity="0.9" />
            <path d="M30 40c-8 0-12 8-8 16h20" opacity="0.85" />
            <rect x="70" y="20" width="6" height="28" rx="2" opacity="0.9" />
            <ellipse cx="73" cy="18" rx="8" ry="5" opacity="0.8" />
          </>
        );
      }
      return (
        <>
          <rect x="16" y="36" width={id === 'trombone' ? 70 : 60} height="8" rx="3" opacity="0.95" />
          <path d="M76 40 L104 28 L104 52 Z" opacity="0.9" />
          {id === 'trumpet' && (
            <>
              <rect x="36" y="28" width="5" height="10" rx="1" opacity="0.8" />
              <rect x="46" y="28" width="5" height="10" rx="1" opacity="0.8" />
              <rect x="56" y="28" width="5" height="10" rx="1" opacity="0.8" />
            </>
          )}
        </>
      );

    // —— Mallets ——
    case 'xylophone':
    case 'marimba':
    case 'vibraphone':
    case 'glockenspiel':
      return (
        <>
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <rect
              key={i}
              x={18 + i * 11}
              y={24 + (i % 2) * 4}
              width="9"
              height={32 - i * 2}
              rx="1.5"
              opacity={0.95 - i * 0.04}
            />
          ))}
          <rect x="16" y="58" width="90" height="4" rx="1" opacity="0.4" />
        </>
      );
    case 'tubular-bells':
      return (
        <>
          <rect x="24" y="14" width="72" height="4" rx="1" opacity="0.85" />
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <rect key={i} x={30 + i * 12} y="18" width="5" height={40 + (i % 3) * 6} rx="2" opacity="0.92" />
          ))}
        </>
      );
    case 'kalimba':
      return (
        <>
          <rect x="28" y="22" width="64" height="40" rx="6" opacity="0.92" />
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <rect
              key={i}
              x={34 + i * 8}
              y={18}
              width="4"
              height={20 + Math.abs(3 - i) * 4}
              rx="1"
              opacity="0.95"
            />
          ))}
        </>
      );

    // —— Percussion ——
    case 'drum-kit':
      return (
        <>
          <ellipse cx="48" cy="50" rx="22" ry="14" opacity="0.95" />
          <ellipse cx="48" cy="44" rx="22" ry="8" opacity="0.55" />
          <ellipse cx="78" cy="38" rx="14" ry="10" opacity="0.9" />
          <ellipse cx="78" cy="34" rx="14" ry="5" opacity="0.5" />
          <circle cx="28" cy="30" r="10" fill="none" stroke="currentColor" strokeWidth="3" opacity="0.85" />
          <circle cx="90" cy="26" r="8" fill="none" stroke="currentColor" strokeWidth="2.5" opacity="0.8" />
        </>
      );
    case 'timpani':
      return (
        <>
          <ellipse cx="60" cy="36" rx="28" ry="12" opacity="0.95" />
          <path d="M32 36 v20c0 8 12 14 28 14s28-6 28-14V36" opacity="0.85" />
          <ellipse cx="60" cy="36" rx="18" ry="7" opacity="0.35" />
        </>
      );
    case 'congas':
      return (
        <>
          {[0, 1].map((i) => (
            <g key={i} transform={`translate(${i * 36},0)`}>
              <ellipse cx="40" cy="24" rx="14" ry="6" opacity="0.95" />
              <path d="M26 24 v36c0 6 6 10 14 10s14-4 14-10V24" opacity="0.85" />
            </g>
          ))}
        </>
      );
    case 'cymbals':
      return (
        <>
          <ellipse cx="60" cy="40" rx="34" ry="10" opacity="0.9" />
          <ellipse cx="60" cy="38" rx="12" ry="4" opacity="0.45" />
          <rect x="58" y="40" width="4" height="24" rx="1" opacity="0.8" />
        </>
      );
    case 'triangle':
      return (
        <path
          d="M60 16 L96 64 H24 Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="5"
          strokeLinejoin="round"
          opacity="0.95"
        />
      );
    case 'gong':
      return (
        <>
          <circle cx="60" cy="40" r="28" opacity="0.9" />
          <circle cx="60" cy="40" r="16" opacity="0.35" />
          <circle cx="60" cy="40" r="6" opacity="0.55" />
        </>
      );

    // —— Synths ——
    case 'analog-lead':
    case 'super-saw':
    case 'pluck':
    case 'warm-pad':
    case 'velvet-pad':
    case 'fm-bell':
    case 'arp':
    case 'theremin':
    case 'choir':
      return (
        <>
          <rect x="20" y="18" width="80" height="44" rx="6" opacity="0.9" />
          <rect x="28" y="26" width="40" height="18" rx="2" opacity="0.35" />
          {[0, 1, 2, 3, 4].map((i) => (
            <circle key={i} cx={78} cy={28 + i * 7} r="2.5" opacity="0.7" />
          ))}
          <rect x="28" y="50" width="64" height="6" rx="1" opacity="0.5" />
          {id === 'theremin' && (
            <>
              <rect x="30" y="12" width="3" height="10" opacity="0.8" />
              <rect x="88" y="40" width="18" height="3" opacity="0.8" />
            </>
          )}
        </>
      );
    case '808-sub':
    case 'sub-bass':
    case 'bass':
      return (
        <>
          <rect x="24" y="22" width="72" height="36" rx="5" opacity="0.92" />
          <circle cx="48" cy="40" r="12" opacity="0.4" />
          <circle cx="48" cy="40" r="5" opacity="0.7" />
          <rect x="68" y="30" width="20" height="4" rx="1" opacity="0.55" />
          <rect x="68" y="38" width="16" height="4" rx="1" opacity="0.45" />
          <rect x="68" y="46" width="22" height="4" rx="1" opacity="0.55" />
        </>
      );

    default:
      return (
        <>
          <rect x="28" y="22" width="64" height="36" rx="6" opacity="0.85" />
          <circle cx="60" cy="40" r="10" opacity="0.4" />
        </>
      );
  }
}
