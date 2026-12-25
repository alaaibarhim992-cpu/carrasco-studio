import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeLoopSchedulerWindows,
  computeScheduledEventTiming,
  getAdaptiveSchedulerConfig,
  MeterSnapshotDetailMode,
  ScheduledEventRegistry,
} from './schedulerLogic';

test('computeLoopSchedulerWindows never duplicates beat-0 wrapped slice across consecutive ticks', () => {
  const loopStart = 0;
  const loopEnd = 16;
  const lookaheadBeats = 0.28; // ~140ms @ 120 BPM
  let playhead = 15.72;
  let scheduledUntil = 15.72;
  let wrappedUntil: number | null = null;

  const beatZeroTriggers: number[] = [];
  const wrappedRanges: Array<[number, number]> = [];

  for (let tick = 0; tick < 12; tick++) {
    const rawWindowEnd = playhead + lookaheadBeats;
    const plan = computeLoopSchedulerWindows(
      scheduledUntil,
      rawWindowEnd,
      playhead,
      true,
      loopStart,
      loopEnd,
      wrappedUntil
    );

    for (const win of plan.windows) {
      if (win.isWrappedSlice) {
        wrappedRanges.push([win.startBeat, win.endBeat]);
      }
      if (win.startBeat <= 0 && win.endBeat > 0) {
        beatZeroTriggers.push(tick);
      }
    }

    scheduledUntil = plan.nextScheduledUntilBeat;
    wrappedUntil = plan.wrappedPreScheduledUntilBeat;
    playhead += 0.04; // 20ms @ 120 BPM
    if (playhead >= loopEnd) {
      playhead -= loopEnd - loopStart;
      scheduledUntil = wrappedUntil !== null && wrappedUntil >= playhead ? wrappedUntil : playhead;
      wrappedUntil = null;
    }
  }

  assert.equal(beatZeroTriggers.length, 1, 'Beat 0 must be scheduled strictly once across loop wrap');
  for (let i = 1; i < wrappedRanges.length; i++) {
    assert.ok(
      wrappedRanges[i][0] >= wrappedRanges[i - 1][1] - 1e-9,
      'Wrapped slices must advance monotonically without overlap'
    );
  }
});

test('ScheduledEventRegistry deduplicates within same epoch+iteration and resets cleanly on new iteration/epoch', () => {
  const reg = new ScheduledEventRegistry();
  const epoch0 = reg.getEpoch();

  assert.equal(reg.claim(epoch0, 0, 'midi', 't1', 'c1', 'n1:60', 0), true);
  assert.equal(reg.claim(epoch0, 0, 'midi', 't1', 'c1', 'n1:60', 0), false);
  // Different iteration (loop wrap) succeeds
  assert.equal(reg.claim(epoch0, 1, 'midi', 't1', 'c1', 'n1:60', 0), true);
  assert.equal(reg.claim(epoch0, 1, 'midi', 't1', 'c1', 'n1:60', 0), false);

  // Stale epoch rejected, new epoch accepted
  const epoch1 = reg.advanceEpoch();
  assert.equal(reg.claim(epoch0, 0, 'midi', 't1', 'c1', 'n1:60', 0), false);
  assert.equal(reg.claim(epoch1, 0, 'midi', 't1', 'c1', 'n1:60', 0), true);
});

