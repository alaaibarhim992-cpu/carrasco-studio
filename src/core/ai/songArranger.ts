import type { Clip, ProjectState } from '../types';

const NUMBER_WORDS: Record<string, number> = {
  'ثلاث': 3, 'ثلاثة': 3, 'ثلاثه': 3, 'تلات': 3, 'تلاتة': 3, 'تلاته': 3,
  'اربع': 4, 'أربع': 4, 'اربعة': 4, 'أربعة': 4, 'اربعه': 4,
  'خمس': 5, 'خمسة': 5, 'خمسه': 5,
  'ست': 6, 'ستة': 6, 'سبع': 7, 'تمن': 8, 'ثمان': 8, 'تسع': 9, 'عشر': 10, 'عشرة': 10,
  'ثلاثين': 30, 'تلاتين': 30, 'خمسة واربعين': 45,
  two: 2, three: 3, four: 4, five: 5,
};
const NUMBER_BEFORE_UNIT = new RegExp(
  `(${Object.keys(NUMBER_WORDS).sort((a, b) => b.length - a.length).join('|')})\\s*(دقيق|دقاي|دقائ|ثاني|ثواني|min|sec)`,
  'g'
);

/** Reads a requested song length from a prompt ("3 دقائق", "دقيقتين", "2 min"). */
export function parseSongSeconds(prompt: string): number | undefined {
  const text = prompt
    .toLowerCase()
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/٫/g, '.')
    // "ثلاث دقائق" / "three minutes" → "3 دقائق"
    .replace(NUMBER_BEFORE_UNIT, (_m, word: string, unit: string) => `${NUMBER_WORDS[word]} ${unit}`);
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
