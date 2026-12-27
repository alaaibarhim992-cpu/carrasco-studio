import { arrangeSong } from './songArranger';
import { normalizeProjectState } from '../dsp';
import { createEffectInstance } from '../presets';
import { BusId, Clip, InstrumentId, MidiNote, ProjectState, Track } from '../types';
import {
  AIMasterReport,
  AIMixReport,
  AIProposal,
  GeneratedBeatResult,
} from '../types';

function makeMidiClip(
  trackId: string,
  name: string,
  color: string,
  notes: MidiNote[],
  bars: number,
  opts?: {
    startBeat?: number;
    isAiGenerated?: boolean;
    aiBeatGenId?: string;
    aiBeatNumber?: number;
  }
): Clip {
  return {
    id: `clip-ai-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    trackId,
    name,
    type: 'midi',
    startBeat: opts?.startBeat ?? 0,
    durationBeats: Math.max(4, bars * 4),
    color,
    notes: notes.map((n) => ({ ...n })),
    ...(opts?.isAiGenerated ? { isAiGenerated: true } : {}),
    ...(opts?.aiBeatGenId ? { aiBeatGenId: opts.aiBeatGenId } : {}),
    ...(typeof opts?.aiBeatNumber === 'number' ? { aiBeatNumber: opts.aiBeatNumber } : {}),
  };
}

function upsertMidiTrackAndClip(
  tracks: Track[],
  clips: Clip[],
  opts: {
    trackName: string;
    instrument: InstrumentId;
    busTarget: BusId;
    color: string;
    notes: MidiNote[];
    bars: number;
    replaceExisting: boolean;
    startBeat?: number;
    isAiGenerated?: boolean;
    aiBeatGenId?: string;
    aiBeatNumber?: number;
  }
): { tracks: Track[]; clips: Clip[]; trackId: string; clipId: string } {
  const existing = tracks.find(
    (t) =>
      t.type === 'midi' &&
      (t.name.toLowerCase() === opts.trackName.toLowerCase() || t.instrument === opts.instrument)
  );

  let targetTrackId: string;
  let nextTracks = tracks.slice();

  if (existing) {
    targetTrackId = existing.id;
    nextTracks = nextTracks.map((t) =>
      t.id === existing.id ? { ...t, instrument: opts.instrument } : t
    );
  } else {
    targetTrackId = `trk-ai-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    const newTrack: Track = {
      id: targetTrackId,
      name: opts.trackName,
      type: 'midi',
      color: opts.color,
      instrument: opts.instrument,
      volume: opts.instrument === '808' || opts.instrument === '808-sub' || opts.instrument === 'sub-bass' ? 0.9 : 0.8,
      pan: 0,
      mute: false,
      solo: false,
      armed: false,
      inputGain: 1,
      directMonitor: false,
      sendReverb: opts.busTarget === 'drums' ? 0.04 : 0.22,
      sendDelay: opts.busTarget === 'drums' ? 0.02 : 0.14,
      busTarget: opts.busTarget,
      effects: [],
      takes: [],
      compRegions: [],
    };
    nextTracks.push(newTrack);
  }

  const clip = makeMidiClip(targetTrackId, opts.trackName, opts.color, opts.notes, opts.bars, {
    startBeat: opts.startBeat ?? 0,
    isAiGenerated: opts.isAiGenerated,
    aiBeatGenId: opts.aiBeatGenId,
    aiBeatNumber: opts.aiBeatNumber,
  });

  // Never delete user-created clips; when replacing AI beats, only remove prior AI-generated clips on this track
  const filteredClips = opts.replaceExisting
    ? clips.filter((c) => !(c.trackId === targetTrackId && c.isAiGenerated === true))
    : clips;

  return {
    tracks: nextTracks,
    clips: [...filteredClips, clip],
    trackId: targetTrackId,
    clipId: clip.id,
  };
}

export interface InsertPatternClipOptions {
  patternId: string;
  trackId?: string;
  trackName?: string;
  clipName?: string;
  startBeat?: number;
  playheadBeat?: number;
  durationBeats?: number;
  createNewDrumTrack?: boolean;
  isAiGenerated?: boolean;
  aiBeatGenId?: string;
  aiBeatNumber?: number;
  selectCreated?: boolean;
}

