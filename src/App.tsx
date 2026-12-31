import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AudioLines,
  Bot,
  Drum,
  FolderOpen,
  Home,
  Layers,
  Mic,
  MoreHorizontal,
  Music,
  Music2,
  createLucideIcon,
  RotateCw,
  Settings,
  Sliders,
  Smartphone,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { AIAssistantView } from './components/AIAssistantView';
import { AIAudioToolsView } from './components/AIAudioToolsView';
import { AIBeatMakerPanel } from './components/AIBeatMakerPanel';
import { SongStudio } from './components/SongStudio';
import { DashboardTargetTab, DashboardView } from './components/DashboardView';
import { EffectPluginWindow } from './components/EffectPluginWindow';
import { ScreenErrorBoundary } from './components/ErrorBoundary';
import { InsertRackDrawer } from './components/InsertRackDrawer';
import { ProjectsAndExportModal, SoundLibraryView } from './components/LibraryAndProjectsModal';
import { KeyboardShortcutsModal } from './components/KeyboardShortcutsModal';
import { MixerAndFxView } from './components/MixerAndFxView';
import { OfflineIndicator } from './components/PWAInstallButton';
import { PianoRollView } from './components/PianoRollView';
import { PlaylistView } from './components/PlaylistView';
import { SettingsView } from './components/SettingsView';
import { StepSequencerView } from './components/StepSequencerView';
import { EffectsHubView, InstrumentsView, MasteringView } from './components/StudioExtraViews';
import { PendingTempoPrompt, TempoDetectionCard } from './components/TempoDetectionCard';
import { TransportBar } from './components/TransportBar';
import { VocalStudioView } from './components/VocalStudioView';
import { audioEngine } from './core/audioEngine';
import { detectTempoInWorker } from './core/audio/tempoDetectorClient';
import {
  DetectTempoOnImportMode,
  getDetectTempoOnImportMode,
  setDetectTempoOnImportMode,
} from './core/tempoSettings';
import {
  fetchServerAiHealth,
  getAiClientSnapshot,
  subscribeAiClientState,
} from './core/ai/aiClient';
import {
  applyAiMasterReportToProject,
  applyAiMixReportToProject,
  applyAiProposalToProject,
  applyGeneratedBeatToProject,
  insertPatternClipIntoPlaylist,
} from './core/ai/projectApplicator';
import { useAITaskQueue } from './core/ai/taskQueue';
import {
  AIMasterReport,
  AIMixReport,
  AIProposal,
  AIProviderId,
  GeneratedBeatResult,
} from './core/types';
import { mergeSelectedClipsPure, normalizeProjectState } from './core/dsp';
import { shouldAutoStopPunchOut } from './core/schedulerLogic';
import { decodeMidiFile } from './core/midiCodec';
import { quantizeBeat } from './core/musicTheory';
import {
  createBlankProject,
  createProjectFromTemplate,
  DRUM_KITS,
  insertMelodicLoopIntoProject,
  MASTER_PRESETS,
  resolveInstrumentId,
  VOCAL_PRESETS,
} from './core/presets';
import { cloneLaneVoiceSpec } from './core/instruments/drumKitVoices';
import {
  collectReferencedAudioAssetIds,
  convertLegacyAudioAssetToV2,
  deleteProjectFromDb,
  formatStorageErrorMessage,
  loadAllProjectsFromDb,
  loadAudioAssetsByIdsFromDb,
  loadLastProjectFromDb,
  loadProjectRecoverySnapshot,
  loadUserPresetsFromDb,
  requestPersistentStorage,
  saveAudioAssetToDb,
  saveProjectRecoverySnapshot,
  saveProjectToDb,
  saveUserPresetToDb,
  selectLatestProjectState,
  verifyAudioAssetsPersistedInDb,
} from './core/storage';
import {
  applyStudioThemeToDocument,
  persistStudioTheme,
  readStoredTheme,
  StudioTheme,
} from './core/theme';
import {
  AudioAssetRecord,
  BusId,
  CanonicalInstrumentId,
  Clip,
  EffectInstance,
  InstrumentControlSettings,
  Language,
  MidiNote,
  Pattern,
  ProjectState,
  QuantizeGrid,
  Track,
  TrackType,
  UserPresetRecord,
  VocalTake,
} from './core/types';
import {
  requestLandscapeOrientationLock,
  resolveWorkspaceTabRoute,
  shouldShowLandscapeGate,
} from './core/viewportLayout';
import { computeWaveformPeaks } from './core/wavEncoder';
import { useDesktopFileDrop } from './desktop/fileBridge';
import { useDesktopExternalMidi } from './desktop/midiAndAudio';
import { parseProjectBundle } from './desktop/projectBundle';
import {
  isDesktopKeyboardEnvironment,
  useDesktopQwertyPiano,
  useDesktopShortcuts,
} from './desktop/shortcuts';
import { useViewportOrientation } from './hooks/useViewportOrientation';
import { pickMySounds, USE_MY_SOUNDS_KEY } from './components/MySounds';

// Grand piano with keys, matching the app design.
const Piano = createLucideIcon('PianoRoll', [
  ['path', { d: 'M3 19V6a2 2 0 0 1 2-2h7a3 3 0 0 1 3 3v1a2 2 0 0 0 2 2h1a3 3 0 0 1 3 3v7a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z', key: 'body' }],
  ['path', { d: 'M3 14h18', key: 'keybed' }],
  ['path', { d: 'M7.5 14v4', key: 'k1' }],
  ['path', { d: 'M12 14v4', key: 'k2' }],
  ['path', { d: 'M16.5 14v4', key: 'k3' }],
]);

type ActiveTab = 'dashboard' | 'ai-song' | DashboardTargetTab;

