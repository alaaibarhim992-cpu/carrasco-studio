import React from 'react';
import { CanonicalInstrumentId, InstrumentId } from '../../core/types';
import { resolveInstrumentId } from '../../core/instruments/registry';
import { INSTRUMENT_ICON_DEFS } from '../../core/instruments/iconData';

interface InstrumentSvgIconProps {
  instrumentId: InstrumentId | CanonicalInstrumentId | string;
  className?: string;
  size?: number;
}

export const InstrumentSvgIcon: React.FC<InstrumentSvgIconProps> = ({
  instrumentId,
  className = 'w-5 h-5',
  size,
}) => {
  const canonicalId = resolveInstrumentId(instrumentId);
  const primitives = INSTRUMENT_ICON_DEFS[canonicalId] ?? INSTRUMENT_ICON_DEFS['grand-piano'];

  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      data-icon-key={canonicalId}
    >
      {primitives.map((prim, idx) => {
        const opacity = prim.opacity;
        if (prim.tag === 'path') {
          return (
            <path
              key={idx}
              d={prim.d}
              fill={prim.fill ? 'currentColor' : 'none'}
              opacity={opacity}
            />
          );
        }
        if (prim.tag === 'circle') {
          return (
            <circle
              key={idx}
              cx={prim.cx}
              cy={prim.cy}
              r={prim.r}
              fill={prim.fill ? 'currentColor' : 'none'}
              opacity={opacity}
            />
          );
        }
        if (prim.tag === 'rect') {
          return (
            <rect
              key={idx}
              x={prim.x}
              y={prim.y}
              width={prim.width}
              height={prim.height}
              rx={prim.rx}
              fill={prim.fill ? 'currentColor' : 'none'}
              opacity={opacity}
            />
          );
        }
        return (
          <line
            key={idx}
            x1={prim.x1}
            y1={prim.y1}
            x2={prim.x2}
            y2={prim.y2}
            opacity={opacity}
          />
        );
      })}
    </svg>
  );
};