export function insertPatternClipIntoPlaylist(
  prev: ProjectState,
  opts: InsertPatternClipOptions
): { project: ProjectState; trackId: string; clipId: string } {
  let tracks = prev.tracks.slice();
  const pat = prev.patterns.find((p) => p.id === opts.patternId);

  let drumTrack = opts.trackId
    ? tracks.find((tr) => tr.id === opts.trackId)
    : opts.createNewDrumTrack
    ? undefined
    : tracks.find((tr) => tr.type === 'drum' && !tr.isAiGenerated) ??
      tracks.find((tr) => tr.type === 'drum');

  if (!drumTrack) {
    drumTrack = {
      id: `trk-drum-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      name: opts.trackName ?? (opts.isAiGenerated ? 'AI Drums' : 'Drums'),
      type: 'drum',
      color: '#FB7628',
      instrument: 'drum-kit',
      volume: 0.95,
      pan: 0,
      mute: false,
      solo: false,
      armed: false,
      inputGain: 1.0,
      directMonitor: false,
      sendReverb: 0,
      sendDelay: 0,
      busTarget: 'drums',
      effects: [],
      takes: [],
      compRegions: [],
      ...(opts.isAiGenerated ? { isAiGenerated: true } : {}),
      ...(opts.aiBeatGenId ? { aiBeatGenId: opts.aiBeatGenId } : {}),
    };
    tracks = [...tracks, drumTrack];
  }

  const resolvedDurationBeats = Math.max(
    4,
    opts.durationBeats ?? (pat ? Math.ceil(pat.stepsCount / 4) : 4)
  );
  let startBeat: number;
  if (typeof opts.startBeat === 'number') {
    startBeat = Math.max(0, opts.startBeat);
  } else {
    const targetBeat = Math.max(0, Math.round((opts.playheadBeat ?? 0) * 4) / 4);
    const trackClips = prev.clips.filter((c) => c.trackId === drumTrack.id);
    const overlapsTarget = trackClips.some(
      (c) =>
        c.startBeat < targetBeat + resolvedDurationBeats &&
        c.startBeat + c.durationBeats > targetBeat
    );
    startBeat = overlapsTarget
      ? trackClips.reduce((m, c) => Math.max(m, c.startBeat + c.durationBeats), 0)
      : targetBeat;
  }

  const newClip: Clip = {
    id: `clip-pat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    trackId: drumTrack.id,
    name: opts.clipName ?? pat?.name ?? 'Pattern',
    type: 'pattern',
    startBeat,
    durationBeats: resolvedDurationBeats,
    color: drumTrack.color,
    patternId: opts.patternId,
    ...(opts.isAiGenerated ? { isAiGenerated: true } : {}),
    ...(opts.aiBeatGenId ? { aiBeatGenId: opts.aiBeatGenId } : {}),
    ...(typeof opts.aiBeatNumber === 'number' ? { aiBeatNumber: opts.aiBeatNumber } : {}),
  };

  const nextProject: ProjectState = {
    ...prev,
    tracks,
    clips: [...prev.clips, newClip],
    loopEndBeat: Math.max(prev.loopEndBeat, startBeat + resolvedDurationBeats),
    ...(opts.selectCreated
      ? { selectedTrackId: drumTrack.id, selectedClipId: newClip.id }
      : {}),
  };

  return {
    project: nextProject,
    trackId: drumTrack.id,
    clipId: newClip.id,
  };
}

export function summarizeGeneratedBeatTracks(
  beat: GeneratedBeatResult,
  lang: 'en' | 'ar' = 'en'
): { count: number; labels: string[]; text: string } {
  const labels: string[] = [];
  if (beat.config.layers.drums !== false) labels.push('Drums');
  if (beat.tracks.bassNotes.length > 0) labels.push('808 Sub');
  if (beat.tracks.chordNotes.length > 0) labels.push('Keys & Chords');
  if (beat.tracks.melodyNotes.length > 0) labels.push('Lead');
  if (beat.tracks.counterMelodyNotes.length > 0) labels.push('Counter');
  if (beat.tracks.arpeggioNotes.length > 0) labels.push('Arp');

  const count = labels.length;
  const text =
    lang === 'ar'
      ? `${count} مسارات: ${labels.join(', ')}`
      : `${count} tracks: ${labels.join(', ')}`;

  return { count, labels, text };
}

export function applyGeneratedBeatToProject(
  prev: ProjectState,
  beat: GeneratedBeatResult,
  opts?: { replaceExistingPattern?: boolean }
): ProjectState {
  const replaceExisting = opts?.replaceExistingPattern ?? false;
  let nextTracks = prev.tracks.map((t) => ({ ...t }));
  let nextClips = prev.clips.map((c) => ({ ...c }));
  let nextPatterns = prev.patterns.map((p) => ({ ...p }));

  const aiBeatGenId = beat.requestId ?? `ai-beat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
  const maxExistingNum = Math.max(
    0,
    ...nextPatterns.map((p) => p.aiBeatNumber ?? 0),
    ...nextClips.map((c) => c.aiBeatNumber ?? 0)
  );
  const aiBeatNumber = maxExistingNum + 1;
  const labeledPatternName = beat.pattern.name.startsWith('AI Beat ')
    ? beat.pattern.name
    : `AI Beat ${aiBeatNumber} - ${beat.pattern.name}`;

  const taggedPattern = {
    ...beat.pattern,
    id: `pat-ai-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    name: labeledPatternName,
    isAiGenerated: true,
    aiBeatGenId,
    aiBeatNumber,
  };

  if (replaceExisting) {
    // Remove ONLY previously AI-generated clips & AI patterns; preserve user-created clips/audio/patterns
    nextClips = nextClips.filter((c) => c.isAiGenerated !== true);
    nextPatterns = nextPatterns.filter((p) => p.isAiGenerated !== true);
  }

  nextPatterns.push(taggedPattern);
  const activePatternId = taggedPattern.id;

  const beatDurationBeats = Math.max(4, beat.config.bars * 4);
  const aiTrackNames = new Set([
    'ai drums',
    'ai lead melody',
    '808 sub',
    'keys & chords',
    'ai counter melody',
    'ai arpeggio',
  ]);
  const aiTrackInstruments = new Set<InstrumentId>([
    beat.instruments.melody,
    beat.instruments.bass,
    beat.instruments.chords,
    beat.instruments.counter,
    beat.instruments.arp,
  ]);
  const existingAiDrumTrack = nextTracks.find(
    (t) => t.type === 'drum' && (t.isAiGenerated === true || t.name === 'AI Drums')
  );

  let placementStartBeat = 0;
  if (!replaceExisting) {
    const candidateTrackIds = new Set<string>();
    if (existingAiDrumTrack) candidateTrackIds.add(existingAiDrumTrack.id);
    nextTracks.forEach((t) => {
      if (t.type === 'midi' && (aiTrackNames.has(t.name.toLowerCase()) || aiTrackInstruments.has(t.instrument))) {
        candidateTrackIds.add(t.id);
      }
    });
    let maxEndBeat = 0;
    nextClips.forEach((c) => {
      if (candidateTrackIds.has(c.trackId) || c.isAiGenerated) {
        const end = c.startBeat + Math.max(1, c.durationBeats);
        if (end > maxEndBeat) maxEndBeat = end;
      }
    });
    placementStartBeat = maxEndBeat > 0 ? Math.ceil(maxEndBeat / 4) * 4 : 0;
  }

  let selectedTrackId = prev.selectedTrackId;
  let selectedClipId = prev.selectedClipId;

  // Place drums clip onto dedicated AI Drum track via shared "+ Playlist" helper
  if (beat.config.layers.drums !== false) {
    const preDrumState: ProjectState = {
      ...prev,
      tracks: nextTracks,
      clips: nextClips,
      patterns: nextPatterns,
    };
    const drumPlacement = insertPatternClipIntoPlaylist(preDrumState, {
      patternId: activePatternId,
      trackId: existingAiDrumTrack?.id,
      trackName: 'AI Drums',
      clipName: `Drums - AI Beat ${aiBeatNumber}`,
      startBeat: placementStartBeat,
      durationBeats: beatDurationBeats,
      createNewDrumTrack: !existingAiDrumTrack,
      isAiGenerated: true,
      aiBeatGenId,
      aiBeatNumber,
    });
    nextTracks = drumPlacement.project.tracks;
    nextClips = drumPlacement.project.clips;
    if (!selectedClipId) {
      selectedTrackId = drumPlacement.trackId;
      selectedClipId = drumPlacement.clipId;
    }
  }

  const layers: Array<{
    notes: MidiNote[];
    trackName: string;
    instrument: InstrumentId;
    busTarget: BusId;
    color: string;
    selectPrimary?: boolean;
  }> = [
    {
      notes: beat.tracks.melodyNotes,
      trackName: 'AI Lead Melody',
      instrument: beat.instruments.melody,
      busTarget: 'music',
      color: '#14D8C0',
      selectPrimary: true,
    },
    {
      notes: beat.tracks.bassNotes,
      trackName: '808 Sub',
      instrument: beat.instruments.bass,
      busTarget: 'drums',
      color: '#FF6B2B',
    },
    {
      notes: beat.tracks.chordNotes,
      trackName: 'Keys & Chords',
      instrument: beat.instruments.chords,
      busTarget: 'music',
      color: '#A78BFA',
    },
    {
      notes: beat.tracks.counterMelodyNotes,
      trackName: 'AI Counter Melody',
      instrument: beat.instruments.counter,
      busTarget: 'music',
      color: '#38BDF8',
    },
    {
      notes: beat.tracks.arpeggioNotes,
      trackName: 'AI Arpeggio',
      instrument: beat.instruments.arp,
      busTarget: 'music',
      color: '#F472B6',
    },
  ];

  for (const layer of layers) {
    if (!layer.notes || layer.notes.length === 0) continue;
    const res = upsertMidiTrackAndClip(nextTracks, nextClips, {
      trackName: layer.trackName,
      instrument: layer.instrument,
      busTarget: layer.busTarget,
      color: layer.color,
      notes: layer.notes,
      bars: beat.config.bars,
      replaceExisting,
      startBeat: placementStartBeat,
      isAiGenerated: true,
      aiBeatGenId,
      aiBeatNumber,
    });
    nextTracks = res.tracks;
    nextClips = res.clips;
    if (layer.selectPrimary || !selectedClipId) {
      selectedTrackId = res.trackId;
      selectedClipId = res.clipId;
    }
  }

  const applied = normalizeProjectState({
    ...prev,
    bpm: beat.config.bpm,
    swing: typeof beat.config.swing === 'number' ? beat.config.swing : prev.swing,
    genre: beat.config.genre,
    loopEndBeat: Math.max(prev.loopEndBeat, placementStartBeat + beatDurationBeats),
    activePatternId,
    selectedTrackId,
    selectedClipId,
    tracks: nextTracks,
    clips: nextClips,
    patterns: nextPatterns,
    updatedAt: Date.now(),
  });
  return beat.songSeconds
    ? arrangeSong(applied, aiBeatGenId, beat.config.bars, beat.songSeconds)
    : applied;
}

