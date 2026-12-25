import { EffectInstance } from './types';

export const OFFLINE_JS_PROCESSOR_TYPES = new Set<string>([
  'gate',
  'expander',
  'transient-shaper',
  'de-esser',
  'limiter',
  'pitch-shifter',
  'auto-pitch',
  'pitch-correction',
  'autotune',
]);

export interface SchedulerWindowSlice {
  startBeat: number;
  endBeat: number;
  originPlayheadBeat: number;
  isWrappedSlice: boolean;
}

export interface LoopSchedulerPlan {
  windows: SchedulerWindowSlice[];
  nextScheduledUntilBeat: number;
  wrappedPreScheduledUntilBeat: number | null;
}

/**
 * Computes lookahead scheduling windows cleanly without overshooting past loopEndBeat,
 * dropping beat-0 notes, or re-scheduling the wrapped [loopStartBeat..overshoot] slice
 * on subsequent ticks before playheadBeat wraps.
 */
export function computeLoopSchedulerWindows(
  windowStartBeat: number,
  rawWindowEndBeat: number,
  playheadBeat: number,
  loopEnabled: boolean,
  loopStartBeat: number,
  loopEndBeat: number,
  alreadyWrappedUntilBeat: number | null = null
): LoopSchedulerPlan {
  if (rawWindowEndBeat <= windowStartBeat) {
    return {
      windows: [],
      nextScheduledUntilBeat: windowStartBeat,
      wrappedPreScheduledUntilBeat: alreadyWrappedUntilBeat,
    };
  }

  const validLoop = loopEnabled && loopEndBeat > loopStartBeat;
  if (!validLoop || rawWindowEndBeat <= loopEndBeat) {
    return {
      windows: [
        {
          startBeat: windowStartBeat,
          endBeat: rawWindowEndBeat,
          originPlayheadBeat: playheadBeat,
          isWrappedSlice: false,
        },
      ],
      nextScheduledUntilBeat: rawWindowEndBeat,
      wrappedPreScheduledUntilBeat: null,
    };
  }

  const loopLen = loopEndBeat - loopStartBeat;
  const windows: SchedulerWindowSlice[] = [];
  if (windowStartBeat < loopEndBeat) {
    windows.push({
      startBeat: windowStartBeat,
      endBeat: loopEndBeat,
      originPlayheadBeat: playheadBeat,
      isWrappedSlice: false,
    });
  }

  const overshoot = Math.min(loopLen, rawWindowEndBeat - loopEndBeat);
  const rawWrappedEnd = loopStartBeat + overshoot;
  const wrappedStart =
    alreadyWrappedUntilBeat !== null && alreadyWrappedUntilBeat > loopStartBeat
      ? Math.max(loopStartBeat, alreadyWrappedUntilBeat)
      : loopStartBeat;

  let wrappedUntil: number | null = alreadyWrappedUntilBeat;
  if (rawWrappedEnd - wrappedStart > 0.0005) {
    wrappedUntil = rawWrappedEnd;
    windows.push({
      startBeat: wrappedStart,
      endBeat: wrappedUntil,
      originPlayheadBeat: playheadBeat - loopLen,
      isWrappedSlice: true,
    });
  }

  return {
    windows,
    nextScheduledUntilBeat: loopEndBeat,
    wrappedPreScheduledUntilBeat: wrappedUntil,
  };
}

/**
 * Idempotent event registry preventing the same musical event from being scheduled
 * more than once within the same transport epoch and loop iteration.
 */
export class ScheduledEventRegistry {
  private seen = new Set<string>();
  private currentEpoch = 0;

  public get size(): number {
    return this.seen.size;
  }

  public getEpoch(): number {
    return this.currentEpoch;
  }

  public advanceEpoch(): number {
    this.currentEpoch++;
    this.seen.clear();
    return this.currentEpoch;
  }

  public claim(
    epoch: number,
    iteration: number,
    kind: 'midi' | 'drum' | 'audio' | 'click',
    trackId: string,
    clipId: string,
    itemKey: string,
    beat: number
  ): boolean {
    if (epoch !== this.currentEpoch) return false;
    const key = `${epoch}|${iteration}|${kind}|${trackId}|${clipId}|${itemKey}|${Math.round(beat * 1000)}`;
    if (this.seen.has(key)) return false;
    this.seen.add(key);
    if (this.seen.size > 6000) {
      // Keep bounded in long non-looping sessions while preserving recent horizon
      let dropped = 0;
      for (const k of this.seen) {
        this.seen.delete(k);
        if (++dropped >= 2000) break;
      }
    }
    return true;
  }
}

