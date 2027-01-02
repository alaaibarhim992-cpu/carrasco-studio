import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI, Type } from '@google/genai';
import { build as buildVite, createServer as createViteServer } from 'vite';

const PORT = Number(process.env.PORT || 3000);
const ROOT_DIR = import.meta.dirname;
const DIST_DIR = path.resolve(ROOT_DIR, 'dist');
const INDEX_HTML_PATH = path.join(DIST_DIR, 'index.html');
const GEMINI_MODEL = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
const AI_RATE_LIMIT_PER_MIN = Math.max(5, Number(process.env.AI_RATE_LIMIT_PER_MIN || 30));
const AI_DAILY_CAP = Math.max(50, Number(process.env.AI_DAILY_CAP || 1500));
const AI_REQUEST_TIMEOUT_MS = Math.max(5000, Number(process.env.AI_REQUEST_TIMEOUT_MS || 28000));

let inflightBuild: Promise<void> | null = null;

async function ensureProductionBuild(): Promise<void> {
  if (fs.existsSync(INDEX_HTML_PATH)) return;
  if (!inflightBuild) {
    inflightBuild = (async () => {
      console.log('CARRASCO STUDIO: dist/index.html missing — running production build...');
      await buildVite({
        root: ROOT_DIR,
        configFile: path.resolve(ROOT_DIR, 'vite.config.ts'),
      });
      if (!fs.existsSync(INDEX_HTML_PATH)) {
        throw new Error('Production build finished without creating dist/index.html');
      }
      console.log('CARRASCO STUDIO: production build completed.');
    })().finally(() => {
      inflightBuild = null;
    });
  }
  await inflightBuild;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function supportsSamplingControls(modelId: string): boolean {
  // Gemini 4+ rejects temperature/topP/topK/candidateCount/thinkingBudget
  return !/^gemini-4-/i.test(modelId.trim());
}

function clampTemperature(val: unknown): number | undefined {
  if (!supportsSamplingControls(GEMINI_MODEL)) return undefined;
  if (typeof val !== 'number' || !Number.isFinite(val)) return 0.75;
  return Math.max(0, Math.min(1.2, Number(val)));
}

function isAllowedAiOrigin(originHeader: string | undefined, hostHeader: string | undefined): boolean {
  if (!originHeader) return true;
  if (
    originHeader.startsWith('http://localhost:') ||
    originHeader.startsWith('http://127.0.0.1:') ||
    originHeader === 'http://localhost' ||
    originHeader === 'https://localhost' ||
    originHeader === 'tauri://localhost' ||
    originHeader === 'http://tauri.localhost' ||
    originHeader === 'https://tauri.localhost' ||
    originHeader === 'capacitor://localhost' ||
    originHeader === 'http://10.0.2.2' ||
    originHeader.startsWith('http://10.0.2.2:')
  ) {
    return true;
  }
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl) {
    try {
      const appOrigin = new URL(appUrl).origin;
      if (originHeader === appOrigin) return true;
    } catch {
      // ignore invalid APP_URL
    }
  }
  try {
    const parsed = new URL(originHeader);
    if (hostHeader && parsed.host === hostHeader) return true;
    if (parsed.protocol === 'https:' && parsed.hostname.endsWith('.run.app')) return true;
  } catch {
    return false;
  }
  return false;
}

function getCorsOrigin(originHeader: string | undefined, hostHeader: string | undefined): string {
  if (!originHeader) return '*';
  return isAllowedAiOrigin(originHeader, hostHeader) ? originHeader : 'null';
}

type ServerAiErrorCode =
  | 'quota'
  | 'rate_limit'
  | 'invalid_key'
  | 'timeout'
  | 'blocked'
  | 'invalid'
  | 'unavailable'
  | 'forbidden';

const ipRateMap = new Map<string, number[]>();
let dailyCapDate = new Date().toISOString().slice(0, 10);
let dailyCapCount = 0;

function getClientIp(req: express.Request): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function checkServerRateAndQuota(req: express.Request): {
  ok: true;
} | {
  ok: false;
  status: number;
  code: ServerAiErrorCode;
  error: string;
} {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== dailyCapDate) {
    dailyCapDate = today;
    dailyCapCount = 0;
  }
  if (dailyCapCount >= AI_DAILY_CAP) {
    return {
      ok: false,
      status: 429,
      code: 'quota',
      error: 'Server daily AI request cap reached. Try again tomorrow or switch to Offline mode.',
    };
  }

  const ip = getClientIp(req);
  const now = Date.now();
  const prev = ipRateMap.get(ip) ?? [];
  const recent = prev.filter((ts) => now - ts < 60_000);
  if (recent.length >= AI_RATE_LIMIT_PER_MIN) {
    ipRateMap.set(ip, recent);
    return {
      ok: false,
      status: 429,
      code: 'rate_limit',
      error: 'Too many AI requests from this client. Please wait a few seconds.',
    };
  }
  recent.push(now);
  ipRateMap.set(ip, recent);
  if (ipRateMap.size > 5000) {
    ipRateMap.clear();
  }
  dailyCapCount += 1;
  return { ok: true };
}

async function withTimeout<T>(promise: Promise<T>, ms = AI_REQUEST_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`AI_TIMEOUT after ${ms}ms`));
        }, ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const PING_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    pong: { type: Type.BOOLEAN },
  },
  required: ['pong'],
};

