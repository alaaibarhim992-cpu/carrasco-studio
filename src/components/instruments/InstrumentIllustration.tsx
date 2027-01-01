import React from 'react';
import { CanonicalInstrumentId, InstrumentId } from '../../core/types';
import { resolveInstrumentId } from '../../core/instruments/registry';

interface Props {
  instrumentId: InstrumentId | CanonicalInstrumentId | string;
  className?: string;
  color?: string;
}

/** Detailed instrument drawings for cards — side / 3/4 views that read as the real instrument. */
export const InstrumentIllustration: React.FC<Props> = ({
  instrumentId,
  className = 'w-full h-full',
  color = 'currentColor',
}) => {
  const id = resolveInstrumentId(instrumentId) as string;
  return (
    <svg
      viewBox="0 0 160 100"
      className={className}
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      data-instrument-illustration={id}
      style={{ color }}
    >
      {draw(id)}
    </svg>
  );
};

const F = 'currentColor';


function draw(id: string): React.ReactNode {
  // Dedicated silhouettes for instruments that previously shared a generic drawing.
  // Keep each instrument visually recognizable at the small card-preview size.
  switch (id) {
    case 'viola':
      return violinLike(1.12, false);
    case 'cello':
      return (
        <g fill={F}>
          <path d="M75 7h10v20l8 9v12c13 5 19 17 16 29-3 13-15 19-29 19S54 87 51 74c-3-12 3-24 16-29V36l8-9z" opacity=".94"/>
          <path d="M79 11v73M71 45h18" stroke={F} strokeWidth="2" opacity=".45"/>
          <path d="M62 56c-6 8-5 17 1 23M98 56c6 8 5 17-1 23" fill="none" stroke={F} strokeWidth="2" opacity=".6"/>
          <path d="M80 89v8" stroke={F} strokeWidth="3"/>
        </g>
      );
    case 'double-bass':
      return (
        <g fill={F}>
          <path d="M74 4h12v25l10 10v12c18 7 26 22 21 37-4 11-17 16-37 16S47 99 43 88c-5-15 3-30 21-37V39l10-10z" opacity=".94"/>
          <path d="M80 8v82M69 49h22" stroke={F} strokeWidth="2" opacity=".45"/>
          <path d="M80 98v2" stroke={F} strokeWidth="4"/>
        </g>
      );
    case 'nylon-guitar':
      return (
        <g fill={F}>
          <path d="M55 46c-11-9-27-3-27 13 0 9 6 16 15 18 5 12 20 17 31 9 10-7 11-21 3-29-4-4-9-6-13-6-2-3-5-4-9-5z" opacity=".95"/>
          <path d="M61 49L111 9l8 8-45 48" opacity=".94"/>
          <path d="M111 9l11-4 3 3-6 9z" opacity=".9"/>
          <circle cx="58" cy="65" r="8" opacity=".28"/>
          <path d="M61 47L81 75M65 43L85 71M69 39L89 67" stroke={F} strokeWidth="1" opacity=".55"/>
        </g>
      );
    case 'plucks':
      return (
        <g fill={F}>
          <path d="M25 44l91-16 18 16-18 30-91-16z" opacity=".94"/>
          {[0,1,2,3,4,5,6,7].map(i => <path key={i} d={`M${34+i*10} 39L${34+i*10} 67`} stroke={F} strokeWidth="1.3" opacity=".55"/>)}
          <path d="M22 44l-8 14 8 14" fill="none" stroke={F} strokeWidth="4"/>
        </g>
      );
    case 'ney':
      return (
        <g fill={F}>
          <path d="M26 80L118 18" stroke={F} strokeWidth="12" strokeLinecap="round"/>
          <path d="M30 78L122 16" stroke="#000" strokeWidth="2" opacity=".25"/>
          {[0,1,2,3,4,5].map(i => <circle key={i} cx={42+i*12} cy={68-i*8} r="2.8" opacity=".65"/>)}
          <path d="M114 14l13-8" stroke={F} strokeWidth="5" strokeLinecap="round"/>
        </g>
      );
    case 'flute':
      return (
        <g fill={F}>
          <rect x="12" y="43" width="136" height="12" rx="6" opacity=".94"/>
          <rect x="18" y="39" width="10" height="20" rx="3" opacity=".7"/>
          {[0,1,2,3,4,5,6].map(i => <circle key={i} cx={48+i*13} cy="49" r="3" fill="#111" opacity=".8"/>)}
          <path d="M135 43v12" stroke="#111" strokeWidth="2" opacity=".7"/>
        </g>
      );
    case 'clarinet':
      return (
        <g fill={F}>
          <path d="M74 8h12v62l-6 24-6-24z" opacity=".95"/>
          <path d="M74 8l6-6 6 6" opacity=".85"/>
          {[0,1,2,3,4,5,6].map(i => <circle key={i} cx="80" cy={29+i*7} r="2.6" fill="#111" opacity=".75"/>)}
          <path d="M74 72h12l-6 22z" opacity=".7"/>
        </g>
      );
    case 'oboe':
      return (
        <g fill={F}>
          <path d="M77 12h6l5 60-8 22-8-22z" opacity=".94"/>
          <path d="M80 12l-2-9h4z" opacity=".8"/>
          {[0,1,2,3,4,5].map(i => <circle key={i} cx="80" cy={31+i*7} r="2.3" fill="#111" opacity=".75"/>)}
          <path d="M72 72h16" stroke={F} strokeWidth="3" opacity=".6"/>
        </g>
      );
    case 'bassoon':
      return (
        <g fill={F}>
          <path d="M48 18h12v58c0 10 8 14 15 7V28h12v58c-13 12-39 5-39-12z" opacity=".95"/>
          <path d="M82 28l28-17 5 7-28 17" stroke={F} strokeWidth="6" fill="none"/>
          {[0,1,2,3,4].map(i => <circle key={i} cx="54" cy={35+i*9} r="2.5" fill="#111" opacity=".7"/>)}
        </g>
      );
    case 'mizmar':
      return (
        <g fill={F}>
          <path d="M77 12h7v49l19 22-7 9-26-26V12z" opacity=".94"/>
          <path d="M77 12l-5-7h17l-5 7" opacity=".8"/>
          {[0,1,2,3,4].map(i => <circle key={i} cx="80" cy={28+i*8} r="2.6" fill="#111" opacity=".7"/>)}
        </g>
      );
    case 'harmonium':
      return (
        <g fill={F}>
          <rect x="18" y="36" width="124" height="48" rx="5" opacity=".95"/>
          <rect x="35" y="17" width="90" height="20" rx="3" opacity=".78"/>
          <rect x="28" y="47" width="104" height="7" rx="2" opacity=".45"/>
          {[0,1,2,3,4,5,6,7,8,9,10,11].map(i => <rect key={i} x={30+i*8.5} y="58" width="6.5" height="18" rx="1" opacity=".95"/>)}
          <path d="M24 84h112" stroke={F} strokeWidth="3" opacity=".5"/>
        </g>
      );
    case 'tabla':
      return (
        <g fill={F}>
          <path d="M30 30q50-22 100 0l-8 43q-42 22-84 0z" opacity=".94"/>
          <ellipse cx="80" cy="30" rx="50" ry="13" opacity=".9"/>
          <ellipse cx="80" cy="30" rx="17" ry="6" fill="#111" opacity=".55"/>
          <path d="M44 74l-7 13m79-13 7 13" stroke={F} strokeWidth="4"/>
        </g>
      );
    case 'darbuka':
      return (
        <g fill={F}>
          <path d="M38 20q42-15 84 0l-9 28q-5 13-14 17l-3 22H64l-3-22q-9-4-14-17z" opacity=".95"/>
          <ellipse cx="80" cy="20" rx="42" ry="12" opacity=".9"/>
          <ellipse cx="80" cy="20" rx="14" ry="4" fill="#111" opacity=".45"/>
          <path d="M58 46h44M65 57h30" stroke={F} strokeWidth="2" opacity=".4"/>
        </g>
      );
    case 'daf':
      return (
        <g fill={F}>
          <circle cx="80" cy="50" r="37" fill="none" stroke={F} strokeWidth="12"/>
          <circle cx="80" cy="50" r="27" fill="none" stroke={F} strokeWidth="2" opacity=".5"/>
          {[0,1,2,3,4,5,6,7].map(i => <circle key={i} cx={80+Math.cos(i*Math.PI/4)*37} cy={50+Math.sin(i*Math.PI/4)*37} r="3.5" opacity=".9"/>)}
        </g>
      );
    case 'riq':
      return (
        <g fill={F}>
          <circle cx="80" cy="50" r="34" fill="none" stroke={F} strokeWidth="8"/>
          {[0,1,2,3,4].map(i => <g key={i} transform={`translate(${24+i*14},0)`}><ellipse cx="0" cy="50" rx="4" ry="12" opacity=".9"/><ellipse cx="7" cy="50" rx="4" ry="12" opacity=".55"/></g>)}
          <circle cx="80" cy="50" r="24" fill="none" stroke={F} strokeWidth="1.5" opacity=".5"/>
        </g>
      );
    case 'xylophone':
      return (
        <g fill={F}>
          {[0,1,2,3,4,5,6,7].map(i => <rect key={i} x={18+i*16} y={26+(i%2)*5} width="13" height={36-i*1.2} rx="2" opacity=".95"/>)}
          <path d="M20 72l112 0M32 72l-8 16m88-16 8 16" stroke={F} strokeWidth="3" opacity=".65"/>
          <path d="M22 18l104 0" stroke={F} strokeWidth="2" opacity=".4"/>
        </g>
      );
    case 'marimba':
      return (
        <g fill={F}>
          {[0,1,2,3,4,5,6,7].map(i => <rect key={i} x={18+i*16} y={22+(i%2)*4} width="13" height={38-i*1.1} rx="2" opacity=".95"/>)}
          {[0,1,2,3,4,5,6].map(i => <path key={i} d={`M${28+i*15} 65l-4 19h10l-2-19z`} opacity=".65"/>)}
          <path d="M16 64h128" stroke={F} strokeWidth="3"/>
        </g>
      );
    case 'vibraphone':
      return (
        <g fill={F}>
          {[0,1,2,3,4,5,6,7].map(i => <rect key={i} x={18+i*16} y={23+(i%2)*3} width="13" height="34" rx="2" opacity=".95"/>)}
          {[0,1,2,3,4,5,6,7].map(i => <path key={i} d={`M${24+i*16} 60v19`} stroke={F} strokeWidth="3" opacity=".75"/>)}
          <path d="M16 81h128" stroke={F} strokeWidth="4"/>
          {[0,1,2,3,4,5,6].map(i => <ellipse key={i} cx={30+i*16} cy="69" rx="5" ry="3" opacity=".6"/>)}
        </g>
      );
    case 'glockenspiel':
      return (
        <g fill={F}>
          {[0,1,2,3,4,5,6,7].map(i => <rect key={i} x={22+i*15} y={28+(i%2)*3} width="10" height={28-i*.8} rx="1" opacity=".95"/>)}
          <path d="M16 62h128M28 62v18m104-18v18" stroke={F} strokeWidth="3" opacity=".75"/>
          <path d="M42 17l8 8m60-8-8 8" stroke={F} strokeWidth="3" strokeLinecap="round"/>
        </g>
      );
    case '808-sub':
      return (
        <g fill={F}>
          <path d="M24 50q0-28 28-28h56q28 0 28 28t-28 28H52Q24 78 24 50z" opacity=".95"/>
          <circle cx="58" cy="50" r="19" fill="none" stroke={F} strokeWidth="5"/>
          <circle cx="58" cy="50" r="7" opacity=".75"/>
          <path d="M91 36h28m-28 10h28m-28 10h20" stroke={F} strokeWidth="4" opacity=".7"/>
        </g>
      );
    case 'sub-bass':
      return (
        <g fill={F}>
          <path d="M24 32h112v42H24z" rx="5" opacity=".92"/>
          <circle cx="54" cy="53" r="16" opacity=".25"/>
          <circle cx="54" cy="53" r="10" fill="none" stroke={F} strokeWidth="4"/>
          <path d="M84 40v26m9-26v26m9-26v26m9-26v26" stroke={F} strokeWidth="3" opacity=".65"/>
        </g>
      );
    case 'bass':
      return (
        <g fill={F}>
          <path d="M46 32q-12 8-9 24l9 22q8 10 19 2l10-10 13 10q12 8 20-3l7-19q5-14-7-25-11-9-22 0l-11 9-11-9q-9-8-18-1z" opacity=".94"/>
          <path d="M72 40L112 7l8 7-35 38" opacity=".9"/>
          <path d="M75 46L90 73M79 42L94 69M83 38L98 65" stroke={F} strokeWidth="1.4" opacity=".55"/>
        </g>
      );
    case 'analog-lead':
      return synthPanel('lead');
    case 'super-saw':
      return synthPanel('saw');
    case 'pluck':
      return synthPanel('pluck');
    case 'warm-pad':
      return synthPanel('warm');
    case 'velvet-pad':
      return synthPanel('velvet');
    case 'fm-bell':
      return synthPanel('bell');
    case 'arp':
      return synthPanel('arp');
    case 'theremin':
      return (
        <g fill={F}>
          <rect x="28" y="72" width="104" height="9" rx="3" opacity=".9"/>
          <path d="M46 72V20q0-8 8-8h10v60M104 72V18" stroke={F} strokeWidth="5" fill="none"/>
          <path d="M100 18h18" stroke={F} strokeWidth="4" strokeLinecap="round"/>
          <circle cx="60" cy="33" r="4" opacity=".7"/>
        </g>
      );
    case 'choir':
      return (
        <g fill={F}>
          {[0,1,2].map(i => <g key={i} transform={`translate(${i*28},0)`}><circle cx="48" cy="32" r="10" opacity=".9"/><path d="M32 82q2-28 16-28t16 28z" opacity=".8"/></g>)}
          <path d="M24 88h112" stroke={F} strokeWidth="3" opacity=".5"/>
        </g>
      );
    case 'trumpet':
      return brassHorn(false);
    case 'trombone':
      return brassHorn(true);

    case 'grand-piano':
      return (
        <g fill={F}>
          <path
            d="M18 62c0-2 2-4 5-5l8-2c18-4 32-18 48-22 12-3 22-2 28 4 4 4 5 10 4 16l-2 12c-1 4-4 6-8 6H28c-6 0-10-3-10-9z"
            opacity="0.95"
          />
          <path
            d="M78 18c8-6 22-8 34-2 6 3 10 9 10 16 0 2-1 3-3 3H92c-4 0-8-2-10-5-3-5-4-9-4-12z"
            opacity="0.75"
          />
          <path d="M96 34 L112 22" stroke={F} strokeWidth="2" fill="none" opacity="0.7" />
          <rect x="70" y="30" width="22" height="12" rx="1" opacity="0.45" />
          <rect x="28" y="58" width="78" height="9" rx="1" opacity="0.55" />
          {[0,1,2,3,4,5,6,7,8,9,10,11].map((i) => (
            <rect key={i} x={32 + i * 6} y="59" width="5" height="7" rx="0.4" opacity="0.9" />
          ))}
          {[0,1,3,4,5,7,8,10].map((i) => (
            <rect key={'b'+i} x={35.5 + i * 6} y="59" width="3" height="4.2" rx="0.3" opacity="0.35" />
          ))}
          <rect x="34" y="70" width="3.5" height="22" rx="1" opacity="0.85" />
          <rect x="70" y="70" width="3.5" height="22" rx="1" opacity="0.85" />
          <rect x="98" y="67" width="3.5" height="25" rx="1" opacity="0.85" />
          <ellipse cx="36" cy="93" rx="4" ry="1.5" opacity="0.5" />
          <ellipse cx="72" cy="93" rx="4" ry="1.5" opacity="0.5" />
          <ellipse cx="100" cy="93" rx="4" ry="1.5" opacity="0.5" />
          <rect x="118" y="72" width="28" height="4" rx="1" opacity="0.7" />
          <rect x="122" y="76" width="2.5" height="16" opacity="0.7" />
          <rect x="139" y="76" width="2.5" height="16" opacity="0.7" />
        </g>
      );

    case 'electric-piano':
      return (
        <g fill={F}>
          <rect x="18" y="28" width="124" height="40" rx="4" opacity="0.92" />
          <rect x="18" y="28" width="124" height="14" rx="4" opacity="0.35" />
          {[28,40,52,64].map((x) => (
            <circle key={x} cx={x} cy="35" r="3" opacity="0.7" />
          ))}
          {[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14].map((i) => (
            <rect key={i} x={24 + i * 7.5} y="46" width="6.5" height="18" rx="0.6" opacity="0.95" />
          ))}
          <rect x="30" y="68" width="3" height="20" opacity="0.75" />
          <rect x="127" y="68" width="3" height="20" opacity="0.75" />
        </g>
      );

    case 'wurlitzer':
      return (
        <g fill={F}>
          <path d="M22 36l10-12h96l10 12v34H22V36z" opacity="0.94" />
          {[0,1,2,3,4,5,6,7,8,9,10,11].map((i) => (
            <rect key={i} x={32 + i * 8} y="54" width="7" height="14" rx="0.5" opacity="0.95" />
          ))}
          <path d="M36 70 L28 92" stroke={F} strokeWidth="3.5" strokeLinecap="round" opacity="0.8" />
          <path d="M124 70 L132 92" stroke={F} strokeWidth="3.5" strokeLinecap="round" opacity="0.8" />
        </g>
      );

    case 'hammond-organ':
      return (
        <g fill={F}>
          <rect x="20" y="16" width="120" height="58" rx="3" opacity="0.92" />
          {[0,1,2,3,4,5,6,7,8].map((i) => (
            <rect key={i} x={30 + i * 11} y={22} width="5" height={8 + (i % 4) * 4} rx="1" opacity="0.85" />
          ))}
          {[0,1,2,3,4,5,6,7,8,9,10,11,12].map((i) => (
            <rect key={'k'+i} x={28 + i * 8} y="54" width="7" height="14" rx="0.4" opacity="0.9" />
          ))}
        </g>
      );

    case 'pipe-organ':
      return (
        <g fill={F}>
          <rect x="24" y="70" width="112" height="16" rx="2" opacity="0.9" />
          {[[28,40,8],[40,28,10],[54,16,12],[70,10,14],[88,18,12],[104,30,10],[118,42,8]].map(([x,y,w]) => (
            <rect key={x} x={x} y={y} width={w} height={70 - y} rx="1.5" opacity="0.92" />
          ))}
        </g>
      );

    case 'harpsichord':
      return (
        <g fill={F}>
          <path d="M20 68V30c0-8 12-14 24-12l70 14c4 1 6 4 6 8v28H20z" opacity="0.94" />
          {[0,1,2,3,4,5,6,7,8,9].map((i) => (
            <rect key={i} x={28 + i * 8} y="59" width="7" height="6" rx="0.3" opacity="0.9" />
          ))}
          <rect x="36" y="68" width="3" height="22" opacity="0.8" />
          <rect x="100" y="68" width="3" height="22" opacity="0.8" />
        </g>
      );

    case 'clavichord':
      return (
        <g fill={F}>
          <rect x="16" y="30" width="128" height="36" rx="3" opacity="0.93" />
          {[0,1,2,3,4,5,6,7,8,9,10,11,12].map((i) => (
            <rect key={i} x={24 + i * 9} y="44" width="7.5" height="16" rx="0.4" opacity="0.9" />
          ))}
        </g>
      );

    case 'celesta':
      return (
        <g fill={F}>
          <rect x="30" y="20" width="100" height="52" rx="4" opacity="0.93" />
          <path d="M80 32l5 10 11 4-11 4-5 10-5-10-11-4 11-4z" opacity="0.45" />
          <rect x="42" y="72" width="3" height="16" opacity="0.75" />
          <rect x="114" y="72" width="3" height="16" opacity="0.75" />
        </g>
      );

    case 'accordion':
      return (
        <g fill={F}>
          <rect x="14" y="20" width="28" height="60" rx="4" opacity="0.95" />
          <rect x="118" y="20" width="28" height="60" rx="4" opacity="0.95" />
          {[0,1,2,3,4,5,6,7].map((i) => (
            <path key={i} d={`M${46 + i * 8} 26 q4 24 0 48`} stroke={F} strokeWidth="5" fill="none" opacity="0.75" />
          ))}
        </g>
      );

    case 'harmonium':
      return (
        <g fill={F}>
          <rect x="24" y="28" width="112" height="44" rx="3" opacity="0.93" />
          <rect x="48" y="16" width="64" height="14" rx="2" opacity="0.7" />
          {[0,1,2,3,4,5,6,7,8,9].map((i) => (
            <rect key={i} x={32 + i * 10} y="48" width="8" height="18" rx="0.5" opacity="0.9" />
          ))}
        </g>
      );

    case 'violin':
    case 'viola':
      return violinLike(id === 'viola' ? 1.08 : 1);
    case 'cello':
      return violinLike(1.25, true);
    case 'double-bass':
      return violinLike(1.4, true);
    case 'string-ensemble':
      return (
        <g fill={F}>
          {[0,1,2].map((i) => (
            <g key={i} transform={`translate(${i * 28},0) scale(0.72)`} opacity={0.95 - i * 0.12}>
              {violinLike(1)}
            </g>
          ))}
        </g>
      );

    case 'harp':
      return (
        <g fill={F}>
          <path d="M36 88 V22c0-6 6-10 12-8 40 8 62 36 64 62" stroke={F} strokeWidth="5" fill="none" opacity="0.95" />
          <path d="M32 88h72c4 0 6 2 6 5H32c-2 0-4-2-4-5z" opacity="0.9" />
          {[0,1,2,3,4,5,6,7,8,9,10].map((i) => (
            <line key={i} x1={44 + i * 5.5} y1={28 + i * 1.8} x2={44 + i * 5.5} y2={86} stroke={F} strokeWidth="1.2" opacity={0.55} />
          ))}
        </g>
      );

    case 'acoustic-guitar':
    case 'nylon-guitar':
      return guitarDrawing('acoustic');
    case 'electric-guitar':
      return guitarDrawing('electric');
    case 'electric-bass':
      return guitarDrawing('bass');
    case 'banjo':
      return guitarDrawing('banjo');
    case 'ukulele':
      return guitarDrawing('uke');
    case 'oud':
      return guitarDrawing('oud');

    case 'qanun':
      return (
        <g fill={F}>
          <path d="M18 32h124v40c0 6-10 12-22 12H40c-12 0-22-6-22-12V32z" opacity="0.93" />
          {[0,1,2,3,4,5,6,7,8,9,10].map((i) => (
            <line key={i} x1={28 + i * 10} y1={36} x2={28 + i * 10} y2={76} stroke={F} strokeWidth="1.4" opacity="0.55" />
          ))}
        </g>
      );
    case 'ney':
    case 'flute':
    case 'clarinet':
    case 'oboe':
    case 'bassoon':
    case 'mizmar':
      return windTube(id);
    case 'tabla':
    case 'darbuka':
      return (
        <g fill={F}>
          <ellipse cx="80" cy="28" rx="32" ry="10" opacity="0.95" />
          <path d="M48 28v36c0 14 14 22 32 22s32-8 32-22V28" opacity="0.88" />
          <ellipse cx="80" cy="28" rx="20" ry="6" opacity="0.3" />
        </g>
      );
    case 'daf':
    case 'riq':
      return (
        <g fill={F}>
          <circle cx="80" cy="50" r="36" fill="none" stroke={F} strokeWidth="7" opacity="0.95" />
          <circle cx="80" cy="50" r="26" opacity="0.18" />
          {id === 'riq' && Array.from({ length: 8 }).map((_, i) => {
            const a = (i / 8) * Math.PI * 2;
            return <circle key={i} cx={80 + Math.cos(a) * 36} cy={50 + Math.sin(a) * 36} r="3.2" opacity="0.75" />;
          })}
        </g>
      );
    case 'plucks':
      return guitarDrawing('acoustic');

    case 'saxophone':
      return (
        <g fill={F}>
          <path d="M52 12c2 8 4 18 3 30-1 12-4 22 2 32 8 14 28 18 40 8" stroke={F} strokeWidth="10" fill="none" strokeLinecap="round" opacity="0.95" />
          <rect x="46" y="6" width="14" height="12" rx="2" opacity="0.9" />
          <circle cx="98" cy="78" r="12" opacity="0.35" />
        </g>
      );
    case 'bagpipes':
      return (
        <g fill={F}>
          <ellipse cx="70" cy="52" rx="30" ry="26" opacity="0.92" />
          <rect x="92" y="14" width="7" height="44" rx="2" opacity="0.9" />
          <rect x="104" y="20" width="6" height="38" rx="2" opacity="0.8" />
          <rect x="114" y="26" width="5" height="32" rx="2" opacity="0.7" />
        </g>
      );
    case 'trumpet':
      return brassHorn(false);
    case 'trombone':
      return brassHorn(true);
    case 'tuba':
      return (
        <g fill={F}>
          <ellipse cx="72" cy="58" rx="34" ry="24" opacity="0.9" />
          <rect x="96" y="22" width="8" height="36" rx="2" opacity="0.9" />
          <ellipse cx="100" cy="18" rx="12" ry="7" opacity="0.85" />
        </g>
      );
    case 'french-horn':
      return (
        <g fill={F}>
          <circle cx="72" cy="52" r="28" fill="none" stroke={F} strokeWidth="9" opacity="0.95" />
          <circle cx="72" cy="52" r="14" fill="none" stroke={F} strokeWidth="5" opacity="0.7" />
          <path d="M98 52 L130 36" stroke={F} strokeWidth="6" strokeLinecap="round" opacity="0.9" />
        </g>
      );
    case 'brass-section':
      return (
        <g fill={F}>
          {brassHorn(false)}
          <g transform="translate(20,12)" opacity="0.65">{brassHorn(false)}</g>
        </g>
      );

    case 'xylophone':
    case 'marimba':
    case 'vibraphone':
    case 'glockenspiel':
      return (
        <g fill={F}>
          {[0,1,2,3,4,5,6,7,8,9].map((i) => (
            <rect key={i} x={22 + i * 12} y={24 + (i % 2) * 3} width="10" height={42 - i * 2.2} rx="1.5" opacity={0.95 - i * 0.03} />
          ))}
          <rect x="18" y="72" width="124" height="5" rx="1" opacity="0.4" />
        </g>
      );
    case 'tubular-bells':
      return (
        <g fill={F}>
          <rect x="30" y="12" width="100" height="5" rx="1" opacity="0.85" />
          {[0,1,2,3,4,5,6].map((i) => (
            <rect key={i} x={38 + i * 13} y="17" width="6" height={48 + (i % 3) * 8} rx="2" opacity="0.92" />
          ))}
        </g>
      );
    case 'kalimba':
      return (
        <g fill={F}>
          <rect x="40" y="30" width="80" height="48" rx="8" opacity="0.92" />
          {[0,1,2,3,4,5,6,7].map((i) => (
            <rect key={i} x={48 + i * 9} y={16} width="5" height={24 + Math.abs(3.5 - i) * 5} rx="1.2" opacity="0.95" />
          ))}
        </g>
      );

    case 'drum-kit':
      return (
        <g fill={F}>
          <ellipse cx="70" cy="68" rx="32" ry="20" opacity="0.95" />
          <ellipse cx="70" cy="58" rx="32" ry="12" opacity="0.45" />
          <ellipse cx="108" cy="48" rx="18" ry="12" opacity="0.9" />
          <ellipse cx="48" cy="40" rx="14" ry="10" opacity="0.85" />
          <ellipse cx="30" cy="36" rx="16" ry="4" opacity="0.8" />
          <rect x="28" y="36" width="4" height="28" opacity="0.7" />
          <ellipse cx="95" cy="24" rx="18" ry="4" opacity="0.75" />
        </g>
      );
    case 'timpani':
      return (
        <g fill={F}>
          <ellipse cx="80" cy="36" rx="40" ry="14" opacity="0.95" />
          <path d="M40 36v28c0 12 18 20 40 20s40-8 40-20V36" opacity="0.88" />
          <rect x="48" y="64" width="4" height="20" opacity="0.7" />
          <rect x="108" y="64" width="4" height="20" opacity="0.7" />
        </g>
      );
    case 'congas':
      return (
        <g fill={F}>
          {[0,1].map((i) => (
            <g key={i} transform={`translate(${i * 48},0)`}>
              <ellipse cx="56" cy="24" rx="20" ry="8" opacity="0.95" />
              <path d="M36 24v48c0 8 9 14 20 14s20-6 20-14V24" opacity="0.88" />
            </g>
          ))}
        </g>
      );
    case 'cymbals':
      return (
        <g fill={F}>
          <ellipse cx="80" cy="42" rx="48" ry="12" opacity="0.9" />
          <rect x="78" y="42" width="4" height="36" opacity="0.8" />
        </g>
      );
    case 'triangle':
      return (
        <path d="M80 16 L128 82 H32 Z" fill="none" stroke={F} strokeWidth="6" strokeLinejoin="round" opacity="0.95" />
      );
    case 'gong':
      return (
        <g fill={F}>
          <circle cx="80" cy="50" r="36" opacity="0.9" />
          <circle cx="80" cy="50" r="22" opacity="0.3" />
          <circle cx="80" cy="50" r="8" opacity="0.55" />
        </g>
      );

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
        <g fill={F}>
          <rect x="24" y="20" width="112" height="56" rx="6" opacity="0.92" />
          <rect x="34" y="28" width="48" height="24" rx="2" opacity="0.3" />
          <path d="M38 40c4-8 8 8 12 0s8 8 12 0 8 8 12 0" stroke={F} strokeWidth="1.8" fill="none" opacity="0.7" />
          {[0,1,2,3].map((i) => (
            <circle key={i} cx={100} cy={32 + i * 10} r="4" opacity="0.75" />
          ))}
          <rect x="34" y="58" width="92" height="10" rx="1" opacity="0.45" />
          {id === 'theremin' && (
            <>
              <rect x="40" y="10" width="3" height="12" opacity="0.85" />
              <rect x="128" y="44" width="20" height="3" opacity="0.85" />
            </>
          )}
        </g>
      );
    case '808-sub':
    case 'sub-bass':
    case 'bass':
      return (
        <g fill={F}>
          <rect x="28" y="24" width="104" height="48" rx="5" opacity="0.93" />
          <circle cx="60" cy="48" r="16" opacity="0.35" />
          <circle cx="60" cy="48" r="7" opacity="0.7" />
          {[0,1,2].map((i) => (
            <rect key={i} x={92} y={34 + i * 12} width={28 - i * 4} height="5" rx="1" opacity="0.55" />
          ))}
        </g>
      );

    default:
      return (
        <g fill={F}>
          <rect x="40" y="28" width="80" height="44" rx="6" opacity="0.85" />
          <circle cx="80" cy="50" r="12" opacity="0.4" />
        </g>
      );
  }
}


