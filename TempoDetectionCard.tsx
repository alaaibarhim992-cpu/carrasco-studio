import React from 'react';
import { Activity, AlertTriangle, Check, Hand, X } from 'lucide-react';
import { Language, TempoDetectionResult } from '../core/types';

export interface PendingTempoPrompt {
  assetId: string;
  assetName: string;
  clipId?: string;
  result: TempoDetectionResult;
}

interface TempoDetectionCardProps {
  prompt: PendingTempoPrompt;
  lang: Language;
  onApplyBpm: (bpm: number) => void;
  onIgnore: () => void;
  onOpenTapTempo: () => void;
}

function formatBpmValue(bpm: number): string {
  return Number.isInteger(bpm) ? bpm.toFixed(1) : bpm.toFixed(1);
}

export const TempoDetectionCard: React.FC<TempoDetectionCardProps> = ({
  prompt,
  lang,
  onApplyBpm,
  onIgnore,
  onOpenTapTempo,
}) => {
  const isAr = lang === 'ar';
  const { result, assetName } = prompt;
  const detectedBpm = result.bpm;
  const isUncertain = result.uncertain || result.confidence === 'low' || detectedBpm === null;

  const confidenceLabel =
    result.confidence === 'high'
      ? isAr
        ? 'ثقة عالية'
        : 'High confidence'
      : result.confidence === 'medium'
      ? isAr
        ? 'ثقة متوسطة'
        : 'Medium confidence'
      : isAr
      ? 'ثقة منخفضة'
      : 'Low confidence';

  const halfBpm =
    detectedBpm !== null && detectedBpm * 0.5 >= 40
      ? Math.round(detectedBpm * 0.5 * 10) / 10
      : null;
  const doubleBpm =
    detectedBpm !== null && detectedBpm * 2 <= 240
      ? Math.round(detectedBpm * 2 * 10) / 10
      : null;

  return (
    <div
      role="region"
      dir={isAr ? 'rtl' : 'ltr'}
      aria-label={isAr ? 'نتيجة كشف التيمبو' : 'Tempo Detection Result'}
      data-testid="tempo-detection-card"
      className={`shrink-0 mx-2 sm:mx-3 mt-2 rounded-xl border px-3 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shadow-lg ${
        isUncertain
          ? 'border-[var(--studio-accent-border)] bg-[var(--studio-surface)]'
          : 'border-[var(--studio-teal-border)] bg-[var(--studio-surface)]'
      }`}
    >
      <div className="flex items-start gap-2.5 min-w-0 flex-1">
        <div
          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border ${
            isUncertain
              ? 'bg-[var(--studio-violet-tint)] border-[var(--studio-accent-border)] text-[var(--studio-amber-text)]'
              : 'bg-[var(--studio-teal-tint)] border-[var(--studio-teal-border)] text-[var(--studio-teal-text)]'
          }`}
        >
          {isUncertain ? <AlertTriangle className="w-4 h-4" /> : <Activity className="w-4 h-4" />}
        </div>

        <div className="min-w-0">
          <div
            data-testid="tempo-detection-headline"
            className="text-xs font-bold text-[var(--studio-text-strong)] flex flex-wrap items-center gap-1.5"
          >
            {isUncertain ? (
              <span>{isAr ? 'التيمبو غير مؤكد' : 'Tempo uncertain'}</span>
            ) : (
              <span>
                {isAr
                  ? `التيمبو المكتشف: ${formatBpmValue(detectedBpm!)} BPM (${confidenceLabel})`
                  : `Detected tempo: ${formatBpmValue(detectedBpm!)} BPM (${confidenceLabel})`}
              </span>
            )}
            <span className="text-[11px] font-normal text-[var(--studio-text-muted)] truncate max-w-[200px]">
              · {assetName}
            </span>
          </div>

          <div className="text-[11px] text-[var(--studio-text-secondary)] flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
            {result.shortTrack && (
              <span>
                {isAr
                  ? 'المقطع أقصر من 10 ثوانٍ (ثقة منخفضة).'
                  : 'Clip is under 10s (low confidence).'}
              </span>
            )}
            {!result.shortTrack && detectedBpm === null && (
              <span>
                {isAr
                  ? 'لم يُعثر على نبض إيقاعي ثابت في هذا الصوت.'
                  : 'No steady beat detected in this audio.'}
              </span>
            )}
            {result.tempoChanges && (
              <span className="text-[var(--studio-amber-text)] font-medium">
                {isAr ? 'تغيّر في التيمبو خلال المقطع' : 'Tempo changes detected'}
              </span>
            )}
            {detectedBpm !== null && result.firstBeatOffsetSec >= 0.015 && (
              <span dir="ltr" className="font-mono text-[10px] text-[var(--studio-text-muted)]">
                {isAr
                  ? `أول ضربة: ${Math.round(result.firstBeatOffsetSec * 1000)} ms`
                  : `Beat 1: ${Math.round(result.firstBeatOffsetSec * 1000)} ms`}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
        {!isUncertain && detectedBpm !== null && (
          <button
            type="button"
            data-testid="tempo-card-apply-btn"
            onClick={() => onApplyBpm(detectedBpm)}
            className="min-h-[44px] sm:min-h-[34px] px-3 rounded-lg bg-[var(--studio-teal)] hover:brightness-110 text-[var(--studio-teal-contrast)] text-xs font-bold flex items-center gap-1.5 whitespace-nowrap touch-hit-44"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{isAr ? 'تطبيق على المشروع' : 'Apply to project'}</span>
          </button>
        )}

        {!isUncertain && halfBpm !== null && (
          <button
            type="button"
            data-testid="tempo-card-half-btn"
            onClick={() => onApplyBpm(halfBpm)}
            className="min-h-[44px] sm:min-h-[34px] px-2.5 rounded-lg bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-mono font-semibold text-[var(--studio-text-strong)] whitespace-nowrap touch-hit-44"
          >
            {isAr ? `النصف (${formatBpmValue(halfBpm)})` : `Half (${formatBpmValue(halfBpm)})`}
          </button>
        )}

        {!isUncertain && doubleBpm !== null && (
          <button
            type="button"
            data-testid="tempo-card-double-btn"
            onClick={() => onApplyBpm(doubleBpm)}
            className="min-h-[44px] sm:min-h-[34px] px-2.5 rounded-lg bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-mono font-semibold text-[var(--studio-text-strong)] whitespace-nowrap touch-hit-44"
          >
            {isAr ? `الضعف (${formatBpmValue(doubleBpm)})` : `Double (${formatBpmValue(doubleBpm)})`}
          </button>
        )}

        {isUncertain &&
          result.candidates.slice(0, 3).map((cand) => (
            <button
              key={cand.bpm}
              type="button"
              data-testid={`tempo-card-candidate-${cand.bpm}`}
              onClick={() => onApplyBpm(cand.bpm)}
              className="min-h-[44px] sm:min-h-[34px] px-2.5 rounded-lg bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-mono font-semibold text-[var(--studio-text-strong)] whitespace-nowrap touch-hit-44"
            >
              {isAr ? `تجربة ${formatBpmValue(cand.bpm)}` : `Try ~${formatBpmValue(cand.bpm)} BPM`}
            </button>
          ))}

        {isUncertain && (
          <button
            type="button"
            data-testid="tempo-card-tap-btn"
            onClick={onOpenTapTempo}
            className="min-h-[44px] sm:min-h-[34px] px-2.5 rounded-lg bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-accent-border)] text-xs font-semibold text-[var(--studio-violet-light)] flex items-center gap-1 whitespace-nowrap touch-hit-44"
          >
            <Hand className="w-3.5 h-3.5" />
            <span>{isAr ? 'نقر التيمبو' : 'Tap tempo'}</span>
          </button>
        )}

        <button
          type="button"
          data-testid="tempo-card-ignore-btn"
          onClick={onIgnore}
          aria-label={isAr ? 'تجاهل التيمبو المكتشف' : 'Ignore detected tempo'}
          className="min-h-[44px] sm:min-h-[34px] px-2.5 rounded-lg bg-[var(--studio-well-bg)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-medium text-[var(--studio-text-muted)] hover:text-[var(--studio-text-strong)] flex items-center gap-1 whitespace-nowrap touch-hit-44"
        >
          <X className="w-3.5 h-3.5" />
          <span>{isAr ? 'تجاهل' : 'Ignore'}</span>
        </button>
      </div>
    </div>
  );
};
