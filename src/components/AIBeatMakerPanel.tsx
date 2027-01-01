import { MOODS } from '../core/ai/beatMoods';
import { USE_MY_SOUNDS_KEY } from './MySounds';
import { parseSongSeconds } from '../core/ai/songArranger';
import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Drum,
  Loader2,
  Lock,
  Music2,
  Play,
  RefreshCw,
  Settings,
  Shuffle,
  Sliders,
  Sparkles,
  Square,
  Unlock,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import {
  getAiClientSnapshot,
  OFFLINE_GENERATOR_LABEL_AR,
  OFFLINE_GENERATOR_LABEL_EN,
  subscribeAiClientState,
} from '../core/ai/aiClient';
import { RotaryKnob } from './RotaryKnob';
import { NumericDraftInput } from './NumericDraftInput';
import { audioEngine } from '../core/audioEngine';
import {
  BEAT_GENRE_DEFAULTS,
  describeBeatScaleLabel,
  generatePatternVariation,
  regenerateBeatPart,
  SELECTABLE_BEAT_GENRES,
} from '../core/ai/beatGenerator';
import {
  resolveEffectiveBeatSpec,
} from '../core/ai/beatGenres';
import {
  formatBeatErrorMessage,
  requestAiGeneratedBeat,
} from '../core/ai/beatApi';
import { summarizeGeneratedBeatTracks } from '../core/ai/projectApplicator';
import {
  AIProviderId,
  BeatFieldOverrideKey,
  BeatFieldOverrides,
  BeatGenConfig,
  BeatGenre,
  BeatLayerKind,
  BeatMood,
  BeatRhythmStyle,
  GeneratedBeatResult,
} from '../core/types';
import { midiToNoteName, NOTE_NAMES, ScaleId, SCALES } from '../core/musicTheory';
import { readStudioCanvasPalette, useStudioThemeSignal } from '../core/theme';
import { DrumSampleType, Language, MidiNote, ProjectState, Track } from '../core/types';
import { useViewportOrientation } from '../hooks/useViewportOrientation';

interface AIBeatMakerPanelProps {
  project: ProjectState;
  lang: Language;
  provider?: AIProviderId;
  onOpenAiSettings?: () => void;
  isPlaying?: boolean;
  onTogglePlay?: () => void;
  onUpdateTrack?: (trackId: string, patch: Partial<Track>) => void;
  onInsertBeatToProject: (beat: GeneratedBeatResult, replacePattern: boolean) => void;
  onOpenPianoRoll: () => void;
  onOpenPlaylist: () => void;
}

type SynthWave = 'sine' | 'triangle' | 'saw' | 'square';

interface VerticalMiniSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  accent?: string;
  readout?: string;
  onChange: (val: number) => void;
}

const VerticalMiniSlider: React.FC<VerticalMiniSliderProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  accent = 'var(--studio-violet)',
  readout,
  onChange,
}) => {
  const pct = Math.max(0, Math.min(100, ((value - min) / Math.max(0.0001, max - min)) * 100));
  return (
    <div className="flex flex-col items-center gap-1 min-w-[26px]">
      <div className="relative h-20 w-5 bg-[var(--studio-canvas-bg)] rounded-md border border-[var(--studio-border)] flex items-end justify-center p-0.5 overflow-hidden">
        <div
          className="w-2 rounded-sm transition-all duration-75 pointer-events-none"
          style={{ height: `${pct}%`, backgroundColor: accent }}
        />
        <input
          type="range"
          aria-label={label}
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          style={{
            writingMode: 'vertical-lr',
            direction: 'rtl',
          }}
          className="absolute inset-0 w-full h-full opacity-0 cursor-ns-resize touch-none"
        />
        <div
          className="absolute left-0.5 right-0.5 h-1.5 rounded-xs bg-[var(--studio-surface)] border border-[var(--studio-text-strong)] pointer-events-none"
          style={{ bottom: `calc(${pct}% - 3px)` }}
        />
      </div>
      <span className="text-[8px] font-mono text-[var(--studio-text-muted)] uppercase tracking-tighter text-center leading-none">
        {label}
      </span>
      {readout && (
        <span className="text-[8px] font-mono text-[var(--studio-teal-text)] tabular-nums leading-none">
          {readout}
        </span>
      )}
    </div>
  );
};