function synthPanel(kind: 'lead' | 'saw' | 'pluck' | 'warm' | 'velvet' | 'bell' | 'arp') {
  const accentShapes: Record<string, React.ReactNode> = {
    lead: <path d="M25 52h18l8-18 10 34 10-22 9 12h55" fill="none" stroke={F} strokeWidth="4" strokeLinejoin="round"/>,
    saw: <path d="M24 60l12-28 12 28 12-28 12 28 12-28 12 28 12-28 12 28" fill="none" stroke={F} strokeWidth="3"/>,
    pluck: <path d="M80 18l10 25 26 7-26 7-10 25-10-25-26-7 26-7z" opacity=".75"/>,
    warm: <path d="M22 60q14-36 29 0t29 0 29 0 29 0" fill="none" stroke={F} strokeWidth="5"/>,
    velvet: <path d="M24 60q18-24 36 0t36 0 40 0" fill="none" stroke={F} strokeWidth="8" opacity=".6"/>,
    bell: <path d="M80 18q-24 24-24 48h48q0-24-24-48zm-34 52h68" fill="none" stroke={F} strokeWidth="4"/>,
    arp: <path d="M24 72V46h12V72h12V34h12V72h12V24h12V72h12V38h12V72h12V50h12V72" fill="none" stroke={F} strokeWidth="4"/>
  };
  return (
    <g fill={F}>
      <rect x="18" y="22" width="124" height="58" rx="8" opacity=".28"/>
      <rect x="24" y="28" width="112" height="46" rx="5" fill="none" stroke={F} strokeWidth="2" opacity=".75"/>
      {accentShapes[kind]}
      <circle cx="34" cy="87" r="3" opacity=".65"/><circle cx="46" cy="87" r="3" opacity=".4"/>
      <circle cx="58" cy="87" r="3" opacity=".25"/>
    </g>
  );
}