function resolveTab(value: string): ActiveTab {
  if (value.replace(/^#\/?/, '').trim().toLowerCase() === 'ai-song') return 'ai-song';
  return resolveWorkspaceTabRoute(value) as ActiveTab;
}

const LANG_STORAGE_KEY = 'carrasco-studio-lang';
const ALLOW_PORTRAIT_KEY = 'carrasco-allow-portrait';
const LAST_TAB_STORAGE_KEY = 'carrasco-active-tab';

function readInitialActiveTab(): ActiveTab {
  try {
    const params = new URLSearchParams(window.location.search);
    const paramTab = params.get('tab');
    if (paramTab) {
      return resolveTab(paramTab);
    }
    if (window.location.hash) {
      return resolveTab(window.location.hash);
    }
    const stored =
      window.localStorage.getItem(LAST_TAB_STORAGE_KEY) ??
      window.localStorage.getItem('carrasco-last-tab');
    if (stored) {
      const resolved = resolveTab(stored);
      if (stored.trim().toLowerCase() === 'samples') {
        window.localStorage.setItem(LAST_TAB_STORAGE_KEY, resolved);
      }
      return resolved;
    }
  } catch {
    // Ignore storage/URL read failures
  }
  return 'playlist';
}

function readInitialLang(): Language {
  try {
    return window.localStorage.getItem(LANG_STORAGE_KEY) === 'ar' ? 'ar' : 'en';
  } catch {
    return 'en';
  }
}

function readInitialAllowPortrait(): boolean {
  try {
    return window.localStorage.getItem(ALLOW_PORTRAIT_KEY) === 'true';
  } catch {
    return false;
  }
}

function sliceAudioChannels(
  asset: AudioAssetRecord,
  startRatio: number,
  endRatio: number
): { channels: Float32Array[]; durationSec: number; peaks: number[] } {
  const len = asset.channels[0]?.length ?? 0;
  const s0 = Math.max(0, Math.min(len - 1, Math.floor(startRatio * len)));
  const s1 = Math.max(s0 + 1, Math.min(len, Math.floor(endRatio * len)));
  const channels = asset.channels.map((ch) => ch.slice(s0, s1));
  const durationSec = (s1 - s0) / Math.max(1, asset.sampleRate);
  const peaks = computeWaveformPeaks(channels[0], 140);
  return { channels, durationSec, peaks };
}

function formatInstrumentLabel(instrumentId: string): string {
  const cleaned = instrumentId
    .split('-')
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join(' ');
  return cleaned || 'Synth';
}

export function App() {
  const [project, setProject] = useState<ProjectState>(() =>
    normalizeProjectState(loadProjectRecoverySnapshot() ?? createBlankProject())
  );
  const [savedProjects, setSavedProjects] = useState<ProjectState[]>([]);
  const [audioAssets, setAudioAssets] = useState<Record<string, AudioAssetRecord>>({});
  const [userPresets, setUserPresets] = useState<UserPresetRecord[]>([]);

  const [historyPast, setHistoryPast] = useState<ProjectState[]>([]);
  const [historyFuture, setHistoryFuture] = useState<ProjectState[]>([]);
  const historyPastRef = useRef<ProjectState[]>(historyPast);
  historyPastRef.current = historyPast;
  const historyFutureRef = useRef<ProjectState[]>(historyFuture);
  historyFutureRef.current = historyFuture;

  const [activeTab, setActiveTab] = useState<ActiveTab>(readInitialActiveTab);
  const [mixerOpenAiOnMount, setMixerOpenAiOnMount] = useState(false);
  const [modalMode, setModalMode] = useState<'projects' | 'export' | null>(null);
  const [openPluginTarget, setOpenPluginTarget] = useState<{
    target: 'track' | 'bus' | 'master';
    trackId: string | null;
    fxId: string;
  } | null>(null);
  const [playlistFxRackTrackId, setPlaylistFxRackTrackId] = useState<string | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [sequencerPlaybackMode, setSequencerPlaybackMode] = useState<'song' | 'pattern'>('song');
  const [isRecording, setIsRecording] = useState(false);
  const [currentBeat, setCurrentBeat] = useState(0);

  const [lang, setLang] = useState<Language>(readInitialLang);
  const [theme, setTheme] = useState<StudioTheme>(() => readStoredTheme());
  const [allowPortrait, setAllowPortrait] = useState<boolean>(readInitialAllowPortrait);
  const [landscapeLockError, setLandscapeLockError] = useState<string>('');
  const [railCollapsed, setRailCollapsed] = useState<boolean>(false);
  const [portraitMoreOpen, setPortraitMoreOpen] = useState<boolean>(false);
  const [aiClientSnap, setAiClientSnap] = useState(() => getAiClientSnapshot());
  const aiProvider: AIProviderId =
    aiClientSnap.settings.mode === 'offline' ? 'local-engine' : 'gemini-free';
  const [toastState, setToastState] = useState<{
    message: string;
    actionLabel?: string;
    onAction?: () => void;
  } | null>(null);
  const [detectTempoMode, setDetectTempoMode] = useState<DetectTempoOnImportMode>(() =>
    getDetectTempoOnImportMode()
  );
  const [pendingTempoPrompt, setPendingTempoPrompt] = useState<PendingTempoPrompt | null>(null);
  const [tapPopoverOpenSignal, setTapPopoverOpenSignal] = useState<number>(0);
  const [storageError, setStorageError] = useState<string>('');
  const [qwertyOctave, setQwertyOctave] = useState<number>(4);
  const [standaloneInstrumentId, setStandaloneInstrumentId] =
    useState<CanonicalInstrumentId>('grand-piano');
  const standaloneInstrumentRef = useRef<CanonicalInstrumentId>(standaloneInstrumentId);
  standaloneInstrumentRef.current = standaloneInstrumentId;
  const lastPianoRollInstrumentRef = useRef<string | null>(null);
  const visitedInstrumentsSincePianoRollRef = useRef<boolean>(false);

  const [shortcutsHelpOpen, setShortcutsHelpOpen] = useState<boolean>(false);
  const [fullKeyboardMode, setFullKeyboardMode] = useState<boolean>(false);
  const [activeKeyPitchesMap, setActiveKeyPitchesMap] = useState<Record<string, number>>({});

  const activeMidiPitches = useMemo(
    () => Array.from(new Set(Object.values(activeKeyPitchesMap))),
    [activeKeyPitchesMap]
  );

  useEffect(() => {
    const onSwUpdate = () => {
      setToastState({
        message:
          lang === 'ar'
            ? '\u064a\u062a\u0648\u0641\u0631 \u062a\u062d\u062f\u064a\u062b \u062c\u062f\u064a\u062f \u0644\u0640 CARRASCO STUDIO.'
            : 'A new CARRASCO STUDIO update is ready.',
        actionLabel: lang === 'ar' ? '\u062a\u062d\u062f\u064a\u062b \u0627\u0644\u0622\u0646' : 'Reload',
        onAction: () => {
          window.location.reload();
        },
      });
    };
    window.addEventListener('carrasco-sw-update', onSwUpdate);
    return () => window.removeEventListener('carrasco-sw-update', onSwUpdate);
  }, [lang]);

  const { tasks: aiTasks, activeTask: activeAiTask, runTask: runAiTask, cancelTask: cancelAiTask } =
    useAITaskQueue();
  const viewport = useViewportOrientation();
  const projectRef = useRef<ProjectState>(project);
  projectRef.current = project;
  const audioAssetsRef = useRef<Record<string, AudioAssetRecord>>(audioAssets);
  audioAssetsRef.current = audioAssets;
  const isPlayingRef = useRef<boolean>(isPlaying);
  isPlayingRef.current = isPlaying;
  const detectTempoModeRef = useRef<DetectTempoOnImportMode>(detectTempoMode);
  detectTempoModeRef.current = detectTempoMode;

  const pendingAssetSavesRef = useRef<Map<string, Promise<void>>>(new Map());
  const dirtyAssetsRef = useRef<Map<string, AudioAssetRecord>>(new Map());
  const inflightHydrationsRef = useRef<Map<string, Promise<void>>>(new Map());
  const startupHydratedRef = useRef<boolean>(false);

  const getDirtyAssetsMap = () => {
    if (!(dirtyAssetsRef.current instanceof Map)) {
      dirtyAssetsRef.current = new Map<string, AudioAssetRecord>();
    }
    return dirtyAssetsRef.current;
  };

  const getPendingSavesMap = () => {
    if (!(pendingAssetSavesRef.current instanceof Map)) {
      pendingAssetSavesRef.current = new Map<string, Promise<void>>();
    }
    return pendingAssetSavesRef.current;
  };

  const recordingTrackIdRef = useRef<string | null>(null);
  const recordingModeRef = useRef<'audio' | 'midi' | null>(null);
  const recordedHeldNotesRef = useRef<
    Map<string, { trackId: string; pitch: number; startBeat: number }>
  >(new Map());
  const isRecordingRef = useRef<boolean>(isRecording);
  isRecordingRef.current = isRecording;

  const showToast = useCallback(
    (msg: string, options?: { actionLabel?: string; onAction?: () => void }) => {
      setToastState(
        msg
          ? {
              message: msg,
              actionLabel: options?.actionLabel,
              onAction: options?.onAction,
            }
          : null
      );
    },
    []
  );

  useEffect(() => {
    if (!toastState) return;
    const id = window.setTimeout(() => setToastState(null), toastState.onAction ? 4500 : 3200);
    return () => window.clearTimeout(id);
  }, [toastState]);

  useEffect(() => {
    applyStudioThemeToDocument(theme);
    persistStudioTheme(theme);
  }, [theme]);

  useEffect(() => {
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch {
      // ignore storage errors
    }
    if (typeof document !== 'undefined') {
      const root = document.documentElement;
      root.lang = lang;
      root.dir = lang === 'ar' ? 'rtl' : 'ltr';
      root.setAttribute('translate', 'no');
    }
  }, [lang]);

  useEffect(() => {
    try {
      window.localStorage.setItem(ALLOW_PORTRAIT_KEY, String(allowPortrait));
    } catch {
      // ignore
    }
    if (allowPortrait) {
      setLandscapeLockError('');
    }
  }, [allowPortrait]);

  useEffect(() => {
    void fetchServerAiHealth();
    return subscribeAiClientState(() => {
      setAiClientSnap(getAiClientSnapshot());
    });
  }, []);

  const persistAudioAsset = useCallback(
    (asset: AudioAssetRecord): Promise<void> => {
      const dirtyMap = getDirtyAssetsMap();
      const pendingMap = getPendingSavesMap();
      dirtyMap.set(asset.id, asset);
      const task = (async () => {
        try {
          await saveAudioAssetToDb(asset);
          dirtyMap.delete(asset.id);
          setStorageError('');
        } catch (err) {
          const msg = formatStorageErrorMessage(err);
          setStorageError(msg);
          showToast(msg);
          throw new Error(msg);
        } finally {
          pendingMap.delete(asset.id);
        }
      })();
      pendingMap.set(asset.id, task);
      return task;
    },
    [showToast]
  );

  const hydrateProjectAudioAssets = useCallback(
    async (targetProject: ProjectState): Promise<void> => {
      const ids = collectReferencedAudioAssetIds(targetProject);
      if (ids.length === 0) return;

      const waitList: Promise<void>[] = [];
      const toFetchIds: string[] = [];

      for (const id of ids) {
        const existingInflight = inflightHydrationsRef.current.get(id);
        if (existingInflight) {
          waitList.push(existingInflight);
          continue;
        }
        const cur = audioAssetsRef.current[id];
        if (cur && cur.channels && cur.channels.length > 0 && cur.channels[0].length > 0) {
          if (!audioEngine.hasAudioAsset(id)) {
            await audioEngine.loadAudioAsset(cur);
          }
          continue;
        }
        toFetchIds.push(id);
      }

      if (toFetchIds.length > 0) {
        const batchPromise = (async () => {
          setAudioAssets((prev) => {
            const next = { ...prev };
            for (const id of toFetchIds) {
              if (!next[id]) {
                next[id] = {
                  id,
                  name: 'Audio',
                  sampleRate: 48000,
                  channels: [],
                  durationSec: 0,
                  peaks: [],
                  createdAt: Date.now(),
                  status: 'loading',
                };
              } else if (next[id].status !== 'ready') {
                next[id] = { ...next[id], status: 'loading' };
              }
            }
            return next;
          });

          try {
            const { assets, missingIds, legacyAssets, errors } =
              await loadAudioAssetsByIdsFromDb(toFetchIds);

            setAudioAssets((prev) => {
              const next = { ...prev };
              for (const asset of assets) {
                next[asset.id] = asset;
              }
              for (const missId of missingIds) {
                next[missId] = {
                  id: missId,
                  name: 'Missing audio',
                  sampleRate: 48000,
                  channels: [],
                  durationSec: 0,
                  peaks: [],
                  createdAt: Date.now(),
                  status: 'missing',
                  errorMessage: 'Audio binary was not found in offline storage.',
                };
              }
              for (const errEntry of errors) {
                next[errEntry.id] = {
                  id: errEntry.id,
                  name: 'Error loading audio',
                  sampleRate: 48000,
                  channels: [],
                  durationSec: 0,
                  peaks: [],
                  createdAt: Date.now(),
                  status: 'error',
                  errorMessage: errEntry.error,
                };
              }
              return next;
            });

            if (errors.length > 0) {
              setStorageError(`Audio read error: ${errors[0].error}`);
            }

            for (const asset of assets) {
              try {
                if (asset.storageVersion === 1 && asset.channels.length > 0) {
                  await audioEngine.loadAudioAsset(asset);
                } else {
                  const hydrated = await audioEngine.decodeStoredAudioAsset(asset);
                  setAudioAssets((prev) => ({ ...prev, [hydrated.id]: hydrated }));
                }
              } catch (decodeErr) {
                const msg =
                  decodeErr instanceof Error
                    ? decodeErr.message
                    : `Failed to decode audio asset ${asset.name}`;
                setStorageError(msg);
                setAudioAssets((prev) => ({
                  ...prev,
                  [asset.id]: {
                    ...asset,
                    status: 'error',
                    errorMessage: msg,
                  },
                }));
              }
            }

            for (const legacy of legacyAssets) {
              if (legacy.channels && legacy.channels.length > 0 && legacy.channels[0].length > 0) {
                convertLegacyAudioAssetToV2(legacy)
                  .then((persistedBytes) => {
                    setAudioAssets((prev) => {
                      const existing = prev[legacy.id];
                      if (!existing) return prev;
                      return {
                        ...prev,
                        [legacy.id]: {
                          ...existing,
                          storageVersion: 2,
                          encodedByteLength: persistedBytes,
                        },
                      };
                    });
                  })
                  .catch((convErr) => {
                    setStorageError(
                      formatStorageErrorMessage(convErr, 'Legacy audio migration failed')
                    );
                  });
              }
            }
          } catch (loadErr) {
            const msg = formatStorageErrorMessage(loadErr, 'Failed loading project audio');
            setStorageError(msg);
            showToast(msg);
            setAudioAssets((prev) => {
              const next = { ...prev };
              for (const id of toFetchIds) {
                if (next[id] && next[id].status === 'loading') {
                  next[id] = { ...next[id], status: 'error', errorMessage: msg };
                }
              }
              return next;
            });
          } finally {
            for (const id of toFetchIds) {
              inflightHydrationsRef.current.delete(id);
            }
          }
        })();

        for (const id of toFetchIds) {
          inflightHydrationsRef.current.set(id, batchPromise);
        }
        waitList.push(batchPromise);
      }

      if (waitList.length > 0) {
        await Promise.all(waitList);
      }
    },
    [showToast]
  );

  const flushProjectRecovery = useCallback(() => {
    const cur = projectRef.current;
    saveProjectRecoverySnapshot(cur);
    saveProjectToDb(cur).catch((err) => {
      setStorageError(formatStorageErrorMessage(err, 'Project flush failed'));
    });
    const dirtyMap = getDirtyAssetsMap();
    const pendingMap = getPendingSavesMap();
    for (const asset of dirtyMap.values()) {
      if (!pendingMap.has(asset.id)) {
        persistAudioAsset(asset).catch(() => {});
      }
    }
  }, [persistAudioAsset]);

  useEffect(() => {
    window.__CARRASCO_FLUSH_PROJECT__ = flushProjectRecovery;
    const onUnload = () => flushProjectRecovery();
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushProjectRecovery();
    };
    window.addEventListener('beforeunload', onUnload);
    window.addEventListener('pagehide', onUnload);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      if (window.__CARRASCO_FLUSH_PROJECT__ === flushProjectRecovery) {
        delete window.__CARRASCO_FLUSH_PROJECT__;
      }
      window.removeEventListener('beforeunload', onUnload);
      window.removeEventListener('pagehide', onUnload);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [flushProjectRecovery]);

  useEffect(() => {
    audioEngine.registerProjectGetter(
      () => projectRef.current,
      (beat) => {
        if (!isPlayingRef.current) setCurrentBeat(beat);
      }
    );
    audioEngine.registerAssetHydrator(hydrateProjectAudioAssets);

    let active = true;
    (async () => {
      void requestPersistentStorage();
      let lastProj: ProjectState | null = null;
      let allProjs: ProjectState[] = [];
      try {
        [lastProj, allProjs] = await Promise.all([
          loadLastProjectFromDb(),
          loadAllProjectsFromDb(),
        ]);
      } catch (err) {
        if (active) {
          setStorageError(
            formatStorageErrorMessage(err, 'Could not read saved projects from offline storage')
          );
        }
      }
      if (!active) return;
      if (allProjs.length > 0) setSavedProjects(allProjs.map((p) => normalizeProjectState(p)));

      try {
        const allPresets = await loadUserPresetsFromDb();
        if (active) setUserPresets(allPresets);
      } catch (err) {
        if (active) {
          setStorageError((prev) =>
            prev || formatStorageErrorMessage(err, 'Could not read user presets')
          );
        }
      }
      if (!active) return;

      const userEditedEarly = startupHydratedRef.current;
      startupHydratedRef.current = true;
      const recoveredRaw = userEditedEarly
        ? null
        : selectLatestProjectState(lastProj, loadProjectRecoverySnapshot());
      const targetProj = recoveredRaw ? normalizeProjectState(recoveredRaw) : projectRef.current;
      if (recoveredRaw) {
        saveProjectRecoverySnapshot(targetProj);
        setProject(targetProj);
      } else {
        saveProjectRecoverySnapshot(targetProj);
        saveProjectToDb(targetProj)
          .then(() => loadAllProjectsFromDb())
          .then((list) => {
            if (active) setSavedProjects(list.map((p) => normalizeProjectState(p)));
          })
          .catch((err) => {
            if (active) setStorageError(formatStorageErrorMessage(err, 'Auto-save failed'));
          });
      }
      await hydrateProjectAudioAssets(targetProj);
    })();

    return () => {
      active = false;
    };
  }, [hydrateProjectAudioAssets]);

  useEffect(() => {
    audioEngine.rebuildGraph(project);
    audioEngine.updateMixerLevels(project);
    if (!startupHydratedRef.current) return;

    saveProjectRecoverySnapshot(project);
    const timer = window.setTimeout(() => {
      saveProjectToDb(project)
        .then(() => loadAllProjectsFromDb())
        .then((list) => setSavedProjects(list.map((p) => normalizeProjectState(p))))
        .catch((err) => {
          setStorageError(formatStorageErrorMessage(err, 'Auto-save failed'));
        });
    }, 600);

    return () => window.clearTimeout(timer);
  }, [project]);

  useEffect(() => {
    if (activeTab !== 'sequencer') {
      setSequencerPlaybackMode('song');
      audioEngine.setPatternAudition(null);
      return;
    }
    if (sequencerPlaybackMode === 'pattern') {
      const patId =
        project.patterns.find((p) => p.id === project.activePatternId)?.id ??
        project.patterns[0]?.id ??
        null;
      audioEngine.setPatternAudition(patId);
    } else {
      audioEngine.setPatternAudition(null);
    }
  }, [activeTab, sequencerPlaybackMode, project.activePatternId, project.patterns]);

  const commitProject = useCallback(
    (updater: ProjectState | ((prev: ProjectState) => ProjectState), recordHistory = true) => {
      startupHydratedRef.current = true;
      const prev = projectRef.current;
      const rawNext = typeof updater === 'function' ? updater(prev) : updater;
      const next = normalizeProjectState({ ...rawNext, updatedAt: Date.now() });
      projectRef.current = next;
      setProject(next);
      if (recordHistory) {
        const nextPast = [...historyPastRef.current.slice(-39), prev];
        historyPastRef.current = nextPast;
        setHistoryPast(nextPast);
        historyFutureRef.current = [];
        setHistoryFuture([]);
      }
    },
    []
  );

  const handleUndo = useCallback(() => {
    const past = historyPastRef.current;
    if (past.length === 0) return;
    const previous = past[past.length - 1];
    const nextPast = past.slice(0, -1);
    const nextFuture = [projectRef.current, ...historyFutureRef.current.slice(0, 39)];
    const restored = normalizeProjectState(previous);
    historyPastRef.current = nextPast;
    historyFutureRef.current = nextFuture;
    projectRef.current = restored;
    setHistoryPast(nextPast);
    setHistoryFuture(nextFuture);
    setProject(restored);
  }, []);

  const handleRedo = useCallback(() => {
    const fut = historyFutureRef.current;
    if (fut.length === 0) return;
    const next = fut[0];
    const nextFuture = fut.slice(1);
    const nextPast = [...historyPastRef.current.slice(-39), projectRef.current];
    const restored = normalizeProjectState(next);
    historyPastRef.current = nextPast;
    historyFutureRef.current = nextFuture;
    projectRef.current = restored;
    setHistoryFuture(nextFuture);
    setHistoryPast(nextPast);
    setProject(restored);
  }, []);

  const ensureAllAssetsLoaded = useCallback(async () => {
    await hydrateProjectAudioAssets(projectRef.current);
    const entries = Object.values(audioAssetsRef.current);
    for (const asset of entries) {
      if (asset.status === 'ready' && !audioEngine.hasAudioAsset(asset.id)) {
        await audioEngine.loadAudioAsset(asset);
      }
    }
  }, [hydrateProjectAudioAssets]);

  const handleTogglePlay = useCallback(async () => {
    if (isPlaying) {
      audioEngine.pausePlayback();
      setCurrentBeat(audioEngine.getPlayheadBeat());
      setIsPlaying(false);
      return;
    }
    await ensureAllAssetsLoaded();
    await audioEngine.startPlayback(currentBeat);
    setIsPlaying(true);
  }, [isPlaying, ensureAllAssetsLoaded, currentBeat]);

  const commitRecordedMidiNotes = useCallback(
    (entries: Array<{ trackId: string; pitch: number; startBeat: number }>) => {
      if (entries.length === 0) return;
      const endBeatNow = audioEngine.getPlayheadBeat();

      commitProject((prev) => {
        let nextClips = [...prev.clips];
        let nextSelectedTrackId = prev.selectedTrackId;
        let nextSelectedClipId = prev.selectedClipId;

        for (const entry of entries) {
          const track = prev.tracks.find((tr) => tr.id === entry.trackId);
          if (!track) continue;

          let targetClip =
            nextClips.find(
              (c) => c.trackId === track.id && c.type === 'midi' && c.id === nextSelectedClipId
            ) ?? nextClips.find((c) => c.trackId === track.id && c.type === 'midi');

          if (!targetClip) {
            const newClip: Clip = {
              id: `clip-midi-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
              trackId: track.id,
              name: `${track.name} Rec`,
              type: 'midi',
              startBeat: 0,
              durationBeats: 8,
              color: track.color,
              notes: [],
            };
            nextClips = [...nextClips, newClip];
            targetClip = newClip;
          }

          const rawRelStart = Math.max(0, entry.startBeat - targetClip.startBeat);
          const relStart = prev.snapToGrid
            ? quantizeBeat(rawRelStart, prev.quantize)
            : Math.max(0, Number(rawRelStart.toFixed(3)));
          const rawDur = Math.max(0.25, endBeatNow - entry.startBeat);
          const durBeats = prev.snapToGrid
            ? Math.max(0.25, quantizeBeat(rawDur, prev.quantize))
            : Math.max(0.25, Number(rawDur.toFixed(3)));

          const newNote: MidiNote = {
            id: `note-rec-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            pitch: entry.pitch,
            startBeat: relStart,
            durationBeats: durBeats,
            velocity: 108,
          };

          const neededDuration = Math.max(
            targetClip.durationBeats,
            Math.ceil((relStart + durBeats) / 4) * 4
          );

          nextClips = nextClips.map((c) =>
            c.id !== targetClip!.id
              ? c
              : {
                  ...c,
                  durationBeats: neededDuration,
                  notes: [...(c.notes ?? []), newNote],
                }
          );
          nextSelectedTrackId = track.id;
          nextSelectedClipId = targetClip.id;
        }

        return {
          ...prev,
          clips: nextClips,
          selectedTrackId: nextSelectedTrackId,
          selectedClipId: nextSelectedClipId,
        };
      });
    },
    [commitProject]
  );

  const flushHeldRecordedMidiNotes = useCallback(() => {
    if (recordedHeldNotesRef.current.size === 0) return;
    const pending = Array.from(recordedHeldNotesRef.current.values());
    recordedHeldNotesRef.current.clear();
    commitRecordedMidiNotes(pending);
  }, [commitRecordedMidiNotes]);

  const handleStop = useCallback(() => {
    audioEngine.stopAllLiveNotes();
    setActiveKeyPitchesMap({});

    if (isRecording && recordingModeRef.current === 'midi') {
      flushHeldRecordedMidiNotes();
      recordingModeRef.current = null;
      recordingTrackIdRef.current = null;
      setIsRecording(false);
    } else if (isRecording && recordingTrackIdRef.current) {
      const trId = recordingTrackIdRef.current;
      const recordedAsset = audioEngine.stopRecording(`Vocal Take`);
      recordingModeRef.current = null;
      recordingTrackIdRef.current = null;
      setIsRecording(false);
      if (recordedAsset) {
        setAudioAssets((prev) => ({ ...prev, [recordedAsset.id]: recordedAsset }));
        persistAudioAsset(recordedAsset).catch(() => {});
        const beatDuration = Math.max(1, (recordedAsset.durationSec * projectRef.current.bpm) / 60);
        const startBeat = audioEngine.getRecordStartBeat();
        const take: VocalTake = {
          id: `tk-${Date.now().toString(36)}`,
          name: recordedAsset.name,
          createdAt: Date.now(),
          durationSec: recordedAsset.durationSec,
          startBeat,
          audioAssetId: recordedAsset.id,
          waveformPeaks: recordedAsset.peaks,
        };
        const parentTrack = projectRef.current.tracks.find((tr) => tr.id === trId);
        const clip: Clip = {
          id: `clip-rec-${Date.now().toString(36)}`,
          trackId: trId,
          name: take.name,
          type: 'audio',
          startBeat,
          durationBeats: beatDuration,
          color: parentTrack?.color ?? '#BE3AFC',
          audioAssetId: recordedAsset.id,
          waveformPeaks: recordedAsset.peaks,
        };
        commitProject((prev) => ({
          ...prev,
          tracks: prev.tracks.map((tr) =>
            tr.id === trId ? { ...tr, takes: [...tr.takes, take] } : tr
          ),
          clips: [...prev.clips, clip],
          selectedTrackId: trId,
          selectedClipId: clip.id,
        }));
      }
    }
    audioEngine.stopPlayback();
    setIsPlaying(false);
    setCurrentBeat(0);
  }, [isRecording, commitProject, flushHeldRecordedMidiNotes, persistAudioAsset]);

  const handleStartVocalRecord = useCallback(
    async (
      trackId: string,
      monitorFxTrackId?: string | null,
      deviceId?: string
    ): Promise<{ ok: boolean; error?: string }> => {
      const targetTrack =
        projectRef.current.tracks.find((tr) => tr.id === trackId) ??
        projectRef.current.tracks.find((tr) => tr.type === 'audio') ??
        projectRef.current.tracks[0];
      if (!targetTrack) return { ok: false, error: 'No track selected for recording.' };
      await ensureAllAssetsLoaded();
      const startBeat = projectRef.current.punchEnabled
        ? projectRef.current.punchInBeat
        : isPlayingRef.current
          ? audioEngine.getPlayheadBeat()
          : currentBeat;
      const res = await audioEngine.startRecording(
        targetTrack.inputGain,
        targetTrack.directMonitor,
        startBeat,
        monitorFxTrackId === undefined ? targetTrack.id : monitorFxTrackId,
        deviceId
      );
      if (res.ok) {
        recordingModeRef.current = 'audio';
        recordingTrackIdRef.current = targetTrack.id;
        setIsRecording(true);
        if (!isPlaying) {
          await audioEngine.startPlayback(startBeat);
          setIsPlaying(true);
        }
      }
      return res;
    },
    [currentBeat, ensureAllAssetsLoaded, isPlaying]
  );

  const handleStopVocalRecord = useCallback(
    (trackId: string) => {
      const takeIdx =
        (projectRef.current.tracks.find((t) => t.id === trackId)?.takes.length ?? 0) + 1;
      const recordedAsset = audioEngine.stopRecording(`Take ${takeIdx}`);
      recordingModeRef.current = null;
      recordingTrackIdRef.current = null;
      setIsRecording(false);
      if (!recordedAsset) return;

      setAudioAssets((prev) => ({ ...prev, [recordedAsset.id]: recordedAsset }));
      persistAudioAsset(recordedAsset).catch(() => {});
      audioEngine.loadAudioAsset(recordedAsset).catch((err) => {
        setStorageError(formatStorageErrorMessage(err, 'Audio buffer load failed'));
      });

      const startBeat = audioEngine.getRecordStartBeat();
      const durationBeats = Math.max(1, (recordedAsset.durationSec * projectRef.current.bpm) / 60);
      const take: VocalTake = {
        id: `tk-${Date.now().toString(36)}`,
        name: recordedAsset.name,
        createdAt: Date.now(),
        durationSec: recordedAsset.durationSec,
        startBeat,
        audioAssetId: recordedAsset.id,
        waveformPeaks: recordedAsset.peaks,
      };
      const parentTrack = projectRef.current.tracks.find((tr) => tr.id === trackId);
      const clip: Clip = {
        id: `clip-rec-${Date.now().toString(36)}`,
        trackId,
        name: take.name,
        type: 'audio',
        startBeat,
        durationBeats,
        color: parentTrack?.color ?? '#BE3AFC',
        audioAssetId: recordedAsset.id,
        waveformPeaks: recordedAsset.peaks,
      };
      commitProject((prev) => ({
        ...prev,
        tracks: prev.tracks.map((tr) =>
          tr.id === trackId ? { ...tr, takes: [...tr.takes, take] } : tr
        ),
        clips: [...prev.clips, clip],
        selectedTrackId: trackId,
        selectedClipId: clip.id,
      }));
    },
    [commitProject, persistAudioAsset]
  );

  useEffect(() => {
    if (!isRecording || !project.punchEnabled || project.punchOutBeat <= project.punchInBeat) {
      return;
    }
    const id = window.setInterval(() => {
      if (
        recordingTrackIdRef.current &&
        shouldAutoStopPunchOut(
          isRecording,
          recordingModeRef.current,
          project.punchEnabled,
          project.punchInBeat,
          project.punchOutBeat,
          audioEngine.getPlayheadBeat()
        )
      ) {
        handleStopVocalRecord(recordingTrackIdRef.current);
      }
    }, 50);
    return () => window.clearInterval(id);
  }, [
    isRecording,
    project.punchEnabled,
    project.punchInBeat,
    project.punchOutBeat,
    handleStopVocalRecord,
  ]);

  const handleToggleTransportRecord = useCallback(async () => {
    if (isRecording) {
      if (recordingModeRef.current === 'midi') {
        flushHeldRecordedMidiNotes();
        recordingModeRef.current = null;
        recordingTrackIdRef.current = null;
        setIsRecording(false);
        return;
      }
      const fallbackTrackId =
        recordingTrackIdRef.current ??
        projectRef.current.tracks.find((tr) => tr.type === 'audio')?.id ??
        projectRef.current.tracks[0]?.id;
      if (fallbackTrackId) handleStopVocalRecord(fallbackTrackId);
      return;
    }

    const selectedTrack = projectRef.current.tracks.find(
      (tr) => tr.id === projectRef.current.selectedTrackId
    );
    const shouldRecordMidi =
      activeTab === 'pianoroll' ||
      activeTab === 'instruments' ||
      (selectedTrack?.type === 'midi' && activeTab !== 'vocals');

    if (shouldRecordMidi) {
      const midiTrack =
        (selectedTrack?.type === 'midi' ? selectedTrack : undefined) ??
        projectRef.current.tracks.find((tr) => tr.type === 'midi') ??
        projectRef.current.tracks[0];
      if (midiTrack) {
        recordingModeRef.current = 'midi';
        recordingTrackIdRef.current = midiTrack.id;
        recordedHeldNotesRef.current.clear();
        setIsRecording(true);
        if (!isPlaying) {
          await ensureAllAssetsLoaded();
          await audioEngine.startPlayback(currentBeat);
          setIsPlaying(true);
        }
        return;
      }
    }

    const audioTrack =
      projectRef.current.tracks.find(
        (tr) => tr.id === projectRef.current.selectedTrackId && tr.type === 'audio'
      ) ??
      projectRef.current.tracks.find((tr) => tr.armed) ??
      projectRef.current.tracks.find((tr) => tr.type === 'audio') ??
      projectRef.current.tracks[0];
    if (!audioTrack) return;

    const res = await handleStartVocalRecord(audioTrack.id, audioTrack.id);
    if (!res.ok) {
      showToast(res.error ?? 'Microphone unavailable');
      setActiveTab('vocals');
    }
  }, [
    isRecording,
    isPlaying,
    activeTab,
    currentBeat,
    ensureAllAssetsLoaded,
    flushHeldRecordedMidiNotes,
    handleStartVocalRecord,
    handleStopVocalRecord,
    showToast,
  ]);

  const handleUpdateTrack = useCallback(
    (trackId: string, patch: Partial<Track>) => {
      if (patch.instrument !== undefined) {
        audioEngine.stopNonPreviewLiveNotes();
      }
      commitProject((prev) => ({
        ...prev,
        tracks: prev.tracks.map((tr) => (tr.id === trackId ? { ...tr, ...patch } : tr)),
      }));
    },
    [commitProject]
  );

  const handleUpdateInstrumentSettings = useCallback(
    (instrumentId: CanonicalInstrumentId, settings: InstrumentControlSettings | undefined) => {
      commitProject((prev) => {
        const nextMap = { ...(prev.instrumentSettings ?? {}) };
        if (settings === undefined) delete nextMap[instrumentId];
        else nextMap[instrumentId] = settings;
        return {
          ...prev,
          instrumentSettings: Object.keys(nextMap).length > 0 ? nextMap : undefined,
        };
      }, false);
    },
    [commitProject]
  );

  const handleAddTrack = useCallback(
    (type: TrackType) => {
      const id = `trk-${Date.now().toString(36)}`;
      const count = projectRef.current.tracks.filter((t) => t.type === type).length + 1;
      const colorMap: Record<TrackType, string> = {
        audio: '#BE3AFC',
        midi: '#21ED5C',
        drum: '#FB7628',
        automation: '#01E4F2',
      };
      const nameMap: Record<TrackType, string> = {
        audio: `Audio ${count}`,
        midi: `Synth ${count}`,
        drum: `Drums ${count}`,
        automation: `Auto ${count}`,
      };
      const newTrack: Track = {
        id,
        name: nameMap[type],
        type,
        color: colorMap[type],
        instrument: type === 'drum' ? 'drum-kit' : 'grand-piano',
        volume: 1.0,
        pan: 0,
        mute: false,
        solo: false,
        armed: type === 'audio',
        inputGain: 1.0,
        directMonitor: false,
        sendReverb: 0,
        sendDelay: 0,
        busTarget: type === 'drum' ? 'drums' : type === 'audio' ? 'vocals' : 'music',
        effects: [],
        takes: [],
        compRegions: [],
      };
      commitProject((prev) => ({
        ...prev,
        tracks: [...prev.tracks, newTrack],
        selectedTrackId: id,
      }));
    },
    [commitProject]
  );

  const handleDeleteTrack = useCallback(
    (trackId: string) => {
      commitProject((prev) => {
        const tracks = prev.tracks.filter((tr) => tr.id !== trackId);
        const clips = prev.clips.filter((cl) => cl.trackId !== trackId);
        return {
          ...prev,
          tracks,
          clips,
          selectedTrackId:
            prev.selectedTrackId === trackId ? tracks[0]?.id ?? '' : prev.selectedTrackId,
          selectedClipId: clips.some((c) => c.id === prev.selectedClipId)
            ? prev.selectedClipId
            : null,
        };
      });
    },
    [commitProject]
  );

  const handleAddClip = useCallback(
    (trackId: string, startBeat: number) => {
      const tr = projectRef.current.tracks.find((t) => t.id === trackId);
      if (!tr) return;
      const clipId = `clip-${Date.now().toString(36)}`;
      const newClip: Clip =
        tr.type === 'drum'
          ? {
              id: clipId,
              trackId,
              name:
                projectRef.current.patterns.find((p) => p.id === projectRef.current.activePatternId)
                  ?.name ?? 'Pattern',
              type: 'pattern',
              startBeat,
              durationBeats: 4,
              color: tr.color,
              patternId: projectRef.current.activePatternId,
            }
          : tr.type === 'automation'
          ? {
              id: clipId,
              trackId,
              name: 'Volume Automation',
              type: 'automation',
              startBeat,
              durationBeats: 4,
              color: tr.color,
              automationTarget: 'volume',
              automationPoints: [
                { id: `ap-${Date.now()}-1`, beat: 0, value: 0.8 },
                { id: `ap-${Date.now()}-2`, beat: 4, value: 0.8 },
              ],
            }
          : {
              id: clipId,
              trackId,
              name: `${tr.name} Clip`,
              type: 'midi',
              startBeat,
              durationBeats: 4,
              color: tr.color,
              notes: [],
            };
      commitProject((prev) => ({
        ...prev,
        clips: [...prev.clips, newClip],
        selectedTrackId: trackId,
        selectedClipId: clipId,
      }));
    },
    [commitProject]
  );

  const handleUpdateClip = useCallback(
    (clipId: string, patch: Partial<Clip>) => {
      commitProject((prev) => ({
        ...prev,
        clips: prev.clips.map((c) => (c.id === clipId ? { ...c, ...patch } : c)),
      }));
    },
    [commitProject]
  );

  const handleDuplicateClip = useCallback(
    (clipId: string) => {
      const src = projectRef.current.clips.find((c) => c.id === clipId);
      if (!src) return;
      const copy: Clip = {
        ...src,
        id: `clip-${Date.now().toString(36)}`,
        startBeat: src.startBeat + src.durationBeats,
        notes: src.notes?.map((n) => ({ ...n, id: `${n.id}-dup` })),
        automationPoints: src.automationPoints?.map((p) => ({ ...p, id: `${p.id}-dup` })),
      };
      commitProject((prev) => ({
        ...prev,
        clips: [...prev.clips, copy],
        selectedClipId: copy.id,
      }));
    },
    [commitProject]
  );

  const handlePasteClip = useCallback(
    (clip: Clip, targetTrackId: string, atBeat: number) => {
      const copy: Clip = {
        ...clip,
        id: `clip-${Date.now().toString(36)}`,
        trackId: targetTrackId,
        startBeat: Math.max(0, atBeat),
        notes: clip.notes?.map((n, idx) => ({ ...n, id: `n-p-${Date.now()}-${idx}` })),
        automationPoints: clip.automationPoints?.map((p, idx) => ({
          ...p,
          id: `ap-p-${Date.now()}-${idx}`,
        })),
      };
      commitProject((prev) => ({
        ...prev,
        clips: [...prev.clips, copy],
        selectedTrackId: targetTrackId,
        selectedClipId: copy.id,
      }));
    },
    [commitProject]
  );

  const handleDeleteClip = useCallback(
    (clipId: string) => {
      commitProject((prev) => ({
        ...prev,
        clips: prev.clips.filter((c) => c.id !== clipId),
        selectedClipId: prev.selectedClipId === clipId ? null : prev.selectedClipId,
      }));
    },
    [commitProject]
  );

  const handleSplitClip = useCallback(
    (clipId: string, atBeat: number) => {
      commitProject((prev) => {
        const clip = prev.clips.find((c) => c.id === clipId);
        if (!clip) return prev;
        const offset = atBeat - clip.startBeat;
        if (offset <= 0.125 || offset >= clip.durationBeats - 0.125) return prev;

        const splitOffsetSec = clip.type === 'audio' ? offset * (60 / Math.max(20, prev.bpm)) : 0;
        const left: Clip = {
          ...clip,
          durationBeats: offset,
          notes: clip.notes
            ?.filter((n) => n.startBeat < offset)
            .map((n) => ({
              ...n,
              durationBeats: Math.min(n.durationBeats, offset - n.startBeat),
            })),
        };
        const right: Clip = {
          ...clip,
          id: `clip-${Date.now().toString(36)}-r`,
          startBeat: clip.startBeat + offset,
          durationBeats: clip.durationBeats - offset,
          ...(clip.type === 'audio'
            ? { audioStartOffsetSec: (clip.audioStartOffsetSec ?? 0) + splitOffsetSec }
            : {}),
          notes: clip.notes
            ?.filter((n) => n.startBeat + n.durationBeats > offset)
            .map((n) => {
              const s = Math.max(0, n.startBeat - offset);
              const e = Math.max(s + 0.125, n.startBeat + n.durationBeats - offset);
              return { ...n, id: `${n.id}-r`, startBeat: s, durationBeats: e - s };
            }),
        };
        return {
          ...prev,
          clips: prev.clips.flatMap((c) => (c.id === clipId ? [left, right] : [c])),
          selectedClipId: right.id,
        };
      });
    },
    [commitProject]
  );

  const handleMergeClips = useCallback(
    (clipIds: Set<string>) => {
      commitProject((prev) => ({
        ...prev,
        clips: mergeSelectedClipsPure(prev.clips, clipIds),
      }));
    },
    [commitProject]
  );

  const handleOpenClipEditor = useCallback(
    (clip: Clip) => {
      commitProject(
        (prev) => ({
          ...prev,
          selectedTrackId: clip.trackId,
          selectedClipId: clip.id,
          activePatternId: clip.patternId ?? prev.activePatternId,
        }),
        false
      );
      if (clip.type === 'pattern') setActiveTab('sequencer');
      else if (clip.type === 'midi') setActiveTab('pianoroll');
      else if (clip.type === 'audio') setActiveTab('vocals');
    },
    [commitProject]
  );

  const [selectAllRequested, setSelectAllRequested] = useState(false);

  const handleNewPatternClip = useCallback(
    (startBeat: number) => {
      const proj = projectRef.current;
      const selected = proj.tracks.find((t) => t.id === proj.selectedTrackId);
      const stamp = Date.now().toString(36);
      const clipId = `clip-${stamp}`;
      const target =
        selected && (selected.type === 'midi' || selected.type === 'drum')
          ? selected
          : proj.tracks.find((t) => t.type === 'drum');
      const drumTrack: Track = {
        id: `trk-drum-${stamp}`,
        name: 'Drums',
        type: 'drum',
        color: '#FB7628',
        instrument: 'drum-kit',
        volume: 1.0,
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
      };
      const track = target ?? drumTrack;

      // Start at the playhead; if that spot is taken, append after the track's last clip.
      const onTrack = proj.clips.filter((c) => c.trackId === track.id);
      const taken = onTrack.some(
        (c) => startBeat < c.startBeat + c.durationBeats && startBeat + 4 > c.startBeat
      );
      const at = taken ? Math.max(...onTrack.map((c) => c.startBeat + c.durationBeats)) : startBeat;
      const base = { id: clipId, trackId: track.id, startBeat: at, durationBeats: 4, color: track.color };

      let newPattern: Pattern | null = null;
      let clip: Clip;
      if (track.type === 'midi') {
        const n = proj.clips.filter((c) => c.type === 'midi').length + 1;
        clip = { ...base, name: `Pattern ${n}`, type: 'midi', notes: [] };
      } else {
        const cur = proj.patterns.find((p) => p.id === proj.activePatternId) ?? proj.patterns[0];
        newPattern = {
          id: `pat-${stamp}`,
          name: `Pattern ${proj.patterns.length + 1}`,
          stepsCount: 16,
          kitId: cur?.kitId ?? DRUM_KITS[0].id,
          kitVoiceVersion: cur?.kitVoiceVersion ?? DRUM_KITS[0].kitVoiceVersion ?? 2,
          lanes: (cur?.lanes ?? DRUM_KITS[0].lanes).map((l) => ({
            ...l,
            voice: cloneLaneVoiceSpec(l.voice),
            steps: l.steps.map((s) => ({ ...s, active: false })),
          })),
        };
        clip = { ...base, name: newPattern.name, type: 'pattern', patternId: newPattern.id };
      }

      commitProject((prev) => ({
        ...prev,
        tracks: target ? prev.tracks : [...prev.tracks, drumTrack],
        patterns: newPattern ? [...prev.patterns, newPattern] : prev.patterns,
        activePatternId: newPattern?.id ?? prev.activePatternId,
        clips: [...prev.clips, clip],
        selectedTrackId: track.id,
        selectedClipId: clip.id,
      }));
      setActiveTab(clip.type === 'midi' ? 'pianoroll' : 'sequencer');
    },
    [commitProject]
  );

  const handleLoadDrumKit = useCallback(
    (kitId: string) => {
      const kit = DRUM_KITS.find((k) => k.id === kitId);
      if (!kit) return;
      const newPat: Pattern = {
        id: `pat-${kit.id}-${Date.now().toString(36).slice(-3)}`,
        name: kit.name,
        stepsCount: 16,
        kitId: kit.id,
        kitVoiceVersion: kit.kitVoiceVersion ?? 2,
        lanes: kit.lanes.map((l) => ({
          ...l,
          voice: cloneLaneVoiceSpec(l.voice),
          steps: l.steps.map((s) => ({ ...s })),
        })),
      };
      commitProject((prev) => {
        const hasPat = prev.patterns.some((p) => p.id === prev.activePatternId);
        const patterns = hasPat
          ? prev.patterns.map((p) => (p.id === prev.activePatternId ? newPat : p))
          : [...prev.patterns, newPat];
        const hasDrum = prev.tracks.some((t) => t.type === 'drum');
        const tracks = hasDrum
          ? prev.tracks
          : [
              ...prev.tracks,
              {
                id: `trk-drum-${Date.now().toString(36)}`,
                name: 'Drums',
                type: 'drum' as const,
                color: '#FB7628',
                instrument: 'drum-kit' as const,
                volume: 1.0,
                pan: 0,
                mute: false,
                solo: false,
                armed: false,
                inputGain: 1.0,
                directMonitor: false,
                sendReverb: 0,
                sendDelay: 0,
                busTarget: 'drums' as const,
                effects: [],
                takes: [],
                compRegions: [],
              },
            ];
        return {
          ...prev,
          tracks,
          patterns,
          activePatternId: newPat.id,
        };
      });
    },
    [commitProject]
  );

  const handleChangeDetectTempoMode = useCallback((mode: DetectTempoOnImportMode) => {
    setDetectTempoMode(mode);
    setDetectTempoOnImportMode(mode);
  }, []);

  const applyDetectedBpm = useCallback(
    (nextBpm: number, opts?: { assetId?: string; isAuto?: boolean }) => {
      if (!Number.isFinite(nextBpm) || nextBpm <= 0) return;
      const cleanBpm = Math.max(40, Math.min(240, Math.round(nextBpm * 10) / 10));
      const asset = opts?.assetId ? audioAssetsRef.current[opts.assetId] : undefined;
      commitProject(
        (prev) => ({
          ...prev,
          bpm: cleanBpm,
          clips:
            opts?.assetId && asset
              ? prev.clips.map((c) =>
                  c.type === 'audio' && c.audioAssetId === opts.assetId
                    ? {
                        ...c,
                        durationBeats: Math.max(
                          0.5,
                          (Math.max(0.05, asset.durationSec - (c.audioStartOffsetSec ?? 0)) *
                            cleanBpm) /
                            60
                        ),
                      }
                    : c
                )
              : prev.clips,
        }),
        true
      );
      setPendingTempoPrompt(null);
      const msg = opts?.isAuto
        ? lang === 'ar'
          ? `\u062a\u0645 \u0636\u0628\u0637 \u062a\u064a\u0645\u0628\u0648 \u0627\u0644\u0645\u0634\u0631\u0648\u0639 \u062a\u0644\u0642\u0627\u0626\u064a\u0627\u064b \u0639\u0644\u0649 ${cleanBpm} BPM`
          : `Auto-set project tempo to ${cleanBpm} BPM`
        : lang === 'ar'
        ? `\u062a\u0645 \u062a\u0637\u0628\u064a\u0642 \u0627\u0644\u062a\u064a\u0645\u0628\u0648: ${cleanBpm} BPM`
        : `Project tempo set to ${cleanBpm} BPM`;
      showToast(msg, {
        actionLabel: lang === 'ar' ? '\u062a\u0631\u0627\u062c\u0639' : 'Undo',
        onAction: handleUndo,
      });
    },
    [commitProject, handleUndo, lang, showToast]
  );

  const runPostImportTempoDetection = useCallback(
    async (
      asset: AudioAssetRecord,
      opts: { wasEmptyProject: boolean; clipId?: string; forcePrompt?: boolean }
    ) => {
      const mode = detectTempoModeRef.current;
      if (!opts.forcePrompt && mode === 'off') return;
      const chL = asset.channels?.[0];
      if (!chL || chL.length === 0) return;

      try {
        const result = await detectTempoInWorker(asset);
        const latest = audioAssetsRef.current[asset.id] ?? asset;
        const updatedAsset: AudioAssetRecord = {
          ...latest,
          tempoAnalysis: result,
        };
        setAudioAssets((prev) => ({ ...prev, [asset.id]: updatedAsset }));
        persistAudioAsset(updatedAsset).catch(() => {});

        const isConfident =
          result.bpm !== null && !result.uncertain && result.confidence !== 'low';

        if (
          !opts.forcePrompt &&
          mode === 'auto' &&
          opts.wasEmptyProject &&
          isConfident &&
          result.bpm !== null
        ) {
          applyDetectedBpm(result.bpm, { assetId: asset.id, isAuto: true });
        } else {
          setPendingTempoPrompt({
            assetId: asset.id,
            assetName: asset.name,
            clipId: opts.clipId,
            result,
          });
        }
      } catch {
        if (opts.forcePrompt) {
          showToast(
            lang === 'ar' ? '\u062a\u0639\u0630\u0631 \u062a\u062d\u0644\u064a\u0644 \u062a\u064a\u0645\u0628\u0648 \u0647\u0630\u0627 \u0627\u0644\u0645\u0644\u0641.' : 'Could not analyze tempo for this audio.'
          );
        }
      }
    },
    [applyDetectedBpm, lang, persistAudioAsset, showToast]
  );

  const handleDetectClipTempo = useCallback(
    async (clip: Clip) => {
      const asset = clip.audioAssetId ? audioAssetsRef.current[clip.audioAssetId] : undefined;
      if (!asset || !asset.channels?.[0]?.length) {
        showToast(
          lang === 'ar'
            ? '\u0627\u0646\u062a\u0638\u0631 \u0627\u0643\u062a\u0645\u0627\u0644 \u062a\u062d\u0645\u064a\u0644 \u0627\u0644\u0635\u0648\u062a \u0623\u0648 \u0623\u0639\u062f \u0631\u0628\u0637 \u0627\u0644\u0645\u0644\u0641.'
            : 'Audio is still loading or missing.'
        );
        return;
      }
      await runPostImportTempoDetection(asset, {
        wasEmptyProject: false,
        clipId: clip.id,
        forcePrompt: true,
      });
    },
    [lang, runPostImportTempoDetection, showToast]
  );

  const handleAlignClipFirstBeat = useCallback(
    async (clip: Clip) => {
      const asset = clip.audioAssetId ? audioAssetsRef.current[clip.audioAssetId] : undefined;
      if (!asset || !asset.channels?.[0]?.length) {
        showToast(
          lang === 'ar'
            ? '\u0627\u0646\u062a\u0638\u0631 \u0627\u0643\u062a\u0645\u0627\u0644 \u062a\u062d\u0645\u064a\u0644 \u0627\u0644\u0635\u0648\u062a \u0623\u0648 \u0623\u0639\u062f \u0631\u0628\u0637 \u0627\u0644\u0645\u0644\u0641.'
            : 'Audio is still loading or missing.'
        );
        return;
      }
      let tempoResult = asset.tempoAnalysis;
      if (!tempoResult) {
        tempoResult = await detectTempoInWorker(asset);
        const updatedAsset: AudioAssetRecord = {
          ...(audioAssetsRef.current[asset.id] ?? asset),
          tempoAnalysis: tempoResult,
        };
        setAudioAssets((prev) => ({ ...prev, [asset.id]: updatedAsset }));
        persistAudioAsset(updatedAsset).catch(() => undefined);
      }

      const rawOffset = Math.max(0, tempoResult.firstBeatOffsetSec ?? 0);
      const maxOffset = Math.max(0, asset.durationSec - 0.05);
      const safeOffset = Number(Math.min(maxOffset, rawOffset).toFixed(4));
      commitProject(
        (prev) => ({
          ...prev,
          clips: prev.clips.map((c) =>
            c.id !== clip.id
              ? c
              : {
                  ...c,
                  startBeat: 0,
                  audioStartOffsetSec: safeOffset,
                  durationBeats: Math.max(
                    0.5,
                    (Math.max(0.05, asset.durationSec - safeOffset) * prev.bpm) / 60
                  ),
                }
          ),
        }),
        true
      );
      const ms = Math.round(safeOffset * 1000);
      showToast(
        lang === 'ar'
          ? `\u062a\u0645\u062a \u0645\u062d\u0627\u0630\u0627\u0629 \u0627\u0644\u0636\u0631\u0628\u0629 \u0627\u0644\u0623\u0648\u0644\u0649 \u0625\u0644\u0649 \u0627\u0644\u0628\u0627\u0631 1 (\u0625\u0632\u0627\u062d\u0629 ${ms} ms)`
          : `Aligned first beat to bar 1 (${ms} ms offset)`,
        {
          actionLabel: lang === 'ar' ? '\u062a\u0631\u0627\u062c\u0639' : 'Undo',
          onAction: handleUndo,
        }
      );
    },
    [commitProject, handleUndo, lang, persistAudioAsset, showToast]
  );

  const handleImportAudioFile = useCallback(
    async (
      file: File,
      targetOrOpts?:
        | string
        | { targetTrackId?: string; startBeat?: number; createNewTrack?: boolean }
    ) => {
      const opts =
        typeof targetOrOpts === 'string'
          ? { targetTrackId: targetOrOpts }
          : targetOrOpts ?? {};
      let asset: AudioAssetRecord;
      try {
        asset = await audioEngine.decodeUploadedFile(file);
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : `Failed to decode "${file.name}". Supported formats: WAV, MP3, OGG, M4A, FLAC.`;
        showToast(msg);
        throw err;
      }

      const wasEmptyProject = projectRef.current.clips.length === 0;
      const createdClipId = `clip-aud-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;

      setAudioAssets((prev) => ({ ...prev, [asset.id]: asset }));
      await audioEngine.loadAudioAsset(asset);
      try {
        await persistAudioAsset(asset);
      } catch (saveErr) {
        const msg =
          saveErr instanceof Error
            ? saveErr.message
            : `Failed to save "${file.name}" to offline storage.`;
        setAudioAssets((prev) => ({
          ...prev,
          [asset.id]: { ...asset, errorMessage: msg },
        }));
        throw saveErr;
      }

      commitProject((prev) => {
        const explicitTarget =
          opts.targetTrackId && !opts.createNewTrack
            ? prev.tracks.find((tr) => tr.id === opts.targetTrackId)
            : undefined;
        const existingAudioTrack =
          explicitTarget ??
          (!opts.createNewTrack
            ? prev.tracks.find((tr) => tr.id === prev.selectedTrackId && tr.type === 'audio') ??
              prev.tracks.find((tr) => tr.type === 'audio')
            : undefined);

        let tracks = prev.tracks;
        let audioTrack = existingAudioTrack;
        if (!audioTrack) {
          const count = prev.tracks.filter((t) => t.type === 'audio').length + 1;
          audioTrack = {
            id: `trk-aud-${Date.now().toString(36)}-${count}`,
            name: count === 1 ? 'Audio 1' : `Audio ${count}`,
            type: 'audio',
            color: count % 2 === 0 ? '#3697FC' : '#BE3AFC',
            instrument: 'piano',
            volume: 1.0,
            pan: 0,
            mute: false,
            solo: false,
            armed: true,
            inputGain: 1.0,
            directMonitor: false,
            sendReverb: 0,
            sendDelay: 0,
            busTarget: 'vocals',
            effects: [],
            takes: [],
            compRegions: [],
          };
          tracks = [...prev.tracks, audioTrack];
        }

        const startBeat = Math.max(0, opts.startBeat ?? 0);
        const durationBeats = Math.max(0.5, (asset.durationSec * prev.bpm) / 60);
        const clip: Clip = {
          id: createdClipId,
          trackId: audioTrack.id,
          name: asset.name,
          type: 'audio',
          startBeat,
          durationBeats,
          color: audioTrack.color,
          audioAssetId: asset.id,
          audioStartOffsetSec: 0,
          waveformPeaks: asset.peaks,
        };
        const take: VocalTake = {
          id: `tk-imp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
          name: asset.name,
          createdAt: Date.now(),
          durationSec: asset.durationSec,
          startBeat,
          audioAssetId: asset.id,
          waveformPeaks: asset.peaks,
        };
        return {
          ...prev,
          tracks: tracks.map((tr) =>
            tr.id === audioTrack.id ? { ...tr, takes: [...tr.takes, take] } : tr
          ),
          clips: [...prev.clips, clip],
          selectedTrackId: audioTrack.id,
          selectedClipId: clip.id,
        };
      });
      showToast(`Imported "${asset.name}"`);
      void runPostImportTempoDetection(asset, { wasEmptyProject, clipId: createdClipId });
    },
    [commitProject, persistAudioAsset, runPostImportTempoDetection, showToast]
  );

  const handleRelinkAudioClip = useCallback(
    async (clipId: string, file: File) => {
      const asset = await audioEngine.decodeUploadedFile(file);
      setAudioAssets((prev) => ({ ...prev, [asset.id]: asset }));
      await audioEngine.loadAudioAsset(asset);
      await persistAudioAsset(asset);

      let oldAssetId: string | undefined;
      commitProject((prev) => {
        const targetClip = prev.clips.find((c) => c.id === clipId);
        oldAssetId = targetClip?.audioAssetId;
        return {
          ...prev,
          clips: prev.clips.map((c) =>
            c.id !== clipId
              ? c
              : {
                  ...c,
                  audioAssetId: asset.id,
                  waveformPeaks: asset.peaks,
                }
          ),
          tracks: prev.tracks.map((tr) => ({
            ...tr,
            takes: tr.takes.map((tk) =>
              oldAssetId && tk.audioAssetId === oldAssetId
                ? {
                    ...tk,
                    audioAssetId: asset.id,
                    waveformPeaks: asset.peaks,
                    durationSec: asset.durationSec,
                  }
                : tk
            ),
          })),
        };
      });
      showToast(
        lang === 'ar' ? `\u062a\u0645 \u0625\u0639\u0627\u062f\u0629 \u0631\u0628\u0637 \u0627\u0644\u0635\u0648\u062a "${asset.name}"` : `Relinked audio "${asset.name}"`
      );
    },
    [commitProject, lang, persistAudioAsset, showToast]
  );

  const handleImportMidiFile = useCallback(
    async (file: File) => {
      const buf = new Uint8Array(await file.arrayBuffer());
      const parsed = decodeMidiFile(buf);
      commitProject((prev) => {
        let tracks = prev.tracks;
        let midiTrack =
          prev.tracks.find((tr) => tr.id === prev.selectedTrackId && tr.type === 'midi') ??
          prev.tracks.find((tr) => tr.type === 'midi') ??
          prev.tracks[0];
        if (!midiTrack) {
          midiTrack = {
            id: `trk-midi-${Date.now().toString(36)}`,
            name: 'Synth 1',
            type: 'midi',
            color: '#21ED5C',
            instrument: 'piano',
            volume: 1.0,
            pan: 0,
            mute: false,
            solo: false,
            armed: false,
            inputGain: 1.0,
            directMonitor: false,
            sendReverb: 0,
            sendDelay: 0,
            busTarget: 'music',
            effects: [],
            takes: [],
            compRegions: [],
          };
          tracks = [...prev.tracks, midiTrack];
        }

        const maxBeat = parsed.notes.reduce(
          (acc, n) => Math.max(acc, n.startBeat + n.durationBeats),
          4
        );
        const clip: Clip = {
          id: `clip-mid-${Date.now().toString(36)}`,
          trackId: midiTrack.id,
          name: file.name.replace(/\.[^.]+$/, ''),
          type: 'midi',
          startBeat: 0,
          durationBeats: Math.max(4, Math.ceil(maxBeat / 4) * 4),
          color: midiTrack.color,
          notes: parsed.notes,
        };
        return {
          ...prev,
          tracks,
          bpm: parsed.bpm || prev.bpm,
          clips: [...prev.clips, clip],
          selectedTrackId: midiTrack.id,
          selectedClipId: clip.id,
        };
      });
      showToast(`Imported MIDI "${file.name}"`);
    },
    [commitProject, showToast]
  );

  const handleImportProjectBundle = useCallback(
    async (file: File) => {
      const rawText = await file.text();
      const parsed = parseProjectBundle(rawText);
      const nextMap: Record<string, AudioAssetRecord> = {};
      for (const asset of parsed.audioAssets) {
        nextMap[asset.id] = asset;
        await audioEngine.loadAudioAsset(asset);
        await persistAudioAsset(asset);
      }
      setAudioAssets((prev) => ({ ...prev, ...nextMap }));
      const normalized = normalizeProjectState(parsed.project);
      setProject(normalized);
      setHistoryPast([]);
      setHistoryFuture([]);
      void hydrateProjectAudioAssets(normalized);
      showToast(`Opened project "${normalized.name}"`);
    },
    [hydrateProjectAudioAssets, persistAudioAsset, showToast]
  );

  const handleTrimVocalTake = useCallback(
    async (trackId: string, takeId: string, startPct: number, endPct: number) => {
      const tr = projectRef.current.tracks.find((t) => t.id === trackId);
      const take = tr?.takes.find((tk) => tk.id === takeId);
      const asset = take ? audioAssets[take.audioAssetId] : undefined;
      if (!tr || !take || !asset) return;

      const sRatio = Math.max(0, Math.min(0.95, Math.min(startPct, endPct) / 100));
      const eRatio = Math.max(sRatio + 0.02, Math.min(1, Math.max(startPct, endPct) / 100));
      const sliced = sliceAudioChannels(asset, sRatio, eRatio);
      const newAsset: AudioAssetRecord = {
        id: `trim-${Date.now().toString(36)}`,
        name: `${take.name} (Trim)`,
        sampleRate: asset.sampleRate,
        channels: sliced.channels,
        durationSec: sliced.durationSec,
        peaks: sliced.peaks,
        createdAt: Date.now(),
      };
      setAudioAssets((prev) => ({ ...prev, [newAsset.id]: newAsset }));
      await audioEngine.loadAudioAsset(newAsset);
      await persistAudioAsset(newAsset);

      commitProject((prev) => ({
        ...prev,
        tracks: prev.tracks.map((track) =>
          track.id !== trackId
            ? track
            : {
                ...track,
                takes: track.takes.map((tk) =>
                  tk.id !== takeId
                    ? tk
                    : {
                        ...tk,
                        audioAssetId: newAsset.id,
                        durationSec: newAsset.durationSec,
                        waveformPeaks: newAsset.peaks,
                      }
                ),
              }
        ),
      }));
    },
    [audioAssets, commitProject, persistAudioAsset]
  );

  const handleSplitVocalTake = useCallback(
    async (trackId: string, takeId: string, splitPct: number) => {
      const tr = projectRef.current.tracks.find((t) => t.id === trackId);
      const take = tr?.takes.find((tk) => tk.id === takeId);
      const asset = take ? audioAssets[take.audioAssetId] : undefined;
      if (!tr || !take || !asset) return;

      const mid = Math.max(0.1, Math.min(0.9, splitPct / 100));
      const partA = sliceAudioChannels(asset, 0, mid);
      const partB = sliceAudioChannels(asset, mid, 1);

      const assetA: AudioAssetRecord = {
        id: `spA-${Date.now().toString(36)}`,
        name: `${take.name} (Pt 1)`,
        fileName: `${take.name}-pt1.wav`,
        mimeType: 'audio/wav',
        sampleRate: asset.sampleRate,
        channelCount: partA.channels.length,
        channels: partA.channels,
        durationSec: partA.durationSec,
        peaks: partA.peaks,
        createdAt: Date.now(),
        storageVersion: 2,
        status: 'ready',
      };
      const assetB: AudioAssetRecord = {
        id: `spB-${Date.now().toString(36)}`,
        name: `${take.name} (Pt 2)`,
        fileName: `${take.name}-pt2.wav`,
        mimeType: 'audio/wav',
        sampleRate: asset.sampleRate,
        channelCount: partB.channels.length,
        channels: partB.channels,
        durationSec: partB.durationSec,
        peaks: partB.peaks,
        createdAt: Date.now(),
        storageVersion: 2,
        status: 'ready',
      };
      setAudioAssets((prev) => ({ ...prev, [assetA.id]: assetA, [assetB.id]: assetB }));
      await Promise.all([
        audioEngine.loadAudioAsset(assetA),
        audioEngine.loadAudioAsset(assetB),
        persistAudioAsset(assetA),
        persistAudioAsset(assetB),
      ]);

      const takeA: VocalTake = {
        ...take,
        name: assetA.name,
        audioAssetId: assetA.id,
        durationSec: assetA.durationSec,
        waveformPeaks: assetA.peaks,
      };
      const takeB: VocalTake = {
        id: `tk-sp-${Date.now().toString(36)}`,
        name: assetB.name,
        createdAt: Date.now(),
        startBeat: take.startBeat + (partA.durationSec * projectRef.current.bpm) / 60,
        audioAssetId: assetB.id,
        durationSec: assetB.durationSec,
        waveformPeaks: assetB.peaks,
      };

      commitProject((prev) => ({
        ...prev,
        tracks: prev.tracks.map((track) =>
          track.id !== trackId
            ? track
            : {
                ...track,
                takes: track.takes.flatMap((tk) => (tk.id === takeId ? [takeA, takeB] : [tk])),
              }
        ),
      }));
    },
    [audioAssets, commitProject, persistAudioAsset]
  );

  const handleBounceCompToTrack = useCallback(
    (trackId: string, mergedAsset: AudioAssetRecord) => {
      setAudioAssets((prev) => ({ ...prev, [mergedAsset.id]: mergedAsset }));
      persistAudioAsset(mergedAsset).catch(() => {});
      audioEngine.loadAudioAsset(mergedAsset).catch((err) => {
        setStorageError(formatStorageErrorMessage(err, 'Comp buffer load failed'));
      });

      const durationBeats = Math.max(1, (mergedAsset.durationSec * projectRef.current.bpm) / 60);
      const parentTrack = projectRef.current.tracks.find((tr) => tr.id === trackId);
      const clip: Clip = {
        id: `clip-cmp-${Date.now().toString(36)}`,
        trackId,
        name: mergedAsset.name,
        type: 'audio',
        startBeat: 0,
        durationBeats,
        color: parentTrack?.color ?? '#BE3AFC',
        audioAssetId: mergedAsset.id,
        waveformPeaks: mergedAsset.peaks,
      };
      commitProject((prev) => ({
        ...prev,
        clips: [...prev.clips, clip],
        selectedTrackId: trackId,
        selectedClipId: clip.id,
      }));
    },
    [commitProject, persistAudioAsset]
  );

  const handleSaveProcessedVocal = useCallback(
    (params: {
      trackId: string;
      processedAsset: AudioAssetRecord;
      harmonyAsset?: AudioAssetRecord;
      adlibsAsset?: AudioAssetRecord;
      recommendedEffects: EffectInstance[];
    }) => {
      const assetsToStore = [params.processedAsset];
      if (params.harmonyAsset) assetsToStore.push(params.harmonyAsset);
      if (params.adlibsAsset) assetsToStore.push(params.adlibsAsset);

      setAudioAssets((prev) => {
        const next = { ...prev };
        for (const a of assetsToStore) next[a.id] = a;
        return next;
      });
      assetsToStore.forEach((a) => {
        persistAudioAsset(a).catch(() => {});
        audioEngine.loadAudioAsset(a).catch((err) => {
          setStorageError(formatStorageErrorMessage(err, 'Processed vocal buffer load failed'));
        });
      });

      commitProject((prev) => {
        const nextClips = [...prev.clips];
        const parentTrack = prev.tracks.find((tr) => tr.id === params.trackId);
        assetsToStore.forEach((asset, idx) => {
          nextClips.push({
            id: `clip-voxai-${Date.now().toString(36)}-${idx}`,
            trackId: params.trackId,
            name: asset.name,
            type: 'audio',
            startBeat: idx * 0.25,
            durationBeats: Math.max(1, (asset.durationSec * prev.bpm) / 60),
            color: parentTrack?.color ?? '#BE3AFC',
            audioAssetId: asset.id,
            waveformPeaks: asset.peaks,
          });
        });

        return {
          ...prev,
          tracks: prev.tracks.map((tr) =>
            tr.id !== params.trackId
              ? tr
              : {
                  ...tr,
                  effects:
                    params.recommendedEffects.length > 0
                      ? params.recommendedEffects.map((e) => ({ ...e, params: { ...e.params } }))
                      : tr.effects,
                }
          ),
          clips: nextClips,
        };
      });
      showToast('Processed vocal layers added to Playlist');
    },
    [commitProject, persistAudioAsset, showToast]
  );

  const selectedTrackObj = useMemo(
    () => project.tracks.find((tr) => tr.id === project.selectedTrackId) ?? project.tracks[0],
    [project.tracks, project.selectedTrackId]
  );

  const isPortraitMobile = viewport.isPortraitMobile;
  const desktopKeyboardEnabled = !isPortraitMobile && isDesktopKeyboardEnvironment();
  const allowLKeyAsNote =
    fullKeyboardMode ||
    activeTab === 'pianoroll' ||
    activeTab === 'instruments' ||
    activeTab === 'ai-beatmaker';

  const resolveQwertyTrack = useCallback((proj: ProjectState): Track | undefined => {
    const selected = proj.tracks.find((tr) => tr.id === proj.selectedTrackId);
    if (selected && (selected.type === 'midi' || selected.type === 'drum')) {
      return selected;
    }
    return proj.tracks.find((tr) => tr.type === 'midi') ?? selected ?? proj.tracks[0];
  }, []);

  const qwertyTargetTrack = resolveQwertyTrack(project);
  const isDrumQwertyTarget = qwertyTargetTrack
    ? qwertyTargetTrack.type === 'drum' ||
      resolveInstrumentId(qwertyTargetTrack.instrument) === 'drum-kit'
    : standaloneInstrumentId === 'drum-kit';

  useEffect(() => {
    audioEngine.stopNonPreviewLiveNotes();
  }, [project.selectedTrackId, qwertyTargetTrack?.instrument, standaloneInstrumentId]);

  const handleLiveInstrumentNoteOn = useCallback(
    (voiceKey: string, midiPitch: number, velocity = 110) => {
      const targetTrack = resolveQwertyTrack(projectRef.current);
      if (targetTrack) {
        audioEngine.startLiveNote(voiceKey, targetTrack, midiPitch, velocity).catch(() => undefined);
        if (isRecordingRef.current && recordingModeRef.current === 'midi') {
          recordedHeldNotesRef.current.set(voiceKey, {
            trackId: targetTrack.id,
            pitch: midiPitch,
            startBeat: audioEngine.getPlayheadBeat(),
          });
        }
      } else {
        const standaloneId = standaloneInstrumentRef.current;
        audioEngine
          .startStandaloneLiveNote(
            voiceKey,
            standaloneId,
            midiPitch,
            velocity,
            projectRef.current.instrumentSettings?.[standaloneId]
          )
          .catch(() => undefined);
      }
      setActiveKeyPitchesMap((prev) =>
        prev[voiceKey] === midiPitch ? prev : { ...prev, [voiceKey]: midiPitch }
      );
    },
    [resolveQwertyTrack]
  );

  const handleLiveInstrumentNoteOff = useCallback(
    (voiceKey: string) => {
      audioEngine.stopLiveNote(voiceKey);
      setActiveKeyPitchesMap((prev) => {
        if (!(voiceKey in prev)) return prev;
        const next = { ...prev };
        delete next[voiceKey];
        return next;
      });
      const recEntry = recordedHeldNotesRef.current.get(voiceKey);
      if (recEntry) {
        recordedHeldNotesRef.current.delete(voiceKey);
        commitRecordedMidiNotes([recEntry]);
      }
    },
    [commitRecordedMidiNotes]
  );

  useDesktopExternalMidi(selectedTrackObj);
  useDesktopFileDrop({
    onAudioFile: (file) => handleImportAudioFile(file),
    onMidiFile: (file) => handleImportMidiFile(file),
    onProjectBundleFile: (file) => handleImportProjectBundle(file),
    onError: (msg) => showToast(msg),
  });
  useDesktopShortcuts({
    enabled: desktopKeyboardEnabled,
    allowLKeyAsNote,
    onTogglePlay: handleTogglePlay,
    onToggleRecord: handleToggleTransportRecord,
    onToggleLoop: () => {
      commitProject((prev) => ({ ...prev, loopEnabled: !prev.loopEnabled }), false);
    },
    onToggleMetronome: () => {
      commitProject((prev) => ({ ...prev, metronomeEnabled: !prev.metronomeEnabled }), false);
    },
    onUndo: handleUndo,
    onRedo: handleRedo,
    onSave: () => {
      saveProjectToDb(projectRef.current)
        .then(() => {
          setStorageError('');
          showToast(lang === 'ar' ? '\u062a\u0645 \u062d\u0641\u0638 \u0627\u0644\u0645\u0634\u0631\u0648\u0639 \u0645\u062d\u0644\u064a\u0627\u064b' : 'Project saved locally');
        })
        .catch((err) => {
          const msg = formatStorageErrorMessage(err, 'Save failed');
          setStorageError(msg);
          showToast(msg);
        });
    },
    onNewProject: () => {
      handleStop();
      const fresh = normalizeProjectState(createBlankProject());
      setProject(fresh);
      setHistoryPast([]);
      setHistoryFuture([]);
      lastPianoRollInstrumentRef.current = null;
      visitedInstrumentsSincePianoRollRef.current = false;
      showToast(lang === 'ar' ? '\u062a\u0645 \u0625\u0646\u0634\u0627\u0621 \u0645\u0634\u0631\u0648\u0639 \u062c\u062f\u064a\u062f \u0641\u0627\u0631\u063a' : 'Created new blank project');
    },
    onOpenProjects: () => setModalMode('projects'),
    onOpenExport: () => setModalMode('export'),
    onNavPlaylist: () => setActiveTab('playlist'),
    onNavSequencer: () => setActiveTab('sequencer'),
    onNavPianoRoll: () => setActiveTab('pianoroll'),
    onNavMixer: () => setActiveTab('mixer'),
    onToggleShortcutsHelp: () => setShortcutsHelpOpen((v) => !v),
    onEscape: () => {
      setShortcutsHelpOpen(false);
      setOpenPluginTarget(null);
      setModalMode(null);
      setPortraitMoreOpen(false);
    },
  });

  useDesktopQwertyPiano({
    enabled: desktopKeyboardEnabled && !modalMode,
    allowLKeyAsNote,
    isDrumTrack: isDrumQwertyTarget,
    octave: qwertyOctave,
    onOctaveChange: (updater) => setQwertyOctave(updater),
    onNoteOn: (keyId, midiPitch) => handleLiveInstrumentNoteOn(keyId, midiPitch, 110),
    onNoteOff: handleLiveInstrumentNoteOff,
    onReleaseAll: () => {
      audioEngine.stopAllLiveNotes();
      setActiveKeyPitchesMap({});
      flushHeldRecordedMidiNotes();
    },
  });

  const resolvedPlugin = useMemo(() => {
    if (!openPluginTarget) return null;
    if (openPluginTarget.target === 'master') {
      const fx =
        project.masterEffects.find((e) => e.id === openPluginTarget.fxId) ??
        project.masterEffects[0];
      if (!fx) return null;
      return {
        fx,
        chain: project.masterEffects,
        targetName: 'Master Bus',
        targetVolume: project.masterVolume,
        trackId: undefined,
        onChange: (updated: EffectInstance) => {
          commitProject(
            (prev) => ({
              ...prev,
              masterEffects: prev.masterEffects.map((e) => (e.id === updated.id ? updated : e)),
            }),
            false
          );
        },
        onUpdateChain: (nextChain: EffectInstance[]) => {
          commitProject((prev) => ({ ...prev, masterEffects: nextChain }));
        },
        onChangeTargetVolume: (vol: number) => {
          commitProject((prev) => ({ ...prev, masterVolume: vol }), false);
        },
      };
    }

    if (openPluginTarget.target === 'bus' && openPluginTarget.trackId) {
      const busId = openPluginTarget.trackId as BusId;
      const chain = project.busEffects?.[busId] ?? [];
      const fx = chain.find((e) => e.id === openPluginTarget.fxId) ?? chain[0];
      if (!fx) return null;
      return {
        fx,
        chain,
        targetName: `${busId.toUpperCase()} Bus`,
        targetVolume: project.busVolumes?.[busId] ?? 1,
        trackId: busId,
        onChange: (updated: EffectInstance) => {
          commitProject(
            (prev) => ({
              ...prev,
              busEffects: {
                ...(prev.busEffects ?? { drums: [], vocals: [], guitars: [], fx: [], music: [] }),
                [busId]: (prev.busEffects?.[busId] ?? []).map((e) =>
                  e.id === updated.id ? updated : e
                ),
              },
            }),
            false
          );
        },
        onUpdateChain: (nextChain: EffectInstance[]) => {
          commitProject((prev) => ({
            ...prev,
            busEffects: {
              ...(prev.busEffects ?? { drums: [], vocals: [], guitars: [], fx: [], music: [] }),
              [busId]: nextChain,
            },
          }));
        },
        onChangeTargetVolume: (vol: number) => {
          commitProject(
            (prev) => ({
              ...prev,
              busVolumes: {
                ...(prev.busVolumes ?? { drums: 1, vocals: 1, guitars: 1, fx: 1, music: 1 }),
                [busId]: vol,
              },
            }),
            false
          );
        },
      };
    }

    const tr =
      project.tracks.find((t) => t.id === openPluginTarget.trackId) ?? project.tracks[0];
    if (!tr) return null;
    const fx = tr.effects.find((e) => e.id === openPluginTarget.fxId) ?? tr.effects[0];
    if (!fx) return null;
    return {
      fx,
      chain: tr.effects,
      targetName: tr.name,
      targetVolume: tr.volume,
      trackId: tr.id,
      onChange: (updated: EffectInstance) => {
        commitProject(
          (prev) => ({
            ...prev,
            tracks: prev.tracks.map((item) =>
              item.id !== tr.id
                ? item
                : {
                    ...item,
                    effects: item.effects.map((e) => (e.id === updated.id ? updated : e)),
                  }
            ),
          }),
          false
        );
      },
      onUpdateChain: (nextChain: EffectInstance[]) => {
        commitProject((prev) => ({
          ...prev,
          tracks: prev.tracks.map((item) =>
            item.id === tr.id ? { ...item, effects: nextChain } : item
          ),
        }));
      },
      onChangeTargetVolume: (vol: number) => {
        commitProject(
          (prev) => ({
            ...prev,
            tracks: prev.tracks.map((item) => (item.id === tr.id ? { ...item, volume: vol } : item)),
          }),
          false
        );
      },
    };
  }, [openPluginTarget, project, commitProject]);

  const openPianoRollWithNewPageIfNeeded = useCallback(
    (instrumentId: CanonicalInstrumentId) => {
      const prevInst = lastPianoRollInstrumentRef.current;
      const shouldCreateNewPage =
        visitedInstrumentsSincePianoRollRef.current &&
        prevInst !== null &&
        prevInst !== instrumentId;

      lastPianoRollInstrumentRef.current = instrumentId;
      visitedInstrumentsSincePianoRollRef.current = false;

      if (shouldCreateNewPage) {
        const label = formatInstrumentLabel(instrumentId);
        const colorPalette = ['#21ED5C', '#3697FC', '#BE3AFC', '#FB7628', '#01E4F2'];
        const color = colorPalette[projectRef.current.tracks.length % colorPalette.length];
        const trackId = `trk-midi-${Date.now().toString(36)}`;
        const clipId = `clip-midi-${Date.now().toString(36)}`;

        const newTrack: Track = {
          id: trackId,
          name: label,
          type: 'midi',
          color,
          instrument: instrumentId,
          volume: 1.0,
          pan: 0,
          mute: false,
          solo: false,
          armed: false,
          inputGain: 1.0,
          directMonitor: false,
          sendReverb: 0,
          sendDelay: 0,
          busTarget: 'music',
          effects: [],
          takes: [],
          compRegions: [],
        };

        const newClip: Clip = {
          id: clipId,
          trackId,
          name: `${label} Pattern`,
          type: 'midi',
          startBeat: 0,
          durationBeats: 8,
          color,
          notes: [],
        };

        commitProject((prev) => ({
          ...prev,
          tracks: [...prev.tracks, newTrack],
          clips: [...prev.clips, newClip],
          selectedTrackId: trackId,
          selectedClipId: clipId,
        }));

        showToast(
          lang === 'ar'
            ? `\u062a\u0645 \u0641\u062a\u062d \u0635\u0641\u062d\u0629 \u0628\u064a\u0627\u0646\u0648 \u062c\u062f\u064a\u062f\u0629 \u0628\u0635\u0648\u062a ${label}`
            : `Opened new Piano Roll page for ${label}`
        );
      }
    },
    [commitProject, lang, showToast]
  );

  const navigateTo = useCallback(
    (tab: ActiveTab, opts?: { openAiMixer?: boolean }) => {
      setMixerOpenAiOnMount(Boolean(opts?.openAiMixer));
      const resolved = resolveTab(tab);

      if (resolved === 'instruments') {
        visitedInstrumentsSincePianoRollRef.current = true;
      } else if (resolved === 'pianoroll') {
        openPianoRollWithNewPageIfNeeded(standaloneInstrumentRef.current);
      }

      setActiveTab(resolved);
      setPortraitMoreOpen(false);
    },
    [openPianoRollWithNewPageIfNeeded]
  );

  useEffect(() => {
    if (activeTab === 'samples') {
      setActiveTab('library');
      return;
    }
    audioEngine.setActiveScreen(activeTab === 'ai-song' ? 'ai-beatmaker' : activeTab);
  }, [activeTab]);

  useEffect(() => {
    const onHashChange = () => {
      if (window.location.hash) {
        setActiveTab(resolveTab(window.location.hash));
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const dawNavItems: Array<{
    id: DashboardTargetTab;
    label: string;
    labelAr: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'playlist', label: 'Workspace', labelAr: '\u0645\u0633\u0627\u062d\u0629 \u0627\u0644\u0639\u0645\u0644', icon: Layers },
    { id: 'pianoroll', label: 'Piano Roll', labelAr: '\u0628\u064a\u0627\u0646\u0648 \u0631\u0648\u0644', icon: Piano },
    { id: 'mixer', label: 'Mixer', labelAr: '\u0627\u0644\u0645\u064a\u0643\u0633\u0631', icon: Sliders },
    { id: 'effects', label: 'Effects', labelAr: '\u0627\u0644\u0645\u0624\u062b\u0631\u0627\u062a', icon: Sparkles },
    { id: 'library', label: 'Sounds', labelAr: '\u0627\u0644\u0623\u0635\u0648\u0627\u062a', icon: FolderOpen },
    { id: 'instruments', label: 'Instruments', labelAr: '\u0627\u0644\u0622\u0644\u0627\u062a', icon: Music2 },
    { id: 'vocals', label: 'Vocals', labelAr: '\u0627\u0644\u062a\u0633\u062c\u064a\u0644', icon: Mic },
    { id: 'sequencer', label: 'Beat Maker', labelAr: '\u0635\u0627\u0646\u0639 \u0627\u0644\u0625\u064a\u0642\u0627\u0639', icon: Drum },
    { id: 'mastering', label: 'Mastering', labelAr: '\u0627\u0644\u0645\u0627\u0633\u062a\u0631\u064a\u0646\u063a', icon: Activity },
  ];

  const aiNavItems: Array<{
    id: DashboardTargetTab | 'ai-song';
    label: string;
    labelAr: string;
    badge: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'ai-assistant', label: 'AI Assistant', labelAr: '\u0627\u0644\u0645\u0633\u0627\u0639\u062f \u0627\u0644\u0630\u0643\u064a', badge: 'AI', icon: Bot },
    { id: 'ai-beatmaker', label: 'AI Beat Maker', labelAr: '\u0635\u0627\u0646\u0639 \u0627\u0644\u0628\u064a\u062a', badge: 'AI', icon: Wand2 },
    { id: 'ai-song', label: 'AI Singer', labelAr: 'المغني الذكي', badge: 'AI', icon: Music },
    {
      id: 'ai-audio-tools',
      label: 'AI Audio Tools',
      labelAr: '\u0623\u062f\u0648\u0627\u062a \u0627\u0644\u0635\u0648\u062a',
      badge: 'DSP',
      icon: AudioLines,
    },
  ];

  const showLandscapeGate = shouldShowLandscapeGate(viewport, allowPortrait);
  const showSidebarRail = !isPortraitMobile && !(viewport.isCompactLandscape && railCollapsed);

  useEffect(() => {
    if (viewport.isLandscape) setLandscapeLockError('');
  }, [viewport.isLandscape]);

  const lockVerifyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (lockVerifyTimerRef.current !== null) {
        window.clearTimeout(lockVerifyTimerRef.current);
      }
    };
  }, []);

  const handleRequestLandscapeLock = useCallback(async () => {
    setLandscapeLockError('');
    if (lockVerifyTimerRef.current !== null) {
      window.clearTimeout(lockVerifyTimerRef.current);
      lockVerifyTimerRef.current = null;
    }
    const msg =
      lang === 'ar'
        ? '\u062a\u0639\u0630\u0651\u0631 \u0642\u0641\u0644 \u0627\u0644\u0648\u0636\u0639 \u0627\u0644\u0623\u0641\u0642\u064a \u062a\u0644\u0642\u0627\u0626\u064a\u0627\u064b. \u064a\u0631\u062c\u0649 \u062a\u0641\u0639\u064a\u0644 \u0627\u0644\u062a\u062f\u0648\u064a\u0631 \u0627\u0644\u062a\u0644\u0642\u0627\u0626\u064a \u0641\u064a \u062c\u0647\u0627\u0632\u0643 \u0648\u062a\u062f\u0648\u064a\u0631 \u0627\u0644\u0647\u0627\u062a\u0641 \u0623\u0641\u0642\u064a\u0627\u064b.'
        : 'Could not lock to landscape automatically. Please enable Auto-Rotate on your device and rotate it horizontally.';

    const result = await requestLandscapeOrientationLock();
    if (!result.ok) {
      setLandscapeLockError(msg);
      showToast(msg);
      return;
    }

    const vv = window.visualViewport;
    const isNowLandscape =
      Math.round(vv?.width ?? window.innerWidth) > Math.round(vv?.height ?? window.innerHeight);
    if (isNowLandscape) {
      setAllowPortrait(false);
      setLandscapeLockError('');
      return;
    }

    lockVerifyTimerRef.current = window.setTimeout(() => {
      lockVerifyTimerRef.current = null;
      const curVv = window.visualViewport;
      const rotated =
        Math.round(curVv?.width ?? window.innerWidth) >
        Math.round(curVv?.height ?? window.innerHeight);
      if (rotated) {
        setAllowPortrait(false);
        setLandscapeLockError('');
      } else {
        setLandscapeLockError(msg);
        showToast(msg);
      }
    }, 450);
  }, [lang, showToast]);

  return (
    <div
      dir="ltr"
      className="safe-area-shell w-screen h-full flex flex-col overflow-hidden bg-[var(--studio-bg)] text-[var(--studio-text)] select-none"
      data-testid="carrasco-studio-root"
    >
      <TransportBar
        project={project}
        isPlaying={isPlaying}
        isRecording={isRecording}
        currentBeat={currentBeat}
        canUndo={historyPast.length > 0}
        canRedo={historyFuture.length > 0}
        lang={lang}
        isDashboardActive={activeTab === 'dashboard'}
        railCollapsed={railCollapsed}
        onOpenDashboard={() => navigateTo('dashboard')}
        onToggleRail={() => setRailCollapsed((v) => !v)}
        onTogglePlay={handleTogglePlay}
        onStop={handleStop}
        onToggleRecord={handleToggleTransportRecord}
        onSeekBeat={(beat) => {
          audioEngine.seekToBeat(beat);
          setCurrentBeat(beat);
        }}
        onToggleLoop={() =>
          commitProject((prev) => ({ ...prev, loopEnabled: !prev.loopEnabled }), false)
        }
        onToggleMetronome={() =>
          commitProject((prev) => ({ ...prev, metronomeEnabled: !prev.metronomeEnabled }), false)
        }
        onToggleSnap={() =>
          commitProject((prev) => ({ ...prev, snapToGrid: !prev.snapToGrid }), false)
        }
        onRenameProject={(name) => commitProject((prev) => ({ ...prev, name }), false)}
        onChangeBpm={(bpm, recordHistory = true) =>
          commitProject((prev) => ({ ...prev, bpm }), recordHistory)
        }
        onChangeTimeSig={(num, den) =>
          commitProject((prev) => ({ ...prev, timeSignature: [num, den] }))
        }
        onChangeMasterVolume={(masterVolume) =>
          commitProject((prev) => ({ ...prev, masterVolume }), false)
        }
        onUndo={handleUndo}
        onRedo={handleRedo}
        onOpenProjects={() => setModalMode('projects')}
        onSelectAllClips={() => {
          setActiveTab('playlist');
          setSelectAllRequested(true);
        }}
        onOpenExport={() => setModalMode('export')}
        onOpenShortcutsHelp={
          desktopKeyboardEnabled ? () => setShortcutsHelpOpen((v) => !v) : undefined
        }
        qwertyOctave={qwertyOctave}
        tapPopoverOpenSignal={tapPopoverOpenSignal}
      />

      <div className="flex-1 min-h-0 flex overflow-hidden relative">
        {showSidebarRail && (
          <nav
            aria-label="Studio Workspaces"
            dir={lang === 'ar' ? 'rtl' : 'ltr'}
            className={`${
              viewport.isCompactLandscape ? 'w-[76px] md:w-44 lg:w-52' : 'w-44 lg:w-52'
            } shrink-0 border-r border-[var(--studio-border)] bg-[var(--studio-surface)]/95 studio-hw-card flex flex-col justify-between overflow-y-auto studio-scroll py-2.5 px-1.5 md:px-2 space-y-2.5`}
          >
            <div className="space-y-2.5">
              <button
                type="button"
                data-testid="nav-rail-dashboard"
                onClick={() => navigateTo('dashboard')}
                className={`w-full ${
                  viewport.isCompactLandscape
                    ? 'flex-col py-1.5 px-1 md:flex-row md:h-9 md:px-2.5'
                    : 'h-9 px-2.5'
                } rounded-[10px] text-xs font-semibold flex items-center gap-1.5 md:gap-2 transition-all ${
                  activeTab === 'dashboard'
                    ? 'studio-nav-active'
                    : 'text-[var(--studio-text-secondary)] hover:bg-[var(--studio-hover)] hover:text-[var(--studio-text-strong)]'
                }`}
              >
                <Home className="w-4 h-4 shrink-0" />
                <span className={viewport.isCompactLandscape ? 'text-[10px] md:text-xs truncate' : 'truncate'}>
                  {lang === 'ar' ? '\u0627\u0644\u0631\u0626\u064a\u0633\u064a\u0629' : 'Home'}
                </span>
              </button>

              <div className="space-y-1">
                <div
                  className={`${
                    viewport.isCompactLandscape ? 'hidden md:block' : ''
                  } px-2 text-[10px] font-bold uppercase tracking-wider text-[var(--studio-text-muted)]`}
                >
                  {lang === 'ar' ? '\u0627\u0633\u062a\u0648\u062f\u064a\u0648 \u0627\u0644\u0639\u0645\u0644' : 'Studio'}
                </div>
                {dawNavItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`nav-rail-${item.id}`}
                      onClick={() => navigateTo(item.id)}
                      aria-current={active ? 'page' : undefined}
                      className={`w-full ${
                        viewport.isCompactLandscape
                          ? 'flex-col py-1.5 px-1 md:flex-row md:h-9 md:px-2.5'
                          : 'h-9 px-2.5'
                      } rounded-[10px] text-xs font-medium flex items-center gap-1.5 md:gap-2 transition-all ${
                        active
                          ? 'studio-nav-active'
                          : 'text-[var(--studio-text-secondary)] hover:bg-[var(--studio-hover)] hover:text-[var(--studio-text-strong)]'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span
                        style={{ whiteSpace: 'nowrap', wordBreak: 'normal', overflowWrap: 'normal' }}
                        className={
                          viewport.isCompactLandscape
                            ? 'text-[9.5px] leading-tight md:text-[11px] truncate max-w-full'
                            : 'truncate'
                        }
                      >
                        {lang === 'ar' ? item.labelAr : item.label}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-1 pt-2 border-t border-[var(--studio-border)]">
                <div
                  className={`${
                    viewport.isCompactLandscape ? 'hidden md:block' : ''
                  } px-2 text-[10px] font-bold uppercase tracking-wider text-[var(--studio-teal-text)]`}
                >
                  {lang === 'ar' ? '\u0623\u062f\u0648\u0627\u062a \u0627\u0644\u0630\u0643\u0627\u0621' : 'AI Studio'}
                </div>
                {aiNavItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`nav-rail-${item.id}`}
                      onClick={() => navigateTo(item.id)}
                      aria-current={active ? 'page' : undefined}
                      className={`w-full ${
                        viewport.isCompactLandscape
                          ? 'flex-col py-1.5 px-1 md:flex-row md:h-9 md:px-2.5 md:justify-between'
                          : 'h-9 px-2.5 justify-between'
                      } rounded-[10px] text-xs font-medium flex items-center gap-1.5 transition-all ${
                        active
                          ? 'studio-nav-active'
                          : 'text-[var(--studio-text-secondary)] hover:bg-[var(--studio-hover)] hover:text-[var(--studio-text-strong)]'
                      }`}
                    >
                      <span
                        className={`flex items-center min-w-0 ${
                          viewport.isCompactLandscape
                            ? 'flex-col gap-1 md:flex-row md:gap-2'
                            : 'gap-2'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span
                          className={
                            viewport.isCompactLandscape
                              ? 'text-[9.5px] leading-tight md:text-xs truncate max-w-full'
                              : 'truncate'
                          }
                        >
                          {lang === 'ar' ? item.labelAr : item.label}
                        </span>
                      </span>
                      <span
                        className={`${
                          viewport.isCompactLandscape ? 'hidden md:inline-block' : ''
                        } text-[9px] font-mono font-bold px-1.5 py-0.5 rounded shrink-0 ${
                          active
                            ? 'bg-black/25 text-[var(--studio-accent-contrast)]'
                            : 'bg-[var(--studio-well-bg)] text-[var(--studio-teal-text)]'
                        }`}
                      >
                        {item.badge}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-2 border-t border-[var(--studio-border)]">
              <button
                type="button"
                data-testid="nav-rail-settings"
                onClick={() => navigateTo('settings')}
                aria-current={activeTab === 'settings' ? 'page' : undefined}
                className={`w-full ${
                  viewport.isCompactLandscape
                    ? 'flex-col py-1.5 px-1 md:flex-row md:h-9 md:px-2.5'
                    : 'h-9 px-2.5'
                } rounded-[10px] text-xs font-medium flex items-center gap-1.5 md:gap-2 transition-all ${
                  activeTab === 'settings'
                    ? 'studio-nav-active'
                    : 'text-[var(--studio-text-secondary)] hover:bg-[var(--studio-hover)] hover:text-[var(--studio-text-strong)]'
                }`}
              >
                <Settings className="w-4 h-4 shrink-0" />
                <span
                  className={
                    viewport.isCompactLandscape ? 'text-[9.5px] md:text-xs truncate' : 'truncate'
                  }
                >
                  {lang === 'ar' ? '\u0627\u0644\u0625\u0639\u062f\u0627\u062f\u0627\u062a' : 'Settings'}
                </span>
              </button>
            </div>
          </nav>
        )}

        <main className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
          {storageError && (
            <div
              role="alert"
              data-testid="storage-error-banner"
              className="shrink-0 px-3 py-2 border-b border-[var(--studio-rec)] bg-[var(--studio-rec-bg)] text-xs text-[var(--studio-rec-text)] flex items-center justify-between gap-2"
            >
              <span className="min-w-0 truncate font-medium">{storageError}</span>
              <button
                type="button"
                onClick={() => setStorageError('')}
                aria-label="Dismiss storage error"
                className="w-6 h-6 rounded flex items-center justify-center hover:bg-black/15 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {pendingTempoPrompt && (
            <TempoDetectionCard
              prompt={pendingTempoPrompt}
              lang={lang}
              onApplyBpm={(bpm) =>
                applyDetectedBpm(bpm, { assetId: pendingTempoPrompt.assetId })
              }
              onIgnore={() => setPendingTempoPrompt(null)}
              onOpenTapTempo={() => {
                setPendingTempoPrompt(null);
                setTapPopoverOpenSignal((n) => n + 1);
              }}
            />
          )}
          <ScreenErrorBoundary
            key={activeTab}
            screenKey={activeTab}
            screenLabel={
              dawNavItems.find((n) => n.id === activeTab)?.[lang === 'ar' ? 'labelAr' : 'label'] ??
              aiNavItems.find((n) => n.id === activeTab)?.[lang === 'ar' ? 'labelAr' : 'label'] ??
              (activeTab === 'settings'
                ? lang === 'ar'
                  ? '\u0627\u0644\u0625\u0639\u062f\u0627\u062f\u0627\u062a'
                  : 'Settings'
                : activeTab === 'dashboard'
                ? lang === 'ar'
                  ? '\u0627\u0644\u0631\u0626\u064a\u0633\u064a\u0629'
                  : 'Home'
                : activeTab)
            }
            lang={lang}
            onBeforeError={flushProjectRecovery}
            onBack={() => navigateTo(activeTab === 'playlist' ? 'dashboard' : 'playlist')}
          >
            {activeTab === 'dashboard' && (
              <DashboardView
                project={project}
                savedProjects={savedProjects}
                lang={lang}
                onNavigate={(tab, opts) => navigateTo(tab, opts)}
                onCreateNewProject={(tplId) => {
                  const fresh = normalizeProjectState(
                    tplId ? createProjectFromTemplate(tplId) : createBlankProject()
                  );
                  setProject(fresh);
                  setHistoryPast([]);
                  setHistoryFuture([]);
                  lastPianoRollInstrumentRef.current = null;
                  visitedInstrumentsSincePianoRollRef.current = false;
                  navigateTo('playlist');
                }}
                onOpenProjectsModal={() => setModalMode('projects')}
                onLoadProject={(proj) => {
                  const normalized = normalizeProjectState(proj);
                  setProject(normalized);
                  setHistoryPast([]);
                  setHistoryFuture([]);
                  lastPianoRollInstrumentRef.current = null;
                  visitedInstrumentsSincePianoRollRef.current = false;
                  navigateTo('playlist');
                  void hydrateProjectAudioAssets(normalized);
                }}
                onDeleteProject={(id) => {
                  deleteProjectFromDb(id)
                    .then(() => loadAllProjectsFromDb())
                    .then((list) => setSavedProjects(list.map((p) => normalizeProjectState(p))))
                    .catch((err) => {
                      setStorageError(formatStorageErrorMessage(err, 'Delete project failed'));
                    });
                }}
              />
            )}

            {activeTab === 'playlist' && (
              <PlaylistView
                project={project}
                currentBeat={currentBeat}
                isPlaying={isPlaying}
                lang={lang}
                audioAssets={audioAssets}
                isRecording={isRecording}
                onSelectTrack={(trackId) =>
                  commitProject((prev) => ({ ...prev, selectedTrackId: trackId }), false)
                }
                onSelectClip={(clipId) =>
                  commitProject((prev) => ({ ...prev, selectedClipId: clipId }), false)
                }
                onSeekBeat={(beat) => {
                  audioEngine.seekToBeat(beat);
                  setCurrentBeat(beat);
                }}
                onUpdateTrack={handleUpdateTrack}
                onAddTrack={handleAddTrack}
                onDeleteTrack={handleDeleteTrack}
                onAddClip={handleAddClip}
                onUpdateClip={handleUpdateClip}
                onDuplicateClip={handleDuplicateClip}
                onPasteClip={handlePasteClip}
                onDeleteClip={handleDeleteClip}
                onSplitClip={handleSplitClip}
                onMergeClips={handleMergeClips}
                onUpdateLoopRange={(startBeat, endBeat) =>
                  commitProject(
                    (prev) => ({
                      ...prev,
                      loopStartBeat: startBeat,
                      loopEndBeat: endBeat,
                    }),
                    false
                  )
                }
                onToggleSnap={() =>
                  commitProject((prev) => ({ ...prev, snapToGrid: !prev.snapToGrid }), false)
                }
                onChangeQuantize={(quantize: QuantizeGrid) =>
                  commitProject((prev) => ({ ...prev, quantize }), false)
                }
                onOpenClipEditor={handleOpenClipEditor}
                onNewPattern={handleNewPatternClip}
                selectAllRequested={selectAllRequested}
                onSelectAllHandled={() => setSelectAllRequested(false)}
                onDeleteClips={(ids) =>
                  commitProject((prev) => ({
                    ...prev,
                    clips: prev.clips.filter((c) => !ids.has(c.id)),
                    selectedClipId: null,
                  }))
                }
                onDuplicateClips={(ids) =>
                  commitProject((prev) => {
                    const chosen = prev.clips.filter((c) => ids.has(c.id));
                    if (chosen.length === 0) return prev;
                    // Paste the whole selection after itself, keeping the arrangement.
                    const shift =
                      Math.max(...chosen.map((c) => c.startBeat + c.durationBeats)) -
                      Math.min(...chosen.map((c) => c.startBeat));
                    const stamp = Date.now().toString(36);
                    return {
                      ...prev,
                      clips: [
                        ...prev.clips,
                        ...chosen.map((c, i) => ({
                          ...structuredClone(c),
                          id: `clip-${stamp}-${i}`,
                          startBeat: c.startBeat + shift,
                        })),
                      ],
                    };
                  })
                }
                onUpdatePattern={(pattern) =>
                  commitProject((prev) => ({
                    ...prev,
                    patterns: prev.patterns.map((p) => (p.id === pattern.id ? pattern : p)),
                  }))
                }
                onImportAudioFile={handleImportAudioFile}
                onRelinkAudioClip={handleRelinkAudioClip}
                onDetectClipTempo={handleDetectClipTempo}
                onAlignClipFirstBeat={handleAlignClipFirstBeat}
                onOpenTemplates={() => setModalMode('projects')}
                onOpenPlugin={(target, trackId, fxId) =>
                  setOpenPluginTarget({ target, trackId, fxId })
                }
                onOpenFxDrawer={(trackId) => setPlaylistFxRackTrackId(trackId)}
              />
            )}

            {activeTab === 'sequencer' && (
              <StepSequencerView
                project={project}
                currentBeat={currentBeat}
                isPlaying={isPlaying}
                lang={lang}
                playbackMode={sequencerPlaybackMode}
                onChangePlaybackMode={(mode) => setSequencerPlaybackMode(mode)}
                onTogglePlay={handleTogglePlay}
                onUpdatePattern={(pattern) =>
                  commitProject((prev) => ({
                    ...prev,
                    patterns: prev.patterns.map((p) => (p.id === pattern.id ? pattern : p)),
                  }))
                }
                onAddPattern={() => {
                  const cur =
                    project.patterns.find((p) => p.id === project.activePatternId) ??
                    project.patterns[0];
                  const newPat: Pattern = {
                    id: `pat-${Date.now().toString(36)}`,
                    name: `Pattern ${project.patterns.length + 1}`,
                    stepsCount: 16,
                    kitId: cur?.kitId ?? DRUM_KITS[0].id,
                    kitVoiceVersion: cur?.kitVoiceVersion ?? DRUM_KITS[0].kitVoiceVersion ?? 2,
                    lanes: (cur?.lanes ?? DRUM_KITS[0].lanes).map((l) => ({
                      ...l,
                      voice: cloneLaneVoiceSpec(l.voice),
                      steps: l.steps.map((s) => ({ ...s, active: false })),
                    })),
                  };
                  commitProject((prev) => ({
                    ...prev,
                    patterns: [...prev.patterns, newPat],
                    activePatternId: newPat.id,
                  }));
                }}
                onSelectPattern={(patternId) =>
                  commitProject((prev) => ({ ...prev, activePatternId: patternId }), false)
                }
                onLoadDrumKit={handleLoadDrumKit}
                onChangeSwing={(swing) => commitProject((prev) => ({ ...prev, swing }), false)}
                onInsertPatternToPlaylist={(patternId) => {
                  const insertBeat = isPlaying ? audioEngine.getPlayheadBeat() : currentBeat;
                  commitProject(
                    (prev) =>
                      insertPatternClipIntoPlaylist(prev, {
                        patternId,
                        playheadBeat: insertBeat,
                        selectCreated: true,
                      }).project
                  );
                  showToast(
                    lang === 'ar' ? '\u062a\u0645\u062a \u0627\u0644\u0625\u0636\u0627\u0641\u0629 \u0625\u0644\u0649 \u0645\u0633\u0627\u062d\u0629 \u0627\u0644\u0639\u0645\u0644' : 'Added to the Workspace'
                  );
                }}
                onImportCustomSample={async (file, laneId) => {
                  const asset = await audioEngine.decodeUploadedFile(file);
                  setAudioAssets((prev) => ({ ...prev, [asset.id]: asset }));
                  await audioEngine.loadAudioAsset(asset);
                  await persistAudioAsset(asset);
                  commitProject((prev) => {
                    const hasPat =
                      prev.patterns.some((p) => p.id === prev.activePatternId) ||
                      prev.patterns.length > 0;
                    if (!hasPat) {
                      const newPat: Pattern = {
                        id: `pat-${Date.now().toString(36)}`,
                        name: 'Pattern 1',
                        stepsCount: 16,
                        lanes: [
                          {
                            id: `lane-${Date.now().toString(36)}`,
                            name: asset.name.slice(0, 14),
                            sampleType: 'custom',
                            customAudioId: asset.id,
                            volume: 1.0,
                            pan: 0,
                            pitch: 0,
                            mute: false,
                            solo: false,
                            steps: Array.from({ length: 16 }, (_, idx) => ({
                              active: idx === 0,
                              velocity: 100,
                              pitchOffset: 0,
                              panOffset: 0,
                              probability: 100,
                              flam: false,
                              rollCount: 1,
                            })),
                          },
                        ],
                      };
                      return {
                        ...prev,
                        patterns: [newPat],
                        activePatternId: newPat.id,
                      };
                    }
                    const targetPatId = prev.patterns.some((p) => p.id === prev.activePatternId)
                      ? prev.activePatternId
                      : prev.patterns[0].id;
                    return {
                      ...prev,
                      patterns: prev.patterns.map((pat) => {
                        if (pat.id !== targetPatId) return pat;
                        if (laneId) {
                          return {
                            ...pat,
                            lanes: pat.lanes.map((lane) =>
                              lane.id === laneId
                                ? {
                                    ...lane,
                                    name: asset.name.slice(0, 14),
                                    sampleType: 'custom',
                                    customAudioId: asset.id,
                                  }
                                : lane
                            ),
                          };
                        }
                        return {
                          ...pat,
                          lanes: [
                            ...pat.lanes,
                            {
                              id: `lane-${Date.now().toString(36)}`,
                              name: asset.name.slice(0, 14),
                              sampleType: 'custom',
                              customAudioId: asset.id,
                              volume: 1.0,
                              pan: 0,
                              pitch: 0,
                              mute: false,
                              solo: false,
                              steps: Array.from({ length: pat.stepsCount }, () => ({
                                active: false,
                                velocity: 100,
                                pitchOffset: 0,
                                panOffset: 0,
                                probability: 100,
                                flam: false,
                                rollCount: 1,
                              })),
                            },
                          ],
                        };
                      }),
                    };
                  });
                  showToast(`Loaded sample "${asset.name}"`);
                  return asset;
                }}
              />
            )}

            {activeTab === 'pianoroll' && (
              <PianoRollView
                project={project}
                currentBeat={currentBeat}
                isPlaying={isPlaying}
                lang={lang}
                canUndo={historyPast.length > 0}
                canRedo={historyFuture.length > 0}
                onUndo={handleUndo}
                onRedo={handleRedo}
                onToggleSnap={() =>
                  commitProject((prev) => ({ ...prev, snapToGrid: !prev.snapToGrid }), false)
                }
                onChangeQuantize={(quantize) =>
                  commitProject((prev) => ({ ...prev, quantize }), false)
                }
                onSelectTrack={(trackId) =>
                  commitProject((prev) => ({ ...prev, selectedTrackId: trackId }), false)
                }
                onSelectClip={(clipId) =>
                  commitProject((prev) => ({ ...prev, selectedClipId: clipId }), false)
                }
                onUpdateTrack={handleUpdateTrack}
                onUpdateClipNotes={(clipId, notes) =>
                  commitProject((prev) => ({
                    ...prev,
                    clips: prev.clips.map((c) => (c.id === clipId ? { ...c, notes } : c)),
                  }))
                }
                onUpdateClipDuration={(clipId, durationBeats) =>
                  commitProject((prev) => ({
                    ...prev,
                    clips: prev.clips.map((c) =>
                      c.id === clipId ? { ...c, durationBeats } : c
                    ),
                  }))
                }
                onCreateMidiClip={(trackId) => {
                  const tr = project.tracks.find((t) => t.id === trackId);
                  const newClip: Clip = {
                    id: `clip-midi-${Date.now().toString(36)}`,
                    trackId,
                    name: `${tr?.name ?? 'MIDI'} Pattern`,
                    type: 'midi',
                    startBeat: 0,
                    durationBeats: 8,
                    color: tr?.color ?? '#3B82F6',
                    notes: [],
                  };
                  commitProject((prev) => ({
                    ...prev,
                    clips: [...prev.clips, newClip],
                    selectedTrackId: trackId,
                    selectedClipId: newClip.id,
                  }));
                }}
                externalPressedPitches={activeMidiPitches}
              />
            )}

            {activeTab === 'mixer' && (
              <MixerAndFxView
                project={project}
                isPlaying={isPlaying}
                userPresets={userPresets}
                lang={lang}
                isRecording={isRecording}
                onSelectTrack={(trackId) =>
                  commitProject((prev) => ({ ...prev, selectedTrackId: trackId }), false)
                }
                onUpdateTrack={handleUpdateTrack}
                onUpdateProject={(patch, recordHistory = true) =>
                  commitProject((prev) => ({ ...prev, ...patch }), recordHistory)
                }
                onUpdateMasterVolume={(masterVolume) =>
                  commitProject((prev) => ({ ...prev, masterVolume }), false)
                }
                onUpdateMasterEffects={(masterEffects) =>
                  commitProject((prev) => ({ ...prev, masterEffects }))
                }
                onOpenPlugin={(target, trackId, fxId) =>
                  setOpenPluginTarget({ target, trackId, fxId })
                }
                onSaveUserPreset={(name, kind, effects) => {
                  const preset: UserPresetRecord = {
                    id: `usr-fx-${Date.now().toString(36)}`,
                    name,
                    kind,
                    effects: effects.map((e) => ({ ...e, params: { ...e.params } })),
                    createdAt: Date.now(),
                  };
                  setUserPresets((prev) => [preset, ...prev]);
                  saveUserPresetToDb(preset).catch(() => undefined);
                  showToast(`Saved preset "${name}"`);
                }}
                initialShowAiMixer={mixerOpenAiOnMount}
                onApplyAiMixReport={(report: AIMixReport) => {
                  commitProject((prev) => applyAiMixReportToProject(prev, report));
                  showToast('AI Mix recommendations applied');
                }}
                onNotifyWithUndo={(msg) =>
                  showToast(msg, {
                    actionLabel: lang === 'ar' ? '\u062a\u0631\u0627\u062c\u0639' : 'Undo',
                    onAction: handleUndo,
                  })
                }
              />
            )}

            {activeTab === 'vocals' && (
              <VocalStudioView
                project={project}
                isRecording={isRecording}
                isPlaying={isPlaying}
                audioAssets={audioAssets}
                lang={lang}
                onSelectTrack={(trackId) =>
                  commitProject((prev) => ({ ...prev, selectedTrackId: trackId }), false)
                }
                onUpdateTrack={handleUpdateTrack}
                onUpdateProject={(patch) =>
                  commitProject((prev) => ({ ...prev, ...patch }), false)
                }
                onTogglePlay={handleTogglePlay}
                onStartVocalRecord={handleStartVocalRecord}
                onStopVocalRecord={handleStopVocalRecord}
                onImportVocalFile={(trackId, file) =>
                  handleImportAudioFile(
                    file,
                    trackId ? { targetTrackId: trackId } : { createNewTrack: true }
                  )
                }
                onTrimVocalTake={handleTrimVocalTake}
                onSplitVocalTake={handleSplitVocalTake}
                onBounceCompToTrack={handleBounceCompToTrack}
                onSaveProcessedVocal={handleSaveProcessedVocal}
                onAddAudioTrack={() => handleAddTrack('audio')}
              />
            )}

            {(activeTab === 'library' || activeTab === 'samples') && (
              <SoundLibraryView
                project={project}
                lang={lang}
                audioAssets={audioAssets}
                onLoadDrumKit={handleLoadDrumKit}
                onInsertMelodicLoop={(loopId, includeOptionalLayer) => {
                  commitProject((prev) =>
                    insertMelodicLoopIntoProject(prev, loopId, { includeOptionalLayer })
                  );
                }}
                onApplyVocalPreset={(presetId) => {
                  const vp = VOCAL_PRESETS.find((p) => p.id === presetId);
                  if (!vp) return;
                  commitProject((prev) => {
                    let tracks = prev.tracks;
                    let vocalTrack =
                      prev.tracks.find((t) => t.type === 'audio') ?? prev.tracks[0];
                    if (!vocalTrack) {
                      vocalTrack = {
                        id: `trk-vox-${Date.now().toString(36)}`,
                        name: 'Audio 1',
                        type: 'audio',
                        color: '#BE3AFC',
                        instrument: 'piano',
                        volume: 1.0,
                        pan: 0,
                        mute: false,
                        solo: false,
                        armed: true,
                        inputGain: 1.0,
                        directMonitor: false,
                        sendReverb: 0,
                        sendDelay: 0,
                        busTarget: 'vocals',
                        effects: [],
                        takes: [],
                        compRegions: [],
                      };
                      tracks = [...prev.tracks, vocalTrack];
                    }
                    return {
                      ...prev,
                      tracks: tracks.map((t) =>
                        t.id !== vocalTrack.id
                          ? t
                          : {
                              ...t,
                              effects: vp.effects.map((fx) => ({
                                ...fx,
                                id: `fx-${fx.type}-${Math.random().toString(36).slice(2, 6)}`,
                                params: { ...fx.params },
                              })),
                            }
                      ),
                    };
                  });
                }}
                onApplyMasterPreset={(presetId) => {
                  const mp = MASTER_PRESETS.find((p) => p.id === presetId);
                  if (!mp) return;
                  commitProject((prev) => ({
                    ...prev,
                    masterEffects: mp.effects.map((fx) => ({
                      ...fx,
                      id: `mfx-${fx.type}-${Math.random().toString(36).slice(2, 6)}`,
                      params: { ...fx.params },
                    })),
                  }));
                }}
                onImportAudioClip={(file) => handleImportAudioFile(file)}
                onImportMidiFile={handleImportMidiFile}
              />
            )}

            {activeTab === 'instruments' && (
              <InstrumentsView
                project={project}
                lang={lang}
                onSelectTrack={(trackId) =>
                  commitProject((prev) => ({ ...prev, selectedTrackId: trackId }), false)
                }
                onUpdateTrack={handleUpdateTrack}
                onUpdateInstrumentSettings={handleUpdateInstrumentSettings}
                onOpenPianoRoll={() => navigateTo('pianoroll')}
                externalPressedPitches={activeMidiPitches}
                octave={qwertyOctave}
                onChangeOctave={setQwertyOctave}
                onLiveNoteOn={handleLiveInstrumentNoteOn}
                onLiveNoteOff={handleLiveInstrumentNoteOff}
                standaloneInstrumentId={standaloneInstrumentId}
                onChangeStandaloneInstrument={(instId) => {
                  standaloneInstrumentRef.current = instId;
                  visitedInstrumentsSincePianoRollRef.current = true;
                  setStandaloneInstrumentId(instId);
                }}
              />
            )}

            {activeTab === 'effects' && (
              <EffectsHubView
                project={project}
                lang={lang}
                onSelectTrack={(trackId) =>
                  commitProject((prev) => ({ ...prev, selectedTrackId: trackId }), false)
                }
                onUpdateTrack={handleUpdateTrack}
                onUpdateMasterEffects={(masterEffects) =>
                  commitProject((prev) => ({ ...prev, masterEffects }))
                }
                onCreateTrackWithEffect={(type, fx) => {
                  const id = `trk-${Date.now().toString(36)}`;
                  const count = projectRef.current.tracks.filter((t) => t.type === type).length + 1;
                  const colorMap: Record<TrackType, string> = {
                    audio: '#BE3AFC',
                    midi: '#21ED5C',
                    drum: '#FB7628',
                    automation: '#01E4F2',
                  };
                  const nameMap: Record<TrackType, string> = {
                    audio: `Audio ${count}`,
                    midi: `Synth ${count}`,
                    drum: `Drums ${count}`,
                    automation: `Auto ${count}`,
                  };
                  const newTrack: Track = {
                    id,
                    name: nameMap[type],
                    type,
                    color: colorMap[type],
                    instrument: type === 'drum' ? 'drum-kit' : 'grand-piano',
                    volume: 1.0,
                    pan: 0,
                    mute: false,
                    solo: false,
                    armed: type === 'audio',
                    inputGain: 1.0,
                    directMonitor: false,
                    sendReverb: 0,
                    sendDelay: 0,
                    busTarget: type === 'drum' ? 'drums' : type === 'audio' ? 'vocals' : 'music',
                    effects: [fx],
                    takes: [],
                    compRegions: [],
                  };
                  commitProject((prev) => ({
                    ...prev,
                    tracks: [...prev.tracks, newTrack],
                    selectedTrackId: id,
                  }));
                  return { id, name: newTrack.name };
                }}
                onNotifyWithUndo={(msg) =>
                  showToast(msg, {
                    actionLabel: lang === 'ar' ? '\u062a\u0631\u0627\u062c\u0639' : 'Undo',
                    onAction: handleUndo,
                  })
                }
                onOpenPlugin={(target, trackId, fxId) =>
                  setOpenPluginTarget({ target, trackId, fxId })
                }
              />
            )}

            {activeTab === 'mastering' && (
              <MasteringView
                project={project}
                isPlaying={isPlaying}
                lang={lang}
                onUpdateMasterVolume={(masterVolume) =>
                  commitProject((prev) => ({ ...prev, masterVolume }), false)
                }
                onUpdateMasterEffects={(masterEffects) =>
                  commitProject((prev) => ({ ...prev, masterEffects }))
                }
                onOpenPlugin={(target, trackId, fxId) =>
                  setOpenPluginTarget({ target, trackId, fxId })
                }
                onOpenExport={() => setModalMode('export')}
                onApplyAiMasterReport={(report: AIMasterReport) => {
                  commitProject((prev) => applyAiMasterReportToProject(prev, report));
                  showToast('AI Mastering chain applied');
                }}
              />
            )}

            {activeTab === 'ai-assistant' && (
              <AIAssistantView
                project={project}
                lang={lang}
                provider={aiProvider}
                onOpenAiSettings={() => navigateTo('settings')}
                canUndo={historyPast.length > 0}
                canRedo={historyFuture.length > 0}
                onUndo={handleUndo}
                onRedo={handleRedo}
                tasks={aiTasks}
                activeTask={activeAiTask}
                onCancelTask={cancelAiTask}
                runTask={runAiTask}
                onApproveProposal={(proposal: AIProposal) => {
                  commitProject((prev) => applyAiProposalToProject(prev, proposal));
                  showToast(
                    lang === 'ar' ? '\u062a\u0645 \u062a\u0637\u0628\u064a\u0642 \u062e\u0637\u0629 \u0627\u0644\u0645\u0633\u0627\u0639\u062f \u0639\u0644\u0649 \u0627\u0644\u0645\u0634\u0631\u0648\u0639' : 'Proposal applied to session'
                  );
                }}
                onOpenWorkspace={(tab) => navigateTo(tab)}
              />
            )}

            {activeTab === 'ai-beatmaker' && (
              <AIBeatMakerPanel
                project={project}
                lang={lang}
                provider={aiProvider}
                onOpenAiSettings={() => navigateTo('settings')}
                isPlaying={isPlaying}
                onTogglePlay={handleTogglePlay}
                onUpdateTrack={handleUpdateTrack}
                onInsertBeatToProject={async (generated: GeneratedBeatResult, replacePattern: boolean) => {
                  let beat = generated;
                  let useMine = true;
                  try {
                    useMine = localStorage.getItem(USE_MY_SOUNDS_KEY) !== 'off';
                  } catch {
                    // storage blocked: keep the default
                  }
                  if (useMine) {
                    try {
                      const files = await pickMySounds(beat.pattern.lanes.map((l) => l.sampleType));
                      const ids = new Map<string, string>();
                      for (const [type, file] of files) {
                        let asset = Object.values(audioAssets).find((x) => x.name === file.name);
                        if (!asset) {
                          const added = await audioEngine.decodeUploadedFile(file);
                          setAudioAssets((prev) => ({ ...prev, [added.id]: added }));
                          await persistAudioAsset(added);
                          asset = added;
                        }
                        await audioEngine.loadAudioAsset(asset);
                        ids.set(type, asset.id);
                      }
                      beat = {
                        ...beat,
                        pattern: {
                          ...beat.pattern,
                          lanes: beat.pattern.lanes.map((l) =>
                            ids.has(l.sampleType) ? { ...l, customAudioId: ids.get(l.sampleType) } : l
                          ),
                        },
                      };
                    } catch {
                      showToast(lang === 'ar' ? 'ماقدرتش أقرا أصواتك، فاستخدمت أصوات التطبيق' : 'Could not read your sounds, used the built-in ones');
                    }
                  }
                  commitProject((prev) =>
                    applyGeneratedBeatToProject(prev, beat, { replaceExistingPattern: replacePattern })
                  );
                  showToast(
                    lang === 'ar'
                      ? '\u062a\u0645 \u0625\u062f\u0631\u0627\u062c \u0627\u0644\u0628\u064a\u062a \u0641\u064a \u0627\u0644\u0645\u0634\u0631\u0648\u0639'
                      : 'Generated beat inserted into session'
                  );
                }}
                onOpenPianoRoll={() => navigateTo('pianoroll')}
                onOpenPlaylist={() => navigateTo('playlist')}
              />
            )}

            {activeTab === 'ai-song' && (
              <div
                className="flex-1 h-full min-h-0 overflow-y-auto studio-scroll bg-[var(--studio-bg)] p-2 sm:p-3"
                data-testid="ai-song-view"
              >
                <SongStudio
                  lang={lang}
                  onAddToProject={(file) => handleImportAudioFile(file, { createNewTrack: true, startBeat: 0 })}
                />
              </div>
            )}

            {activeTab === 'ai-audio-tools' && (
              <AIAudioToolsView
                audioAssets={audioAssets}
                bpm={project.bpm}
                lang={lang}
                onImportMidiToPianoRoll={(notes: MidiNote[], detectedBpm: number, title: string) => {
                  commitProject((prev) => {
                    const midiTrack =
                      prev.tracks.find((tr) => tr.type === 'midi') ?? prev.tracks[0];
                    if (!midiTrack) return prev;
                    const maxBeat = notes.reduce(
                      (m, n) => Math.max(m, n.startBeat + n.durationBeats),
                      4
                    );
                    const clip: Clip = {
                      id: `clip-a2m-${Date.now().toString(36)}`,
                      trackId: midiTrack.id,
                      name: title,
                      type: 'midi',
                      startBeat: 0,
                      durationBeats: Math.max(4, Math.ceil(maxBeat / 4) * 4),
                      color: midiTrack.color,
                      notes,
                    };
                    return {
                      ...prev,
                      bpm: detectedBpm || prev.bpm,
                      clips: [...prev.clips, clip],
                      selectedTrackId: midiTrack.id,
                      selectedClipId: clip.id,
                    };
                  });
                  navigateTo('pianoroll');
                }}
                onSaveStemAssetToPlaylist={(asset, trackName) => {
                  setAudioAssets((prev) => ({ ...prev, [asset.id]: asset }));
                  persistAudioAsset(asset).catch(() => {});
                  audioEngine.loadAudioAsset(asset).catch((err) => {
                    setStorageError(formatStorageErrorMessage(err, 'Stem buffer load failed'));
                  });
                  const newTrackId = `trk-stem-${Date.now().toString(36)}`;
                  commitProject((prev) => {
                    const newTrack: Track = {
                      id: newTrackId,
                      name: trackName,
                      type: 'audio',
                      color: '#3697FC',
                      instrument: 'piano',
                      volume: 0.85,
                      pan: 0,
                      mute: false,
                      solo: false,
                      armed: false,
                      inputGain: 1,
                      directMonitor: false,
                      sendReverb: 0.12,
                      sendDelay: 0.05,
                      busTarget: 'music',
                      effects: [],
                      takes: [],
                      compRegions: [],
                    };
                    const clip: Clip = {
                      id: `clip-stem-${Date.now().toString(36)}`,
                      trackId: newTrackId,
                      name: asset.name,
                      type: 'audio',
                      startBeat: 0,
                      durationBeats: Math.max(1, (asset.durationSec * prev.bpm) / 60),
                      color: '#3697FC',
                      audioAssetId: asset.id,
                      waveformPeaks: asset.peaks,
                    };
                    return {
                      ...prev,
                      tracks: [...prev.tracks, newTrack],
                      clips: [...prev.clips, clip],
                      selectedTrackId: newTrackId,
                      selectedClipId: clip.id,
                    };
                  });
                  showToast(`Added "${trackName}" to Playlist`);
                }}
                onApplyDetectedBpm={(bpm) => {
                  applyDetectedBpm(bpm);
                }}
              />
            )}

            {activeTab === 'settings' && (
              <SettingsView
                project={project}
                lang={lang}
                theme={theme}
                allowPortrait={allowPortrait}
                landscapeLockError={landscapeLockError}
                qwertyOctave={qwertyOctave}
                detectTempoMode={detectTempoMode}
                onChangeDetectTempoMode={handleChangeDetectTempoMode}
                onSelectTheme={(nextTheme) => setTheme(nextTheme)}
                onToggleLang={() => setLang((prev) => (prev === 'en' ? 'ar' : 'en'))}
                onToggleAllowPortrait={() => setAllowPortrait((v) => !v)}
                onRequestLandscapeLock={handleRequestLandscapeLock}
                onUpdateProject={(patch, recordHistory = false) =>
                  commitProject((prev) => ({ ...prev, ...patch }), recordHistory)
                }
                onOpenShortcutsHelp={
                  desktopKeyboardEnabled ? () => setShortcutsHelpOpen((v) => !v) : undefined
                }
                onOpenProjectsModal={() => setModalMode('projects')}
              />
            )}
          </ScreenErrorBoundary>
        </main>
      </div>

      {isPortraitMobile && (
        <nav
          aria-label="Mobile Studio Navigation"
          dir={lang === 'ar' ? 'rtl' : 'ltr'}
          className="h-14 shrink-0 border-t border-[var(--studio-border)] bg-[var(--studio-surface)] flex items-center justify-around px-1 z-30"
        >
          {(
            [
              { id: 'dashboard', label: 'Home', labelAr: '\u0627\u0644\u0631\u0626\u064a\u0633\u064a\u0629', icon: Home },
              { id: 'playlist', label: 'Workspace', labelAr: '\u0627\u0644\u0639\u0645\u0644', icon: Layers },
              { id: 'pianoroll', label: 'Piano Roll', labelAr: '\u0628\u064a\u0627\u0646\u0648', icon: Piano },
              { id: 'mixer', label: 'Mixer', labelAr: '\u0627\u0644\u0645\u064a\u0643\u0633\u0631', icon: Sliders },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 px-2 py-1 rounded-lg min-w-[52px] min-h-[44px] touch-hit-44 ${
                  active
                    ? 'text-[var(--studio-violet-light)]'
                    : 'text-[var(--studio-text-muted)]'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="text-[10px] font-medium truncate">
                  {lang === 'ar' ? item.labelAr : item.label}
                </span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setPortraitMoreOpen((v) => !v)}
            className="flex flex-col items-center justify-center gap-0.5 px-2 py-1 rounded-lg min-w-[52px] min-h-[44px] touch-hit-44 text-[var(--studio-text-muted)]"
          >
            <MoreHorizontal className="w-4 h-4" />
            <span className="text-[10px] font-medium">
              {lang === 'ar' ? '\u0627\u0644\u0645\u0632\u064a\u062f' : 'More'}
            </span>
          </button>
        </nav>
      )}

      {isPortraitMobile && portraitMoreOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-xs flex items-end"
          onClick={() => setPortraitMoreOpen(false)}
        >
          <div
            dir={lang === 'ar' ? 'rtl' : 'ltr'}
            data-testid="mobile-more-drawer"
            className="w-full max-h-[82vh] overflow-y-auto studio-scroll rounded-t-2xl border-t border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[var(--studio-text-strong)]">
                {lang === 'ar'
                  ? '\u062c\u0645\u064a\u0639 \u0627\u0633\u062a\u0648\u062f\u064a\u0648\u0647\u0627\u062a \u0627\u0644\u0639\u0645\u0644 \u0648\u0645\u0633\u0627\u062d\u0627\u062a \u0627\u0644\u0630\u0643\u0627\u0621 \u0627\u0644\u0627\u0635\u0637\u0646\u0627\u0639\u064a'
                  : 'All Studio Workspaces & AI Tools'}
              </span>
              <button
                type="button"
                onClick={() => setPortraitMoreOpen(false)}
                aria-label={lang === 'ar' ? '\u0625\u063a\u0644\u0627\u0642 \u0642\u0627\u0626\u0645\u0629 \u0645\u0633\u0627\u062d\u0627\u062a \u0627\u0644\u0639\u0645\u0644' : 'Close workspaces menu'}
                className="w-8 h-8 rounded-lg bg-[var(--studio-elevated)] flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'playlist', label: 'Workspace', labelAr: '\u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u062a\u0634\u063a\u064a\u0644', icon: Layers },
                  { id: 'sequencer', label: 'Beat Maker', labelAr: '\u0635\u0627\u0646\u0639 \u0627\u0644\u0625\u064a\u0642\u0627\u0639\u0627\u062a', icon: Drum },
                  { id: 'pianoroll', label: 'Piano Roll', labelAr: '\u0628\u064a\u0627\u0646\u0648 \u0631\u0648\u0644', icon: Piano },
                  { id: 'mixer', label: 'Mixer & FX', labelAr: '\u0627\u0644\u062e\u0644\u0627\u0637 \u0648\u0627\u0644\u0645\u0624\u062b\u0631\u0627\u062a', icon: Sliders },
                  { id: 'vocals', label: 'Vocals', labelAr: '\u0627\u0644\u062a\u0633\u062c\u064a\u0644', icon: Mic },
                  { id: 'library', label: 'Sounds', labelAr: '\u0627\u0644\u0623\u0635\u0648\u0627\u062a', icon: FolderOpen },
                  { id: 'instruments', label: 'Instruments', labelAr: '\u0627\u0644\u0622\u0644\u0627\u062a', icon: Music2 },
                  { id: 'effects', label: 'Effects', labelAr: '\u0627\u0644\u062a\u0623\u062b\u064a\u0631\u0627\u062a', icon: Sparkles },
                  { id: 'mastering', label: 'Mastering', labelAr: '\u0627\u0644\u0645\u0627\u0633\u062a\u0631\u064a\u0646\u063a', icon: Activity },
                  { id: 'ai-assistant', label: 'AI Assistant', labelAr: '\u0645\u0633\u0627\u0639\u062f \u0627\u0644\u0630\u0643\u0627\u0621', icon: Bot },
                  { id: 'ai-beatmaker', label: 'AI Beat Maker', labelAr: '\u0635\u0627\u0646\u0639 \u0628\u064a\u062a\u0627\u062a AI', icon: Wand2 },
                  { id: 'ai-song', label: 'AI Singer', labelAr: 'المغني الذكي', icon: Music },
                  { id: 'ai-audio-tools', label: 'AI Audio', labelAr: '\u0623\u062f\u0648\u0627\u062a \u0635\u0648\u062a AI', icon: AudioLines },
                  { id: 'settings', label: 'Settings', labelAr: '\u0627\u0644\u0625\u0639\u062f\u0627\u062f\u0627\u062a', icon: Settings },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`more-menu-item-${item.id}`}
                    onClick={() => navigateTo(item.id)}
                    className={`min-h-[68px] px-2 py-2.5 rounded-xl border text-[11px] font-medium flex flex-col items-center justify-center gap-1.5 text-center ${
                      activeTab === item.id
                        ? 'studio-nav-active border-transparent'
                        : 'border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-text-secondary)]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="leading-snug whitespace-normal break-words">
                      {lang === 'ar' ? item.labelAr : item.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {showLandscapeGate && (
        <div
          data-testid="landscape-gate-overlay"
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-6 text-center"
        >
          <div className="max-w-sm w-full rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] studio-hw-card p-6 space-y-4 shadow-2xl">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-[var(--studio-violet-tint)] border border-[var(--studio-accent-border)] flex items-center justify-center">
              <RotateCw className="w-6 h-6 text-[var(--studio-violet-light)]" />
            </div>
            <h2 className="text-base font-bold text-[var(--studio-text-strong)]">
              {lang === 'ar' ? '\u064a\u064f\u0646\u0635\u062d \u0628\u0627\u0644\u0648\u0636\u0639 \u0627\u0644\u0623\u0641\u0642\u064a \u0644\u0644\u0627\u0633\u062a\u0648\u062f\u064a\u0648' : 'Landscape Studio Recommended'}
            </h2>
            <p className="text-xs text-[var(--studio-text-muted)] leading-relaxed">
              {lang === 'ar'
                ? '\u0623\u062f\u0650\u0631 \u0647\u0627\u062a\u0641\u0643 \u0623\u0641\u0642\u064a\u0627\u064b \u0644\u0644\u062d\u0635\u0648\u0644 \u0639\u0644\u0649 \u0645\u0633\u0627\u062d\u0629 \u0639\u0645\u0644 \u0623\u0648\u0633\u0639 \u0641\u064a \u0627\u0644\u0645\u064a\u0643\u0633\u0631 \u0648\u0627\u0644\u0628\u064a\u0627\u0646\u0648 \u0631\u0648\u0644\u060c \u0623\u0648 \u0641\u0639\u0651\u0644 \u0648\u0636\u0639 \u0627\u0644\u0628\u0648\u0631\u062a\u0631\u064a\u0647 \u0644\u0644\u0645\u062a\u0627\u0628\u0639\u0629 \u0641\u0648\u0631\u0627\u064b.'
                : 'Rotate your device horizontally for full mixer faders and piano roll lanes, or enable Portrait Mode below.'}
            </p>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                data-testid="switch-to-landscape-btn"
                onClick={handleRequestLandscapeLock}
                className="h-11 rounded-xl studio-btn-primary text-xs font-semibold flex items-center justify-center gap-2 touch-hit-44"
              >
                <RotateCw className="w-4 h-4" />
                <span>{lang === 'ar' ? '\u0627\u0644\u062a\u0628\u062f\u064a\u0644 \u0644\u0644\u0648\u0636\u0639 \u0627\u0644\u0623\u0641\u0642\u064a' : 'Switch to Landscape'}</span>
              </button>
              <button
                type="button"
                data-testid="allow-portrait-modal-btn"
                onClick={() => setAllowPortrait(true)}
                className="h-11 rounded-xl bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-semibold text-[var(--studio-text-strong)] flex items-center justify-center gap-2 touch-hit-44"
              >
                <Smartphone className="w-4 h-4 text-[var(--studio-teal-text)]" />
                <span>{lang === 'ar' ? '\u0627\u0644\u0633\u0645\u0627\u062d \u0628\u0648\u0636\u0639 \u0627\u0644\u0628\u0648\u0631\u062a\u0631\u064a\u0647' : 'Allow Portrait Mode'}</span>
              </button>
            </div>
            {landscapeLockError && (
              <p
                role="alert"
                dir="auto"
                data-testid="modal-landscape-lock-error"
                className="rounded-xl border border-[var(--studio-accent-border)] bg-[var(--studio-violet-tint)] px-3 py-2.5 text-xs leading-relaxed text-[var(--studio-amber-text)]"
              >
                {landscapeLockError}
              </p>
            )}
          </div>
        </div>
      )}

      {modalMode && (
        <ProjectsAndExportModal
          lang={lang}
          mode={modalMode}
          project={project}
          savedProjects={savedProjects}
          audioAssets={audioAssets}
          onClose={() => setModalMode(null)}
          onRenameProject={(name) => commitProject((prev) => ({ ...prev, name }), false)}
          onSaveProjectNow={async () => {
            const pending = Array.from(getPendingSavesMap().values());
            if (pending.length > 0) await Promise.all(pending);
            const cur = projectRef.current;
            const refIds = collectReferencedAudioAssetIds(cur);
            if (refIds.length > 0) {
              let check = await verifyAudioAssetsPersistedInDb(refIds);
              if (!check.ok) {
                const dirtyMap = getDirtyAssetsMap();
                for (const missId of check.missingIds) {
                  const candidate = dirtyMap.get(missId) ?? audioAssetsRef.current[missId];
                  if (
                    candidate &&
                    ((candidate.encodedBytes && candidate.encodedBytes.byteLength > 0) ||
                      (candidate.channels &&
                        candidate.channels.length > 0 &&
                        candidate.channels[0].length > 0))
                  ) {
                    await persistAudioAsset(candidate);
                  }
                }
                check = await verifyAudioAssetsPersistedInDb(refIds);
                if (!check.ok) {
                  const errMsg = `Audio files missing from offline storage (${check.missingIds.join(', ')}). Save did not complete.`;
                  setStorageError(errMsg);
                  throw new Error(errMsg);
                }
              }
            }
            await saveProjectToDb(cur);
            const list = await loadAllProjectsFromDb();
            setSavedProjects(list.map((p) => normalizeProjectState(p)));
            setStorageError('');
          }}
          onLoadProject={(proj) => {
            const normalized = normalizeProjectState(proj);
            setProject(normalized);
            setHistoryPast([]);
            setHistoryFuture([]);
            void hydrateProjectAudioAssets(normalized);
          }}
          onCreateBlankProject={() => {
            handleStop();
            const fresh = normalizeProjectState(createBlankProject());
            setProject(fresh);
            setHistoryPast([]);
            setHistoryFuture([]);
            showToast(lang === 'ar' ? '\u062a\u0645 \u0625\u0646\u0634\u0627\u0621 \u0645\u0634\u0631\u0648\u0639 \u062c\u062f\u064a\u062f \u0641\u0627\u0631\u063a' : 'Created new blank project');
          }}
          onCreateFromTemplate={(tplId) => {
            const fresh = normalizeProjectState(createProjectFromTemplate(tplId));
            setProject(fresh);
            setHistoryPast([]);
            setHistoryFuture([]);
          }}
          onDeleteProject={(id) => {
            deleteProjectFromDb(id)
              .then(() => loadAllProjectsFromDb())
              .then((list) => setSavedProjects(list.map((p) => normalizeProjectState(p))))
              .catch((err) => {
                setStorageError(formatStorageErrorMessage(err, 'Delete project failed'));
              });
          }}
          onUpdateProjectSettings={(patch) =>
            commitProject((prev) => ({ ...prev, ...patch }), false)
          }
          onImportProjectBundle={handleImportProjectBundle}
          onEnsureAssetsLoaded={() => hydrateProjectAudioAssets(projectRef.current)}
        />
      )}

      {playlistFxRackTrackId &&
        (() => {
          const rackTrack = project.tracks.find((tr) => tr.id === playlistFxRackTrackId);
          if (!rackTrack) return null;
          return (
            <InsertRackDrawer
              target={{
                kind: 'track',
                id: rackTrack.id,
                label: rackTrack.name,
                accentColor: rackTrack.color,
              }}
              effects={rackTrack.effects}
              lang={lang}
              onUpdateEffects={(nextEffects) =>
                handleUpdateTrack(rackTrack.id, { effects: nextEffects })
              }
              onOpenPlugin={(fxId) => {
                setPlaylistFxRackTrackId(null);
                setOpenPluginTarget({ target: 'track', trackId: rackTrack.id, fxId });
              }}
              onNotifyWithUndo={(msg) =>
                showToast(msg, {
                  actionLabel: lang === 'ar' ? '\u062a\u0631\u0627\u062c\u0639' : 'Undo',
                  onAction: handleUndo,
                })
              }
              onClose={() => setPlaylistFxRackTrackId(null)}
            />
          );
        })()}

      {resolvedPlugin && (
        <EffectPluginWindow
          effect={resolvedPlugin.fx}
          effectsChain={resolvedPlugin.chain}
          targetName={resolvedPlugin.targetName}
          targetVolume={resolvedPlugin.targetVolume}
          trackId={resolvedPlugin.trackId}
          bpm={project.bpm}
          isPlaying={isPlaying}
          lang={lang}
          userPresets={userPresets}
          onTogglePlay={handleTogglePlay}
          onChange={resolvedPlugin.onChange}
          onSelectPlugin={(fxId) =>
            setOpenPluginTarget((prev) => (prev ? { ...prev, fxId } : null))
          }
          onUpdateChain={resolvedPlugin.onUpdateChain}
          onChangeTargetVolume={resolvedPlugin.onChangeTargetVolume}
          onClose={() => setOpenPluginTarget(null)}
          onSavePreset={(fx, customName) => {
            const name = customName?.trim() || `${fx.name} Preset`;
            const preset: UserPresetRecord = {
              id: `usr-plg-${Date.now().toString(36)}`,
              name,
              kind: openPluginTarget?.target === 'master' ? 'master' : 'effects',
              effects: [{ ...fx, params: { ...fx.params } }],
              createdAt: Date.now(),
            };
            setUserPresets((prev) => [preset, ...prev]);
            saveUserPresetToDb(preset).catch(() => undefined);
            showToast(`Saved plugin preset "${name}"`);
          }}
        />
      )}

      {shortcutsHelpOpen && (
        <KeyboardShortcutsModal
          lang={lang}
          octave={qwertyOctave}
          activePitches={activeMidiPitches}
          fullKeyboardMode={fullKeyboardMode}
          onToggleFullKeyboardMode={() => setFullKeyboardMode((v) => !v)}
          onClose={() => setShortcutsHelpOpen(false)}
        />
      )}

      <OfflineIndicator lang={lang} />

      {toastState && (
        <div
          role="status"
          dir={lang === 'ar' ? 'rtl' : 'ltr'}
          data-testid="studio-toast"
          className="fixed bottom-16 md:bottom-4 end-4 z-[60] max-w-[min(92vw,420px)] rounded-xl border border-[var(--studio-teal-border)] bg-[var(--studio-surface)] px-3.5 py-2 text-xs font-medium text-[var(--studio-teal-text)] shadow-xl flex items-center gap-3"
        >
          <span className="whitespace-normal break-words leading-snug">{toastState.message}</span>
          {toastState.actionLabel && toastState.onAction && (
            <button
              type="button"
              data-testid="studio-toast-undo"
              onClick={() => {
                const action = toastState.onAction;
                setToastState(null);
                action?.();
              }}
              className="shrink-0 min-h-[32px] px-2.5 rounded-lg bg-[var(--studio-teal)] text-[var(--studio-teal-contrast)] font-bold hover:opacity-90 transition-opacity"
            >
              {toastState.actionLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default App;