export function applyAiMixReportToProject(
  prev: ProjectState,
  report: AIMixReport
): ProjectState {
  const adjMap = new Map(report.adjustments.map((a) => [a.trackId, a]));

  const tracks = prev.tracks.map((tr) => {
    const adj = adjMap.get(tr.id);
    if (!adj) return tr;
    let nextEffects = tr.effects.slice();

    if (adj.eqPatch) {
      const hasEq = nextEffects.some((e) => e.type === 'parametric-eq');
      if (hasEq) {
        nextEffects = nextEffects.map((e) =>
          e.type === 'parametric-eq' ? { ...e, params: { ...e.params, ...adj.eqPatch } } : e
        );
      } else {
        const eq = createEffectInstance('parametric-eq', 'aimix-eq');
        eq.params = { ...eq.params, ...adj.eqPatch };
        nextEffects.push(eq);
      }
    }

    if (adj.addCompressor && !nextEffects.some((e) => e.type === 'compressor')) {
      const comp = createEffectInstance('compressor', 'aimix-comp');
      comp.params = { ...comp.params, threshold: -18, ratio: 3.5, attack: 12, release: 130, makeup: 2 };
      nextEffects.push(comp);
    }

    return {
      ...tr,
      volume: adj.volume ?? tr.volume,
      pan: adj.pan ?? tr.pan,
      effects: nextEffects,
    };
  });

  return normalizeProjectState({
    ...prev,
    tracks,
    masterEffects: report.masterEffects ?? prev.masterEffects,
    updatedAt: Date.now(),
  });
}

