/** Minimal ZIP reader (stored + deflate) and sorting of sample packs into folders. */
export interface ZipEntry {
  path: string;
  read: () => Promise<Blob>;
}

export async function readZip(file: Blob): Promise<ZipEntry[]> {
  const tailStart = Math.max(0, file.size - 65557);
  const tail = new DataView(await file.slice(tailStart).arrayBuffer());
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not a zip');
  const count = tail.getUint16(end + 10, true);
  const size = tail.getUint32(end + 12, true);
  const offset = tail.getUint32(end + 16, true);
  const dir = new DataView(await file.slice(offset, offset + size).arrayBuffer());
  const decoder = new TextDecoder();
  const entries: ZipEntry[] = [];
  let p = 0;
  for (let i = 0; i < count && p + 46 <= dir.byteLength; i++) {
    const method = dir.getUint16(p + 10, true);
    const packed = dir.getUint32(p + 20, true);
    const plain = dir.getUint32(p + 24, true);
    const nameLength = dir.getUint16(p + 28, true);
    const local = dir.getUint32(p + 42, true);
    const path = decoder.decode(new Uint8Array(dir.buffer, p + 46, nameLength));
    p += 46 + nameLength + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
    if (plain === 0 || (method !== 0 && method !== 8)) continue;
    entries.push({
      path,
      read: async () => {
        const head = new DataView(await file.slice(local, local + 30).arrayBuffer());
        const start = local + 30 + head.getUint16(26, true) + head.getUint16(28, true);
        const data = file.slice(start, start + packed);
        if (method === 0) return data;
        return new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
      },
    });
  }
  return entries;
}

export const AUDIO_NAME = /\.(wav|mp3|ogg|flac|m4a|aac)$/i;

export const SOUND_FOLDERS: [id: string, ar: string, en: string, match: RegExp][] = [
  ['loops', 'لوبات', 'Loops', /loop|break\b|\bbpm|\d+bpm/i],
  ['risers', 'رايزر', 'Risers', /riser|uplift|buildup|build up/i],
  ['kick', 'كيك', 'Kicks', /kick|\bbd\b|-bd\b/i],
  ['snare', 'سنير', 'Snares', /snare|snr|\bsna\b|-sna\b/i],
  ['clap', 'كلاب (تصفيق)', 'Claps', /clap/i],
  ['hat', 'هاي هات', 'Hi-hats', /hat|hh(?![a-z])|[co]hh/i],
  ['cymbal', 'سيمبال', 'Cymbals', /cymbal|crash|ride|splash/i],
  ['tom', 'توم', 'Toms', /tom/i],
  ['rim', 'ريم', 'Rims', /\brims?\b/i],
  ['perc', 'إيقاعات', 'Percussion', /perc|shaker|tamb|conga|bongo|cowbell|clave|snap|foley/i],
  ['bass', 'باص و808', 'Bass & 808', /bass|808|sub\b/i],
  ['melody', 'ألحان وآلات', 'Melodic', /piano|pad|chord|synth|guitar|lead|pluck|string|str_|bell|melody|drone|shp_/i],
  ['fx', 'مؤثرات', 'FX', /fx|sfx|reverse|sweep|noise|laser/i],
  ['other', 'متنوع', 'Other', /./],
];

/** Which folder a file belongs in, or null to skip it (reverb impulses are not instruments). */
export function soundFolder(path: string): string | null {
  if (!AUDIO_NAME.test(path) || /(^|\/)(impulses|__macosx)\//i.test(path)) return null;
  const parts = path.split('/');
  const name = parts.pop()!.replace(AUDIO_NAME, '');
  const parent = parts.pop() ?? '';
  // The containing folder says more than the file name ("Kicks/MA Thump.ogg").
  const byParent = SOUND_FOLDERS.find(([id, , , match]) => id !== 'other' && match.test(parent));
  return byParent?.[0] ?? SOUND_FOLDERS.find(([, , , match]) => match.test(name))![0];
}