const EFFECT_TYPE_ENUM = [
  'parametric-eq', 'graphic-eq', 'compressor', 'multiband-comp', 'limiter',
  'gate', 'expander', 'de-esser', 'transient-shaper', 'saturation',
  'distortion', 'clipper', 'reverb', 'delay', 'ping-pong-delay',
  'chorus', 'flanger', 'phaser', 'stereo-widener', 'stereo-imager',
  'pitch-correction', 'auto-pitch', 'pitch-shifter', 'formant-shifter',
  'doubler', 'vocal-enhancer',
];

const ASSIST_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    intent: {
      type: Type.STRING,
      enum: [
        'chat-advice',
        'set-bpm',
        'full-beat',
        'melody',
        'bass',
        'chords',
        'counter-melody',
        'add-effect',
        'update-mixer',
        'mix-master',
      ],
    },
    genre: { type: Type.STRING },
    bpm: { type: Type.INTEGER, description: 'Tempo in BPM (60-200)' },
    keyRoot: { type: Type.INTEGER, description: 'MIDI pitch class root 0..11 (0=C, 2=D, etc.)' },
    scaleId: { type: Type.STRING },
    mood: { type: Type.STRING, enum: ['dark', 'sad', 'energetic', 'chill', 'epic', 'happy', 'romantic', 'mysterious', 'aggressive', 'dreamy'] },
    bars: { type: Type.INTEGER, description: 'Bars 1..32' },
    title: { type: Type.STRING },
    titleAr: { type: Type.STRING },
    summary: { type: Type.STRING },
    summaryAr: { type: Type.STRING },
    tips: { type: Type.ARRAY, items: { type: Type.STRING } },
    tipsAr: { type: Type.ARRAY, items: { type: Type.STRING } },
    midiLayer: {
      type: Type.OBJECT,
      properties: {
        trackName: { type: Type.STRING },
        instrument: { type: Type.STRING, description: 'Canonical instrument id from registry' },
        busTarget: { type: Type.STRING, enum: ['music', 'drums', 'vocals', 'fx'] },
        notes: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              pitch: { type: Type.INTEGER },
              startBeat: { type: Type.NUMBER },
              durationBeats: { type: Type.NUMBER },
              velocity: { type: Type.INTEGER },
            },
            required: ['pitch', 'startBeat', 'durationBeats', 'velocity'],
          },
        },
      },
      required: ['trackName', 'instrument', 'busTarget', 'notes'],
    },
    effectChange: {
      type: Type.OBJECT,
      properties: {
        target: { type: Type.STRING, enum: ['master', 'track'] },
        trackName: { type: Type.STRING },
        effectType: { type: Type.STRING, enum: EFFECT_TYPE_ENUM },
        paramPairs: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              key: { type: Type.STRING },
              value: { type: Type.NUMBER },
            },
            required: ['key', 'value'],
          },
        },
      },
      required: ['target', 'effectType'],
    },
    mixerChanges: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          trackName: { type: Type.STRING },
          volume: { type: Type.NUMBER, description: '0.0..1.25 (0.80 = 0 dB)' },
          pan: { type: Type.NUMBER, description: '-1.0..1.0' },
          mute: { type: Type.BOOLEAN },
          solo: { type: Type.BOOLEAN },
        },
        required: ['trackName'],
      },
    },
  },
  required: ['intent', 'genre', 'bpm', 'keyRoot', 'scaleId', 'title', 'titleAr', 'summary', 'summaryAr', 'tips', 'tipsAr'],
};

const GENRE_ENUM = [
  'old-school-boombap',
  'boombap',
  '90s-hip-hop',
  'east-coast',
  'west-coast',
  'trap',
  'drill',
  'egyptian-trap',
  'mahraganat',
  'shaabi',
  'lofi',
  'house',
  'rnb',
  'pop',
  'reggaeton',
  'afrobeat',
  'khaleeji',
];

const SCALE_ENUM = [
  'natural-minor',
  'harmonic-minor',
  'major',
  'dorian',
  'phrygian',
  'hijaz',
  'bayati',
  'rast',
  'pentatonic-minor',
];

const CANONICAL_INSTRUMENT_IDS = [
  'grand-piano', 'electric-piano', 'wurlitzer', 'hammond-organ', 'pipe-organ',
  'harpsichord', 'clavichord', 'celesta', 'accordion', 'harmonium',
  'violin', 'viola', 'cello', 'double-bass', 'string-ensemble',
  'harp', 'acoustic-guitar', 'nylon-guitar', 'electric-guitar', 'banjo',
  'ukulele', 'electric-bass', 'oud', 'qanun', 'ney',
  'mizmar', 'tabla', 'darbuka', 'daf', 'riq', 'plucks',
  'flute', 'clarinet', 'oboe', 'bassoon', 'saxophone', 'bagpipes',
  'trumpet', 'trombone', 'french-horn', 'tuba', 'brass-section',
  'xylophone', 'marimba', 'vibraphone', 'glockenspiel', 'tubular-bells', 'kalimba',
  'drum-kit', 'timpani', 'congas', 'cymbals', 'triangle', 'gong',
  'analog-lead', 'super-saw', 'pluck', 'warm-pad', 'velvet-pad',
  '808-sub', 'sub-bass', 'bass', 'fm-bell', 'arp', 'theremin', 'choir',
];

