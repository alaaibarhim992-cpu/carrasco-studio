/**
 * Creating every note's audio nodes before rendering makes long songs extremely slow,
 * so notes are created shortly before the render reaches them.
 */
export type TimedEvent = { when: number; play: () => void };

export async function renderScheduled(
  ctx: OfflineAudioContext,
  events: TimedEvent[],
  windowSec = 1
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
        playUntil((k + 2) * windowSec);
      } finally {
        void ctx.resume();
      }
    });
  }
  return ctx.startRendering();
}
