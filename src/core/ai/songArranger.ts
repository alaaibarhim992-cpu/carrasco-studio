import type { Clip, ProjectState } from '../types';

/** Reads a requested song length from a prompt ("3 دقائق", "دقيقتين", "2 min"). */
export function parseSongSeconds(prompt: string): number | undefined {
  const text = prompt
    .toLowerCase()
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/٫/g, '.');
  const clamp = (s: number) => Math.max(15, Math.min(600, Math.round(s)));
  const half = /(و\s*نص|ونصف|و\s*نصف|and a half)/.test(text) ? 30 : 0;
  const minutes = text.match(/(\d+(?:\.\d+)?)\s*(دقيق|دقاي|دقائ|min)/);
  if (minutes) return clamp(Number(minutes[1]) * 60 + half);
  const seconds = text.match(/(\d+)\s*(ثاني|ثواني|sec)/);
  if (seconds) return clamp(Number(seconds[1]));
  if (/دقيقتين|دقيقتان|two minutes/.test(text)) return 120 + half;
  if (/نص\s*دقيق|نصف\s*دقيق|half a minute/.test(text)) return 30;
  if (/دقيق[ةه]|one minute|a minute/.test(text)) return 60 + half;
  return undefined;
}

type Layer = 'drums' | 'bass' | 'chords' | 'melody' | 'counter' | 'arp';

const SECTIONS: Record<'intro' | 'verse' | 'chorus' | 'outro', Layer[]> = {
  intro: ['chords', 'melody'],
  verse: ['drums', 'bass', 'chords', 'arp'],
  chorus: ['drums', 'bass', 'chords', 'melody', 'counter', 'arp'],
  outro: ['drums', 'chords'],
};

const TRACK_LAYER: Record<string, Layer> = {
  '808 sub': 'bass',
  'keys & chords': 'chords',
  'ai lead melody': 'melody',
  'ai counter melody': 'counter',
  'ai arpeggio': 'arp',
};

/**
 * Turns the freshly inserted loop into a full song: intro, verses, choruses and outro.
 * Every part stays an ordinary clip, so it can be edited or deleted afterwards.
 */
export function arrangeSong(
  project: ProjectState,
  aiBeatGenId: string,
  loopBars: number,
  seconds: number
): ProjectState {
  const loop = project.clips.filter((c) => c.aiBeatGenId === aiBeatGenId);
  if (loop.length === 0 || !(seconds > 0)) return project;

  const loopBeats = Math.max(4, loopBars * 4);
  const start = Math.min(...loop.map((c) => c.startBeat));
  const slots = Math.max(1, Math.round((seconds * project.bpm) / 60 / loopBeats));
  const slotsPerSection = Math.max(1, Math.round((8 * 4) / loopBeats));
  const sectionCount = Math.ceil(slots / slotsPerSection);

  const layerOf = (clip: Clip): Layer => {
    const track = project.tracks.find((t) => t.id === clip.trackId);
    if (!track || track.type === 'drum') return 'drums';
    return TRACK_LAYER[track.name.toLowerCase()] ?? 'melody';
  };

  const song: Clip[] = [];
  for (let slot = 0; slot < slots; slot++) {
    const section = Math.floor(slot / slotsPerSection);
    const kind =
      sectionCount < 3
        ? 'chorus'
        : section === 0
          ? 'intro'
          : section === sectionCount - 1
            ? 'outro'
            : section % 2 === 1
              ? 'verse'
              : 'chorus';
    const wanted = loop.filter((c) => SECTIONS[kind].includes(layerOf(c)));
    // A beat with only some layers must not leave silent sections.
    for (const clip of wanted.length > 0 ? wanted : loop) {
      song.push({
        ...structuredClone(clip),
        id: `${clip.id}-s${slot}`,
        startBeat: start + slot * loopBeats + (clip.startBeat - start),
      });
    }
  }

  return {
    ...project,
    clips: [...project.clips.filter((c) => c.aiBeatGenId !== aiBeatGenId), ...song],
    loopEndBeat: Math.max(project.loopEndBeat, start + slots * loopBeats),
    selectedClipId: song[0]?.id ?? null,
  };
}
