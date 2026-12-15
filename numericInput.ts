export interface CommitNumericDraftOptions {
  raw: string;
  lastValid: number;
  min: number;
  max: number;
  allowDecimal?: boolean;
  decimals?: number;
  step?: number;
}

export interface CommitNumericDraftResult {
  value: number;
  adjusted: 'min' | 'max' | null;
  restored: boolean;
}

const ARABIC_INDIC_ZERO = 0x0660;
const EXT_ARABIC_INDIC_ZERO = 0x06f0;

/**
 * Normalizes Arabic-Indic (٠-٩) and Extended Arabic-Indic (۰-۹) digits
 * plus Arabic decimal separators (٫) into ASCII equivalents.
 */
export function normalizeNumericDigits(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code >= ARABIC_INDIC_ZERO && code <= ARABIC_INDIC_ZERO + 9) {
      out += String(code - ARABIC_INDIC_ZERO);
    } else if (code >= EXT_ARABIC_INDIC_ZERO && code <= EXT_ARABIC_INDIC_ZERO + 9) {
      out += String(code - EXT_ARABIC_INDIC_ZERO);
    } else if (input[i] === '٫' || input[i] === '،') {
      out += '.';
    } else {
      out += input[i];
    }
  }
  return out;
}

export function formatNumericValue(value: number, allowDecimal = false, decimals?: number): string {
  if (!Number.isFinite(value)) return '0';
  if (!allowDecimal) return String(Math.round(value));
  const prec = typeof decimals === 'number' ? decimals : 2;
  return String(Number(value.toFixed(prec)));
}

export function commitNumericDraft(opts: CommitNumericDraftOptions): CommitNumericDraftResult {
  const { raw, lastValid, min, max, allowDecimal = false, decimals, step } = opts;
  const normalized = normalizeNumericDigits(raw).trim();
  if (!normalized) {
    return { value: lastValid, adjusted: null, restored: true };
  }

  // Reject partial/invalid tokens such as "." or "-" or letters
  const pattern = allowDecimal ? /^-?(?:\d+\.?\d*|\.\d+)$/ : /^-?\d+$/;
  const candidateStr = allowDecimal ? normalized.replace(/,/g, '.') : normalized;
  if (!pattern.test(candidateStr)) {
    return { value: lastValid, adjusted: null, restored: true };
  }

  const parsed = Number(candidateStr);
  if (!Number.isFinite(parsed)) {
    return { value: lastValid, adjusted: null, restored: true };
  }

  let rounded = parsed;
  if (!allowDecimal) {
    rounded = Math.round(parsed);
  } else if (typeof step === 'number' && step > 0) {
    const stepped = min + Math.round((parsed - min) / step) * step;
    const stepDec = (step.toString().split('.')[1] ?? '').length;
    const prec = typeof decimals === 'number' ? decimals : stepDec;
    rounded = Number(stepped.toFixed(prec));
  } else if (typeof decimals === 'number') {
    rounded = Number(parsed.toFixed(decimals));
  }

  if (rounded < min) {
    return { value: min, adjusted: 'min', restored: false };
  }
  if (rounded > max) {
    return { value: max, adjusted: 'max', restored: false };
  }
  return { value: rounded, adjusted: null, restored: false };
}
