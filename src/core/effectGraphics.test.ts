import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildEffectGraphic,
  getEffectCategoryTheme,
  getEffectGraphicSignature,
  serializeEffectGraphicParams,
} from './effectGraphics';
import { EFFECT_CATALOG, EFFECT_CATEGORIES } from './presets';

test('all catalog effects produce non-empty graphic specs with unique default geometry', () => {
  assert.equal(EFFECT_CATALOG.length, 79);
  const signatures = new Set<string>();

  for (const spec of EFFECT_CATALOG) {
    const graphic = buildEffectGraphic(spec.type);
    const totalPrimitives =
      graphic.paths.length +
      graphic.bars.length +
      graphic.circles.length +
      graphic.lines.length;
    assert.ok(totalPrimitives > 0, `${spec.type} should produce non-empty graphic primitives`);
    const sig = getEffectGraphicSignature(spec.type);
    assert.equal(
      signatures.has(sig),
      false,
      `Duplicate default graphic signature detected for ${spec.type}`
    );
    signatures.add(sig);
  }

  assert.equal(signatures.size, EFFECT_CATALOG.length);
});

test('category themes use CSS custom properties exclusively (no hard-coded hex colors)', () => {
  for (const cat of EFFECT_CATEGORIES) {
    const theme = getEffectCategoryTheme(cat.id);
    for (const [prop, val] of Object.entries(theme)) {
      assert.equal(
        /#[0-9a-f]{3,8}/i.test(val),
        false,
        `Category ${cat.id}.${prop} must use theme tokens, found ${val}`
      );
      assert.ok(val.includes('--studio-'), `Category ${cat.id}.${prop} must reference --studio- variable`);
    }
  }
});

test('graphic geometry reflects live DSP parameter edits deterministically', () => {
  const eqBase = getEffectGraphicSignature('parametric-eq', { b4Gain: 0, b4Freq: 1000 });
  const eqBoost = getEffectGraphicSignature('parametric-eq', { b4Gain: 9.5, b4Freq: 2400 });
  assert.notEqual(eqBase, eqBoost, 'Parametric EQ boost should alter curve geometry');

  const compSoft = getEffectGraphicSignature('compressor', { threshold: -12, ratio: 2 });
  const compHard = getEffectGraphicSignature('compressor', { threshold: -34, ratio: 12 });
  assert.notEqual(compSoft, compHard, 'Compressor ratio/threshold should alter transfer curve');

  const revShort = getEffectGraphicSignature('reverb', { decay: 0.4, preDelay: 5 });
  const revLong = getEffectGraphicSignature('reverb', { decay: 4.5, preDelay: 85 });
  assert.notEqual(revShort, revLong, 'Reverb decay/preDelay should alter decay envelope');

  const clipClean = getEffectGraphicSignature('clipper', { ceiling: -0.2, drive: 1 });
  const clipHard = getEffectGraphicSignature('clipper', { ceiling: -8, drive: 14 });
  assert.notEqual(clipClean, clipHard, 'Clipper ceiling/drive should alter clipped waveform');

  const delayLow = getEffectGraphicSignature('delay', { feedback: 15 });
  const delayHigh = getEffectGraphicSignature('delay', { feedback: 80 });
  assert.notEqual(delayLow, delayHigh, 'Delay feedback should alter impulse bar decay');

  assert.equal(
    serializeEffectGraphicParams({ b: 2, a: 1 }),
    serializeEffectGraphicParams({ a: 1, b: 2 }),
    'Param serializer must be key-order independent'
  );
});
