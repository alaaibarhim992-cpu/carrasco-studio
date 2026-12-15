import { Language } from './types';

export interface StudioUiText {
  id: string;
  name: string;
  label: string;
  type: string;
  ratio: string;
  play: string;
  pause: string;
  stop: string;
  record: string;
  loop: string;
  metronome: string;
  undo: string;
  redo: string;
  projects: string;
  export: string;
  playlist: string;
  fullscreen: string;
  snap: string;
  quantize: string;
  humanize: string;
  swing: string;
  duplicate: string;
  merge: string;
  solo: string;
  volume: string;
  pan: string;
  instrument: string;
  effects: string;
  busTarget: string;
  sendReverb: string;
  sendDelay: string;
  inputGain: string;
  directMonitor: string;
  punchInOut: string;
  comping: string;
  importAudio: string;
  importMidi: string;
  freeForever: string;
}

export const UI_TEXT: Record<Language, StudioUiText> = {
  en: {
    id: 'en',
    name: 'English',
    label: 'EN',
    type: 'Studio',
    ratio: 'Ratio',
    play: 'Play',
    pause: 'Pause',
    stop: 'Stop',
    record: 'Record',
    loop: 'Loop',
    metronome: 'Metronome',
    undo: 'Undo',
    redo: 'Redo',
    projects: 'Projects',
    export: 'Export',
    playlist: 'Playlist',
    fullscreen: 'Fullscreen',
    snap: 'Snap',
    quantize: 'Quantize',
    humanize: 'Humanize',
    swing: 'Swing',
    duplicate: 'Duplicate',
    merge: 'Merge',
    solo: 'Solo',
    volume: 'Volume',
    pan: 'Pan',
    instrument: 'Instrument',
    effects: 'Effects',
    busTarget: 'Bus Target',
    sendReverb: 'Reverb Send',
    sendDelay: 'Delay Send',
    inputGain: 'Input Gain',
    directMonitor: 'Direct Monitor',
    punchInOut: 'Punch In/Out',
    comping: 'Comping',
    importAudio: 'Import Audio',
    importMidi: 'Import MIDI',
    freeForever: '100% Free Built-in Sound Packs, Presets & DSP Processing · Zero Cloud Locks',
  },
  ar: {
    id: 'ar',
    name: 'العربية',
    label: 'AR',
    type: 'استوديو',
    ratio: 'النسبة',
    play: 'تشغيل',
    pause: 'إيقاف مؤقت',
    stop: 'إيقاف',
    record: 'تسجيل',
    loop: 'تكرار',
    metronome: 'ميترونوم',
    undo: 'تراجع',
    redo: 'إعادة',
    projects: 'المشاريع',
    export: 'تصدير',
    playlist: 'قائمة التشغيل',
    fullscreen: 'ملء الشاشة',
    snap: 'محاذاة',
    quantize: 'تكميم',
    humanize: 'إضفاء الطابع البشري',
    swing: 'تأرجح',
    duplicate: 'تكرار',
    merge: 'دمج',
    solo: 'منفرد',
    volume: 'مستوى الصوت',
    pan: 'توزيع ستيريو',
    instrument: 'الآلة',
    effects: 'المؤثرات',
    busTarget: 'توجيه الباص',
    sendReverb: 'إرسال الريفيرب',
    sendDelay: 'إرسال الديلي',
    inputGain: 'حساسية الميكروفون',
    directMonitor: 'مراقبة مباشرة',
    punchInOut: 'تسجيل تلقائي',
    comping: 'تجميع اللقطات',
    importAudio: 'استيراد صوت',
    importMidi: 'استيراد MIDI',
    freeForever: 'حزم أصوات ومؤثرات ومعالجة DSP مدمجة مجانية بالكامل · تعمل دون اتصال',
  },
};
