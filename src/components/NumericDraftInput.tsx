import React, { useEffect, useRef, useState } from 'react';
import {
  commitNumericDraft,
  CommitNumericDraftResult,
  formatNumericValue,
} from '../core/numericInput';

export interface NumericDraftInputProps {
  value: number;
  min: number;
  max: number;
  allowDecimal?: boolean;
  decimals?: number;
  step?: number;
  ariaLabel?: string;
  testId?: string;
  id?: string;
  disabled?: boolean;
  className?: string;
  onCommit: (nextValue: number, meta: CommitNumericDraftResult) => void;
  onAdjusted?: (adjusted: 'min' | 'max', clampedValue: number) => void;
}

export const NumericDraftInput: React.FC<NumericDraftInputProps> = ({
  value,
  min,
  max,
  allowDecimal = false,
  decimals,
  step,
  ariaLabel,
  testId,
  id,
  disabled = false,
  className,
  onCommit,
  onAdjusted,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState(() => formatNumericValue(value, allowDecimal, decimals));
  const lastValidRef = useRef<number>(value);
  const selectOnMouseUpRef = useRef(false);
  const suppressNextBlurRef = useRef(false);

  useEffect(() => {
    lastValidRef.current = value;
    if (!focused) {
      setDraft(formatNumericValue(value, allowDecimal, decimals));
    }
  }, [value, focused, allowDecimal, decimals]);

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    suppressNextBlurRef.current = false;
    selectOnMouseUpRef.current = true;
    setFocused(true);
    const formatted = formatNumericValue(value, allowDecimal, decimals);
    lastValidRef.current = value;
    setDraft(formatted);
    try {
      e.currentTarget.select();
    } catch {
      // ignore selection issues on disconnected nodes
    }
  };

  const runCommit = (blurAfter: boolean) => {
    const result = commitNumericDraft({
      raw: draft,
      lastValid: lastValidRef.current,
      min,
      max,
      allowDecimal,
      decimals,
      step,
    });
    lastValidRef.current = result.value;
    setDraft(formatNumericValue(result.value, allowDecimal, decimals));
    if (result.value !== value || !result.restored) {
      onCommit(result.value, result);
    }
    if (result.adjusted && onAdjusted) {
      onAdjusted(result.adjusted, result.value);
    }
    if (blurAfter) {
      setFocused(false);
    }
  };

  return (
    <input
      ref={inputRef}
      id={id}
      type="text"
      inputMode={allowDecimal ? 'decimal' : 'numeric'}
      dir="ltr"
      disabled={disabled}
      aria-label={ariaLabel}
      data-testid={testId}
      value={focused ? draft : formatNumericValue(value, allowDecimal, decimals)}
      onFocus={handleFocus}
      onMouseUp={(e) => {
        if (selectOnMouseUpRef.current) {
          selectOnMouseUpRef.current = false;
          e.preventDefault();
          try {
            e.currentTarget.select();
          } catch {
            // ignore
          }
        }
      }}
      onChange={(e) => {
        selectOnMouseUpRef.current = false;
        if (!focused) setFocused(true);
        setDraft(e.target.value);
      }}
      onBlur={() => {
        selectOnMouseUpRef.current = false;
        if (suppressNextBlurRef.current) {
          suppressNextBlurRef.current = false;
          setFocused(false);
          return;
        }
        runCommit(true);
      }}
      onKeyDown={(e) => {
        selectOnMouseUpRef.current = false;
        if (e.key === 'Enter') {
          e.preventDefault();
          suppressNextBlurRef.current = true;
          runCommit(true);
          inputRef.current?.blur();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          suppressNextBlurRef.current = true;
          setDraft(formatNumericValue(lastValidRef.current, allowDecimal, decimals));
          setFocused(false);
          inputRef.current?.blur();
        } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          const delta = (e.key === 'ArrowUp' ? 1 : -1) * (step ?? 1);
          const base = focused
            ? commitNumericDraft({
                raw: draft,
                lastValid: lastValidRef.current,
                min,
                max,
                allowDecimal,
                decimals,
                step,
              }).value
            : value;
          const next = Math.max(min, Math.min(max, allowDecimal ? Number((base + delta).toFixed(decimals ?? 2)) : Math.round(base + delta)));
          lastValidRef.current = next;
          setDraft(formatNumericValue(next, allowDecimal, decimals));
          onCommit(next, { value: next, adjusted: null, restored: false });
        }
      }}
      className={className}
    />
  );
};
