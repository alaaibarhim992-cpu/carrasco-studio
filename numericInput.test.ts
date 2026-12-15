import test from 'node:test';
import assert from 'node:assert/strict';
import { commitNumericDraft, normalizeNumericDigits } from './numericInput';

test('normalizeNumericDigits converts Arabic-Indic and Extended Arabic-Indic digits cleanly', () => {
  assert.equal(normalizeNumericDigits('١٢٠'), '120');
  assert.equal(normalizeNumericDigits('٩٠'), '90');
  assert.equal(normalizeNumericDigits('۱۴۵'), '145');
  assert.equal(normalizeNumericDigits('١٢٫٥'), '12.5');
});

test('commitNumericDraft preserves in-flight editing behavior: restores empty, clamps on blur, emits adjusted flag', () => {
  // Empty string restores lastValid without adjusted flag
  const emptyRes = commitNumericDraft({ raw: '', lastValid: 90, min: 40, max: 240 });
  assert.deepEqual(emptyRes, { value: 90, adjusted: null, restored: true });

  // Single intermediate digit "9" below min clamps ONLY when committed
  const lowRes = commitNumericDraft({ raw: '9', lastValid: 90, min: 40, max: 240 });
  assert.deepEqual(lowRes, { value: 40, adjusted: 'min', restored: false });

  // Over max "905" clamps to 240 with adjusted='max'
  const highRes = commitNumericDraft({ raw: '905', lastValid: 90, min: 40, max: 240 });
  assert.deepEqual(highRes, { value: 240, adjusted: 'max', restored: false });

  // Valid Arabic-Indic "١٢٠" -> 120
  const arabicRes = commitNumericDraft({ raw: '١٢٠', lastValid: 90, min: 40, max: 240 });
  assert.deepEqual(arabicRes, { value: 120, adjusted: null, restored: false });

  // Invalid text restores lastValid
  const badRes = commitNumericDraft({ raw: 'abc', lastValid: 138, min: 40, max: 240 });
  assert.deepEqual(badRes, { value: 138, adjusted: null, restored: true });

  // Decimal support for punch-in/out & effect values
  const decRes = commitNumericDraft({ raw: '٤٫٥', lastValid: 0, min: 0, max: 512, allowDecimal: true, decimals: 2 });
  assert.deepEqual(decRes, { value: 4.5, adjusted: null, restored: false });
});
