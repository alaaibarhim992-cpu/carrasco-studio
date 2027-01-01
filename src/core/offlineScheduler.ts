/**
 * Creating every note's audio nodes before rendering makes long songs extremely slow,
 * so notes are created shortly before the render reaches them.
 */
export type TimedEvent = { when: number; play: () => void };

export async function renderScheduled(
  ctx: OfflineAudioContext,
  events: TimedEvent[],
  windowSec = 1,
  onProgress?: (fraction: number) => void
): Promise<AudioBuffer> {
  const queue = [...events].sort((a, b) => a.when - b.when);
  const duration = ctx.length / ctx.sampleRate;
  let next = 0;
  const playUntil = (t: number) => {
    while (next < queue.length && queue[next].when < t) queue[next++].play();
  };

  if (typeof ctx.suspend !== 'function') {
    playUntil(Infinity);
    return ctx.startRendering();
  }

  playUntil(windowSec * 2);
  for (let k = 1; k * windowSec < duration; k++) {
    void ctx.suspend(k * windowSec).then(() => {
      try {
        onProgress?.((k * windowSec) / duration);
        playUntil((k + 2) * windowSec);
      } finally {
        void ctx.resume();
      }
    });
  }
  return ctx.startRendering();
}

/** A note that can be created in any context; `offset` is where that context starts in the song. */
export type SegmentEvent = {
  when: number;
  play: (ctx: OfflineAudioContext, wet: AudioNode | undefined, offset: number) => void;
};

const SEGMENT_SEC = 8;
const TAIL_SEC = 6;

/**
 * Renders a long track as short overlapping pieces, several at a time, then adds them together.
 * Render time then grows with song length, not much faster than it.
 */
export async function renderInSegments(
  length: number,
  sampleRate: number,
  events: SegmentEvent[],
  createWet: (ctx: OfflineAudioContext) => AudioNode | undefined,
  onProgress?: (fraction: number) => void
): Promise<{ left: Float32Array; right: Float32Array }> {
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  const segment = SEGMENT_SEC * sampleRate;
  const groups = new Map<number, SegmentEvent[]>();
  for (const ev of events) {
    const k = Math.max(0, Math.floor(ev.when / SEGMENT_SEC));
    const group = groups.get(k);
    if (group) group.push(ev);
    else groups.set(k, [ev]);
  }
  const queue = [...groups];
  const done = new Array<number>(queue.length).fill(0);
  const total = queue.length;
  const report = (i: number, f: number) => {
    done[i] = f;
    onProgress?.(done.reduce((a, b) => a + b, 0) / total);
  };
  const worker = async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const [k, group] = item;
      const index = total - queue.length - 1;
      const start = k * segment;
      if (start >= length) continue;
      const ctx = new OfflineAudioContext(2, Math.min(segment + TAIL_SEC * sampleRate, length - start), sampleRate);
      const wet = createWet(ctx);
      const offset = k * SEGMENT_SEC;
      const buf = await renderScheduled(
        ctx,
        group.map((ev) => ({ when: ev.when - offset, play: () => ev.play(ctx, wet, offset) })),
        1,
        (f) => report(index, f)
      );
      report(index, 1);
      const l = buf.getChannelData(0);
      const r = buf.getChannelData(1);
      for (let i = 0; i < l.length; i++) {
        left[start + i] += l[i];
        right[start + i] += r[i];
      }
    }
  };
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
  await Promise.all(Array.from({ length: Math.max(2, Math.min(4, cores - 1)) }, worker));
  return { left, right };
}