export const AIBeatMakerPanel: React.FC<AIBeatMakerPanelProps> = React.memo(({
  project,
  lang,
  provider = 'gemini-free',
  onOpenAiSettings,
  isPlaying = false,
  onTogglePlay,
  onUpdateTrack,
  onInsertBeatToProject,
  onOpenPianoRoll,
  onOpenPlaylist,
}) => {
  const viewport = useViewportOrientation();
  const studioTheme = useStudioThemeSignal();
  const palette = useMemo(() => readStudioCanvasPalette(), [studioTheme]);
  const [aiClientSnap, setAiClientSnap] = React.useState(() => getAiClientSnapshot());
  React.useEffect(() => subscribeAiClientState(() => setAiClientSnap(getAiClientSnapshot())), []);
  // Starts empty: the example sentence is only a hint that disappears on typing.
  const [promptText, setPromptText] = useState('');
  const [config, setConfig] = useState<BeatGenConfig>({
    genre: 'old-school-boombap',
    bpm: 90,
    keyRoot: 2, // D
    scaleId: 'dorian',
    mood: 'chill',
    energy: 68,
    swing: 0.58,
    complexity: 0.55,
    rhythmStyle: 'straight',
    bars: 4,
    lockedParts: {},
    layers: {
      drums: true,
      bass: true,
      melody: true,
      chords: true,
      counterMelody: true,
      arpeggio: false,
    },
  });
  const [generated, setGenerated] = useState<GeneratedBeatResult | null>(null);
  const [replacePattern, setReplacePattern] = useState(true);
  const [useMySounds, setUseMySounds] = useState(() => {
    try {
      return localStorage.getItem(USE_MY_SOUNDS_KEY) !== 'off';
    } catch {
      return true;
    }
  });
  // 'auto' follows the prompt ("3 دقائق"); 0 keeps a short loop.
  const [songLength, setSongLength] = useState<'auto' | number>('auto');
  const withSongLength = (beat: GeneratedBeatResult): GeneratedBeatResult => ({
    ...beat,
    songSeconds:
      songLength === 'auto' ? parseSongSeconds(beat.config.prompt ?? promptText) : songLength || undefined,
  });
  const [manualFields, setManualFields] = useState<BeatFieldOverrides>({});
  const [bpmAdjustedNote, setBpmAdjustedNote] = useState<string>('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [appliedNotice, setAppliedNotice] = useState('');
  const [openDrawer, setOpenDrawer] = useState<'settings' | 'advanced' | 'midi' | null>('settings');
  const [activeMidiLayer, setActiveMidiLayer] = useState<'melody' | 'bass' | 'chords' | 'counter'>('melody');
  const [drumBarPage, setDrumBarPage] = useState<0 | 1>(0);
  const generateAbortRef = useRef<AbortController | null>(null);

  // Tactile Synth State wired directly to active MIDI track audioEngine parameters
  const activeMidiTrack = useMemo(
    () => project.tracks.find((t) => t.id === project.selectedTrackId && t.type === 'midi') ??
      project.tracks.find((t) => t.type === 'midi') ??
      project.tracks[0],
    [project.tracks, project.selectedTrackId]
  );

  const previewDrumTrack = useMemo(
    () => project.tracks.find((t) => t.type === 'drum') ?? project.tracks[0],
    [project.tracks]
  );

  const [osc1Wave, setOsc1Wave] = useState<SynthWave>('saw');
  const [osc2Wave, setOsc2Wave] = useState<SynthWave>('square');
  const [osc1Oct, setOsc1Oct] = useState(0);
  const [osc1Vol, setOsc1Vol] = useState(82);
  const [noiseVol, setNoiseVol] = useState(14);
  const [lfoRate, setLfoRate] = useState(32);
  const [resonance, setResonance] = useState(44);
  const [retrigOsc, setRetrigOsc] = useState(true);
  const [retrigLfo, setRetrigLfo] = useState(false);

  const cutoffHz = activeMidiTrack?.synthCutoff ?? 4800;
  const attackMs = Math.round((activeMidiTrack?.synthAttack ?? 0.012) * 1000);
  const releaseMs = Math.round((activeMidiTrack?.synthRelease ?? 0.35) * 1000);
  const detuneCents = activeMidiTrack?.synthDetune ?? 8;
  const synthMainVol = Math.round((activeMidiTrack?.volume ?? 0.85) * 100);

  const patchSynthTrack = (patch: Partial<Track>) => {
    if (!activeMidiTrack || !onUpdateTrack) return;
    onUpdateTrack(activeMidiTrack.id, patch);
  };

  const hasAnyManualField = useMemo(
    () => Object.values(manualFields).some(Boolean),
    [manualFields]
  );

  const createdSummary = useMemo(
    () => (generated ? summarizeGeneratedBeatTracks(generated, lang) : null),
    [generated, lang]
  );

  const resetFieldToAuto = (field: BeatFieldOverrideKey) => {
    const nextManual = { ...manualFields, [field]: false };
    setManualFields(nextManual);
    setBpmAdjustedNote('');
    setConfig((c) => resolveEffectiveBeatSpec(promptText, c, nextManual).config);
  };

  const resetAllFieldsToAuto = () => {
    setManualFields({});
    setBpmAdjustedNote('');
    setConfig((c) => resolveEffectiveBeatSpec(promptText, c, {}).config);
  };

  const handleGenreSelect = (genre: BeatGenre) => {
    const nextManual: BeatFieldOverrides = { ...manualFields, genre: true };
    setManualFields(nextManual);
    const def = BEAT_GENRE_DEFAULTS[genre];
    setConfig((c) => ({
      ...c,
      genre,
      bpm: nextManual.bpm ? c.bpm : def.bpm,
      scaleId: nextManual.scaleId ? c.scaleId : def.scaleId,
      mood: nextManual.mood ? c.mood : def.defaultMood,
      rhythmStyle: nextManual.rhythmStyle ? c.rhythmStyle : def.rhythmStyle,
      swing: def.defaultSwing,
      energy: def.defaultEnergy,
      complexity: def.defaultComplexity,
    }));
  };

  const runBeatGeneration = async (keepLockedFromCurrent: boolean, explicitSeed?: number) => {
    if (isGenerating) return;
    const trimmedPrompt = promptText.trim();
    // An empty box is fine: the chosen options describe the beat.
    if (trimmedPrompt.length === 1) {
      setErrorMsg(
        lang === 'ar'
          ? 'يرجى كتابة وصف للبيت أو المزاج الموسيقي قبل الضغط على التوليد.'
          : 'Please describe the beat or mood before generating.'
      );
      return;
    }

    generateAbortRef.current?.abort();
    const controller = new AbortController();
    generateAbortRef.current = controller;

    // Resolve spec with strict precedence: Manual field > Prompt extracted > Genre default
    const resolved = keepLockedFromCurrent
      ? {
          config: { ...config, lockedParts: config.lockedParts },
          parsedSpec: resolveEffectiveBeatSpec(trimmedPrompt, config, manualFields).parsedSpec,
        }
      : resolveEffectiveBeatSpec(trimmedPrompt, config, manualFields);

    const activeCfg: BeatGenConfig = {
      ...resolved.config,
      lockedParts: config.lockedParts,
    };
    setConfig(activeCfg);
    setIsGenerating(true);
    setErrorMsg('');
    setAppliedNotice('');

    try {
      const next = await requestAiGeneratedBeat({
        prompt: trimmedPrompt || `${activeCfg.genre} beat, ${activeCfg.mood}`,
        config: activeCfg,
        lang,
        provider,
        previousBeat:
          keepLockedFromCurrent
            ? generated
            : generated && Object.values(config.lockedParts ?? {}).some(Boolean)
            ? generated
            : null,
        parsedSpec: resolved.parsedSpec,
        explicitSeed,
        signal: controller.signal,
      });
      setConfig(next.config);
      setGenerated(next);
      onInsertBeatToProject(withSongLength(next), replacePattern);
      setAppliedNotice(
        lang === 'ar'
          ? 'تم توليد البيت وإضافته تلقائيًا إلى Piano Roll و Playlist!'
          : 'Beat generated and inserted into Piano Roll & Playlist!'
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setErrorMsg(formatBeatErrorMessage(err, lang));
    } finally {
      setIsGenerating(false);
    }
  };

  const handleGenerate = () => runBeatGeneration(false);
  const handleRegenerateRest = () => runBeatGeneration(true);
  const handleReproduceSeed = () => {
    if (!generated?.seed) return;
    void runBeatGeneration(false, generated.seed);
  };

  const toggleLockPart = (part: BeatLayerKind) => {
    setConfig((c) => ({
      ...c,
      lockedParts: {
        ...c.lockedParts,
        [part]: !c.lockedParts?.[part],
      },
    }));
  };

  const handleRegenPart = (part: BeatLayerKind) => {
    if (!generated) return;
    setGenerated(regenerateBeatPart(generated, part, config));
    setAppliedNotice('');
  };

  const handlePatternVariation = () => {
    if (!generated) return;
    setGenerated({
      ...generated,
      pattern: generatePatternVariation(generated.pattern, config.energy),
    });
  };

  const handlePreviewMelody = () => {
    const selectedClip = project.clips.find(
      (c) => c.id === project.selectedClipId && c.type === 'midi'
    );
    const newestMidiClip =
      selectedClip ?? [...project.clips].reverse().find((c) => c.type === 'midi');
    const notesToPlay =
      generated?.tracks.melodyNotes.slice(0, 6) ??
      newestMidiClip?.notes?.slice(0, 6) ??
      [];
    if (!activeMidiTrack || notesToPlay.length === 0) return;
    notesToPlay.forEach((n, idx) => {
      setTimeout(() => {
        audioEngine.previewNote(
          {
            ...activeMidiTrack,
            instrument: generated?.instruments.melody ?? activeMidiTrack.instrument,
          },
          n.pitch + osc1Oct * 12,
          n.velocity,
          0.24
        );
      }, idx * 165);
    });
  };

  const toggleLayer = (k: BeatLayerKind) => {
    setConfig((c) => ({
      ...c,
      layers: { ...c.layers, [k]: !c.layers[k] },
    }));
  };

  // Determine active notes for embedded interactive Piano Roll preview (always prefer newest/selected clip)
  const previewNotes: MidiNote[] = useMemo(() => {
    if (generated) {
      if (activeMidiLayer === 'bass') return generated.tracks.bassNotes;
      if (activeMidiLayer === 'chords') return generated.tracks.chordNotes;
      if (activeMidiLayer === 'counter') return generated.tracks.counterMelodyNotes;
      return generated.tracks.melodyNotes;
    }
    const selectedClip = project.clips.find(
      (c) => c.id === project.selectedClipId && c.type === 'midi'
    );
    const newestMidiClip =
      selectedClip ?? [...project.clips].reverse().find((c) => c.type === 'midi');
    return newestMidiClip?.notes ?? [];
  }, [generated, activeMidiLayer, project.clips, project.selectedClipId]);

  // Pitch window for embedded mini piano roll
  const pitchRows = useMemo(() => {
    const base = activeMidiLayer === 'bass' ? 40 : 62;
    const minP = previewNotes.length
      ? Math.max(32, Math.min(...previewNotes.map((n) => n.pitch)) - 1)
      : base - 5;
    const maxP = Math.max(minP + 9, previewNotes.length ? Math.max(...previewNotes.map((n) => n.pitch)) + 1 : base + 4);
    const list: number[] = [];
    for (let p = Math.min(maxP, minP + 9); p >= minP; p--) {
      list.push(p);
    }
    return list;
  }, [previewNotes, activeMidiLayer]);

  const toggleMiniRollNote = (pitch: number, stepIdx: number) => {
    const beat = stepIdx * 0.25;
    if (activeMidiTrack) {
      audioEngine.previewNote(
        {
          ...activeMidiTrack,
          instrument: generated?.instruments.melody ?? activeMidiTrack.instrument,
        },
        pitch + osc1Oct * 12,
        106,
        0.22
      );
    }
    if (!generated) return;
    const field: 'melodyNotes' | 'bassNotes' | 'chordNotes' | 'counterMelodyNotes' =
      activeMidiLayer === 'bass'
        ? 'bassNotes'
        : activeMidiLayer === 'chords'
        ? 'chordNotes'
        : activeMidiLayer === 'counter'
        ? 'counterMelodyNotes'
        : 'melodyNotes';
    const current = generated.tracks[field];
    const existing = current.find(
      (n) => n.pitch === pitch && Math.abs(n.startBeat - beat) < 0.2
    );
    const updated = existing
      ? current.filter((n) => n.id !== existing.id)
      : [
          ...current,
          {
            id: `bm-n-${Date.now().toString(36)}-${stepIdx}`,
            pitch,
            startBeat: beat,
            durationBeats: 0.25,
            velocity: 108,
          },
        ];
    setGenerated({
      ...generated,
      tracks: {
        ...generated.tracks,
        [field]: updated,
      },
    });
  };

  // Drum Rack lanes + 8 rotary knobs synchronized with active or generated pattern
  const activePattern = generated?.pattern ??
    project.patterns.find((p) => p.id === project.activePatternId) ??
    project.patterns[0];

  const updateDrumLaneVol = (sample: DrumSampleType, vol: number) => {
    if (!generated) return;
    const lanes = generated.pattern.lanes.map((ln) =>
      ln.sampleType === sample ? { ...ln, volume: vol } : ln
    );
    setGenerated({
      ...generated,
      pattern: { ...generated.pattern, lanes },
    });
  };

  const toggleDrumStep = (laneId: string, stepIdx: number) => {
    const lane = activePattern?.lanes.find((l) => l.id === laneId);
    if (!lane) return;
    const targetStep = lane.steps[stepIdx];
    const nextActive = !targetStep?.active;
    if (nextActive && previewDrumTrack) {
      audioEngine.previewDrum(previewDrumTrack, lane.sampleType as DrumSampleType, 0, lane.pan);
    }
    if (!generated) return;
    const nextLanes = generated.pattern.lanes.map((ln) => {
      if (ln.id !== laneId) return ln;
      const steps = ln.steps.map((st, idx) =>
        idx === stepIdx ? { ...st, active: nextActive } : st
      );
      return { ...ln, steps };
    });
    setGenerated({
      ...generated,
      pattern: { ...generated.pattern, lanes: nextLanes },
    });
  };

  const knobSlots = [
    { label: 'KICK', idx: 0, sample: 'kick' as DrumSampleType, accent: palette.violet },
    { label: 'SNARE', idx: 1, sample: 'snare' as DrumSampleType, accent: palette.violetLight },
    { label: 'CLAP', idx: 2, sample: 'clap' as DrumSampleType, accent: studioTheme === 'obsidian-orange' ? palette.copper : palette.neonAccent },
    { label: 'CLOSED HH', idx: 3, sample: 'hihat' as DrumSampleType, accent: palette.blue },
    { label: 'OPEN HH', idx: 4, sample: 'openhat' as DrumSampleType, accent: palette.teal },
    { label: 'TOM', idx: 5, sample: 'tom' as DrumSampleType, accent: palette.violet },
    { label: 'RIM', idx: 6, sample: 'rim' as DrumSampleType, accent: palette.blue },
    { label: 'CRASH', idx: 7, sample: 'crash' as DrumSampleType, accent: palette.teal },
  ];

  return (
    <div
      className="flex-1 h-full min-h-0 overflow-y-auto studio-scroll bg-[var(--studio-bg)] p-2 sm:p-3 space-y-2.5"
      data-testid="ai-beatmaker-view"
    >
      {/* Top Studio Header Strip */}

      <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] studio-hw-card px-3 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg studio-btn-primary flex items-center justify-center shrink-0">
            <Drum className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-xs sm:text-sm font-bold text-[var(--studio-text-strong)] truncate">
              {lang === 'ar'
                ? 'صانع البيتات والـ Synthesizer الذكي'
                : 'AI Beat Shaper & Synth Workstation'}
            </h2>
            <p className="text-[10px] font-mono text-[var(--studio-teal-text)] truncate">
              {describeBeatScaleLabel(config.keyRoot, config.scaleId)} · {config.bpm} BPM · {config.bars} Bars
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={handlePreviewMelody}
            className="h-8 px-2.5 rounded-lg bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-[11px] font-semibold text-[var(--studio-text-strong)] flex items-center gap-1"
          >
            <Play className="w-3 h-3 text-[var(--studio-teal-text)]" />
            <span>{lang === 'ar' ? 'معاينة' : 'Audition'}</span>
          </button>
          <button
            type="button"
            onClick={onOpenPianoRoll}
            className="h-8 px-2.5 rounded-lg bg-[var(--studio-secondary-tint)] hover:opacity-90 border border-[var(--studio-secondary-border)] text-[11px] font-semibold text-[var(--studio-blue-text)] flex items-center gap-1"
          >
            <Music2 className="w-3 h-3" />
            <span>Piano Roll</span>
          </button>
          <button
            type="button"
            onClick={onOpenPlaylist}
            className="h-8 px-2.5 rounded-lg bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-[11px] font-semibold text-[var(--studio-text-secondary)]"
          >
            Playlist
          </button>
        </div>
      </div>

      {/* Main Split Workspace: Left AI Prompt & Controls + Right Tactile Synth & Roll & Drum Console */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-start">
        {/* LEFT COLUMN: Prompt + CREATE + Collapsible Accordions (3 cols on Desktop/Wide Landscape) */}
        <div className="lg:col-span-3 space-y-2">
          <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] studio-hw-card p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--studio-text-muted)]">
                {lang === 'ar' ? 'وصف البيت أو المزاج الموسيقي' : 'Describe the mood or genre'}
              </span>
              <div className="flex items-center gap-1.5">
                <span
                  data-testid="ai-beat-mode-badge"
                  className={`px-1.5 py-0.5 rounded border text-[10px] font-mono ${
                    aiClientSnap.settings.mode === 'offline'
                      ? 'border-[var(--studio-teal-border)] bg-[var(--studio-teal-tint)] text-[var(--studio-teal-text)]'
                      : 'border-[var(--studio-accent-border)] bg-[var(--studio-violet-tint)] text-[var(--studio-violet-light)]'
                  }`}
                >
                  {aiClientSnap.settings.mode === 'offline'
                    ? lang === 'ar'
                      ? 'Offline فقط'
                      : 'Offline'
                    : aiClientSnap.settings.mode === 'online'
                    ? 'Online · Gemini'
                    : aiClientSnap.onlineDetected
                    ? 'Auto · Gemini'
                    : lang === 'ar'
                    ? 'Auto · محلي'
                    : 'Auto · Local'}
                </span>
                {onOpenAiSettings && (
                  <button
                    type="button"
                    data-testid="ai-beat-open-settings"
                    onClick={onOpenAiSettings}
                    title={lang === 'ar' ? 'إعدادات الذكاء الاصطناعي' : 'AI Settings'}
                    className="h-6 px-1.5 rounded border border-[var(--studio-border)] bg-[var(--studio-well-bg)] hover:bg-[var(--studio-hover)] text-[10px] font-semibold text-[var(--studio-text-secondary)] flex items-center gap-1"
                  >
                    <Settings className="w-3 h-3" />
                    <span>{lang === 'ar' ? 'الإعدادات' : 'AI Settings'}</span>
                  </button>
                )}
              </div>
            </div>
            <label className="block">
              <span className="sr-only">
                {lang === 'ar' ? 'وصف البيت أو المزاج الموسيقي' : 'Describe the mood or genre'}
              </span>
              <textarea
                rows={3}
                value={promptText}
                data-testid="ai-beat-prompt-input"
                onChange={(e) => {
                  const nextText = e.target.value;
                  setPromptText(nextText);
                  if (errorMsg) setErrorMsg('');
                  setBpmAdjustedNote('');
                  setConfig((c) => resolveEffectiveBeatSpec(nextText, c, manualFields).config);
                }}
                placeholder={
                  lang === 'ar'
                    ? 'مثال: Old school boom bap with dusty rhodes chords and upright bass at 90 bpm'
                    : 'e.g. Old school boom bap with dusty rhodes chords and upright bass at 90 bpm'
                }
                className="w-full rounded-lg bg-[var(--studio-well-bg)] border border-[var(--studio-border)] p-2 text-xs text-[var(--studio-text-strong)] placeholder:text-[var(--studio-text-muted)] resize-none focus:outline-none focus:border-[var(--studio-violet)]"
              />
            </label>

            <button
              type="button"
              onClick={handleGenerate}
              disabled={isGenerating}
              aria-busy={isGenerating}
              data-testid="ai-beat-generate-btn"
              className="w-full h-9 rounded-lg studio-btn-primary disabled:opacity-65 disabled:cursor-wait text-xs font-bold flex items-center justify-center gap-1.5 shadow-lg transition-opacity"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span>{lang === 'ar' ? 'جاري توليد البيت...' : 'Generating Beat...'}</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>{lang === 'ar' ? 'توليد بيت كامل' : 'GENERATE BEAT'}</span>
                </>
              )}
            </button>

            {errorMsg && (
              <div
                role="alert"
                data-testid="ai-beat-error-banner"
                className="rounded-lg border border-[var(--studio-rec)]/50 bg-[var(--studio-rec-bg)] p-2 text-[11px] text-[var(--studio-rec-text)] flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 text-[var(--studio-rec-text)] shrink-0 mt-0.5" />
                <span className="flex-1 break-words leading-snug">{errorMsg}</span>
                <button
                  type="button"
                  onClick={() => setErrorMsg('')}
                  aria-label={lang === 'ar' ? 'إغلاق رسالة الخطأ' : 'Dismiss error'}
                  className="text-[var(--studio-rec-text)] hover:text-[var(--studio-text-strong)] shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {appliedNotice && !errorMsg && (
              <div
                data-testid="ai-beat-success-banner"
                className="rounded-lg border border-[var(--studio-teal-border)] bg-[var(--studio-teal-tint)] p-2 text-[11px] text-[var(--studio-teal-text)] space-y-1.5"
              >
                <div className="flex items-start gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[var(--studio-teal-text)] shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="leading-snug">{appliedNotice}</div>
                    {createdSummary && (
                      <div
                        data-testid="ai-beat-created-summary"
                        className="text-[10px] font-semibold text-[var(--studio-text-strong)] leading-snug"
                      >
                        {createdSummary.text}
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {onTogglePlay && (
                    <button
                      type="button"
                      data-testid="ai-beat-summary-play-btn"
                      onClick={onTogglePlay}
                      className={`h-6 px-2.5 rounded text-[10px] font-bold inline-flex items-center gap-1 ${
                        isPlaying
                          ? 'bg-[var(--studio-play)] text-[var(--studio-teal-contrast)]'
                          : 'bg-[var(--studio-elevated)] text-[var(--studio-play-text)] border border-[var(--studio-play)]/40 hover:bg-[var(--studio-hover)]'
                      }`}
                    >
                      {isPlaying ? (
                        <Square className="w-2.5 h-2.5 fill-current" />
                      ) : (
                        <Play className="w-2.5 h-2.5 fill-current" />
                      )}
                      <span>
                        {isPlaying
                          ? lang === 'ar'
                            ? 'إيقاف'
                            : 'Stop'
                          : lang === 'ar'
                          ? 'تشغيل'
                          : 'Play'}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onOpenPianoRoll}
                    className="h-6 px-2 rounded bg-[var(--studio-accent)] hover:bg-[var(--studio-accent-hover)] text-[10px] font-bold text-[var(--studio-accent-contrast)]"
                  >
                    Piano Roll
                  </button>
                  <button
                    type="button"
                    onClick={onOpenPlaylist}
                    className="h-6 px-2 rounded bg-[var(--studio-teal-tint)] border border-[var(--studio-teal-border)] text-[10px] font-bold text-[var(--studio-teal-text)]"
                  >
                    Playlist
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Accordion 1: Genre / Key / Scale / BPM Settings */}
          <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-hidden">
            <div className="px-3 py-2 flex items-center justify-between gap-2 hover:bg-[var(--studio-hover)]">
              <button
                type="button"
                onClick={() => setOpenDrawer((d) => (d === 'settings' ? null : 'settings'))}
                className="flex-1 flex items-center justify-between text-xs font-bold text-[var(--studio-text-secondary)] text-left"
              >
                <span>{lang === 'ar' ? 'إعدادات المقام والسرعة' : 'Settings · Scale & BPM'}</span>
                {openDrawer === 'settings' ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
              {hasAnyManualField && (
                <button
                  type="button"
                  data-testid="ai-beat-reset-auto-btn"
                  onClick={resetAllFieldsToAuto}
                  className="px-1.5 py-0.5 rounded border border-[var(--studio-teal-border)] bg-[var(--studio-teal-tint)] text-[9px] font-mono text-[var(--studio-teal-text)] hover:opacity-85 shrink-0"
                  title={lang === 'ar' ? 'إعادة كافة الحقول إلى تلقائي من النص' : 'Reset all fields to Auto from prompt'}
                >
                  {lang === 'ar' ? 'تلقائي' : 'Reset Auto'}
                </button>
              )}
            </div>
            {openDrawer === 'settings' && (
              <div className="px-2.5 pb-2.5 pt-1.5 border-t border-[var(--studio-border)] space-y-2 text-[11px]">
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[var(--studio-text-muted)]">
                    <span className="flex items-center justify-between gap-1">
                      <span>Genre</span>
                      <button
                        type="button"
                        onClick={() => manualFields.genre && resetFieldToAuto('genre')}
                        className={`text-[9px] font-mono ${
                          manualFields.genre
                            ? 'text-[var(--studio-amber-text)] underline cursor-pointer'
                            : 'text-[var(--studio-teal-text)] cursor-default'
                        }`}
                        title={manualFields.genre ? 'Click to return Genre to Auto' : 'Auto from prompt'}
                      >
                        {manualFields.genre ? 'Manual ×' : 'Auto'}
                      </button>
                    </span>
                    <select
                      data-testid="ai-beat-genre-select"
                      value={config.genre}
                      onChange={(e) => handleGenreSelect(e.target.value as BeatGenre)}
                      className="mt-0.5 w-full h-8 rounded bg-[var(--studio-well-bg)] border border-[var(--studio-border)] px-1.5 text-[11px] text-[var(--studio-text-strong)]"
                    >
                      {SELECTABLE_BEAT_GENRES.map((g) => (
                        <option key={g} value={g}>
                          {lang === 'ar' ? BEAT_GENRE_DEFAULTS[g].labelAr : BEAT_GENRE_DEFAULTS[g].label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <div className="text-[var(--studio-text-muted)]">
                    <div className="flex items-center justify-between gap-1">
                      <span>BPM (40–240)</span>
                      <button
                        type="button"
                        onClick={() => manualFields.bpm && resetFieldToAuto('bpm')}
                        className={`text-[9px] font-mono ${
                          manualFields.bpm
                            ? 'text-[var(--studio-amber-text)] underline cursor-pointer'
                            : 'text-[var(--studio-teal-text)] cursor-default'
                        }`}
                        title={manualFields.bpm ? 'Click to return BPM to Auto' : 'Auto from prompt'}
                      >
                        {manualFields.bpm ? 'Manual ×' : 'Auto'}
                      </button>
                    </div>
                    <div
                      dir="ltr"
                      className="mt-0.5 flex items-center h-8 rounded bg-[var(--studio-well-bg)] border border-[var(--studio-border)] overflow-hidden"
                    >
                      <button
                        type="button"
                        data-testid="ai-beat-bpm-minus"
                        aria-label="Decrease Beat BPM"
                        onClick={() => {
                          setManualFields((m) => ({ ...m, bpm: true }));
                          setBpmAdjustedNote('');
                          setConfig((c) => ({ ...c, bpm: Math.max(40, Math.round(c.bpm) - 1) }));
                        }}
                        className="w-6 h-full flex items-center justify-center text-xs font-mono text-[var(--studio-text-secondary)] hover:bg-[var(--studio-hover)] hover:text-[var(--studio-text-strong)] border-r border-[var(--studio-border)]"
                      >
                        -
                      </button>
                      <NumericDraftInput
                        testId="ai-beat-bpm-input"
                        ariaLabel="AI Beat BPM"
                        min={40}
                        max={240}
                        value={config.bpm}
                        onCommit={(nextBpm, meta) => {
                          setManualFields((m) => ({ ...m, bpm: true }));
                          setConfig((c) => ({ ...c, bpm: nextBpm }));
                          if (!meta.adjusted) {
                            setBpmAdjustedNote('');
                          }
                        }}
                        onAdjusted={(adj, clampedVal) => {
                          setBpmAdjustedNote(
                            lang === 'ar'
                              ? `تم ضبط BPM إلى ${clampedVal} (${adj === 'max' ? 'الحد الأقصى 240' : 'الحد الأدنى 40'})`
                              : `Adjusted to ${clampedVal} (${adj === 'max' ? 'maximum 240' : 'minimum 40'})`
                          );
                        }}
                        className="flex-1 min-w-0 h-full bg-transparent text-center font-mono text-[11px] font-semibold text-[var(--studio-text-strong)] tabular-nums focus:outline-none px-1"
                      />
                      <button
                        type="button"
                        data-testid="ai-beat-bpm-plus"
                        aria-label="Increase Beat BPM"
                        onClick={() => {
                          setManualFields((m) => ({ ...m, bpm: true }));
                          setBpmAdjustedNote('');
                          setConfig((c) => ({ ...c, bpm: Math.min(240, Math.round(c.bpm) + 1) }));
                        }}
                        className="w-6 h-full flex items-center justify-center text-xs font-mono text-[var(--studio-text-secondary)] hover:bg-[var(--studio-hover)] hover:text-[var(--studio-text-strong)] border-l border-[var(--studio-border)]"
                      >
                        +
                      </button>
                    </div>
                  </div>

                  <label className="text-[var(--studio-text-muted)]">
                    <span className="flex items-center justify-between gap-1">
                      <span>Key</span>
                      <span className={`text-[9px] font-mono ${manualFields.keyRoot ? 'text-[var(--studio-amber-text)]' : 'text-[var(--studio-teal-text)]'}`}>
                        {manualFields.keyRoot ? 'Manual' : 'Auto'}
                      </span>
                    </span>
                    <select
                      data-testid="ai-beat-key-select"
                      value={config.keyRoot}
                      onChange={(e) => {
                        setManualFields((m) => ({ ...m, keyRoot: true }));
                        setConfig((c) => ({ ...c, keyRoot: Number(e.target.value) }));
                      }}
                      className="mt-0.5 w-full h-8 rounded bg-[var(--studio-well-bg)] border border-[var(--studio-border)] px-1.5 text-[11px] text-[var(--studio-text-strong)]"
                    >
                      {NOTE_NAMES.map((name, idx) => (
                        <option key={name} value={idx}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="text-[var(--studio-text-muted)]">
                    <span className="flex items-center justify-between gap-1">
                      <span>Scale</span>
                      <span className={`text-[9px] font-mono ${manualFields.scaleId ? 'text-[var(--studio-amber-text)]' : 'text-[var(--studio-teal-text)]'}`}>
                        {manualFields.scaleId ? 'Manual' : 'Auto'}
                      </span>
                    </span>
                    <select
                      data-testid="ai-beat-scale-select"
                      value={config.scaleId}
                      onChange={(e) => {
                        setManualFields((m) => ({ ...m, scaleId: true }));
                        setConfig((c) => ({ ...c, scaleId: e.target.value as ScaleId }));
                      }}
                      className="mt-0.5 w-full h-8 rounded bg-[var(--studio-well-bg)] border border-[var(--studio-border)] px-1.5 text-[11px] text-[var(--studio-text-strong)]"
                    >
                      {SCALES.filter((s) => s.id !== 'chromatic').map((s) => (
                        <option key={s.id} value={s.id}>
                          {lang === 'ar' ? s.nameAr : s.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="text-[var(--studio-text-muted)]">
                    Mood
                    <select
                      value={config.mood}
                      onChange={(e) => {
                        setManualFields((m) => ({ ...m, mood: true }));
                        setConfig((c) => ({ ...c, mood: e.target.value as BeatMood }));
                      }}
                      className="mt-0.5 w-full h-8 rounded bg-[var(--studio-well-bg)] border border-[var(--studio-border)] px-1.5 text-[11px] text-[var(--studio-text-strong)]"
                    >
                      {MOODS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {lang === 'ar' ? m.labelAr : m.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="text-[var(--studio-text-muted)]">
                    Bars
                    <select
                      data-testid="ai-beat-bars-select"
                      value={config.bars}
                      onChange={(e) => {
                        setManualFields((m) => ({ ...m, bars: true }));
                        setConfig((c) => ({ ...c, bars: Number(e.target.value) }));
                      }}
                      className="mt-0.5 w-full h-8 rounded bg-[var(--studio-well-bg)] border border-[var(--studio-border)] px-1.5 font-mono text-[11px] text-[var(--studio-text-strong)]"
                    >
                      {[1, 2, 4, 8, 12, 16, 32].map((b) => (
                        <option key={b} value={b}>
                          {b} {b === 1 ? 'Bar' : 'Bars'}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-[10px] font-mono text-[var(--studio-text-muted)]">
                    {lang === 'ar' ? 'طول الأغنية' : 'Song length'}
                    <select
                      data-testid="ai-beat-song-length"
                      value={songLength}
                      onChange={(e) =>
                        setSongLength(e.target.value === 'auto' ? 'auto' : Number(e.target.value))
                      }
                      className="mt-0.5 w-full h-8 rounded bg-[var(--studio-well-bg)] border border-[var(--studio-border)] px-1.5 font-mono text-[11px] text-[var(--studio-text-strong)]"
                    >
                      <option value="auto">{lang === 'ar' ? 'من الطلب' : 'From prompt'}</option>
                      <option value={0}>{lang === 'ar' ? 'لوب بس' : 'Loop only'}</option>
                      {[1, 2, 3, 4, 5].map((m) => (
                        <option key={m} value={m * 60}>
                          {lang === 'ar' ? `${m} دقيقة` : `${m} min`}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex items-center gap-2 text-xs text-[var(--studio-text-strong)]">
                    <input
                      type="checkbox"
                      checked={useMySounds}
                      onChange={(e) => {
                        setUseMySounds(e.target.checked);
                        try {
                          localStorage.setItem(USE_MY_SOUNDS_KEY, e.target.checked ? 'on' : 'off');
                        } catch {
                          // storage blocked: the choice lasts for this screen only
                        }
                      }}
                      className="w-4 h-4"
                    />
                    {lang === 'ar' ? 'استخدم أصواتي في الدرامز' : 'Use my sounds for drums'}
                  </label>
                </div>

                {bpmAdjustedNote && (
                  <div
                    data-testid="ai-beat-bpm-adjusted-note"
                    className="rounded border border-[var(--studio-amber)]/40 bg-[var(--studio-secondary-tint)] px-2 py-1 text-[10px] font-mono text-[var(--studio-amber-text)]"
                  >
                    {bpmAdjustedNote}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Accordion 2: Advanced Layers & Rhythm Style */}
          <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-hidden">
            <button
              type="button"
              onClick={() => setOpenDrawer((d) => (d === 'advanced' ? null : 'advanced'))}
              className="w-full px-3 py-2 flex items-center justify-between text-xs font-bold text-[var(--studio-text-secondary)] hover:bg-[var(--studio-hover)]"
            >
              <span>{lang === 'ar' ? 'خيارات متقدمة والطبقات' : 'Advanced · Layers & Feel'}</span>
              {openDrawer === 'advanced' ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
            {openDrawer === 'advanced' && (
              <div className="px-2.5 pb-2.5 pt-1 border-t border-[var(--studio-border)] space-y-2 text-[11px]">
                <label className="block text-[var(--studio-text-muted)]">
                  Rhythm Style
                  <select
                    value={config.rhythmStyle}
                    onChange={(e) => {
                      setManualFields((m) => ({ ...m, rhythmStyle: true }));
                      setConfig((c) => ({ ...c, rhythmStyle: e.target.value as BeatRhythmStyle }));
                    }}
                    className="mt-0.5 w-full h-8 rounded bg-[var(--studio-well-bg)] border border-[var(--studio-border)] px-2 text-[11px] text-[var(--studio-text-strong)]"
                  >
                    <option value="bounce">Trap Bounce</option>
                    <option value="halftime">Halftime</option>
                    <option value="syncopated">Syncopated</option>
                    <option value="maqsoum">Arabic Maqsoum</option>
                    <option value="straight">Straight 4/4</option>
                  </select>
                </label>

                <label className="block text-[var(--studio-text-muted)]">
                  <div className="flex justify-between font-mono">
                    <span>Energy</span>
                    <span className="text-[var(--studio-teal-text)]">{config.energy}%</span>
                  </div>
                  <input
                    type="range"
                    min={15}
                    max={100}
                    value={config.energy}
                    onChange={(e) => {
                      setConfig((c) => ({ ...c, energy: Number(e.target.value) }));
                    }}
                    className="studio-slider mt-1"
                  />
                </label>

                <label className="block text-[var(--studio-text-muted)]">
                  <div className="flex justify-between font-mono">
                    <span>Swing</span>
                    <span className="text-[var(--studio-teal-text)]">{Math.round((config.swing ?? 0.2) * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={2}
                    value={Math.round((config.swing ?? 0.2) * 100)}
                    onChange={(e) => {
                      setConfig((c) => ({ ...c, swing: Number(e.target.value) / 100 }));
                    }}
                    className="studio-slider mt-1"
                  />
                </label>

                <label className="block text-[var(--studio-text-muted)]">
                  <div className="flex justify-between font-mono">
                    <span>Complexity</span>
                    <span className="text-[var(--studio-violet-light)]">{Math.round((config.complexity ?? 0.55) * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={Math.round((config.complexity ?? 0.55) * 100)}
                    onChange={(e) => {
                      setConfig((c) => ({ ...c, complexity: Number(e.target.value) / 100 }));
                    }}
                    className="studio-slider mt-1"
                  />
                </label>

                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      ['drums', 'Drums'],
                      ['bass', '808 Bass'],
                      ['melody', 'Melody'],
                      ['chords', 'Chords'],
                      ['counterMelody', 'Counter'],
                      ['arpeggio', 'Arp'],
                    ] as Array<[BeatLayerKind, string]>
                  ).map(([key, label]) => {
                    const on = config.layers[key];
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => toggleLayer(key)}
                        className={`h-7 px-2 rounded border text-[11px] font-semibold transition-colors ${
                          on
                            ? 'border-[var(--studio-teal-border)] bg-[var(--studio-teal-tint)] text-[var(--studio-teal-text)]'
                            : 'border-[var(--studio-border)] bg-[var(--studio-well-bg)] text-[var(--studio-text-muted)]'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Accordion 3: MIDI Control & Layer Regeneration */}
          <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-hidden">
            <button
              type="button"
              onClick={() => setOpenDrawer((d) => (d === 'midi' ? null : 'midi'))}
              className="w-full px-3 py-2 flex items-center justify-between text-xs font-bold text-[var(--studio-text-secondary)] hover:bg-[var(--studio-hover)]"
            >
              <span>{lang === 'ar' ? 'التحكم بالمسارات وإعادة التوليد' : 'MIDI Layers & Variation'}</span>
              {openDrawer === 'midi' ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
            {openDrawer === 'midi' && (
              <div className="px-2.5 pb-2.5 pt-1 border-t border-[var(--studio-border)] space-y-2 text-[11px]">
                <label className="flex items-center gap-2 text-[var(--studio-text-secondary)] cursor-pointer">
                  <input
                    data-testid="ai-beat-replace-toggle"
                    type="checkbox"
                    checked={replacePattern}
                    onChange={(e) => setReplacePattern(e.target.checked)}
                    className="accent-[var(--studio-teal)]"
                  />
                  <span>
                    {lang === 'ar' ? 'استبدال بيت AI السابق' : 'Replace previous AI beat'}
                  </span>
                </label>

                {generated && (
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        ['drums', 'Drums'],
                        ['bass', '808'],
                        ['melody', 'Melody'],
                        ['chords', 'Chords'],
                      ] as Array<[BeatLayerKind, string]>
                    ).map(([part, label]) => (
                      <button
                        key={part}
                        type="button"
                        onClick={() => handleRegenPart(part)}
                        className="h-7 px-2 rounded bg-[var(--studio-elevated)] hover:bg-[var(--studio-violet-tint)] border border-[var(--studio-border)] text-[10px] font-semibold text-[var(--studio-text-secondary)] flex items-center justify-center gap-1"
                      >
                        <RefreshCw className="w-2.5 h-2.5 text-[var(--studio-violet-light)]" />
                        <span>Regen {label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT 9 COLS: Ref #2 Synthesizer Rack + Embedded Interactive Piano Roll + 8-Knob Drum Console */}
        <div className="lg:col-span-9 space-y-2.5">
          {/* 1. Tactile Synthesizer Panel (OSC 1 | OSC 2 | NOISE | FILTERS | LFO | RE-TRIG | FILTER ENV | AMP ENV | MAIN) */}
          <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] studio-hw-card p-2.5">
            <div className="flex items-center justify-between gap-2 mb-2 px-1">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-[var(--studio-text-secondary)]">
                <Sliders className="w-3.5 h-3.5 text-[var(--studio-violet-light)]" />
                <span>
                  {activeMidiTrack?.name ?? 'Lead Synth'} ·{' '}
                  <span className="text-[var(--studio-teal-text)] font-mono">Real-Time DSP Synth Rack</span>
                </span>
              </div>
              <button
                type="button"
                onClick={() =>
                  activeMidiTrack &&
                  audioEngine.previewNote(activeMidiTrack, 60 + config.keyRoot + osc1Oct * 12, 110, 0.35)
                }
                className="h-6 px-2.5 rounded bg-[var(--studio-violet-tint)] hover:opacity-90 text-[10px] font-semibold text-[var(--studio-violet-light)] border border-[var(--studio-accent-border)]"
              >
                Test Synth Tone
              </button>
            </div>

            <div className="flex items-stretch gap-2 overflow-x-auto studio-scroll pb-1">
              {/* OSC 1 */}
              <div className="shrink-0 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-2 flex items-center gap-2">
                <div className="flex flex-col justify-between h-full">
                  <span className="text-[9px] font-bold text-[var(--studio-text-secondary)] tracking-wider">OSC 1</span>
                  <div className="flex items-end gap-1.5">
                    <VerticalMiniSlider
                      label="OCT"
                      min={-2}
                      max={2}
                      step={1}
                      value={osc1Oct}
                      readout={`${osc1Oct >= 0 ? '+' : ''}${osc1Oct}`}
                      onChange={setOsc1Oct}
                    />
                    <VerticalMiniSlider
                      label="VOL"
                      min={0}
                      max={100}
                      value={osc1Vol}
                      readout={`${osc1Vol}%`}
                      onChange={setOsc1Vol}
                    />
                  </div>
                </div>
                <div className="flex flex-col gap-1">
                  {(['sine', 'triangle', 'saw', 'square'] as SynthWave[]).map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => setOsc1Wave(w)}
                      className={`px-1.5 h-5 rounded text-[8px] font-mono uppercase border ${
                        osc1Wave === w
                          ? 'bg-[var(--studio-accent)] border-[var(--studio-violet)] text-[var(--studio-accent-contrast)]'
                          : 'bg-[var(--studio-surface)] border-[var(--studio-border)] text-[var(--studio-text-muted)]'
                      }`}
                    >
                      {w.slice(0, 3)}
                    </button>
                  ))}
                </div>
              </div>

              {/* OSC 2 */}
              <div className="shrink-0 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-2 flex items-center gap-2">
                <div className="flex flex-col justify-between h-full">
                  <span className="text-[9px] font-bold text-[var(--studio-text-secondary)] tracking-wider">OSC 2 & DETUNE</span>
                  <div className="flex items-end gap-1.5">
                    <VerticalMiniSlider
                      label="DETUNE"
                      min={0}
                      max={50}
                      step={1}
                      accent={palette.blue}
                      value={detuneCents}
                      readout={`${detuneCents}c`}
                      onChange={(v) => patchSynthTrack({ synthDetune: v })}
                    />
                    <VerticalMiniSlider
                      label="NOISE"
                      min={0}
                      max={100}
                      accent={palette.violetLight}
                      value={noiseVol}
                      readout={`${noiseVol}%`}
                      onChange={setNoiseVol}
                    />
                  </div>
                </div>
                <div className="flex flex-col gap-1">
                  {(['sine', 'triangle', 'saw', 'square'] as SynthWave[]).map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => setOsc2Wave(w)}
                      className={`px-1.5 h-5 rounded text-[8px] font-mono uppercase border ${
                        osc2Wave === w
                          ? 'bg-[var(--studio-secondary)] border-[var(--studio-blue)] text-[var(--studio-accent-contrast)]'
                          : 'bg-[var(--studio-surface)] border-[var(--studio-border)] text-[var(--studio-text-muted)]'
                      }`}
                    >
                      {w.slice(0, 3)}
                    </button>
                  ))}
                </div>
              </div>

              {/* FILTERS */}
              <div className="shrink-0 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-2 flex flex-col justify-between">
                <span className="text-[9px] font-bold text-[var(--studio-teal-text)] tracking-wider">FILTERS</span>
                <div className="flex items-end gap-1.5">
                  <VerticalMiniSlider
                    label="FREQ"
                    min={200}
                    max={14000}
                    step={50}
                    accent={palette.teal}
                    value={cutoffHz}
                    readout={cutoffHz >= 1000 ? `${(cutoffHz / 1000).toFixed(1)}k` : `${cutoffHz}`}
                    onChange={(v) => patchSynthTrack({ synthCutoff: v })}
                  />
                  <VerticalMiniSlider
                    label="RES"
                    min={0}
                    max={100}
                    accent={palette.teal}
                    value={resonance}
                    readout={`${resonance}%`}
                    onChange={setResonance}
                  />
                </div>
              </div>

              {/* LFO & RE-TRIG */}
              <div className="shrink-0 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-2 flex items-center gap-2.5">
                <div className="flex flex-col justify-between h-full">
                  <span className="text-[9px] font-bold text-[var(--studio-text-secondary)] tracking-wider">LFO</span>
                  <VerticalMiniSlider
                    label="RATE"
                    min={1}
                    max={100}
                    accent={palette.blue}
                    value={lfoRate}
                    readout={`${lfoRate}%`}
                    onChange={setLfoRate}
                  />
                </div>
                <div className="flex flex-col justify-center gap-2 text-[9px] font-mono">
                  <button
                    type="button"
                    onClick={() => setRetrigOsc((v) => !v)}
                    className={`px-2 py-1 rounded border font-bold ${
                      retrigOsc
                        ? 'bg-[var(--studio-accent)] border-[var(--studio-violet)] text-[var(--studio-accent-contrast)]'
                        : 'bg-[var(--studio-surface)] border-[var(--studio-border)] text-[var(--studio-text-muted)]'
                    }`}
                  >
                    OSC {retrigOsc ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setRetrigLfo((v) => !v)}
                    className={`px-2 py-1 rounded border font-bold ${
                      retrigLfo
                        ? 'bg-[var(--studio-teal)] border-[var(--studio-teal)] text-[var(--studio-teal-contrast)]'
                        : 'bg-[var(--studio-surface)] border-[var(--studio-border)] text-[var(--studio-text-muted)]'
                    }`}
                  >
                    LFO {retrigLfo ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>

              {/* AMP & FILTER ENV */}
              <div className="shrink-0 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-2 flex flex-col justify-between">
                <span className="text-[9px] font-bold text-[var(--studio-text-secondary)] tracking-wider">AMP ENV (ADSR)</span>
                <div className="flex items-end gap-1.5">
                  <VerticalMiniSlider
                    label="ATT"
                    min={2}
                    max={400}
                    step={2}
                    accent={palette.violet}
                    value={attackMs}
                    readout={`${attackMs}m`}
                    onChange={(v) => patchSynthTrack({ synthAttack: v / 1000 })}
                  />
                  <VerticalMiniSlider
                    label="REL"
                    min={40}
                    max={1600}
                    step={10}
                    accent={palette.violetLight}
                    value={releaseMs}
                    readout={`${releaseMs}m`}
                    onChange={(v) => patchSynthTrack({ synthRelease: v / 1000 })}
                  />
                </div>
              </div>

              {/* MAIN VOL */}
              <div className="shrink-0 rounded-lg border border-[var(--studio-accent-border)] bg-[var(--studio-elevated)] p-2 flex flex-col justify-between">
                <span className="text-[9px] font-bold text-[var(--studio-violet-light)] tracking-wider">MAIN</span>
                <VerticalMiniSlider
                  label="VOL"
                  min={0}
                  max={125}
                  accent={palette.play}
                  value={synthMainVol}
                  readout={`${synthMainVol}%`}
                  onChange={(v) => patchSynthTrack({ volume: v / 100 })}
                />
              </div>
            </div>
          </div>

          {/* 2. Embedded Interactive Piano Roll Grid (View & Click-Edit Generated MIDI Notes!) */}
          <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] studio-hw-card overflow-hidden">
            <div className="px-3 py-1.5 border-b border-[var(--studio-border)] flex flex-wrap items-center justify-between gap-2 bg-[var(--studio-elevated)]">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] font-bold text-[var(--studio-text-strong)] flex items-center gap-1">
                  <Music2 className="w-3.5 h-3.5 text-[var(--studio-violet-light)]" />
                  <span>{lang === 'ar' ? 'نوتات الـ MIDI المولدة' : 'Interactive Pattern Roll'}</span>
                </span>
                {(
                  [
                    ['melody', 'Melody'],
                    ['bass', '808 Bass'],
                    ['chords', 'Chords'],
                    ['counter', 'Counter'],
                  ] as const
                ).map(([layerId, label]) => (
                  <button
                    key={layerId}
                    type="button"
                    onClick={() => setActiveMidiLayer(layerId)}
                    className={`h-6 px-2 rounded text-[10px] font-semibold transition-colors ${
                      activeMidiLayer === layerId
                        ? 'bg-[var(--studio-accent)] text-[var(--studio-accent-contrast)]'
                        : 'bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <span className="text-[10px] font-mono text-[var(--studio-text-muted)]">
                {previewNotes.length} notes · {lang === 'ar' ? 'اضغط لتعديل النوتات' : 'Tap cells to edit'}
              </span>
            </div>

            <div className="overflow-x-auto studio-scroll bg-[var(--studio-canvas-bg)]">
              <div className="min-w-[560px]">
                {pitchRows.map((p) => {
                  const noteName = midiToNoteName(p);
                  const isC = p % 12 === 0;
                  return (
                    <div
                      key={p}
                      className={`grid grid-cols-[54px_repeat(16,minmax(0,1fr))] border-b ${
                        isC ? 'border-[var(--studio-border)]' : 'border-[var(--studio-border)]/50'
                      } h-5`}
                    >
                      <div className="px-1.5 flex items-center justify-between text-[9px] font-mono text-[var(--studio-text-secondary)] bg-[var(--studio-surface)] border-r border-[var(--studio-border)]">
                        <span>{noteName}</span>
                      </div>
                      {Array.from({ length: 16 }, (_, stepIdx) => {
                        const beat = stepIdx * 0.25;
                        const active = previewNotes.some(
                          (n) =>
                            n.pitch === p &&
                            beat >= n.startBeat - 0.01 &&
                            beat < n.startBeat + Math.max(0.25, n.durationBeats) - 0.01
                        );
                        const isBeat = stepIdx % 4 === 0;
                        return (
                          <button
                            key={stepIdx}
                            type="button"
                            aria-label={`${noteName} step ${stepIdx + 1}`}
                            onClick={() => toggleMiniRollNote(p, stepIdx)}
                            className={`border-l transition-colors ${
                              isBeat ? 'border-[var(--studio-border)]' : 'border-[var(--studio-border)]/45'
                            } ${
                              active
                                ? 'bg-[image:var(--studio-accent-grad)] shadow-[inset_0_0_0_1px_var(--studio-accent-border)]'
                                : 'hover:bg-[var(--studio-violet-tint)]'
                            }`}
                          />
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 3. Drum Kit Rotary Knob Rack + Interactive Drum Step Matrix */}
          <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] studio-hw-card p-2.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold text-[var(--studio-text-strong)]">Kit:</span>
                <span className="h-6 px-2.5 rounded bg-[var(--studio-well-bg)] border border-[var(--studio-border)] text-[11px] font-mono text-[var(--studio-teal-text)] flex items-center">
                  {activePattern?.name ?? 'CARRASCO Kit'}
                </span>
                {(activePattern?.stepsCount ?? 16) > 16 && (
                  <div className="inline-flex rounded border border-[var(--studio-border)] bg-[var(--studio-well-bg)] overflow-hidden">
                    {([0, 1] as const).map((page) => (
                      <button
                        key={page}
                        type="button"
                        onClick={() => setDrumBarPage(page)}
                        className={`h-6 px-2 text-[10px] font-mono font-semibold ${
                          drumBarPage === page
                            ? 'bg-[var(--studio-accent)] text-[var(--studio-accent-contrast)]'
                            : 'text-[var(--studio-text-muted)] hover:text-[var(--studio-text-strong)]'
                        }`}
                      >
                        Bar {page + 1}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* 8 Drum Channels + Master Volume Rotary Knobs */}
              <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
                {knobSlots.map((slot) => {
                  const lane =
                    activePattern?.lanes.find((ln) => ln.sampleType === slot.sample) ??
                    activePattern?.lanes[slot.idx];
                  const val = Math.round((lane?.volume ?? 0.85) * 100);
                  return (
                    <div
                      key={slot.label}
                      onDoubleClick={() =>
                        previewDrumTrack &&
                        audioEngine.previewDrum(previewDrumTrack, slot.sample, 0, 0)
                      }
                    >
                      <RotaryKnob
                        label={slot.label}
                        value={val}
                        min={0}
                        max={120}
                        unit="%"
                        size={viewport.isCompactLandscape ? 'sm' : 'md'}
                        color={slot.accent}
                        onChange={(v) => {
                          if (generated) {
                            updateDrumLaneVol(slot.sample, v / 100);
                          } else if (previewDrumTrack) {
                            audioEngine.previewDrum(previewDrumTrack, slot.sample, 0, 0);
                          }
                        }}
                      />
                    </div>
                  );
                })}
                <RotaryKnob
                  label="MASTER"
                  value={Math.round(project.masterVolume * 100)}
                  min={0}
                  max={120}
                  unit="%"
                  size={viewport.isCompactLandscape ? 'sm' : 'md'}
                  color={palette.play}
                  onChange={() => {}}
                />
              </div>
            </div>

            {/* Interactive 16-Step Drum Sequencer Lanes */}
            {activePattern && (
              <div className="overflow-x-auto studio-scroll rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas-bg)]">
                <div className="min-w-[540px]">
                  {activePattern.lanes.slice(0, 8).map((lane) => {
                    const stepOffset = (activePattern.stepsCount ?? 16) > 16 ? drumBarPage * 16 : 0;
                    return (
                    <div
                      key={lane.id}
                      className="grid grid-cols-[90px_repeat(16,minmax(0,1fr))] border-b border-[var(--studio-border)]/50 h-6 items-center"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          previewDrumTrack &&
                          audioEngine.previewDrum(previewDrumTrack, lane.sampleType, 0, lane.pan)
                        }
                        className="px-2 h-full text-left text-[10px] font-semibold text-[var(--studio-text-secondary)] bg-[var(--studio-surface)] border-r border-[var(--studio-border)] truncate hover:text-[var(--studio-teal-text)]"
                      >
                        {lane.name}
                      </button>
                      {Array.from({ length: 16 }, (_, colIdx) => {
                        const sIdx = stepOffset + colIdx;
                        const cell = lane.steps[sIdx];
                        const active = Boolean(cell?.active);
                        const isBeat = colIdx % 4 === 0;
                        return (
                          <button
                            key={sIdx}
                            type="button"
                            aria-label={`${lane.name} step ${sIdx + 1}`}
                            onClick={() => toggleDrumStep(lane.id, sIdx)}
                            className={`h-full border-l transition-colors ${
                              isBeat ? 'border-[var(--studio-border)]' : 'border-[var(--studio-border)]/45'
                            } ${
                              active
                                ? 'bg-[var(--studio-accent)] hover:bg-[var(--studio-accent-hover)] shadow-[inset_0_0_0_1px_var(--studio-accent-ring)]'
                                : 'hover:bg-[var(--studio-hover)]'
                            }`}
                          />
                        );
                      })}
                    </div>
                  );})}
                </div>
              </div>
            )}
          </div>

          {/* 4. Generated Result Summary + Lock / Regenerate Rest / Insert Into Project */}
          {generated && (
            <div
              className={`rounded-xl border border-[var(--studio-teal-border)] bg-[var(--studio-surface)] studio-hw-card p-3 space-y-2.5 transition-opacity ${
                isGenerating ? 'opacity-50 pointer-events-none' : ''
              }`}
              data-testid="ai-beat-result-card"
            >
              {isGenerating && (
                <div className="rounded border border-[var(--studio-accent-border)] bg-[var(--studio-violet-tint)] px-2.5 py-1 text-[10px] font-mono text-[var(--studio-violet-light)] flex items-center gap-1.5">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span>{lang === 'ar' ? 'نتيجة سابقة — جاري توليد بيت جديد...' : 'Previous beat — generating new beat...'}</span>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                    <span
                      data-testid="ai-beat-source-badge"
                      className={`px-2 py-0.5 rounded border text-[10px] font-mono ${
                        generated.source === 'online-ai' || generated.source === 'online-ai-varied'
                          ? 'border-[var(--studio-accent-border)] bg-[var(--studio-violet-tint)] text-[var(--studio-violet-light)]'
                          : 'border-[var(--studio-teal-border)] bg-[var(--studio-teal-tint)] text-[var(--studio-teal-text)]'
                      }`}
                    >
                      {generated.source === 'online-ai'
                        ? `Gemini (${generated.modelId ?? 'cloud'})`
                        : generated.source === 'online-ai-varied'
                        ? `Gemini (${generated.modelId ?? 'cloud'}) + varied in code`
                        : lang === 'ar'
                        ? OFFLINE_GENERATOR_LABEL_AR
                        : OFFLINE_GENERATOR_LABEL_EN}
                    </span>
                    {generated.seed !== undefined && (
                      <span
                        data-testid="ai-beat-seed-badge"
                        className="text-[10px] font-mono text-[var(--studio-text-muted)]"
                        dir="ltr"
                      >
                        Seed #{generated.seed}
                      </span>
                    )}
                    {generated.seed !== undefined && (
                      <button
                        type="button"
                        data-testid="ai-beat-reproduce-seed-btn"
                        disabled={isGenerating}
                        onClick={handleReproduceSeed}
                        className="px-1.5 py-0.5 rounded border border-[var(--studio-border)] bg-[var(--studio-well-bg)] hover:bg-[var(--studio-hover)] text-[10px] font-mono text-[var(--studio-text-secondary)]"
                        title="Re-run generation with this exact seed"
                      >
                        Reproduce Seed
                      </button>
                    )}
                  </div>
                  <div className="text-[11px] font-mono text-[var(--studio-teal-text)]" dir="ltr">
                    {BEAT_GENRE_DEFAULTS[generated.config.genre]?.label ?? generated.config.genre} ·{' '}
                    {describeBeatScaleLabel(generated.config.keyRoot, generated.config.scaleId)} ·{' '}
                    {generated.config.bpm} BPM · {generated.config.bars} Bars · Swing {Math.round((generated.config.swing ?? 0) * 100)}%
                  </div>
                  <h3 className="text-xs sm:text-sm font-bold text-[var(--studio-text-strong)]">{generated.pattern.name}</h3>
                  {generated.interpretedSpec && (
                    <div className="text-[10px] text-[var(--studio-text-muted)] font-mono">
                      Applied spec: {generated.interpretedSpec}
                    </div>
                  )}
                  {(generated.unmatchedNotice || generated.conflictNote || generated.modelDisagreementNote) && (
                    <div
                      data-testid="ai-beat-notices"
                      className="mt-1 space-y-0.5 text-[10px] font-mono text-[var(--studio-amber-text)]"
                    >
                      {generated.unmatchedNotice && <div>• {generated.unmatchedNotice}</div>}
                      {generated.conflictNote && <div>• {generated.conflictNote}</div>}
                      {generated.modelDisagreementNote && <div>• {generated.modelDisagreementNote}</div>}
                    </div>
                  )}
                  <div className="text-[10px] text-[var(--studio-text-muted)] font-mono truncate" dir="ltr">
                    Inst: Mel={generated.instruments.melody} · Chords={generated.instruments.chords} · Bass={generated.instruments.bass}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    data-testid="ai-beat-regen-rest-btn"
                    disabled={isGenerating}
                    onClick={() => {
                      void handleRegenerateRest();
                    }}
                    className="h-8 px-2.5 rounded-lg bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-[11px] font-semibold text-[var(--studio-text-strong)] flex items-center gap-1 disabled:opacity-50"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-[var(--studio-teal-text)]" />
                    <span>{lang === 'ar' ? 'توليد غير المقفل' : 'Regenerate Rest'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isGenerating}
                    onClick={handlePatternVariation}
                    className="h-8 px-2.5 rounded-lg bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-[11px] font-semibold text-[var(--studio-text-secondary)] flex items-center gap-1 disabled:opacity-50"
                  >
                    <Shuffle className="w-3.5 h-3.5 text-[var(--studio-violet-light)]" />
                    <span>{lang === 'ar' ? 'تنويع الإيقاع' : 'Pattern Variation'}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="ai-beat-insert-btn"
                    disabled={isGenerating}
                    onClick={() => {
                      onInsertBeatToProject(withSongLength(generated), replacePattern);
                      setAppliedNotice(
                        lang === 'ar'
                          ? 'تم إدراج البيت وجميع مقاطع الـ MIDI في المشروع بنجاح!'
                          : 'Beat & editable MIDI tracks inserted into Playlist & Piano Roll!'
                      );
                    }}
                    className="h-8 px-3.5 rounded-lg bg-[var(--studio-teal)] hover:bg-[var(--studio-teal-hover)] text-[var(--studio-teal-contrast)] text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'إدراج في المشروع' : 'Insert Into Project'}</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-6 gap-1.5">
                {(
                  [
                    ['drums', 'Drums', `${generated.pattern.lanes.length} pads`],
                    ['bass', 'Bass', `${generated.tracks.bassNotes.length} notes`],
                    ['melody', 'Melody', `${generated.tracks.melodyNotes.length} notes`],
                    ['chords', 'Chords', `${generated.tracks.chordNotes.length} notes`],
                    ['counterMelody', 'Counter', `${generated.tracks.counterMelodyNotes.length} notes`],
                    ['arpeggio', 'Arp', `${generated.tracks.arpeggioNotes.length} notes`],
                  ] as Array<[BeatLayerKind, string, string]>
                ).map(([part, title, countLabel]) => {
                  const locked = Boolean(config.lockedParts?.[part]);
                  return (
                    <div
                      key={part}
                      className={`rounded-lg border p-2 flex items-center justify-between gap-1 ${
                        locked
                          ? 'border-[var(--studio-accent-border)] bg-[var(--studio-violet-tint)]'
                          : 'border-[var(--studio-border)] bg-[var(--studio-well-bg)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-[11px] font-bold text-[var(--studio-text-strong)] truncate">{title}</div>
                        <div className="text-[10px] font-mono text-[var(--studio-teal-text)]">{countLabel}</div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          data-testid={`ai-beat-lock-${part}`}
                          onClick={() => toggleLockPart(part)}
                          aria-label={locked ? `Unlock ${title}` : `Lock ${title}`}
                          aria-pressed={locked}
                          className={`w-6 h-6 rounded border flex items-center justify-center ${
                            locked
                              ? 'bg-[var(--studio-accent)] border-[var(--studio-violet)] text-[var(--studio-accent-contrast)]'
                              : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-muted)]'
                          }`}
                        >
                          {locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRegenPart(part)}
                          aria-label={`Regenerate ${title}`}
                          className="w-6 h-6 rounded bg-[var(--studio-elevated)] hover:bg-[var(--studio-violet-tint)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)] flex items-center justify-center"
                        >
                          <RefreshCw className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {appliedNotice && (
                <div className="rounded-lg border border-[var(--studio-teal-border)] bg-[var(--studio-teal-tint)] px-3 py-1.5 text-xs text-[var(--studio-teal-text)] flex items-center justify-between gap-2">
                  <span>{appliedNotice}</span>
                  <button
                    type="button"
                    onClick={onOpenPianoRoll}
                    className="text-xs font-bold underline text-[var(--studio-text-strong)]"
                  >
                    Edit in Piano Roll
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Bottom Workstation Transport Strip */}
          <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {onTogglePlay && (
                <button
                  type="button"
                  onClick={onTogglePlay}
                  className={`h-8 px-3 rounded-lg text-xs font-bold flex items-center gap-1.5 ${
                    isPlaying
                      ? 'bg-[var(--studio-play)] text-[var(--studio-teal-contrast)]'
                      : 'bg-[var(--studio-elevated)] text-[var(--studio-play-text)] border border-[var(--studio-play)]/40'
                  }`}
                >
                  {isPlaying ? <Square className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                  <span>{isPlaying ? 'Stop DAW' : 'Play DAW'}</span>
                </button>
              )}
              <span className="text-xs font-mono text-[var(--studio-text-secondary)] tabular-nums">
                BPM: <strong className="text-[var(--studio-text-strong)]">{config.bpm}</strong>
              </span>
            </div>

            <div className="flex items-center gap-2">
              <Volume2 className="w-3.5 h-3.5 text-[var(--studio-teal-text)]" />
              <span className="text-[11px] font-mono text-[var(--studio-text-muted)]">
                <Wand2 className="w-3 h-3 inline mr-1 text-[var(--studio-violet-light)]" />
                CARRASCO BEAT SHAPER
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});