export function applyAiMasterReportToProject(
  prev: ProjectState,
  report: AIMasterReport
): ProjectState {
  return normalizeProjectState({
    ...prev,
    masterVolume: report.masterVolume,
    masterEffects: report.masterEffects.map((fx) => ({
      ...fx,
      params: { ...fx.params },
    })),
    sampleRate: report.recommendedExport.sampleRate,
    bitDepth: report.recommendedExport.bitDepth,
    updatedAt: Date.now(),
  });
}

export function applyAiProposalToProject(
  prev: ProjectState,
  proposal: AIProposal
): ProjectState {
  let next = normalizeProjectState(prev);

  for (const act of proposal.actions) {
    if (act.kind === 'set-bpm') {
      next = { ...next, bpm: act.bpm };
    } else if (act.kind === 'add-beat-arrangement') {
      next = applyGeneratedBeatToProject(next, act.beat, {
        replaceExistingPattern: act.replaceExistingPattern,
      });
    } else if (act.kind === 'add-midi-layer') {
      const res = upsertMidiTrackAndClip(next.tracks, next.clips, {
        trackName: act.trackName,
        instrument: act.instrument,
        busTarget: act.busTarget,
        color: act.color ?? '#38BDF8',
        notes: act.notes,
        bars: 4,
        replaceExisting: false,
      });
      next = {
        ...next,
        tracks: res.tracks,
        clips: res.clips,
        selectedTrackId: res.trackId,
        selectedClipId: res.clipId,
      };
    } else if (act.kind === 'update-track-effects') {
      next = {
        ...next,
        tracks: next.tracks.map((tr) => {
          const matches =
            (act.trackId && tr.id === act.trackId) ||
            tr.name.toLowerCase() === act.trackName.toLowerCase();
          if (!matches) return tr;
          const nextChain = tr.effects.map((e) => ({ ...e, params: { ...e.params } }));
          for (const incoming of act.effects) {
            const existingIdx = nextChain.findIndex((e) => e.type === incoming.type);
            const clone = { ...incoming, params: { ...incoming.params } };
            if (existingIdx >= 0) {
              nextChain[existingIdx] = clone;
            } else {
              nextChain.push(clone);
            }
          }
          return {
            ...tr,
            volume:
              typeof act.volume === 'number'
                ? Math.max(0, Math.min(1.5, act.volume))
                : tr.volume,
            pan:
              typeof act.pan === 'number'
                ? Math.max(-1, Math.min(1, act.pan))
                : tr.pan,
            effects: nextChain,
          };
        }),
      };
    } else if (act.kind === 'update-master-effects') {
      next = {
        ...next,
        masterVolume:
          typeof act.masterVolume === 'number'
            ? Math.max(0, Math.min(1.5, act.masterVolume))
            : next.masterVolume,
        masterEffects: act.effects.map((fx) => ({ ...fx, params: { ...fx.params } })),
      };
    } else if (act.kind === 'update-mixer') {
      next = {
        ...next,
        tracks: next.tracks.map((tr) => {
          const change = act.changes.find(
            (c) =>
              (c.trackId && tr.id === c.trackId) ||
              tr.name.toLowerCase() === c.trackName.toLowerCase()
          );
          if (!change) return tr;
          return {
            ...tr,
            volume:
              typeof change.volume === 'number'
                ? Math.max(0, Math.min(1.5, change.volume))
                : tr.volume,
            pan:
              typeof change.pan === 'number'
                ? Math.max(-1, Math.min(1, change.pan))
                : tr.pan,
            mute: typeof change.mute === 'boolean' ? change.mute : tr.mute,
            solo: typeof change.solo === 'boolean' ? change.solo : tr.solo,
          };
        }),
      };
    }
  }

  return normalizeProjectState({
    ...next,
    updatedAt: Date.now(),
  });
}
