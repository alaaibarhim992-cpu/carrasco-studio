import type { Clip, Track } from './types';

/**
 * The track an automation clip controls. A clip on an ordinary track controls that track.
 * A clip on an automation track controls the nearest sound track above it (else below it).
 */
export function automationTargetTrack(clip: Clip, tracks: Track[]): Track | undefined {
  const at = tracks.findIndex((t) => t.id === clip.trackId);
  if (at < 0) return undefined;
  if (tracks[at].type !== 'automation') return tracks[at];
  const sound = (t: Track) => t.type !== 'automation';
  return tracks.slice(0, at).reverse().find(sound) ?? tracks.slice(at + 1).find(sound);
}

export function automationClipsFor(clips: Clip[], tracks: Track[], trackId: string): Clip[] {
  return clips.filter((c) => c.type === 'automation' && automationTargetTrack(c, tracks)?.id === trackId);
}

/** Writes a track's automation onto the export graph, only inside each clip's own time range. */
export function scheduleAutomation(
  autoClips: Clip[],
  fader: AudioParam,
  pan: AudioParam,
  volume: number,
  basePan: number,
  secPerBeat: number,
  totalSec: number
): void {
  for (const clip of [...autoClips].sort((a, b) => a.startBeat - b.startBeat)) {
    const points = [...(clip.automationPoints ?? [])].sort((a, b) => a.beat - b.beat);
    const start = clip.startBeat * secPerBeat;
    if (!points.length || start >= totalSec) continue;
    const isPan = clip.automationTarget === 'pan';
    const param = isPan ? pan : fader;
    const at = (value: number) => (isPan ? value * 2 - 1 : volume * value);
    param.setValueAtTime(at(points[0].value), start);
    for (const point of points) {
      if (point.beat <= clip.durationBeats) {
        param.linearRampToValueAtTime(at(point.value), (clip.startBeat + point.beat) * secPerBeat);
      }
    }
    param.setValueAtTime(isPan ? basePan : volume, (clip.startBeat + clip.durationBeats) * secPerBeat);
  }
}