const INSTRUMENT_RANGES_HINT =
  'Keys: grand-piano(21-108), electric-piano(28-103), wurlitzer(33-96), accordion(41-93); Strings/Guitars: violin(55-103), cello(36-81), double-bass(24-64), string-ensemble(36-96), nylon-guitar(40-86), electric-guitar(40-92), electric-bass(28-67), harp(31-100); Eastern: oud(38-79), qanun(43-96), ney(53-93), mizmar(52-88), plucks(45-96); Winds/Brass: flute(60-100), saxophone(46-86), trumpet(52-91), brass-section(36-88); Mallets: marimba(45-96), vibraphone(53-93), kalimba(55-96), celesta(55-108); Synths/Bass: 808-sub(24-55), sub-bass(24-57), bass(24-60), analog-lead(36-96), super-saw(36-96), pluck(40-96), warm-pad(36-90), velvet-pad(36-96), fm-bell(48-108), arp(40-96), choir(43-88).';

const INSTRUMENT_ENUM_SCHEMA = {
  type: Type.STRING,
  enum: CANONICAL_INSTRUMENT_IDS,
};

const NOTE_ITEM_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    pitch: { type: Type.INTEGER, description: 'MIDI note within instrument minMidi..maxMidi' },
    startBeat: { type: Type.NUMBER, description: 'Start position in beats (0 to bars*4 - 0.25, 0.25 grid)' },
    durationBeats: { type: Type.NUMBER, description: 'Note length in beats (0.25 to 4)' },
    velocity: { type: Type.INTEGER, description: 'Velocity 40..127' },
  },
  required: ['pitch', 'startBeat', 'durationBeats', 'velocity'],
};

const BEAT_SPEC_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    genre: { type: Type.STRING, enum: GENRE_ENUM },
    bpm: { type: Type.INTEGER, description: 'Tempo in BPM 40..240' },
    keyRoot: { type: Type.INTEGER, description: 'MIDI root pitch class 0..11' },
    scaleId: { type: Type.STRING, enum: SCALE_ENUM },
    mood: { type: Type.STRING, enum: ['dark', 'sad', 'energetic', 'chill', 'epic', 'happy', 'romantic', 'mysterious', 'aggressive', 'dreamy'] },
    energy: { type: Type.INTEGER, description: '15..100' },
    swing: { type: Type.NUMBER, description: '0.0 to 1.0' },
    bars: { type: Type.INTEGER, description: '1..32' },
  },
  required: ['genre', 'bpm', 'keyRoot', 'scaleId', 'mood', 'energy', 'swing', 'bars'],
};

const AUDIO_EXPLAIN_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    summary: { type: Type.STRING, description: 'Plain-language bilingual-matching explanation of measured loudness/dynamics/tonal balance' },
    actions: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2-5 concrete actionable mixing/mastering steps based strictly on the measured metrics',
    },
    warnings: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Any clipping, true-peak, DC offset, or phase warnings observed in the numbers',
    },
  },
  required: ['summary', 'actions', 'warnings'],
};

const BEAT_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    patternName: { type: Type.STRING },
    genre: { type: Type.STRING, enum: GENRE_ENUM },
    bpm: { type: Type.INTEGER },
    keyRoot: { type: Type.INTEGER, description: '0..11' },
    scaleId: { type: Type.STRING, enum: SCALE_ENUM },
    mood: { type: Type.STRING, enum: ['dark', 'sad', 'energetic', 'chill', 'epic', 'happy', 'romantic', 'mysterious', 'aggressive', 'dreamy'] },
    energy: { type: Type.INTEGER, description: '15..100' },
    swing: { type: Type.NUMBER, description: '0.0..1.0' },
    rhythmStyle: { type: Type.STRING, enum: ['straight', 'bounce', 'syncopated', 'maqsoum', 'halftime'] },
    bars: { type: Type.INTEGER, description: '1..32' },
    instruments: {
      type: Type.OBJECT,
      properties: {
        melody: INSTRUMENT_ENUM_SCHEMA,
        chords: INSTRUMENT_ENUM_SCHEMA,
        bass: INSTRUMENT_ENUM_SCHEMA,
        counter: INSTRUMENT_ENUM_SCHEMA,
        arp: INSTRUMENT_ENUM_SCHEMA,
      },
      required: ['melody', 'chords', 'bass', 'counter', 'arp'],
    },
    drums: {
      type: Type.OBJECT,
      properties: {
        kick: { type: Type.ARRAY, items: { type: Type.INTEGER }, description: 'Step indices 0..31 (2-bar 16th grid)' },
        snare: { type: Type.ARRAY, items: { type: Type.INTEGER }, description: 'Step indices 0..31' },
        clap: { type: Type.ARRAY, items: { type: Type.INTEGER }, description: 'Step indices 0..31' },
        hihat: { type: Type.ARRAY, items: { type: Type.INTEGER }, description: 'Step indices 0..31' },
        openhat: { type: Type.ARRAY, items: { type: Type.INTEGER }, description: 'Step indices 0..31' },
        tom: { type: Type.ARRAY, items: { type: Type.INTEGER }, description: 'Step indices 0..31' },
        rim: { type: Type.ARRAY, items: { type: Type.INTEGER }, description: 'Step indices 0..31' },
        crash: { type: Type.ARRAY, items: { type: Type.INTEGER }, description: 'Step indices 0..31' },
      },
      required: ['kick', 'snare', 'clap', 'hihat', 'openhat', 'tom', 'rim', 'crash'],
    },
    bassNotes: { type: Type.ARRAY, items: NOTE_ITEM_SCHEMA },
    melodyNotes: { type: Type.ARRAY, items: NOTE_ITEM_SCHEMA },
    chordNotes: { type: Type.ARRAY, items: NOTE_ITEM_SCHEMA },
    counterMelodyNotes: { type: Type.ARRAY, items: NOTE_ITEM_SCHEMA },
    arpeggioNotes: { type: Type.ARRAY, items: NOTE_ITEM_SCHEMA },
  },
  required: [
    'patternName',
    'genre',
    'bpm',
    'keyRoot',
    'scaleId',
    'mood',
    'energy',
    'swing',
    'rhythmStyle',
    'bars',
    'instruments',
    'drums',
    'bassNotes',
    'melodyNotes',
    'chordNotes',
    'counterMelodyNotes',
    'arpeggioNotes',
  ],
};