export function getAdaptiveSchedulerConfig(isTouchDevice: boolean): {
  tickIntervalMs: number;
  lookaheadSec: number;
  maxScheduledVoices: number;
} {
  if (isTouchDevice) {
    return {
      tickIntervalMs: 20,
      lookaheadSec: 0.18,
      maxScheduledVoices: 16,
    };
  }
  return {
    tickIntervalMs: 20,
    lookaheadSec: 0.14,
    maxScheduledVoices: 32,
  };
}

/**
 * Trims leading round-trip recording latency samples while never collapsing
 * a short recording below a minimum safe audible length.
 */
export function trimLatencyCompensationFrames(
  chL: Float32Array,
  chR: Float32Array,
  latencyFrames: number
): { left: Float32Array; right: Float32Array; trimmedFrames: number } {
  const len = Math.min(chL.length, chR.length);
  const safeLatency = Math.max(0, Math.floor(latencyFrames));
  const minRemain = Math.min(len, 512);
  const maxTrim = Math.max(0, len - minRemain);
  const trim = Math.min(safeLatency, maxTrim);
  if (trim <= 0) {
    return { left: chL, right: chR, trimmedFrames: 0 };
  }
  return {
    left: chL.slice(trim),
    right: chR.slice(trim),
    trimmedFrames: trim,
  };
}

export function shouldAutoStopPunchOut(
  isRecording: boolean,
  mode: 'audio' | 'midi' | null,
  punchEnabled: boolean | undefined,
  punchInBeat: number,
  punchOutBeat: number,
  currentBeat: number
): boolean {
  return Boolean(
    isRecording &&
      mode === 'audio' &&
      punchEnabled &&
      punchOutBeat > punchInBeat &&
      currentBeat >= punchOutBeat
  );
}

export function formatDbSignalOrValue(
  db: number,
  suffix = '',
  silenceThresholdDb = -59.5
): string {
  if (!Number.isFinite(db) || db <= silenceThresholdDb) {
    return 'No signal';
  }
  return `${db.toFixed(1)}${suffix}`;
}

export function hasOfflineJsProcessorEffects(effects: EffectInstance[] | undefined): boolean {
  if (!effects || effects.length === 0) return false;
  return effects.some(
    (fx) => fx.enabled !== false && OFFLINE_JS_PROCESSOR_TYPES.has(fx.type)
  );
}

export type MeterSnapshotDetailMode = 'peak' | 'vocals' | 'master' | 'mixer' | 'full';

export interface MeterSnapshotOptions {
  mode?: MeterSnapshotDetailMode;
}

export interface ScheduledEventTimingResult {
  shouldSchedule: boolean;
  whenSec: number;
  lateBySec: number;
}

/**
 * Prevents catch-up bursts after a main-thread stall from stacking multiple overdue
 * MIDI/drum/click events onto the exact same `when = now` millisecond.
 */
export function computeScheduledEventTiming(
  rawWhenSec: number,
  nowSec: number,
  maxLateSec = 0.045
): ScheduledEventTimingResult {
  const lateBySec = nowSec - rawWhenSec;
  if (lateBySec > maxLateSec) {
    return {
      shouldSchedule: false,
      whenSec: nowSec,
      lateBySec,
    };
  }
  return {
    shouldSchedule: true,
    whenSec: Math.max(nowSec, rawWhenSec),
    lateBySec: Math.max(0, lateBySec),
  };
}

export function makeAudioClipInstanceKey(
  epoch: number,
  iteration: number,
  clipId: string
): string {
  return `${epoch}|${iteration}|${clipId}`;
}

export interface AudioClipScheduleDecision {
  shouldStart: boolean;
  reason: 'head' | 'mid' | 'already-active' | 'already-claimed' | 'overdue-empty' | 'out-of-window';
  whenSec: number;
  offsetSec: number;
  durationSec: number;
  lateSec: number;
}

/**
 * Pure decision function for scheduling continuous audio clips cleanly.
 * Guarantees at most ONE AudioBufferSourceNode per (clip, iteration, epoch)
 * so main-thread stalls (e.g., screen mounts > lookahead) never spawn delayed
 * echo copies alongside the already-playing Web Audio source.
 */