test('5-minute 8-track loop scheduler simulation triggers exact events with zero duplicates', () => {
  const bpm = 120; // 2 beats/sec -> 5 minutes = 600 beats
  const secPerBeat = 60 / bpm;
  const tickSec = 0.02; // 20ms worker tick
  const lookaheadBeats = 0.14 / secPerBeat; // 0.28 beats
  const loopStart = 0;
  const loopEnd = 16;

  // 8 tracks, each with notes at 0, 1.5, 4, 8.25, 12, 15.75
  const trackBeats = [0, 1.5, 4, 8.25, 12, 15.75];
  const reg = new ScheduledEventRegistry();
  const epoch = reg.getEpoch();

  let playhead = 0;
  let scheduledUntil = 0;
  let wrappedUntil: number | null = null;
  let loopWrapCount = 0;
  let totalScheduled = 0;
  const seenExact = new Set<string>();
  let duplicates = 0;

  const totalTicks = Math.round(300 / tickSec); // 15,000 ticks = 5 minutes
  for (let i = 0; i < totalTicks; i++) {
    const rawWindowEnd = playhead + lookaheadBeats;
    const plan = computeLoopSchedulerWindows(
      scheduledUntil,
      rawWindowEnd,
      playhead,
      true,
      loopStart,
      loopEnd,
      wrappedUntil
    );

    for (const win of plan.windows) {
      const iterNum = win.isWrappedSlice ? loopWrapCount + 1 : loopWrapCount;
      for (let t = 0; t < 8; t++) {
        const trackId = `track-${t}`;
        for (const b of trackBeats) {
          if (b >= win.startBeat && b < win.endBeat) {
            const key = `${iterNum}|${trackId}|${b}`;
            if (!reg.claim(epoch, iterNum, 'midi', trackId, `clip-${t}`, `note-${b}`, b)) {
              duplicates++;
              continue;
            }
            if (seenExact.has(key)) {
              duplicates++;
            }
            seenExact.add(key);
            totalScheduled++;
          }
        }
      }
    }

    scheduledUntil = plan.nextScheduledUntilBeat;
    wrappedUntil = plan.wrappedPreScheduledUntilBeat;

    playhead += tickSec / secPerBeat;
    if (playhead >= loopEnd) {
      loopWrapCount++;
      playhead -= loopEnd - loopStart;
      scheduledUntil = wrappedUntil !== null && wrappedUntil >= playhead ? wrappedUntil : playhead;
      wrappedUntil = null;
    }
  }

  assert.equal(duplicates, 0, '5-minute looped playback must produce zero duplicate triggers');
  assert.ok(totalScheduled > 1500, 'Expected full multi-minute event throughput');
});

test('getAdaptiveSchedulerConfig provides wider lookahead and bounded voices on touch devices', () => {
  const desktop = getAdaptiveSchedulerConfig(false);
  const touch = getAdaptiveSchedulerConfig(true);
  assert.ok(touch.lookaheadSec > desktop.lookaheadSec);
  assert.ok(touch.maxScheduledVoices < desktop.maxScheduledVoices);
  assert.ok(desktop.tickIntervalMs >= 15 && desktop.tickIntervalMs <= 25);
});

test('computeScheduledEventTiming prevents catch-up bursts from stacking overdue notes onto now', () => {
  // Future event: scheduled cleanly at exact target time
  const future = computeScheduledEventTiming(10.08, 10.0, 0.045);
  assert.equal(future.shouldSchedule, true);
  assert.equal(future.whenSec, 10.08);
  assert.equal(future.lateBySec, 0);

  // Small 20ms jitter (within 45ms tolerance): clamped safely to >= now
  const smallJitter = computeScheduledEventTiming(9.98, 10.0, 0.045);
  assert.equal(smallJitter.shouldSchedule, true);
  assert.equal(smallJitter.whenSec, 10.0);
  assert.ok(Math.abs(smallJitter.lateBySec - 0.02) < 1e-6);

  // Overdue by 120ms after a main-thread stall: dropped rather than stacked onto now
  const stale = computeScheduledEventTiming(9.88, 10.0, 0.045);
  assert.equal(stale.shouldSchedule, false);
  assert.ok(stale.lateBySec > 0.11);

  // Supported telemetry detail modes cover all isolated subscriber tiers
  const modes: MeterSnapshotDetailMode[] = ['peak', 'vocals', 'master', 'mixer', 'full'];
  assert.equal(modes.length, 5);
});