function violinLike(scale = 1, tall = false) {
  const cy = tall ? 58 : 54;
  return (
    <g fill={F} transform={`translate(80 50) scale(${scale}) translate(-80 -50)`}>
      <ellipse cx="80" cy={cy + 8} rx="22" ry="26" opacity="0.95" />
      <ellipse cx="80" cy={cy - 18} rx="15" ry="18" opacity="0.92" />
      <rect x="77" y="8" width="6" height="32" rx="1.5" opacity="0.95" />
      <path d="M76 10c-2-8 6-12 12-6 2 2 2 6-1 8" opacity="0.9" />
      <rect x="74" y={cy - 2} width="12" height="3" rx="0.5" opacity="0.6" />
      <path d="M66 44c0 6 2 10 4 10M94 44c0 6-2 10-4 10" stroke={F} strokeWidth="2" fill="none" opacity="0.55" />
      {tall && <rect x="78" y={cy + 32} width="4" height="14" opacity="0.8" />}
    </g>
  );
}

function guitarDrawing(kind: 'acoustic' | 'electric' | 'bass' | 'banjo' | 'uke' | 'oud') {
  const isBass = kind === 'bass';
  const isBanjo = kind === 'banjo';
  const isUke = kind === 'uke';
  const isOud = kind === 'oud';
  const isElec = kind === 'electric';
  const bodyW = isUke ? 28 : isBass ? 30 : 34;
  const bodyH = isUke ? 36 : isBass ? 40 : 42;
  return (
    <g fill={F}>
      {isBanjo || isOud ? (
        <circle cx="64" cy="58" r={isOud ? 30 : 26} opacity="0.95" />
      ) : isElec ? (
        <path d="M42 40c-4 8-4 28 4 36 6 6 16 8 26 4 8-3 18-2 24 6 4 6 12 6 16-2 3-6 2-16-4-22-4-4-4-12 0-18 3-5-2-14-12-14-8 0-12 4-18 4-10 0-20-2-28 0-6 2-10 8-8 12z" opacity="0.95" />
      ) : (
        <>
          <ellipse cx="64" cy="62" rx={bodyW} ry={bodyH * 0.55} opacity="0.95" />
          <ellipse cx="64" cy="42" rx={bodyW * 0.72} ry={bodyH * 0.42} opacity="0.92" />
        </>
      )}
      {!isElec && !isBanjo && <circle cx="64" cy={isOud ? 58 : 52} r={isUke ? 6 : 9} opacity="0.25" />}
      {isBanjo && <circle cx="64" cy="58" r="18" opacity="0.2" />}
      {isElec && (
        <>
          <rect x="54" y="48" width="20" height="6" rx="1" opacity="0.4" />
          <rect x="54" y="58" width="20" height="6" rx="1" opacity="0.4" />
        </>
      )}
      <rect x={isBass ? 60 : 61} y={8} width={isBass ? 8 : 6} height={isUke ? 28 : 36} rx="1.5" opacity="0.95" />
      <path d={isBass ? 'M56 4h16l2 10H54z' : isUke ? 'M58 4h12l1 8H57z' : 'M56 2h16c2 0 4 2 3 5l-2 6H57l-2-6c-1-3 1-5 1-5z'} opacity="0.9" />
      <rect x="56" y={isOud ? 72 : 70} width="16" height="4" rx="1" opacity="0.55" />
    </g>
  );
}