function parseGeminiJson(rawText: string | undefined): Record<string, unknown> {
  if (!rawText || !rawText.trim()) {
    throw new Error('Gemini returned an empty response.');
  }
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const parsed = JSON.parse(cleaned);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Gemini response was not a JSON object.');
  }
  return parsed as Record<string, unknown>;
}

function extractGeminiError(err: unknown): {
  status: number;
  code: ServerAiErrorCode;
  message: string;
} {
  const raw = err instanceof Error ? err.message : 'Gemini request failed.';
  if (/AI_TIMEOUT|timed out|timeout/i.test(raw)) {
    return { status: 504, code: 'timeout', message: 'Gemini request timed out.' };
  }
  let codeNum = 0;
  let msg = raw;
  try {
    const parsed = JSON.parse(raw) as { error?: { code?: number; message?: string; status?: string } };
    if (parsed?.error) {
      codeNum = Number(parsed.error.code || 0);
      msg = parsed.error.message || raw;
    }
  } catch {
    // plain text error
  }
  if (codeNum === 429 || /429|RESOURCE_EXHAUSTED|quota/i.test(msg)) {
    return { status: 429, code: 'quota', message: 'Gemini API quota exceeded.' };
  }
  if (codeNum === 401 || codeNum === 403 || /API_KEY_INVALID|invalid api key|permission_denied|unauthorized/i.test(msg)) {
    return { status: 403, code: 'invalid_key', message: 'Gemini API key is invalid or unauthorized.' };
  }
  if (/safety|blocked|PROHIBITED_CONTENT|RECITATION/i.test(msg)) {
    return { status: 422, code: 'blocked', message: 'Request blocked by content policy.' };
  }
  if (codeNum === 400 || /INVALID_ARGUMENT/i.test(msg)) {
    return { status: 400, code: 'invalid', message: msg };
  }
  if (codeNum === 503 || codeNum === 504 || /503|UNAVAILABLE/i.test(msg)) {
    return { status: 503, code: 'unavailable', message: 'Gemini service temporarily unavailable.' };
  }
  return { status: 502, code: 'invalid', message: msg };
}

async function withGeminiRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await withTimeout(fn());
  } catch (err) {
    const info = extractGeminiError(err);
    // Retry at most once ONLY for transient 503/504, never for 429 quota or 4xx errors
    if (info.status === 503 || info.status === 504) {
      await new Promise((r) => setTimeout(r, 650));
      return await withTimeout(fn());
    }
    throw err;
  }
}

