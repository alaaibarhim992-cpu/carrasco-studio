import { useEffect, useState } from 'react';
import { audioEngine, EMPTY_METER_SNAPSHOT, MeterSnapshot } from './audioEngine';
import { MeterSnapshotDetailMode } from './schedulerLogic';

type TelemetrySubscriber = () => void;

const ACTIVE_TICK_MS = 50; // ~20fps smooth canvas/meter cadence without choking React main thread

class AudioTelemetryBus {
  private subscribers = new Set<TelemetrySubscriber>();
  private rafId = 0;
  private lastEmitMs = 0;
  private running = false;

  public subscribe(cb: TelemetrySubscriber): () => void {
    this.subscribers.add(cb);
    this.syncLoop();
    return () => {
      this.subscribers.delete(cb);
      this.syncLoop();
    };
  }

  private syncLoop(): void {
    const shouldRun = this.subscribers.size > 0 && typeof window !== 'undefined';
    if (shouldRun && !this.running) {
      this.running = true;
      this.lastEmitMs = 0;
      const tick = (nowMs: number) => {
        if (!this.running) return;
        if (nowMs - this.lastEmitMs >= ACTIVE_TICK_MS) {
          this.lastEmitMs = nowMs;
          this.subscribers.forEach((cb) => {
            try {
              cb();
            } catch {
              // ignore individual subscriber render error
            }
          });
        }
        if (this.running) {
          this.rafId = window.requestAnimationFrame(tick);
        }
      };
      this.rafId = window.requestAnimationFrame(tick);
    } else if (!shouldRun && this.running) {
      this.running = false;
      if (this.rafId) {
        window.cancelAnimationFrame(this.rafId);
        this.rafId = 0;
      }
    }
  }
}

const globalTelemetryScope = globalThis as unknown as {
  __CARRASCO_TELEMETRY_BUS__?: AudioTelemetryBus;
};

const telemetryBus =
  globalTelemetryScope.__CARRASCO_TELEMETRY_BUS__ ??
  (globalTelemetryScope.__CARRASCO_TELEMETRY_BUS__ = new AudioTelemetryBus());

export function useLivePlayhead(isPlaying: boolean, fallbackBeat: number): number {
  const [beat, setBeat] = useState<number>(() =>
    isPlaying ? audioEngine.getPlayheadBeat() : fallbackBeat
  );

  useEffect(() => {
    if (!isPlaying) {
      setBeat(fallbackBeat);
      return;
    }
    setBeat(audioEngine.getPlayheadBeat());
    return telemetryBus.subscribe(() => {
      const next = audioEngine.getPlayheadBeat();
      setBeat((prev) => (Math.abs(prev - next) > 0.002 ? next : prev));
    });
  }, [isPlaying, fallbackBeat]);

  return isPlaying ? beat : fallbackBeat;
}

export function useLiveQuantizedStep(
  isPlaying: boolean,
  stepsCount: number,
  fallbackBeat = 0
): number {
  const safeSteps = Math.max(1, stepsCount);
  const computeStep = (b: number) => Math.floor(Math.max(0, b) * 4) % safeSteps;
  const [step, setStep] = useState<number>(() =>
    isPlaying ? computeStep(audioEngine.getPlayheadBeat()) : -1
  );

  useEffect(() => {
    if (!isPlaying) {
      setStep(-1);
      return;
    }
    setStep(computeStep(audioEngine.getPlayheadBeat()));
    return telemetryBus.subscribe(() => {
      const next = computeStep(audioEngine.getPlayheadBeat());
      setStep((prev) => (prev !== next ? next : prev));
    });
  }, [isPlaying, safeSteps, fallbackBeat]);

  return isPlaying ? step : -1;
}

export function useLiveMasterPeak(active: boolean): number {
  const [peak, setPeak] = useState<number>(() =>
    active ? audioEngine.getMasterPeakLevel() : 0
  );

  useEffect(() => {
    if (!active) {
      setPeak(0);
      return;
    }
    setPeak(audioEngine.getMasterPeakLevel());
    return telemetryBus.subscribe(() => {
      const next = audioEngine.getMasterPeakLevel();
      setPeak((prev) => (Math.abs(prev - next) > 0.008 ? next : prev));
    });
  }, [active]);

  return active ? peak : 0;
}

export function useLiveMeters(
  mode: MeterSnapshotDetailMode,
  isPlaying: boolean,
  isRecording: boolean,
  idlePollMs = 0,
  enabled = true
): MeterSnapshot {
  const [snapshot, setSnapshot] = useState<MeterSnapshot>(() =>
    enabled ? audioEngine.getMeterSnapshot({ mode }) : EMPTY_METER_SNAPSHOT
  );

  useEffect(() => {
    if (!enabled) return;
    if (isPlaying || isRecording) {
      setSnapshot(audioEngine.getMeterSnapshot({ mode }));
      return telemetryBus.subscribe(() => {
        setSnapshot(audioEngine.getMeterSnapshot({ mode }));
      });
    }
    if (idlePollMs > 0) {
      setSnapshot(audioEngine.getMeterSnapshot({ mode }));
      const id = window.setInterval(() => {
        setSnapshot(audioEngine.getMeterSnapshot({ mode }));
      }, idlePollMs);
      return () => window.clearInterval(id);
    }
    return undefined;
  }, [enabled, mode, isPlaying, isRecording, idlePollMs]);

  return snapshot;
}
