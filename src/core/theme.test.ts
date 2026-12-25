import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cycleStudioTheme,
  DARK_CANVAS_PALETTE,
  getBaseCanvasPalette,
  getThemeMetaColor,
  hexToRgba,
  LIGHT_CANVAS_PALETTE,
  normalizeStudioTheme,
  OBSIDIAN_ORANGE_CANVAS_PALETTE,
  persistStudioTheme,
  readStoredTheme,
  readStudioCanvasPalette,
  STUDIO_THEME_OPTIONS,
  THEME_STORAGE_KEY,
  toggleStudioTheme,
} from './theme';

test('theme defaults to dark and normalizes unknown values safely', () => {
  assert.equal(normalizeStudioTheme(undefined), 'dark');
  assert.equal(normalizeStudioTheme(null), 'dark');
  assert.equal(normalizeStudioTheme('sepia'), 'dark');
  assert.equal(normalizeStudioTheme('light'), 'light');
  assert.equal(normalizeStudioTheme('dark'), 'dark');
  assert.equal(normalizeStudioTheme('obsidian-orange'), 'obsidian-orange');
});

test('toggleStudioTheme alternates cleanly between dark and light and cycleStudioTheme visits all 3', () => {
  assert.equal(toggleStudioTheme('dark'), 'light');
  assert.equal(toggleStudioTheme('light'), 'dark');
  assert.equal(cycleStudioTheme('dark'), 'light');
  assert.equal(cycleStudioTheme('light'), 'obsidian-orange');
  assert.equal(cycleStudioTheme('obsidian-orange'), 'dark');
});

test('theme storage helpers read and persist all 3 themes cleanly', () => {
  const mem = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
  };

  assert.equal(readStoredTheme(mockStorage), 'dark');
  persistStudioTheme('light', mockStorage);
  assert.equal(mem.get(THEME_STORAGE_KEY), 'light');
  assert.equal(readStoredTheme(mockStorage), 'light');
  persistStudioTheme('obsidian-orange', mockStorage);
  assert.equal(mem.get(THEME_STORAGE_KEY), 'obsidian-orange');
  assert.equal(readStoredTheme(mockStorage), 'obsidian-orange');
  persistStudioTheme('dark', mockStorage);
  assert.equal(readStoredTheme(mockStorage), 'dark');
});

test('meta theme-color and canvas palette tokens match theme specs including Obsidian Orange', () => {
  assert.equal(getThemeMetaColor('dark'), '#03010C');
  assert.equal(getThemeMetaColor('light'), '#F4F5FA');
  assert.equal(getThemeMetaColor('obsidian-orange'), '#070709');
  assert.equal(LIGHT_CANVAS_PALETTE.bg, '#F4F5FA');
  assert.equal(LIGHT_CANVAS_PALETTE.surface, '#FFFFFF');
  assert.equal(LIGHT_CANVAS_PALETTE.elevated, '#ECEEF6');
  assert.equal(LIGHT_CANVAS_PALETTE.border, '#D5D9E8');
  assert.equal(LIGHT_CANVAS_PALETTE.text, '#14142B');
  assert.equal(LIGHT_CANVAS_PALETTE.textMuted, '#5B6078');
  assert.equal(LIGHT_CANVAS_PALETTE.teal, '#0FB5A0');
  assert.equal(DARK_CANVAS_PALETTE.bg, '#03010C');
  assert.equal(DARK_CANVAS_PALETTE.surface, '#141225');
  assert.equal(DARK_CANVAS_PALETTE.violet, '#5C11CA');
  assert.equal(DARK_CANVAS_PALETTE.violetLight, '#993BF3');
  assert.equal(DARK_CANVAS_PALETTE.neonAccent, '#EB03D5');
  assert.equal(DARK_CANVAS_PALETTE.rec, '#FB4555');
  assert.equal(DARK_CANVAS_PALETTE.trackVocal, '#BE3AFC');
  assert.equal(DARK_CANVAS_PALETTE.trackAudio, '#3697FC');
  assert.equal(DARK_CANVAS_PALETTE.trackMidi, '#21ED5C');
  assert.equal(DARK_CANVAS_PALETTE.trackDrums, '#FB7628');
  assert.equal(DARK_CANVAS_PALETTE.trackBass, '#01E4F2');
  assert.equal(OBSIDIAN_ORANGE_CANVAS_PALETTE.bg, '#070709');
  assert.equal(OBSIDIAN_ORANGE_CANVAS_PALETTE.surface, '#121216');
  assert.equal(OBSIDIAN_ORANGE_CANVAS_PALETTE.violet, '#FF5A1F');
  assert.equal(OBSIDIAN_ORANGE_CANVAS_PALETTE.blue, '#B87333');
  assert.equal(OBSIDIAN_ORANGE_CANVAS_PALETTE.text, '#FAF6F0');
  assert.equal(getBaseCanvasPalette('obsidian-orange').theme, 'obsidian-orange');
  assert.equal(readStudioCanvasPalette().theme, 'dark');
  assert.equal(STUDIO_THEME_OPTIONS.length, 3);
  assert.equal(hexToRgba('#FF5A1F', 0.5), 'rgba(255, 90, 31, 0.5)');
});