test('20x screen-switch & 8-track stall simulation yields zero duplicates and drops overdue catch-up bursts', () => {
  const secPerBeat = 60 / 140;
  const lookaheadBeats = 0.14 / secPerBeat;
  const reg = new ScheduledEventRegistry();
  const epoch = reg.getEpoch();
  const loopEnd = 16;

  let playhead = 0;
  let scheduledUntil = 0;
  let wrappedUntil: number | null = null;
  let loopWrapCount = 0;
  let duplicates = 0;
  let droppedLate = 0;
  let scheduledCount = 0;

  // 20 heavy screen-switch frames interleaved with normal 20ms scheduler ticks across 8 tracks
  for (let frame = 0; frame < 60; frame++) {
    const isHeavyScreenSwitch = frame % 3 === 1; // 20 stall events (~320ms each, matching Chromium heavy mount)
    const tickDtSec = isHeavyScreenSwitch ? 0.32 : 0.02;
    const nowSec = 100 + frame * 0.1;

    // Advance playhead first (matching real tickScheduler order after a main-thread stall)
    playhead += tickDtSec / secPerBeat;
    if (playhead >= loopEnd) {
      loopWrapCount++;
      playhead -= loopEnd;
      scheduledUntil = wrappedUntil !== null && wrappedUntil >= playhead ? wrappedUntil : playhead;
      wrappedUntil = null;
    }

    const plan = computeLoopSchedulerWindows(
      scheduledUntil,
      playhead + lookaheadBeats,
      playhead,
      true,
      0,
      loopEnd,
      wrappedUntil
    );

    for (const win of plan.windows) {
      const iter = win.isWrappedSlice ? loopWrapCount + 1 : loopWrapCount;
      for (let tr = 0; tr < 8; tr++) {
        for (let step = 0; step < 4; step++) {
          const b = Math.floor(win.startBeat) + step * 0.25;
          if (b < win.startBeat || b >= win.endBeat) continue;
          if (!reg.claim(epoch, iter, 'midi', `trk-${tr}`, `clip-${tr}`, `n-${step}`, b)) {
            duplicates++;
            continue;
          }
          const rawWhen = nowSec + (b - win.originPlayheadBeat) * secPerBeat;
          const timing = computeScheduledEventTiming(rawWhen, nowSec, 0.045);
          if (!timing.shouldSchedule) {
            droppedLate++;
            continue;
          }
          scheduledCount++;
        }
      }
    }

    scheduledUntil = plan.nextScheduledUntilBeat;
    wrappedUntil = plan.wrappedPreScheduledUntilBeat;
  }

  assert.equal(duplicates, 0, 'Zero duplicate events may be claimed across 20 screen switches');
  assert.ok(droppedLate > 0, 'Stale >45ms overdue events after stalls must be dropped cleanly');
  assert.ok(scheduledCount > 50, 'Playback continues scheduling fresh lookahead notes');
});