async function startServer() {
  const app = express();

  app.use('/api', (req, res, next) => {
    const originHeader = req.headers.origin;
    const hostHeader = req.headers.host;
    const allowOrigin = getCorsOrigin(originHeader, hostHeader);
    if (allowOrigin !== 'null') {
      res.setHeader('Access-Control-Allow-Origin', allowOrigin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use('/api/ai', express.json({ limit: '256kb' }));
  app.use(express.json({ limit: '2mb' }));

  app.use('/api/ai', (err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    const bodyErr = err as { type?: string; status?: number };
    if (bodyErr?.type === 'entity.too.large' || bodyErr?.status === 413) {
      res.status(413).json({
        ok: false,
        code: 'invalid',
        error: 'Request payload exceeds 256 KB limit.',
      });
      return;
    }
    if (err instanceof SyntaxError) {
      res.status(400).json({
        ok: false,
        code: 'invalid',
        error: 'Malformed JSON request body.',
      });
      return;
    }
    next(err);
  });

  app.use('/api/ai', (req, res, next) => {
    if (!isAllowedAiOrigin(req.headers.origin, req.headers.host)) {
      res.status(403).json({
        ok: false,
        code: 'forbidden',
        error: 'Origin not allowed.',
      });
      return;
    }
    const rate = checkServerRateAndQuota(req);
    if (rate.ok === false) {
      res.status(rate.status).json({
        ok: false,
        code: rate.code,
        error: rate.error,
      });
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'carrasco-studio',
      hasApiKey: Boolean(process.env.GEMINI_API_KEY?.trim()),
      model: GEMINI_MODEL,
    });
  });

  app.post('/api/ai/ping', async (req, res) => {
    const body = (req.body ?? {}) as { uiLanguage?: 'en' | 'ar' };
    const lang = body.uiLanguage === 'ar' ? 'ar' : 'en';
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        ok: false,
        code: 'unavailable',
        hasApiKey: false,
        model: GEMINI_MODEL,
        error:
          lang === 'ar'
            ? 'مفتاح GEMINI_API_KEY غير مضبوط على الخادم.'
            : 'GEMINI_API_KEY is not configured on the server.',
      });
      return;
    }

    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: 'Return {"pong":true}.',
          config: {
            responseMimeType: 'application/json',
            responseSchema: PING_RESPONSE_SCHEMA,
            maxOutputTokens: 32,
          },
        }),
        14_000
      );
      const parsed = parseGeminiJson(response.text);
      res.json({
        ok: Boolean(parsed.pong === true),
        hasApiKey: true,
        model: GEMINI_MODEL,
      });
    } catch (err) {
      const info = extractGeminiError(err);
      res.status(info.status).json({
        ok: false,
        code: info.code,
        hasApiKey: info.code !== 'invalid_key',
        model: GEMINI_MODEL,
        error: info.message,
      });
    }
  });

  app.post('/api/ai/assist/stream', async (req, res) => {
    const body = (req.body ?? {}) as {
      prompt?: string;
      messages?: Array<{ role?: string; text?: string }>;
      context?: Record<string, unknown>;
      copyrightRule?: string;
      uiLanguage?: 'en' | 'ar';
      temperature?: number;
    };
    const rawPrompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    const rawMessages = Array.isArray(body.messages) ? body.messages : [];
    const contents = rawMessages
      .filter((m) => m && typeof m.text === 'string' && m.text.trim().length > 0)
      .slice(-16)
      .map((m) => ({
        role: m.role === 'assistant' || m.role === 'model' ? 'model' : 'user',
        parts: [{ text: String(m.text).slice(0, 3500) }],
      }));
    if (contents.length === 0 && rawPrompt) {
      contents.push({ role: 'user', parts: [{ text: rawPrompt.slice(0, 3500) }] });
    }
    const lang = body.uiLanguage === 'ar' ? 'ar' : 'en';

    if (contents.length === 0) {
      res.status(400).json({
        ok: false,
        code: 'invalid',
        error: lang === 'ar' ? 'يرجى إدخال رسالة صالحة.' : 'At least one message is required.',
      });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        ok: false,
        code: 'unavailable',
        error:
          lang === 'ar'
            ? 'مفتاح GEMINI_API_KEY غير مضبوط على الخادم.'
            : 'Server GEMINI_API_KEY is not configured.',
      });
      return;
    }

    let closed = false;
    res.on('close', () => {
      closed = true;
    });

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    try {
      const temp = clampTemperature(body.temperature);
      const systemInstruction = [
        'You are CARRASCO STUDIO Music Producer Copilot (fluent in English and Arabic).',
        'Reply naturally in the user language (or the selected UI language if mixed). Keep advice practical, musical, concise, and tailored to the current DAW session JSON provided below.',
        'Important honesty rule: You only receive project metadata & MIDI summary (never raw audio waveforms). Never pretend you listened to audio unless measured metrics were explicitly given.',
        typeof body.copyrightRule === 'string' ? body.copyrightRule : '',
        `Current DAW Session Context: ${JSON.stringify(body.context ?? {})}`,
      ]
        .filter(Boolean)
        .join('\n');

      const stream = await withTimeout(
        ai.models.generateContentStream({
          model: GEMINI_MODEL,
          contents,
          config: {
            systemInstruction,
            ...(temp !== undefined ? { temperature: temp } : {}),
          },
        }),
        AI_REQUEST_TIMEOUT_MS
      );

      for await (const chunk of stream) {
        if (closed) break;
        const token = typeof chunk?.text === 'string' ? chunk.text : '';
        if (token) {
          res.write(`data: ${JSON.stringify({ token, model: GEMINI_MODEL })}\n\n`);
        }
      }
      if (!closed) {
        res.write('data: [DONE]\n\n');
        res.end();
      }
    } catch (err) {
      const info = extractGeminiError(err);
      if (!closed) {
        res.write(`data: ${JSON.stringify({ error: info.message, code: info.code })}\n\n`);
        res.write('data: [DONE]\n\n');
        res.end();
      }
    }
  });

  app.post('/api/ai/lyrics', async (req, res) => {
    const body = req.body ?? {};
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    const mode = ['write', 'rhyme', 'continue'].includes(String(body.mode)) ? body.mode : 'write';
    if (!text || text.length > 3000) {
      res.status(400).json({ ok: false, code: 'invalid' });
      return;
    }
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ ok: false, code: 'unavailable' });
      return;
    }
    const task = {
      write: 'Write a verse and a chorus about the idea the user gives.',
      rhyme: 'Give up to 12 real, common words that truly rhyme with the last word the user gives: they must end with the same final sounds, including the consonant before the last vowel (for شوقي only words ending in وقي, such as ذوقي and فوقي). A shared last letter alone is not a rhyme. Give fewer words rather than weak ones. Put them all on one line separated by commas, with no introduction.',
      continue: 'Continue the lyrics the user started with 4 to 8 new lines, keeping their rhyme and rhythm.',
    }[mode as 'write' | 'rhyme' | 'continue'];
    const dialect = body.dialect === 'fusha' ? 'Modern Standard Arabic' : body.dialect === 'english' ? 'English' : 'Egyptian Arabic';
    try {
      const response = await withGeminiRetry(() => ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: text,
        config: {
          systemInstruction: `You are a songwriting assistant. ${task} Write in ${dialect}. Style: ${String(body.style ?? '').slice(0, 60)}. Write only new, original words, never lines from existing songs. Reply with plain text only, no markdown.`,
          temperature: 1,
        },
      }));
      res.json({ ok: true, text: response.text });
    } catch (err) {
      const info = extractGeminiError(err);
      res.status(info.status).json({ ok: false, code: info.code });
    }
  });
  