function windTube(id: string) {
  const thick = id === 'bassoon' ? 12 : id === 'clarinet' || id === 'oboe' ? 8 : 6;
  return (
    <g fill={F}>
      <rect x="20" y={50 - thick / 2} width="110" height={thick} rx={thick / 2} opacity="0.95" />
      {[0,1,2,3,4,5].map((i) => (
        <circle key={i} cx={40 + i * 14} cy="50" r="2.2" opacity="0.4" />
      ))}
      {(id === 'clarinet' || id === 'oboe' || id === 'mizmar') ? (
        <path d="M20 50 L8 62 L20 56Z" opacity="0.9" />
      ) : (
        <ellipse cx="20" cy="50" rx="5" ry={thick / 2 + 1} opacity="0.7" />
      )}
    </g>
  );
}

function brassHorn(longSlide: boolean) {
  return (
    <g fill={F}>
      <rect x="16" y="46" width={longSlide ? 90 : 70} height="10" rx="4" opacity="0.95" />
      {longSlide && <rect x="40" y="40" width="50" height="6" rx="2" opacity="0.7" />}
      <path d="M86 51 L140 32 L140 70 Z" opacity="0.92" />
      {!longSlide && (
        <>
          <rect x="40" y="34" width="6" height="14" rx="1" opacity="0.8" />
          <rect x="52" y="34" width="6" height="14" rx="1" opacity="0.8" />
          <rect x="64" y="34" width="6" height="14" rx="1" opacity="0.8" />
        </>
      )}
    </g>
  );
}