test('computeAudioClipScheduleDecision enforces at most 1 source per (clip, iteration, epoch) across heavy stalls', async () => {
  const { computeAudioClipScheduleDecision, makeAudioClipInstanceKey } = await import('./schedulerLogic');
  const reg = new ScheduledEventRegistry();
  const epoch = reg.getEpoch();
  const activeKeys = new Set<string>();
  const clipId = 'clip-aud-1';
  const trackId = 'trk-aud-1';
  const secPerBeat = 0.5; // 120 BPM

  const tryClaim = (iter: number, ep: number) => () =>
    reg.claim(ep, iter, 'audio', trackId, clipId, 'clip-instance', 0);

  // 1. Initial beat-0 start ('head')
  const k0 = makeAudioClipInstanceKey(epoch, 0, clipId);
  const dHead = computeAudioClipScheduleDecision({
    clipStartBeat: 0,
    clipDurationBeats: 60,
    baseOffsetSec: 0,
    bufferDurationSec: 30,
    windowStartBeat: 0,
    windowEndBeat: 0.28,
    originPlayheadBeat: 0,
    secPerBeat,
    nowSec: 1.0,
    loopEnabled: false,
    loopEndBeat: 16,
    alreadyActiveForInstance: activeKeys.has(k0),
    tryClaimInstance: tryClaim(0, epoch),
  });
  assert.equal(dHead.shouldStart, true);
  assert.equal(dHead.reason, 'head');
  assert.equal(dHead.offsetSec, 0);
  activeKeys.add(k0);

  // 2. Simulate 10 consecutive >350ms screen-switch stalls where playheadBeat jumps ahead of scheduledUntilBeat
  for (let i = 1; i <= 10; i++) {
    const windowStartBeat = i * 1.4;
    const originPlayheadBeat = windowStartBeat + 0.7; // stall > lookahead!
    const dStall = computeAudioClipScheduleDecision({
      clipStartBeat: 0,
      clipDurationBeats: 60,
      baseOffsetSec: 0,
      bufferDurationSec: 30,
      windowStartBeat,
      windowEndBeat: originPlayheadBeat + 0.28,
      originPlayheadBeat,
      secPerBeat,
      nowSec: 1.0 + i * 1.1,
      loopEnabled: false,
      loopEndBeat: 16,
      alreadyActiveForInstance: activeKeys.has(k0),
      tryClaimInstance: tryClaim(0, epoch),
    });
    assert.equal(dStall.shouldStart, false);
    assert.equal(dStall.reason, 'already-active');

    // Even if activeKeys somehow hadn't been marked, unified claim key blocks duplicate
    const dClaimBlocked = computeAudioClipScheduleDecision({
      clipStartBeat: 0,
      clipDurationBeats: 60,
      baseOffsetSec: 0,
      bufferDurationSec: 30,
      windowStartBeat,
      windowEndBeat: originPlayheadBeat + 0.28,
      originPlayheadBeat,
      secPerBeat,
      nowSec: 1.0 + i * 1.1,
      loopEnabled: false,
      loopEndBeat: 16,
      alreadyActiveForInstance: false,
      tryClaimInstance: tryClaim(0, epoch),
    });
    assert.equal(dClaimBlocked.shouldStart, false);
    assert.equal(dClaimBlocked.reason, 'already-claimed');
  }

  // 3. New epoch (after Stop/Seek) allows mid-clip start ONCE at sample-aligned originPlayheadBeat
  const epoch1 = reg.advanceEpoch();
  activeKeys.clear();
  const k1 = makeAudioClipInstanceKey(epoch1, 0, clipId);
  const dSeekMid = computeAudioClipScheduleDecision({
    clipStartBeat: 0,
    clipDurationBeats: 60,
    baseOffsetSec: 0,
    bufferDurationSec: 30,
    windowStartBeat: 10,
    windowEndBeat: 10.4,
    originPlayheadBeat: 10.12,
    secPerBeat,
    nowSec: 15.0,
    loopEnabled: false,
    loopEndBeat: 16,
    alreadyActiveForInstance: activeKeys.has(k1),
    tryClaimInstance: tryClaim(0, epoch1),
  });
  assert.equal(dSeekMid.shouldStart, true);
  assert.equal(dSeekMid.reason, 'mid');
  assert.ok(Math.abs(dSeekMid.offsetSec - 10.12 * 0.5) < 1e-6);
  activeKeys.add(k1);

  // 4. Loop wrap (iteration 1) allows starting the clip once in iteration 1
  const k1Iter1 = makeAudioClipInstanceKey(epoch1, 1, clipId);
  const dLoopIter1 = computeAudioClipScheduleDecision({
    clipStartBeat: 0,
    clipDurationBeats: 60,
    baseOffsetSec: 0,
    bufferDurationSec: 30,
    windowStartBeat: 0,
    windowEndBeat: 0.28,
    originPlayheadBeat: -0.1,
    secPerBeat,
    nowSec: 20.0,
    loopEnabled: true,
    loopEndBeat: 16,
    alreadyActiveForInstance: activeKeys.has(k1Iter1),
    tryClaimInstance: tryClaim(1, epoch1),
  });
  assert.equal(dLoopIter1.shouldStart, true);
  assert.equal(dLoopIter1.reason, 'head');
  assert.ok(Math.abs(dLoopIter1.whenSec - 20.05) < 1e-6);
});