export function computeAudioClipScheduleDecision(params: {
  clipStartBeat: number;
  clipDurationBeats: number;
  baseOffsetSec: number;
  bufferDurationSec: number;
  windowStartBeat: number;
  windowEndBeat: number;
  originPlayheadBeat: number;
  secPerBeat: number;
  nowSec: number;
  loopEnabled: boolean;
  loopEndBeat: number;
  alreadyActiveForInstance: boolean;
  tryClaimInstance: () => boolean;
}): AudioClipScheduleDecision {
  const {
    clipStartBeat,
    clipDurationBeats,
    baseOffsetSec,
    bufferDurationSec,
    windowStartBeat,
    windowEndBeat,
    originPlayheadBeat,
    secPerBeat,
    nowSec,
    loopEnabled,
    loopEndBeat,
    alreadyActiveForInstance,
    tryClaimInstance,
  } = params;

  const empty = (
    reason: AudioClipScheduleDecision['reason'],
    lateSec = 0
  ): AudioClipScheduleDecision => ({
    shouldStart: false,
    reason,
    whenSec: nowSec,
    offsetSec: baseOffsetSec,
    durationSec: 0,
    lateSec,
  });

  if (alreadyActiveForInstance) {
    return empty('already-active');
  }

  if (baseOffsetSec >= bufferDurationSec || clipDurationBeats <= 0) {
    return empty('out-of-window');
  }

  // Case 1: Clip starts within the current lookahead window
  if (clipStartBeat >= windowStartBeat && clipStartBeat < windowEndBeat) {
    const rawWhen = nowSec + (clipStartBeat - originPlayheadBeat) * secPerBeat;
    const lateSec = Math.max(0, nowSec - rawWhen);
    const whenSec = Math.max(nowSec, rawWhen);
    const offsetSec = baseOffsetSec + lateSec;
    const maxLoopSec = loopEnabled
      ? Math.max(0.01, (loopEndBeat - clipStartBeat) * secPerBeat - lateSec)
      : Number.POSITIVE_INFINITY;
    const durationSec = Math.min(
      clipDurationBeats * secPerBeat - lateSec,
      bufferDurationSec - offsetSec,
      maxLoopSec
    );
    if (offsetSec >= bufferDurationSec || durationSec <= 0.005) {
      return empty('overdue-empty', lateSec);
    }
    if (!tryClaimInstance()) {
      return empty('already-claimed', lateSec);
    }
    return {
      shouldStart: true,
      reason: 'head',
      whenSec,
      offsetSec,
      durationSec,
      lateSec,
    };
  }

  // Case 2: Transport starts, seeks, or wraps mid-clip before an active instance exists
  const effectiveBeat = Math.max(windowStartBeat, originPlayheadBeat);
  if (
    clipStartBeat < effectiveBeat &&
    clipStartBeat + clipDurationBeats > effectiveBeat &&
    windowStartBeat < clipStartBeat + clipDurationBeats
  ) {
    const rawWhen = nowSec + (windowStartBeat - originPlayheadBeat) * secPerBeat;
    const whenSec = Math.max(nowSec, rawWhen);
    const alignedBeat = rawWhen > nowSec ? windowStartBeat : effectiveBeat;
    const elapsedBeats = Math.max(0, alignedBeat - clipStartBeat);
    const offsetSec = baseOffsetSec + elapsedBeats * secPerBeat;
    const maxLoopSec = loopEnabled
      ? Math.max(0.01, (loopEndBeat - alignedBeat) * secPerBeat)
      : Number.POSITIVE_INFINITY;
    const durationSec = Math.min(
      (clipDurationBeats - elapsedBeats) * secPerBeat,
      bufferDurationSec - offsetSec,
      maxLoopSec
    );
    const lateSec = Math.max(0, nowSec - rawWhen);
    if (offsetSec >= bufferDurationSec || durationSec <= 0.005) {
      return empty('overdue-empty', lateSec);
    }
    if (!tryClaimInstance()) {
      return empty('already-claimed', lateSec);
    }
    return {
      shouldStart: true,
      reason: 'mid',
      whenSec,
      offsetSec,
      durationSec,
      lateSec,
    };
  }

  return empty('out-of-window');
}