app.post('/api/ai/melody', async (req, res) => {
  const body = req.body ?? {};
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 500) : '';
  if (!prompt) {
    res.status(400).json({ ok: false, code: 'invalid' });
    return;
  }
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({ ok: false, code: 'unavailable' });
    return;
  }
  const request = JSON.stringify({
    idea: prompt,
    key: String(body.key ?? '').slice(0, 40),
    instrument: String(body.instrument ?? '').slice(0, 40),
    bpm: Number(body.bpm) || 120,
    totalBeats: Number(body.totalBeats) || 16,
    startAtBeat: Number(body.startAtBeat) || 0,
    existingNotes: Array.isArray(body.notes) ? body.notes.slice(-64) : [],
  });
  try {
    const response = await withGeminiRetry(() => ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: request,
      config: {
        systemInstruction: 'You are a melody composer. Write one original, singable monophonic melody for the idea, in the given key, in a comfortable range for the instrument, from startAtBeat up to totalBeats. If existingNotes are given, continue them naturally. Never copy a known song. Reply only with JSON: {"notes":[{"pitch":MIDI number,"start":beat,"duration":beats,"velocity":1-127}]}.',
        responseMimeType: 'application/json',
        temperature: 0.9,
      },
    }));
    const parsed = JSON.parse(response.text);
    res.json({ ok: true, notes: Array.isArray(parsed.notes) ? parsed.notes.slice(0, 256) : [] });
  } catch (err) {
    const info = extractGeminiError(err);
    res.status(info.status).json({ ok: false, code: info.code });
  }
});

