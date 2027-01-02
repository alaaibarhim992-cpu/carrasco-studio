import { CanonicalInstrumentId } from '../types';

export type SvgPrimitive =
  | { tag: 'path'; d: string; fill?: boolean; opacity?: number }
  | { tag: 'circle'; cx: number; cy: number; r: number; fill?: boolean; opacity?: number }
  | { tag: 'rect'; x: number; y: number; width: number; height: number; rx?: number; fill?: boolean; opacity?: number }
  | { tag: 'line'; x1: number; y1: number; x2: number; y2: number; opacity?: number };

export const INSTRUMENT_ICON_DEFS: Record<CanonicalInstrumentId, SvgPrimitive[]> = {
  buzuq: [
    { tag: 'path', d: 'M8 14a4 5 0 1 0 0.1 0z', fill: false },
    { tag: 'path', d: 'M10 15L20 3M19 2l3 3', fill: false },
  ],
  santur: [
    { tag: 'path', d: 'M7 6h10l5 12H2z', fill: false },
    { tag: 'path', d: 'M6 10h12M5 14h14M9 6l-2 12M15 6l2 12', fill: false },
  ],
  mandolin: [
    { tag: 'path', d: 'M9 10c4 3 6 11 0 11s-4-8 0-11z', fill: false },
    { tag: 'path', d: 'M9 10V3h2', fill: false },
    { tag: 'circle', cx: 9, cy: 15, r: 1.5 },
  ],
  // =========================================================================
  // 1. KEYS (10)
  // =========================================================================
  'grand-piano': [
    { tag: 'path', d: 'M4 17V8.5C4 5.5 6.5 3.5 9.5 3.5C12.5 3.5 13.5 6 15.8 7.6C17.8 9 20 9.6 20 12.2V17H4Z' },
    { tag: 'line', x1: 4, y1: 14, x2: 20, y2: 14 },
    { tag: 'line', x1: 7.5, y1: 14, x2: 7.5, y2: 17 },
    { tag: 'line', x1: 11.5, y1: 14, x2: 11.5, y2: 17 },
    { tag: 'line', x1: 15.5, y1: 14, x2: 15.5, y2: 17 },
    { tag: 'line', x1: 6, y1: 17, x2: 6, y2: 20.5 },
    { tag: 'line', x1: 18, y1: 17, x2: 18, y2: 20.5 },
  ],
  'electric-piano': [
    { tag: 'rect', x: 3, y: 7, width: 18, height: 10, rx: 2 },
    { tag: 'line', x1: 3, y1: 12, x2: 21, y2: 12 },
    { tag: 'line', x1: 7, y1: 12, x2: 7, y2: 17 },
    { tag: 'line', x1: 10.5, y1: 12, x2: 10.5, y2: 17 },
    { tag: 'line', x1: 14, y1: 12, x2: 14, y2: 17 },
    { tag: 'line', x1: 17.5, y1: 12, x2: 17.5, y2: 17 },
    { tag: 'circle', cx: 6.5, cy: 9.5, r: 0.9, fill: true },
    { tag: 'circle', cx: 10, cy: 9.5, r: 0.9, fill: true },
  ],
  wurlitzer: [
    { tag: 'path', d: 'M3.5 9L5.5 6.5H18.5L20.5 9V16.5H3.5V9Z' },
    { tag: 'line', x1: 3.5, y1: 12.5, x2: 20.5, y2: 12.5 },
    { tag: 'line', x1: 7.5, y1: 12.5, x2: 7.5, y2: 16.5 },
    { tag: 'line', x1: 12, y1: 12.5, x2: 12, y2: 16.5 },
    { tag: 'line', x1: 16.5, y1: 12.5, x2: 16.5, y2: 16.5 },
    { tag: 'line', x1: 6, y1: 16.5, x2: 4.5, y2: 20.5 },
    { tag: 'line', x1: 18, y1: 16.5, x2: 19.5, y2: 20.5 },
  ],
  'hammond-organ': [
    { tag: 'rect', x: 3, y: 5, width: 18, height: 14, rx: 1.5 },
    { tag: 'line', x1: 3, y1: 10.5, x2: 21, y2: 10.5 },
    { tag: 'line', x1: 3, y1: 14.5, x2: 21, y2: 14.5 },
    { tag: 'line', x1: 6.5, y1: 5, x2: 6.5, y2: 8.5 },
    { tag: 'line', x1: 9.5, y1: 5, x2: 9.5, y2: 9.2 },
    { tag: 'line', x1: 12.5, y1: 5, x2: 12.5, y2: 8.1 },
    { tag: 'line', x1: 15.5, y1: 5, x2: 15.5, y2: 9.2 },
  ],
  'pipe-organ': [
    { tag: 'rect', x: 5, y: 15, width: 14, height: 5, rx: 1 },
    { tag: 'rect', x: 6, y: 8, width: 2.2, height: 7 },
    { tag: 'rect', x: 9.4, y: 5, width: 2.2, height: 10 },
    { tag: 'rect', x: 12.8, y: 3.5, width: 2.2, height: 11.5 },
    { tag: 'rect', x: 16.2, y: 7, width: 2.2, height: 8 },
  ],
  harpsichord: [
    { tag: 'path', d: 'M4 16V6.5C4 4.5 7 3.5 9.5 4.2L19.5 7.5C20.3 7.8 20.5 8.5 20.5 9.5V16H4Z' },
    { tag: 'line', x1: 6.5, y1: 6.5, x2: 17.5, y2: 12.5 },
    { tag: 'line', x1: 4, y1: 13.5, x2: 20.5, y2: 13.5 },
    { tag: 'line', x1: 8.5, y1: 16, x2: 8.5, y2: 20 },
    { tag: 'line', x1: 16, y1: 16, x2: 16, y2: 20 },
  ],
  clavichord: [
    { tag: 'rect', x: 2.5, y: 7.5, width: 19, height: 9, rx: 1 },
    { tag: 'line', x1: 5, y1: 10, x2: 19, y2: 10 },
    { tag: 'line', x1: 5, y1: 12, x2: 19, y2: 12 },
    { tag: 'line', x1: 6.5, y1: 13.8, x2: 6.5, y2: 16.5 },
    { tag: 'line', x1: 12, y1: 13.8, x2: 12, y2: 16.5 },
    { tag: 'line', x1: 17.5, y1: 13.8, x2: 17.5, y2: 16.5 },
  ],
  celesta: [
    { tag: 'rect', x: 4, y: 5, width: 16, height: 14, rx: 2 },
    { tag: 'path', d: 'M12 7.5L13 9.5L15 10.5L13 11.5L12 13.5L11 11.5L9 10.5L11 9.5Z' },
    { tag: 'line', x1: 4, y1: 15, x2: 20, y2: 15 },
    { tag: 'line', x1: 8.5, y1: 15, x2: 8.5, y2: 19 },
    { tag: 'line', x1: 15.5, y1: 15, x2: 15.5, y2: 19 },
  ],
  accordion: [
    { tag: 'rect', x: 3.5, y: 5.5, width: 4.5, height: 13, rx: 1 },
    { tag: 'rect', x: 16, y: 5.5, width: 4.5, height: 13, rx: 1 },
    { tag: 'path', d: 'M8 6.5L10.5 17.5L13.5 6.5L16 17.5' },
    { tag: 'circle', cx: 18.2, cy: 9, r: 0.7, fill: true },
    { tag: 'circle', cx: 18.2, cy: 12, r: 0.7, fill: true },
    { tag: 'circle', cx: 18.2, cy: 15, r: 0.7, fill: true },
  ],
  harmonium: [
    { tag: 'rect', x: 3.5, y: 7, width: 17, height: 11, rx: 1.5 },
    { tag: 'path', d: 'M6 7L8 4.5H16L18 7' },
    { tag: 'line', x1: 3.5, y1: 12.5, x2: 20.5, y2: 12.5 },
    { tag: 'circle', cx: 8, cy: 10, r: 0.9 },
    { tag: 'circle', cx: 12, cy: 10, r: 0.9 },
    { tag: 'circle', cx: 16, cy: 10, r: 0.9 },
  ],

  // =========================================================================
  // 2. STRINGS (12)
  // =========================================================================
  violin: [
    { tag: 'path', d: 'M12 7.5C9.5 7.5 8.2 9 8.8 11C9.2 12.2 8.2 13.5 8 15.2C7.8 17.5 9.5 19.5 12 19.5C14.5 19.5 16.2 17.5 16 15.2C15.8 13.5 14.8 12.2 15.2 11C15.8 9 14.5 7.5 12 7.5Z' },
    { tag: 'line', x1: 12, y1: 3, x2: 12, y2: 16 },
    { tag: 'line', x1: 4.5, y1: 16.5, x2: 19.5, y2: 11 },
  ],
  viola: [
    { tag: 'path', d: 'M12 6.8C9 6.8 7.5 8.7 8.3 11C8.8 12.4 7.4 13.8 7.2 15.8C7 18.3 9 20.2 12 20.2C15 20.2 17 18.3 16.8 15.8C16.6 13.8 15.2 12.4 15.7 11C16.5 8.7 15 6.8 12 6.8Z' },
    { tag: 'line', x1: 12, y1: 2.5, x2: 12, y2: 17 },
    { tag: 'line', x1: 10, y1: 14.5, x2: 14, y2: 14.5 },
  ],
  cello: [
    { tag: 'path', d: 'M12 6C8.8 6 7.5 8.2 8.5 10.6C9 12 7.2 13.6 7.2 16C7.2 18.8 9.2 20 12 20C14.8 20 16.8 18.8 16.8 16C16.8 13.6 15 12 15.5 10.6C16.5 8.2 15.2 6 12 6Z' },
    { tag: 'line', x1: 12, y1: 2.2, x2: 12, y2: 22 },
    { tag: 'line', x1: 10, y1: 3.5, x2: 14, y2: 3.5 },
  ],
  'double-bass': [
    { tag: 'path', d: 'M12 5.2C8.4 5.2 7 7.8 8 10.4C8.7 12 6.8 13.8 6.8 16.5C6.8 19.3 9 20.8 12 20.8C15 20.8 17.2 19.3 17.2 16.5C17.2 13.8 15.3 12 16 10.4C17 7.8 15.6 5.2 12 5.2Z' },
    { tag: 'line', x1: 12, y1: 1.8, x2: 12, y2: 22.5 },
    { tag: 'path', d: 'M10.5 3C10.5 2 13.5 2 13.5 3' },
  ],
  'string-ensemble': [
    { tag: 'path', d: 'M9 17.5C7 17.5 6 15.8 6.4 13.8C6.7 12.2 7.6 11 7.3 9.5C7 8 8 6.8 9.5 6.8' },
    { tag: 'path', d: 'M15 7.2C17 7.2 18 8.8 17.6 10.6C17.3 12 18.2 13.4 17.9 15.2C17.6 17.4 16 18.8 13.8 18.8C11.8 18.8 10.5 17.4 10.5 15.2' },
    { tag: 'line', x1: 9.5, y1: 3.5, x2: 9.5, y2: 17 },
    { tag: 'line', x1: 14.2, y1: 3.5, x2: 14.2, y2: 18 },
  ],
  harp: [
    { tag: 'path', d: 'M6.5 4.5V19.5H17.5L18.5 7.5C16.5 5 12 8 6.5 4.5Z' },
    { tag: 'line', x1: 9.5, y1: 6.2, x2: 9.5, y2: 19.5 },
    { tag: 'line', x1: 12.5, y1: 7.2, x2: 12.5, y2: 19.5 },
    { tag: 'line', x1: 15.5, y1: 7.5, x2: 15.5, y2: 19.5 },
  ],
  'acoustic-guitar': [
    { tag: 'path', d: 'M10.2 8.8C7.6 9.2 6.8 11.4 7.8 13.2C8.4 14.3 6.2 15.6 6.5 17.8C6.8 19.8 9 20.8 12 20.5C15 20.2 16.8 18.6 16.5 16.4C16.2 14.6 14.5 14 14.8 12.4C15.2 10.4 13.4 8.5 10.2 8.8Z' },
    { tag: 'circle', cx: 11.6, cy: 14.5, r: 1.6 },
    { tag: 'line', x1: 12, y1: 3, x2: 12, y2: 11 },
  ],
  'nylon-guitar': [
    { tag: 'path', d: 'M8.5 10.5C6.5 11.5 6.2 14.5 7.5 17C8.8 19.5 11.8 20.5 14.2 19.2C16.6 17.9 17.5 14.8 16.2 12.4C15.2 10.6 13.5 9.8 12 10' },
    { tag: 'circle', cx: 11.8, cy: 14.8, r: 1.8 },
    { tag: 'line', x1: 13.5, y1: 3.5, x2: 12, y2: 10 },
    { tag: 'rect', x: 12.3, y: 2.5, width: 2.4, height: 2.2, rx: 0.5 },
  ],
  'electric-guitar': [
    { tag: 'path', d: 'M7 15.5L13.8 8.8L16.5 6.2L18 7.7L15.3 10.4L16.5 12.5L12.5 16.5L13 19L8.5 20.5L5.2 17.2L7 15.5Z' },
    { tag: 'line', x1: 16, y1: 4.5, x2: 19.5, y2: 8 },
    { tag: 'line', x1: 9.5, y1: 15, x2: 11.5, y2: 17 },
  ],
  banjo: [
    { tag: 'circle', cx: 11, cy: 15, r: 5.5 },
    { tag: 'circle', cx: 11, cy: 15, r: 2.4 },
    { tag: 'line', x1: 14.8, y1: 10.8, x2: 19.5, y2: 4.5 },
    { tag: 'circle', cx: 19.5, cy: 4.5, r: 1.2 },
  ],
  ukulele: [
    { tag: 'path', d: 'M9.5 12.5C7.6 13.5 7.4 16.5 8.8 18.5C10.2 20.5 13 20.6 14.6 19C16.2 17.4 16.2 14.4 14.6 12.8C13.6 11.8 11.5 11.5 9.5 12.5Z' },
    { tag: 'circle', cx: 11.8, cy: 16, r: 1.2 },
    { tag: 'line', x1: 12, y1: 4.5, x2: 12, y2: 12 },
    { tag: 'line', x1: 10.8, y1: 5.5, x2: 13.2, y2: 5.5 },
  ],
  'electric-bass': [
    { tag: 'path', d: 'M6 15.5C5.2 17.2 6 19.8 8.2 20.5C10.5 21.2 12.8 19.8 14 17.5L15.8 14L13.5 11.5L10.5 12.5C8.6 12 6.8 13.6 6 15.5Z' },
    { tag: 'line', x1: 14.5, y1: 12.5, x2: 20, y2: 4.5 },
    { tag: 'circle', cx: 18.5, cy: 4, r: 0.7, fill: true },
    { tag: 'circle', cx: 20.5, cy: 5.5, r: 0.7, fill: true },
  ],

  // =========================================================================
  // 3. EASTERN (9)
  // =========================================================================
  oud: [
    { tag: 'path', d: 'M11 8.5C7.2 9.5 5.5 13.4 6.8 16.8C8 19.8 11.5 20.8 14.4 19.4C17.3 18 18.2 14.2 16.8 11.2C15.8 9.1 13.4 8 11 8.5Z' },
    { tag: 'circle', cx: 11.8, cy: 14.4, r: 1.9 },
    { tag: 'line', x1: 14, y1: 9.4, x2: 17.5, y2: 4.5 },
    { tag: 'path', d: 'M17.5 4.5L19.8 6.5' },
  ],
  qanun: [
    { tag: 'path', d: 'M3.5 18L7 6.5H17L20.5 18H3.5Z' },
    { tag: 'line', x1: 5.8, y1: 10, x2: 18.2, y2: 10 },
    { tag: 'line', x1: 5, y1: 12.6, x2: 19, y2: 12.6 },
    { tag: 'line', x1: 4.2, y1: 15.2, x2: 19.8, y2: 15.2 },
  ],
  ney: [
    { tag: 'line', x1: 5, y1: 19, x2: 19, y2: 5 },
    { tag: 'line', x1: 3.8, y1: 17.8, x2: 6.2, y2: 20.2 },
    { tag: 'circle', cx: 10, cy: 14, r: 0.85, fill: true },
    { tag: 'circle', cx: 12.2, cy: 11.8, r: 0.85, fill: true },
    { tag: 'circle', cx: 14.4, cy: 9.6, r: 0.85, fill: true },
    { tag: 'circle', cx: 16.6, cy: 7.4, r: 0.85, fill: true },
  ],
  mizmar: [
    { tag: 'path', d: 'M12 3.5V14.5L17 20H7L12 14.5' },
    { tag: 'line', x1: 10.5, y1: 5.5, x2: 13.5, y2: 5.5 },
    { tag: 'circle', cx: 12, cy: 8.5, r: 0.8, fill: true },
    { tag: 'circle', cx: 12, cy: 11.5, r: 0.8, fill: true },
  ],
  tabla: [
    { tag: 'path', d: 'M5.5 6.5C5.5 5 8 4 12 4C16 4 18.5 5 18.5 6.5C18.5 8 16 9 12 9C8 9 5.5 8 5.5 6.5Z' },
    { tag: 'path', d: 'M6 7.2L8.2 14.2L7 19.5H17L15.8 14.2L18 7.2' },
    { tag: 'line', x1: 8.2, y1: 14.2, x2: 15.8, y2: 14.2 },
  ],
  darbuka: [
    { tag: 'path', d: 'M6 5.5H18L15.2 13L16.8 19.5H7.2L8.8 13L6 5.5Z' },
    { tag: 'line', x1: 5.5, y1: 5.5, x2: 18.5, y2: 5.5 },
    { tag: 'path', d: 'M8.5 9.5L12 12L15.5 9.5' },
  ],
  daf: [
    { tag: 'circle', cx: 12, cy: 12, r: 8 },
    { tag: 'circle', cx: 12, cy: 12, r: 5.4 },
    { tag: 'circle', cx: 12, cy: 4, r: 1, fill: true },
    { tag: 'circle', cx: 19, cy: 8, r: 1, fill: true },
    { tag: 'circle', cx: 19, cy: 16, r: 1, fill: true },
    { tag: 'circle', cx: 5, cy: 16, r: 1, fill: true },
  ],
  riq: [
    { tag: 'circle', cx: 12, cy: 12, r: 6.8 },
    { tag: 'circle', cx: 12, cy: 3.8, r: 1.4 },
    { tag: 'circle', cx: 19, cy: 8, r: 1.4 },
    { tag: 'circle', cx: 19, cy: 16, r: 1.4 },
    { tag: 'circle', cx: 5, cy: 8, r: 1.4 },
    { tag: 'circle', cx: 5, cy: 16, r: 1.4 },
  ],
  plucks: [
    { tag: 'path', d: 'M12 4C16.2 4 19 6.8 19 10.2C19 14.2 14.5 18.5 12 20.5C9.5 18.5 5 14.2 5 10.2C5 6.8 7.8 4 12 4Z' },
    { tag: 'path', d: 'M8.5 10.5Q12 8.2 15.5 10.5' },
    { tag: 'path', d: 'M9.5 13.5Q12 11.5 14.5 13.5' },
  ],

  // =========================================================================
  // 4. WINDS (6)
  // =========================================================================
  flute: [
    { tag: 'line', x1: 3.5, y1: 12, x2: 20.5, y2: 12 },
    { tag: 'line', x1: 5.5, y1: 10.2, x2: 7.5, y2: 10.2 },
    { tag: 'circle', cx: 10.5, cy: 12, r: 0.9 },
    { tag: 'circle', cx: 13.5, cy: 12, r: 0.9 },
    { tag: 'circle', cx: 16.5, cy: 12, r: 0.9 },
    { tag: 'circle', cx: 19, cy: 12, r: 0.9 },
  ],
  clarinet: [
    { tag: 'line', x1: 12, y1: 3.5, x2: 12, y2: 16 },
    { tag: 'path', d: 'M9.5 16L8 20.5H16L14.5 16H9.5Z' },
    { tag: 'circle', cx: 12, cy: 7.5, r: 0.9, fill: true },
    { tag: 'circle', cx: 12, cy: 10.5, r: 0.9, fill: true },
    { tag: 'circle', cx: 12, cy: 13.5, r: 0.9, fill: true },
  ],
  oboe: [
    { tag: 'path', d: 'M12 2.5V16.5L14.8 20.5H9.2L12 16.5' },
    { tag: 'line', x1: 10, y1: 7.5, x2: 14, y2: 7.5 },
    { tag: 'line', x1: 10, y1: 10.5, x2: 14, y2: 10.5 },
    { tag: 'line', x1: 10, y1: 13.5, x2: 14, y2: 13.5 },
  ],
  bassoon: [
    { tag: 'line', x1: 10.5, y1: 4, x2: 10.5, y2: 18 },
    { tag: 'line', x1: 14, y1: 6.5, x2: 14, y2: 18 },
    { tag: 'path', d: 'M10.5 18C10.5 19.8 14 19.8 14 18' },
    { tag: 'path', d: 'M14 9C16.5 8.5 18 9.5 18.5 11' },
  ],
  saxophone: [
    { tag: 'path', d: 'M6 4.5H9.5L12.5 15.5C12.8 18 14.5 19.5 16.5 19.5C18.5 19.5 19.8 17.5 19.5 15.2L18 12.5L14.5 13.5' },
    { tag: 'circle', cx: 11.2, cy: 10.5, r: 0.8, fill: true },
    { tag: 'circle', cx: 12, cy: 13.2, r: 0.8, fill: true },
  ],
  bagpipes: [
    { tag: 'path', d: 'M6.5 14C6.5 11.5 9.5 10.5 13 11.5C16.5 12.5 18.5 14.5 18 17.5C17.5 19.8 14 20.5 10.5 19.8C7.8 19.2 6.5 16.8 6.5 14Z' },
    { tag: 'line', x1: 9, y1: 11.5, x2: 7.5, y2: 4.5 },
    { tag: 'line', x1: 12, y1: 11.2, x2: 12, y2: 3.5 },
    { tag: 'line', x1: 15, y1: 12.2, x2: 17, y2: 5 },
  ],

  // =========================================================================
  // 5. BRASS (5)
  // =========================================================================
  trumpet: [
    { tag: 'path', d: 'M4 11.5H15L19.5 8V15L15 11.5' },
    { tag: 'rect', x: 7.5, y: 11.5, width: 6, height: 3.5, rx: 1.5 },
    { tag: 'line', x1: 9.2, y1: 8.5, x2: 9.2, y2: 11.5 },
    { tag: 'line', x1: 11.5, y1: 8.5, x2: 11.5, y2: 11.5 },
  ],
  trombone: [
    { tag: 'path', d: 'M4 10H15.5L20 6.5V13.5L15.5 10' },
    { tag: 'path', d: 'M7 10V14.5H18.5C19.5 14.5 19.5 17 18.5 17H7V14.5' },
  ],
  'french-horn': [
    { tag: 'circle', cx: 11.5, cy: 12, r: 5.8 },
    { tag: 'circle', cx: 11.5, cy: 12, r: 2.8 },
    { tag: 'path', d: 'M16.5 14.5L20.5 18.5H15.5' },
    { tag: 'line', x1: 6, y1: 9.5, x2: 4, y2: 7.5 },
  ],
  tuba: [
    { tag: 'path', d: 'M6 5.5H14L11.5 9.5V16.5C11.5 18.8 14.5 19.5 16 17.5C17.2 15.8 17 10.5 17 10.5H19.5' },
    { tag: 'path', d: 'M6 5.5L8.5 9.5H11.5' },
    { tag: 'line', x1: 14, y1: 12.5, x2: 14, y2: 15.5 },
  ],
  'brass-section': [
    { tag: 'path', d: 'M3.5 8.5H13.5L17.5 5.5V11.5L13.5 8.5' },
    { tag: 'path', d: 'M6.5 16H16.5L20.5 13V19L16.5 16' },
    { tag: 'line', x1: 8.5, y1: 6.5, x2: 8.5, y2: 8.5 },
    { tag: 'line', x1: 11.5, y1: 14, x2: 11.5, y2: 16 },
  ],

  // =========================================================================
  // 6. MALLETS (6)
  // =========================================================================
  xylophone: [
    { tag: 'rect', x: 4, y: 8, width: 2.8, height: 10, rx: 0.8 },
    { tag: 'rect', x: 8.2, y: 8.8, width: 2.8, height: 8.4, rx: 0.8 },
    { tag: 'rect', x: 12.4, y: 9.6, width: 2.8, height: 6.8, rx: 0.8 },
    { tag: 'rect', x: 16.6, y: 10.4, width: 2.8, height: 5.2, rx: 0.8 },
    { tag: 'line', x1: 5.5, y1: 5, x2: 14, y2: 10 },
  ],
  marimba: [
    { tag: 'line', x1: 3.5, y1: 8.5, x2: 20.5, y2: 8.5 },
    { tag: 'rect', x: 5, y: 8.5, width: 2.4, height: 9 },
    { tag: 'rect', x: 9, y: 8.5, width: 2.4, height: 7.5 },
    { tag: 'rect', x: 13, y: 8.5, width: 2.4, height: 6 },
    { tag: 'rect', x: 17, y: 8.5, width: 2.4, height: 4.8 },
    { tag: 'line', x1: 4.5, y1: 19, x2: 19.5, y2: 19 },
  ],
  vibraphone: [
    { tag: 'rect', x: 4, y: 6.5, width: 16, height: 4.5, rx: 1 },
    { tag: 'line', x1: 7, y1: 11, x2: 7, y2: 16.5 },
    { tag: 'line', x1: 10.3, y1: 11, x2: 10.3, y2: 16.5 },
    { tag: 'line', x1: 13.7, y1: 11, x2: 13.7, y2: 16.5 },
    { tag: 'line', x1: 17, y1: 11, x2: 17, y2: 16.5 },
    { tag: 'line', x1: 5, y1: 19.5, x2: 19, y2: 19.5 },
  ],
  glockenspiel: [
    { tag: 'path', d: 'M5 18L7.5 6H16.5L19 18H5Z' },
    { tag: 'line', x1: 8.5, y1: 9.5, x2: 15.5, y2: 9.5 },
    { tag: 'line', x1: 7.5, y1: 12.5, x2: 16.5, y2: 12.5 },
    { tag: 'line', x1: 6.5, y1: 15.5, x2: 17.5, y2: 15.5 },
  ],
  'tubular-bells': [
    { tag: 'line', x1: 4.5, y1: 5, x2: 19.5, y2: 5 },
    { tag: 'line', x1: 7, y1: 5, x2: 7, y2: 19.5 },
    { tag: 'line', x1: 10.3, y1: 5, x2: 10.3, y2: 18 },
    { tag: 'line', x1: 13.7, y1: 5, x2: 13.7, y2: 16.5 },
    { tag: 'line', x1: 17, y1: 5, x2: 17, y2: 15 },
  ],
  kalimba: [
    { tag: 'rect', x: 5.5, y: 4.5, width: 13, height: 15, rx: 3.5 },
    { tag: 'line', x1: 8.5, y1: 4.5, x2: 8.5, y2: 11.5 },
    { tag: 'line', x1: 10.8, y1: 4.5, x2: 10.8, y2: 13 },
    { tag: 'line', x1: 13.2, y1: 4.5, x2: 13.2, y2: 13 },
    { tag: 'line', x1: 15.5, y1: 4.5, x2: 15.5, y2: 11.5 },
    { tag: 'circle', cx: 12, cy: 16, r: 1.5 },
  ],

  // =========================================================================
  // 7. PERCUSSION (6)
  // =========================================================================
  'drum-kit': [
    { tag: 'circle', cx: 12, cy: 15, r: 5 },
    { tag: 'circle', cx: 12, cy: 15, r: 2 },
    { tag: 'line', x1: 5.5, y1: 6.5, x2: 5.5, y2: 19 },
    { tag: 'line', x1: 3.5, y1: 6.5, x2: 8.5, y2: 6.5 },
    { tag: 'line', x1: 18.5, y1: 8, x2: 18.5, y2: 19 },
    { tag: 'rect', x: 15.5, y: 8.5, width: 5, height: 2.5, rx: 0.6 },
  ],
  timpani: [
    { tag: 'path', d: 'M5 8C5 6.5 8 5.5 12 5.5C16 5.5 19 6.5 19 8C19 9.5 16 10.5 12 10.5C8 10.5 5 9.5 5 8Z' },
    { tag: 'path', d: 'M5.5 8.8C5.5 14 8.2 17.5 12 17.5C15.8 17.5 18.5 14 18.5 8.8' },
    { tag: 'line', x1: 8.5, y1: 16.5, x2: 7, y2: 20.5 },
    { tag: 'line', x1: 15.5, y1: 16.5, x2: 17, y2: 20.5 },
  ],
  congas: [
    { tag: 'path', d: 'M5 6.5H10.5L9.8 18.5H5.7L5 6.5Z' },
    { tag: 'path', d: 'M13.5 5.5H19L18.3 19.5H14.2L13.5 5.5Z' },
    { tag: 'line', x1: 5.4, y1: 11, x2: 10.1, y2: 11 },
    { tag: 'line', x1: 13.8, y1: 10.5, x2: 18.6, y2: 10.5 },
  ],
  cymbals: [
    { tag: 'circle', cx: 12, cy: 11, r: 7.5 },
    { tag: 'circle', cx: 12, cy: 11, r: 2.2 },
    { tag: 'line', x1: 12, y1: 13.2, x2: 12, y2: 20.5 },
    { tag: 'line', x1: 9, y1: 20.5, x2: 15, y2: 20.5 },
  ],
  triangle: [
    { tag: 'path', d: 'M12 5L19 18H5.5L11 7.2' },
    { tag: 'line', x1: 15.5, y1: 7, x2: 20.5, y2: 12 },
  ],
  gong: [
    { tag: 'line', x1: 5, y1: 4.5, x2: 19, y2: 4.5 },
    { tag: 'line', x1: 6.5, y1: 4.5, x2: 6.5, y2: 20 },
    { tag: 'line', x1: 17.5, y1: 4.5, x2: 17.5, y2: 20 },
    { tag: 'circle', cx: 12, cy: 12.5, r: 4.8 },
    { tag: 'circle', cx: 12, cy: 12.5, r: 1.5, fill: true },
  ],

  // =========================================================================
  // 8. SYNTHS (12)
  // =========================================================================
  'analog-lead': [
    { tag: 'path', d: 'M3.5 16V8L10.5 16V8L17.5 16V10H20.5' },
    { tag: 'line', x1: 3.5, y1: 19.5, x2: 20.5, y2: 19.5, opacity: 0.6 },
  ],
  'super-saw': [
    { tag: 'path', d: 'M3.5 15L8 7V15L12.5 7V15L17 7V15L20.5 10' },
    { tag: 'path', d: 'M3.5 18.5L8 12.5V18.5L12.5 12.5V18.5L17 12.5V18.5', opacity: 0.7 },
  ],
  pluck: [
    { tag: 'path', d: 'M3.5 17L7.5 5.5L10.5 15L14 11L20.5 16.5' },
    { tag: 'circle', cx: 7.5, cy: 5.5, r: 1.2, fill: true },
  ],
  'warm-pad': [
    { tag: 'path', d: 'M3 15C5.5 9.5 9.5 9.5 12 15C14.5 20.5 18.5 20.5 21 15' },
    { tag: 'path', d: 'M3 10C5.5 5.5 9.5 5.5 12 10C14.5 14.5 18.5 14.5 21 10', opacity: 0.7 },
  ],
  'velvet-pad': [
    { tag: 'path', d: 'M4 17C4 11 7.5 6.5 12 6.5C16.5 6.5 20 11 20 17' },
    { tag: 'path', d: 'M6.5 17C6.5 12.5 9 9.5 12 9.5C15 9.5 17.5 12.5 17.5 17' },
    { tag: 'line', x1: 3.5, y1: 17.5, x2: 20.5, y2: 17.5 },
  ],
  '808-sub': [
    { tag: 'circle', cx: 12, cy: 12, r: 7.5 },
    { tag: 'path', d: 'M6.5 12C8 9.5 10 9.5 12 12C14 14.5 16 14.5 17.5 12' },
    { tag: 'circle', cx: 12, cy: 12, r: 3.2 },
  ],
  'sub-bass': [
    { tag: 'path', d: 'M3.5 12C5.5 5.5 9.5 5.5 12 12C14.5 18.5 18.5 18.5 20.5 12' },
    { tag: 'line', x1: 3.5, y1: 19, x2: 20.5, y2: 19 },
    { tag: 'circle', cx: 12, cy: 19, r: 1.4, fill: true },
  ],
  bass: [
    { tag: 'path', d: 'M4 16H7V8H12V16H16V10H20V16' },
    { tag: 'circle', cx: 7, cy: 8, r: 1, fill: true },
    { tag: 'circle', cx: 12, cy: 16, r: 1, fill: true },
  ],
  'fm-bell': [
    { tag: 'path', d: 'M12 4.5C9 4.5 7 7 7 10.5V15.5L5 17.5H19L17 15.5V10.5C17 7 15 4.5 12 4.5Z' },
    { tag: 'path', d: 'M9.5 11.5C10.5 9.8 13.5 9.8 14.5 11.5' },
    { tag: 'circle', cx: 12, cy: 19.5, r: 1.1 },
  ],
  arp: [
    { tag: 'circle', cx: 5.5, cy: 17.5, r: 1.6 },
    { tag: 'circle', cx: 9.8, cy: 13.8, r: 1.6 },
    { tag: 'circle', cx: 14.2, cy: 10.2, r: 1.6 },
    { tag: 'circle', cx: 18.5, cy: 6.5, r: 1.6 },
    { tag: 'line', x1: 6.8, y1: 16.4, x2: 17.2, y2: 7.6 },
  ],
  theremin: [
    { tag: 'rect', x: 5, y: 15, width: 12, height: 4.5, rx: 1 },
    { tag: 'line', x1: 15, y1: 5, x2: 15, y2: 15 },
    { tag: 'path', d: 'M6 15C4.5 12.5 4.5 10.5 6.8 10.5' },
    { tag: 'path', d: 'M17.5 6.5C19 8 19 10 17.5 11.5' },
  ],
  choir: [
    { tag: 'circle', cx: 8, cy: 8, r: 2.2 },
    { tag: 'circle', cx: 16, cy: 8, r: 2.2 },
    { tag: 'circle', cx: 12, cy: 6.5, r: 2.4 },
    { tag: 'path', d: 'M4.5 18.5C4.5 15.5 6.2 14 8 14C9.8 14 11 15 12 15C13 15 14.2 14 16 14C17.8 14 19.5 15.5 19.5 18.5' },
  ],
};

export function getInstrumentIconSignature(id: CanonicalInstrumentId): string {
  const primitives = INSTRUMENT_ICON_DEFS[id];
  if (!primitives) return '';
  return primitives
    .map((p) => {
      if (p.tag === 'path') return `P:${p.d}:${p.fill ? 1 : 0}`;
      if (p.tag === 'circle') return `C:${p.cx},${p.cy},${p.r}:${p.fill ? 1 : 0}`;
      if (p.tag === 'rect') return `R:${p.x},${p.y},${p.width},${p.height},${p.rx ?? 0}`;
      return `L:${p.x1},${p.y1},${p.x2},${p.y2}`;
    })
    .join('|');
}