app.post('/api/ai/assist', async (req, res) => {
    const body = (req.body ?? {}) as {
      prompt?: string;
      messages?: Array<{ role?: string; text?: string }>;
      context?: unknown;
      copyrightRule?: string;
      retryValidationErrors?: string[];
      uiLanguage?: 'en' | 'ar';
      temperature?: number;
    };
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    const lang = body.uiLanguage === 'ar' ? 'ar' : 'en';

    if (!prompt || prompt.length > 4000) {
      res.status(400).json({
        ok: false,
        code: 'invalid',
        error: lang === 'ar' ? 'يرجى إدخال طلب صالح لمساعد الاستوديو.' : 'Valid prompt (1..4000 chars) is required.',
      });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        ok: false,
        code: 'unavailable',
        error:
          lang === 'ar'
            ? 'مفتاح GEMINI_API_KEY غير مضبوط على الخادم.'
            : 'Server GEMINI_API_KEY is not configured.',
      });
      return;
    }

    try {
      const temp = clampTemperature(body.temperature);
      const retryNote =
        Array.isArray(body.retryValidationErrors) && body.retryValidationErrors.length > 0
          ? `\nIMPORTANT: Fix these validation errors from the previous output: ${body.retryValidationErrors.join('; ')}`
          : '';
      const response = await withGeminiRetry(() =>
        ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: JSON.stringify({
            prompt,
            recentConversation: Array.isArray(body.messages) ? body.messages.slice(-8) : [],
            projectContext: body.context ?? {},
            uiLanguage: lang,
          }),
          config: {
            systemInstruction:
              `You are CARRASCO STUDIO Music Producer & Mix Advisor. Analyze the user's request and DAW project summary.\n` +
              `Allowed genres: ${GENRE_ENUM.join(', ')}.\n` +
              `Allowed scales: ${SCALE_ENUM.join(', ')}.\n` +
              `Allowed canonical instrument IDs ONLY: ${CANONICAL_INSTRUMENT_IDS.join(', ')}.\n` +
              `Allowed effect types ONLY: ${EFFECT_TYPE_ENUM.join(', ')}.\n` +
              `Rules:\n` +
              `1) Use midiLayer ONLY when composing chords, melody, bass, or counter-melody notes in the user's key/scale (pitch in MIDI, startBeat on 0.25 grid).\n` +
              `2) Use effectChange ONLY when the user asks to add/tweak EQ, compressor, reverb, delay, limiter, saturation, etc., picking realistic paramPairs for that effectType.\n` +
              `3) Use mixerChanges when balancing levels/pan/mute/solo of existing tracks named in projectContext.tracks.\n` +
              `4) Use intent='chat-advice' if the user is just asking a question without requesting a project change.\n` +
              `${typeof body.copyrightRule === 'string' ? body.copyrightRule : ''}${retryNote}`,
            responseMimeType: 'application/json',
            responseSchema: ASSIST_RESPONSE_SCHEMA,
            ...(temp !== undefined ? { temperature: temp } : {}),
          },
        })
      );

      const plan = parseGeminiJson(response.text);
      res.json({ ok: true, model: GEMINI_MODEL, plan });
    } catch (err) {
      const info = extractGeminiError(err);
      res.status(info.status).json({ ok: false, code: info.code, error: info.message, model: GEMINI_MODEL });
    }
  });

  app.post('/api/ai/beat/spec', async (req, res) => {
    const body = (req.body ?? {}) as {
      prompt?: string;
      uiLanguage?: 'en' | 'ar';
      temperature?: number;
    };
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    const lang = body.uiLanguage === 'ar' ? 'ar' : 'en';
    if (!prompt || prompt.length > 4000) {
      res.status(400).json({
        ok: false,
        code: 'invalid',
        error: lang === 'ar' ? 'يرجى إدخال وصف صالح للبيت.' : 'Valid prompt (1..4000 chars) is required.',
      });
      return;
    }
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        ok: false,
        code: 'unavailable',
        error: lang === 'ar' ? 'مفتاح GEMINI_API_KEY غير مضبوط على الخادم.' : 'Server GEMINI_API_KEY is not configured.',
      });
      return;
    }
    try {
      const temp = clampTemperature(body.temperature);
      const response = await withGeminiRetry(() =>
        ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: prompt,
          config: {
            systemInstruction:
              'Extract authentic musical production specs from the user beat request. Match the exact requested genre (differentiate old-school-boombap ~88-94 BPM swing, 90s-hip-hop ~94-102 BPM, east-coast, west-coast, trap, drill, egyptian-trap, mahraganat, shaabi, lofi, house, rnb, pop, reggaeton, afrobeat, khaleeji), BPM, keyRoot, scaleId, mood, energy, swing, and bars (default 4 unless specified).',
            responseMimeType: 'application/json',
            responseSchema: BEAT_SPEC_RESPONSE_SCHEMA,
            ...(temp !== undefined ? { temperature: Math.min(0.4, temp) } : {}),
          },
        })
      );
      const spec = parseGeminiJson(response.text);
      res.json({ ok: true, model: GEMINI_MODEL, spec });
    } catch (err) {
      const info = extractGeminiError(err);
      res.status(info.status).json({ ok: false, code: info.code, error: info.message, model: GEMINI_MODEL });
    }
  });

  app.post('/api/ai/beat', async (req, res) => {
    const body = (req.body ?? {}) as {
      prompt?: string;
      config?: Record<string, unknown>;
      seed?: number;
      requestId?: string;
      genreBlueprint?: Record<string, unknown>;
      avoidKickPatterns?: unknown;
      antiRepetitionFeedback?: string;
      copyrightRule?: string;
      retryValidationErrors?: string[];
      uiLanguage?: 'en' | 'ar';
      temperature?: number;
    };
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    const lang = body.uiLanguage === 'ar' ? 'ar' : 'en';

    if (!prompt || prompt.length > 4000) {
      res.status(400).json({
        ok: false,
        code: 'invalid',
        error: lang === 'ar' ? 'يرجى إدخال وصف صالح للبيت.' : 'Valid prompt (1..4000 chars) is required.',
      });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        ok: false,
        code: 'unavailable',
        error:
          lang === 'ar'
            ? 'مفتاح GEMINI_API_KEY غير مضبوط على الخادم.'
            : 'Server GEMINI_API_KEY is not configured.',
      });
      return;
    }

    try {
      const cfg = body.config ?? {};
      const rawBars = Number(cfg.bars ?? 4);
      const bars = Number.isFinite(rawBars) ? Math.max(1, Math.min(32, Math.round(rawBars))) : 4;
      const totalBeats = bars * 4;
      const stepMax = bars >= 2 ? 31 : 15;
      const requestedBpm = Number(cfg.bpm);
      const safeBpm = Number.isFinite(requestedBpm)
        ? Math.max(40, Math.min(240, Math.round(requestedBpm)))
        : 120;
      const rawSeed = Number(body.seed ?? Date.now());
      const geminiSeed = Number.isFinite(rawSeed) ? Math.abs(Math.floor(rawSeed)) & 0x7fffffff : 101;
      const baseTemp = clampTemperature(body.temperature) ?? 0.98;
      const temp = body.antiRepetitionFeedback
        ? Math.min(1.2, Number((baseTemp + 0.12).toFixed(2)))
        : baseTemp;
      const avoidKicks = Array.isArray(body.avoidKickPatterns) ? body.avoidKickPatterns.slice(0, 4) : [];

      const response = await withGeminiRetry(() =>
        ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: JSON.stringify({
            requestId: body.requestId ?? `req-${geminiSeed}`,
            prompt,
            requestedConfig: { ...cfg, bpm: safeBpm, bars },
            ...(body.genreBlueprint ? { genreBlueprint: body.genreBlueprint } : {}),
            variationSeed: geminiSeed,
            totalBeats,
            drumStepRange: `0..${stepMax}`,
            ...(avoidKicks.length > 0 ? { avoidKickPatterns: avoidKicks } : {}),
            ...(body.antiRepetitionFeedback ? { antiRepetitionFeedback: body.antiRepetitionFeedback } : {}),
            ...(body.retryValidationErrors?.length ? { fixPreviousErrors: body.retryValidationErrors } : {}),
          }),
          config: {
            systemInstruction:
              `You are CARRASCO STUDIO AI Beat & MIDI Composer. ${body.copyrightRule || ''} Strictly obey requestedConfig.bpm (${safeBpm} BPM, valid 40..240), requestedConfig.genre, keyRoot, scaleId, mood, swing, and bars (${bars}). Follow genreBlueprint (kickAnchorSteps, snareAnchorSteps, hihatStyle, chordRhythm, bassStyle) so different genres have unmistakably distinct drum grooves, tempos, and melodies. NEVER reuse any kick pattern listed in avoidKickPatterns or return generic boilerplate loops (such as [0,6,10,16,22,26]); compose an original arrangement driven by variationSeed (${geminiSeed}). Pick fitting canonical instrument IDs and obey their playable MIDI note ranges: ${INSTRUMENT_RANGES_HINT} Drum arrays use 8 pads (kick, snare, clap, hihat, openhat, tom, rim, crash) across steps 0..${stepMax}. All MIDI notes across chords, bassNotes, melodyNotes, counterMelodyNotes, and arpeggioNotes must span beats 0..${totalBeats - 0.25} on 0.25-beat steps, lock harmonically to keyRoot + scaleId, and avoid empty arrays for enabled layers.`,
            responseMimeType: 'application/json',
            responseSchema: BEAT_RESPONSE_SCHEMA,
            seed: geminiSeed,
            temperature: temp,
          },
        })
      );

      const beat = parseGeminiJson(response.text);
      res.json({ ok: true, model: GEMINI_MODEL, beat });
    } catch (err) {
      const info = extractGeminiError(err);
      res.status(info.status).json({ ok: false, code: info.code, error: info.message, model: GEMINI_MODEL });
    }
  });

  app.post('/api/ai/audio/explain', async (req, res) => {
    const body = (req.body ?? {}) as {
      toolType?: unknown;
      metrics?: Record<string, unknown>;
      issues?: unknown;
      targetLufs?: unknown;
      targetCeilingDb?: unknown;
      genre?: unknown;
      uiLanguage?: 'en' | 'ar';
      temperature?: number;
    };
    const lang = body.uiLanguage === 'ar' ? 'ar' : 'en';

    if (!body.metrics || typeof body.metrics !== 'object' || Array.isArray(body.metrics)) {
      res.status(400).json({
        ok: false,
        code: 'invalid',
        error: lang === 'ar' ? 'بيانات القياس غير صالحة.' : 'Numeric metrics object is required.',
      });
      return;
    }

    // Strict defense: ensure no large/raw audio payload sneaks into metrics
    const serializedLen = JSON.stringify(body.metrics).length;
    if (serializedLen > 4096) {
      res.status(400).json({
        ok: false,
        code: 'invalid',
        error: lang === 'ar' ? 'حجم بيانات القياس يتجاوز الحد المسموح.' : 'Metrics summary payload exceeds allowed size.',
      });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        ok: false,
        code: 'unavailable',
        error:
          lang === 'ar'
            ? 'مفتاح GEMINI_API_KEY غير مضبوط على الخادم.'
            : 'Server GEMINI_API_KEY is not configured.',
      });
      return;
    }

    try {
      const temp = clampTemperature(body.temperature);
      const compactSummary = {
        toolType: typeof body.toolType === 'string' ? body.toolType.slice(0, 32) : 'master',
        genre: typeof body.genre === 'string' ? body.genre.slice(0, 40) : undefined,
        targetLufs: typeof body.targetLufs === 'number' ? body.targetLufs : undefined,
        targetCeilingDb: typeof body.targetCeilingDb === 'number' ? body.targetCeilingDb : undefined,
        metrics: body.metrics,
        issues: Array.isArray(body.issues)
          ? body.issues.filter((x): x is string => typeof x === 'string').slice(0, 8)
          : [],
        uiLanguage: lang,
      };

      const response = await withGeminiRetry(() =>
        ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: JSON.stringify(compactSummary),
          config: {
            systemInstruction:
              `You are CARRASCO STUDIO Mixing & Mastering Engineer Advisor. Reply strictly in ${lang === 'ar' ? 'Arabic (keep technical terms like LUFS, dBTP, EQ, Compressor, DC Offset in English)' : 'English'}. Explain the exact measured audio numbers (LUFS, short-term LUFS, True Peak dBTP, DC offset, clipped samples, frequency band dB, stereo correlation, BPM/key) clearly and suggest specific actionable adjustments. Never invent measurements not present in the input.`,
            responseMimeType: 'application/json',
            responseSchema: AUDIO_EXPLAIN_RESPONSE_SCHEMA,
            ...(temp !== undefined ? { temperature: Math.min(0.6, temp) } : {}),
          },
        })
      );

      const explanation = parseGeminiJson(response.text);
      res.json({ ok: true, model: GEMINI_MODEL, explanation });
    } catch (err) {
      const info = extractGeminiError(err);
      res.status(info.status).json({ ok: false, code: info.code, error: info.message, model: GEMINI_MODEL });
    }
  });

  const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.K_SERVICE);

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    await ensureProductionBuild();
    app.use(
      '/assets',
      express.static(path.join(DIST_DIR, 'assets'), {
        immutable: true,
        maxAge: '1y',
      })
    );
    app.use(
      express.static(DIST_DIR, {
        setHeaders(res, filePath) {
          if (
            filePath.endsWith('index.html') ||
            filePath.endsWith('sw.js') ||
            filePath.endsWith('manifest.json')
          ) {
            res.setHeader('Cache-Control', 'no-store, must-revalidate');
          }
        },
      })
    );
    app.get('*', async (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, must-revalidate');
      try {
        if (!fs.existsSync(INDEX_HTML_PATH)) {
          await ensureProductionBuild();
        }
        res.sendFile(INDEX_HTML_PATH);
      } catch (err) {
        console.error('Failed to build production output on demand:', err);
        res.status(500).send('Failed to build production output.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CARRASCO STUDIO server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start CARRASCO STUDIO server:', err);
  process.exit(1);
});
