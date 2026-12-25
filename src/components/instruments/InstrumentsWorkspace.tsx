import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Clock,
  Heart,
  Music2,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { audioEngine } from '../../core/audioEngine';
import { normalizeProjectState } from '../../core/dsp';
import {
  applyControlPatchToSettings,
  getCategoryCssVars,
  matchesInstrumentQuery,
  pushRecentInstrument,
  readFavoriteInstruments,
  readInstrumentsFiltersExpanded,
  readInstrumentsPanelExpanded,
  readRecentInstruments,
  resolveInstrumentControls,
  toggleFavoriteInstrument,
  writeInstrumentsFiltersExpanded,
  writeInstrumentsPanelExpanded,
} from '../../core/instruments/discovery';
import {
  clampMidiToInstrumentRange,
  getInstrumentDefinition,
  INSTRUMENT_CATEGORIES,
  INSTRUMENT_REGISTRY,
  resolveInstrumentId,
} from '../../core/instruments/registry';
import {
  CanonicalInstrumentId,
  InstrumentCategory,
  InstrumentControlSettings,
  InstrumentId,
  Language,
  ProjectState,
  Track,
} from '../../core/types';
import { useViewportOrientation } from '../../hooks/useViewportOrientation';
import { InstrumentCard } from './InstrumentCard';
import { InstrumentControlPanel } from './InstrumentControlPanel';
import { InstrumentSvgIcon } from './InstrumentIcons';

type ChipFilter = 'all' | 'favorites' | 'recent' | InstrumentCategory;

export interface InstrumentsViewProps {
  project: ProjectState;
  lang: Language;
  onSelectTrack: (trackId: string) => void;
  onUpdateTrack: (trackId: string, patch: Partial<Track>) => void;
  onUpdateInstrumentSettings?: (
    instrumentId: CanonicalInstrumentId,
    settings: InstrumentControlSettings | undefined
  ) => void;
  onOpenPianoRoll: () => void;
  externalPressedPitches?: number[];
  octave?: number;
  onChangeOctave?: (updater: (prev: number) => number) => void;
  onLiveNoteOn?: (voiceKey: string, midiPitch: number, velocity?: number) => void;
  onLiveNoteOff?: (voiceKey: string) => void;
  standaloneInstrumentId?: CanonicalInstrumentId;
  onChangeStandaloneInstrument?: (id: CanonicalInstrumentId) => void;
}

export const InstrumentsView: React.FC<InstrumentsViewProps> = React.memo(({
  project: rawProject,
  lang,
  onSelectTrack,
  onUpdateTrack,
  onUpdateInstrumentSettings,
  onOpenPianoRoll,
  externalPressedPitches = [],
  octave: controlledOctave,
  onChangeOctave,
  onLiveNoteOn,
  onLiveNoteOff,
  standaloneInstrumentId: controlledStandaloneId,
  onChangeStandaloneInstrument,
}) => {
  const project = useMemo(() => normalizeProjectState(rawProject), [rawProject]);
  const viewport = useViewportOrientation();
  const isCompactLandscape = viewport.isCompactLandscape;
  const isDesktopSplit = viewport.width >= 1024 && !isCompactLandscape;
  const isPortraitOrTablet = !isDesktopSplit && !isCompactLandscape;

  const selectableTracks = useMemo(
    () => project.tracks.filter((tr) => tr.type === 'midi' || tr.type === 'drum'),
    [project.tracks]
  );
  const activeTrack =
    selectableTracks.find((tr) => tr.id === project.selectedTrackId) ??
    selectableTracks[0] ??
    project.tracks[0];

  const [localOctave, setLocalOctave] = useState(4);
  const octave = controlledOctave ?? localOctave;
  const setOctave = onChangeOctave ?? setLocalOctave;

  const [activeFilter, setActiveFilter] = useState<ChipFilter>('all');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [favorites, setFavorites] = useState<CanonicalInstrumentId[]>(() =>
    readFavoriteInstruments()
  );
  const [recentIds, setRecentIds] = useState<CanonicalInstrumentId[]>(() =>
    readRecentInstruments()
  );
  const [previewingId, setPreviewingId] = useState<CanonicalInstrumentId | null>(null);
  const previewBadgeTimerRef = useRef<number | null>(null);

  const [localStandaloneInstrumentId, setLocalStandaloneInstrumentId] = useState<CanonicalInstrumentId>('grand-piano');
  const standaloneInstrumentId = controlledStandaloneId ?? localStandaloneInstrumentId;
  const setStandaloneInstrumentId = useCallback(
    (id: CanonicalInstrumentId) => {
      setLocalStandaloneInstrumentId(id);
      onChangeStandaloneInstrument?.(id);
    },
    [onChangeStandaloneInstrument]
  );
  const [filtersExpanded, setFiltersExpanded] = useState<boolean>(() =>
    readInstrumentsFiltersExpanded()
  );
  const [panelExpanded, setPanelExpanded] = useState<boolean>(() =>
    readInstrumentsPanelExpanded(viewport.width >= 1024 && !viewport.isCompactLandscape)
  );

  const toggleFiltersExpanded = useCallback(() => {
    setFiltersExpanded((prev) => {
      const next = !prev;
      writeInstrumentsFiltersExpanded(next);
      return next;
    });
  }, []);

  const togglePanelExpanded = useCallback(() => {
    setPanelExpanded((prev) => {
      const next = !prev;
      writeInstrumentsPanelExpanded(next);
      return next;
    });
  }, []);

  const selectedInstrumentId: CanonicalInstrumentId = activeTrack
    ? resolveInstrumentId(activeTrack.instrument)
    : standaloneInstrumentId;
  const selectedDef = getInstrumentDefinition(selectedInstrumentId);
  const isDrumKitActive = activeTrack?.type === 'drum' || selectedInstrumentId === 'drum-kit';

  // Sync octave cleanly if user changes track/instrument outside view or selects a restricted instrument
  useEffect(() => {
    const minOct = Math.max(0, Math.floor(selectedDef.minMidi / 12) - 1);
    const maxOct = Math.min(8, Math.floor(selectedDef.maxMidi / 12) - 1);
    setOctave((prev) => Math.max(minOct, Math.min(maxOct, prev)));
  }, [selectedDef.id, selectedDef.minMidi, selectedDef.maxMidi, setOctave]);

  // 120ms debounced search
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    return () => {
      if (previewBadgeTimerRef.current !== null) {
        window.clearTimeout(previewBadgeTimerRef.current);
      }
    };
  }, []);

  const triggerAudition = useCallback(
    (instrumentId: CanonicalInstrumentId, trackSnapshot?: Track) => {
      const def = getInstrumentDefinition(instrumentId);
      const pitch =
        def.id === 'drum-kit'
          ? 36
          : clampMidiToInstrumentRange(def.id, (def.defaultOctave + 1) * 12);

      if (previewBadgeTimerRef.current !== null) {
        window.clearTimeout(previewBadgeTimerRef.current);
      }
      setPreviewingId(def.id);
      previewBadgeTimerRef.current = window.setTimeout(() => {
        setPreviewingId((cur) => (cur === def.id ? null : cur));
      }, 980);

      audioEngine
        .previewInstrumentCard(
          trackSnapshot ?? activeTrack,
          def.id,
          pitch,
          1000,
          project.instrumentSettings?.[def.id]
        )
        .catch(() => undefined);
    },
    [activeTrack, project.instrumentSettings]
  );

  const handleSelectInstrument = useCallback(
    (instrumentId: CanonicalInstrumentId) => {
      const def = getInstrumentDefinition(instrumentId);
      setRecentIds((prev) => pushRecentInstrument(prev, def.id));
      setStandaloneInstrumentId(def.id);

      if (activeTrack) {
        const nextTrack: Track = { ...activeTrack, instrument: def.id as InstrumentId };
        onUpdateTrack(activeTrack.id, { instrument: def.id as InstrumentId });
        triggerAudition(def.id, nextTrack);
      } else {
        triggerAudition(def.id, undefined);
      }

      // Snap octave into comfortable default range for selected instrument
      setOctave(() => def.defaultOctave);
    },
    [activeTrack, onUpdateTrack, triggerAudition, setOctave]
  );

  const handleToggleFavorite = useCallback((id: CanonicalInstrumentId) => {
    setFavorites((prev) => toggleFavoriteInstrument(prev, id));
  }, []);

  const controls = useMemo(
    () => resolveInstrumentControls(project, selectedInstrumentId),
    [project, selectedInstrumentId]
  );

  const handleUpdateControl = useCallback(
    (patch: Partial<InstrumentControlSettings>) => {
      const next = applyControlPatchToSettings(
        project.instrumentSettings?.[selectedInstrumentId],
        patch,
        selectedInstrumentId
      );
      onUpdateInstrumentSettings?.(selectedInstrumentId, next);
      audioEngine.updateLiveInstrumentControls(selectedInstrumentId, {
        volume: patch.volume,
        cutoff: patch.cutoff,
        reverbSend: patch.reverbSend,
      });
    },
    [project.instrumentSettings, selectedInstrumentId, onUpdateInstrumentSettings]
  );

  const handleResetControl = useCallback(
    (key: keyof InstrumentControlSettings) => {
      const cur = { ...(project.instrumentSettings?.[selectedInstrumentId] ?? {}) };
      delete cur[key];
      const cleaned = applyControlPatchToSettings(cur, {}, selectedInstrumentId);
      onUpdateInstrumentSettings?.(selectedInstrumentId, cleaned);
      const defaults = controls.defaults;
      if (key === 'volume' || key === 'cutoff' || key === 'reverbSend') {
        audioEngine.updateLiveInstrumentControls(selectedInstrumentId, {
          volume: key === 'volume' ? defaults.volume : undefined,
          cutoff: key === 'cutoff' ? defaults.cutoff : undefined,
          reverbSend: key === 'reverbSend' ? defaults.reverbSend : undefined,
        });
      }
    },
    [project.instrumentSettings, selectedInstrumentId, onUpdateInstrumentSettings, controls.defaults]
  );

  const handleResetAllControls = useCallback(() => {
    onUpdateInstrumentSettings?.(selectedInstrumentId, undefined);
    audioEngine.updateLiveInstrumentControls(selectedInstrumentId, {
      volume: controls.defaults.volume,
      cutoff: controls.defaults.cutoff,
      reverbSend: controls.defaults.reverbSend,
    });
  }, [selectedInstrumentId, onUpdateInstrumentSettings, controls.defaults]);

  // Live note handler shared with QWERTY + MIDI recording when provided by App.tsx
  const handleLiveNoteOn = useCallback(
    (voiceKey: string, midiPitch: number, velocity = 110) => {
      setRecentIds((prev) => pushRecentInstrument(prev, selectedInstrumentId));
      if (activeTrack && onLiveNoteOn) {
        onLiveNoteOn(voiceKey, midiPitch, velocity);
        return;
      }
      if (activeTrack) {
        audioEngine.startLiveNote(voiceKey, activeTrack, midiPitch, velocity).catch(() => undefined);
      } else {
        audioEngine
          .startStandaloneLiveNote(
            voiceKey,
            selectedInstrumentId,
            midiPitch,
            velocity,
            project.instrumentSettings?.[selectedInstrumentId]
          )
          .catch(() => undefined);
      }
    },
    [onLiveNoteOn, activeTrack, selectedInstrumentId, project.instrumentSettings]
  );

  const handleLiveNoteOff = useCallback(
    (voiceKey: string) => {
      if (onLiveNoteOff) {
        onLiveNoteOff(voiceKey);
        return;
      }
      audioEngine.stopLiveNote(voiceKey);
    },
    [onLiveNoteOff]
  );

  // Category counts
  const categoryCounts = useMemo(() => {
    const map: Record<InstrumentCategory, number> = {
      keys: 0,
      strings: 0,
      eastern: 0,
      winds: 0,
      brass: 0,
      mallets: 0,
      percussion: 0,
      synths: 0,
    };
    for (const inst of INSTRUMENT_REGISTRY) {
      map[inst.category] = (map[inst.category] || 0) + 1;
    }
    return map;
  }, []);

  // Filtered list based on chip + debounced query
  const filteredInstruments = useMemo(() => {
    let base = INSTRUMENT_REGISTRY;
    if (activeFilter === 'favorites') {
      const favSet = new Set(favorites);
      base = favorites
        .map((id) => INSTRUMENT_REGISTRY.find((d) => d.id === id))
        .filter((d): d is (typeof INSTRUMENT_REGISTRY)[number] => Boolean(d));
      // ensure canonical check
      base = base.filter((d) => favSet.has(d.id));
    } else if (activeFilter === 'recent') {
      base = recentIds
        .map((id) => INSTRUMENT_REGISTRY.find((d) => d.id === id))
        .filter((d): d is (typeof INSTRUMENT_REGISTRY)[number] => Boolean(d));
    } else if (activeFilter !== 'all') {
      base = INSTRUMENT_REGISTRY.filter((d) => d.category === activeFilter);
    }

    if (!debouncedQuery.trim()) return base;
    return base.filter((inst) => matchesInstrumentQuery(inst, debouncedQuery));
  }, [activeFilter, favorites, recentIds, debouncedQuery]);

  const favoriteDefs = useMemo(
    () =>
      favorites
        .map((id) => INSTRUMENT_REGISTRY.find((d) => d.id === id))
        .filter((d): d is (typeof INSTRUMENT_REGISTRY)[number] => Boolean(d)),
    [favorites]
  );

  const recentDefs = useMemo(
    () =>
      recentIds
        .map((id) => INSTRUMENT_REGISTRY.find((d) => d.id === id))
        .filter((d): d is (typeof INSTRUMENT_REGISTRY)[number] => Boolean(d)),
    [recentIds]
  );

  // Grid keyboard Arrow navigation (RTL-aware, geometry-accurate across responsive columns)
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const mainGridRef = useRef<HTMLDivElement | null>(null);

  const handleCardKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>, index: number, items: typeof filteredInstruments) => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();

      const isRtl = lang === 'ar';
      const nodes = items
        .map((it) => cardRefs.current.get(`main-${it.id}`))
        .filter((el): el is HTMLDivElement => Boolean(el));
      if (nodes.length === 0) return;

      // Measure visual columns from first row top coordinate
      const firstTop = nodes[0]?.getBoundingClientRect().top ?? 0;
      let cols = 1;
      for (let i = 1; i < nodes.length; i++) {
        if (Math.abs(nodes[i].getBoundingClientRect().top - firstTop) <= 4) {
          cols++;
        } else {
          break;
        }
      }

      let nextIdx = index;
      if (e.key === 'ArrowRight') {
        nextIdx = isRtl ? index - 1 : index + 1;
      } else if (e.key === 'ArrowLeft') {
        nextIdx = isRtl ? index + 1 : index - 1;
      } else if (e.key === 'ArrowDown') {
        nextIdx = index + cols;
      } else if (e.key === 'ArrowUp') {
        nextIdx = index - cols;
      }

      nextIdx = Math.max(0, Math.min(items.length - 1, nextIdx));
      const targetItem = items[nextIdx];
      if (targetItem) {
        cardRefs.current.get(`main-${targetItem.id}`)?.focus();
      }
    },
    [lang]
  );

  const selectedCatVars = getCategoryCssVars(selectedDef.category) as React.CSSProperties;

  const activeFilterSummary = useMemo(() => {
    if (activeFilter === 'all') {
      return lang === 'ar'
        ? `الكل · ${INSTRUMENT_REGISTRY.length}`
        : `All · ${INSTRUMENT_REGISTRY.length}`;
    }
    if (activeFilter === 'favorites') {
      return lang === 'ar'
        ? `المفضلة · ${favorites.length}`
        : `Favorites · ${favorites.length}`;
    }
    if (activeFilter === 'recent') {
      return lang === 'ar'
        ? `الأخيرة · ${recentIds.length}`
        : `Recent · ${recentIds.length}`;
    }
    const cat = INSTRUMENT_CATEGORIES.find((c) => c.id === activeFilter);
    const label = lang === 'ar' ? cat?.labelAr ?? activeFilter : cat?.label ?? activeFilter;
    return `${label} · ${categoryCounts[activeFilter] ?? filteredInstruments.length}`;
  }, [activeFilter, lang, favorites.length, recentIds.length, categoryCounts, filteredInstruments.length]);

  return (
    <div
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      data-testid="instruments-view"
      className="flex-1 h-full min-h-0 flex flex-col overflow-hidden bg-[var(--studio-bg)] text-[var(--studio-text)]"
    >
      {/* COLLAPSIBLE HEADER + SEARCH + CATEGORY CHIP BAR (Collapsed by default behind one slim ~40px bar) */}
      <header className="shrink-0 border-b border-[var(--inst-border)] bg-[var(--inst-surface-subtle)] z-20">
        {/* Slim ~40px Toggle Bar */}
        <div
          data-testid="instruments-filters-bar"
          className="min-h-[40px] px-3 sm:px-4 py-1 flex items-center justify-between gap-2"
        >
          <button
            type="button"
            data-testid="instruments-filters-toggle"
            aria-expanded={filtersExpanded}
            aria-controls="instruments-filters-drawer"
            onClick={toggleFiltersExpanded}
            className="flex-1 min-w-0 min-h-[36px] flex items-center justify-between gap-2 text-start touch-hit-44"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-6 h-6 rounded-md border border-[var(--studio-accent-border)] bg-[var(--studio-violet-tint)] flex items-center justify-center text-[var(--studio-violet-light)] shrink-0">
                <Music2 className="w-3.5 h-3.5" />
              </span>
              <span
                data-testid="instruments-active-filter-label"
                className="text-xs font-bold text-[var(--studio-text-strong)] truncate"
              >
                {activeFilterSummary}
              </span>
              {debouncedQuery.trim() && (
                <span className="px-1.5 py-0.5 rounded bg-[var(--studio-teal-tint)] border border-[var(--studio-teal-border)] text-[10px] font-semibold text-[var(--studio-teal-text)] truncate max-w-[140px]">
                  “{debouncedQuery.trim()}”
                </span>
              )}
              {activeTrack && (
                <span className="hidden sm:inline text-[11px] text-[var(--studio-text-muted)] truncate">
                  · {activeTrack.name}
                </span>
              )}
            </div>
            <span className="w-7 h-7 rounded-lg border border-[var(--inst-border)] bg-[var(--inst-surface)] flex items-center justify-center text-[var(--studio-text-strong)] shrink-0">
              {filtersExpanded ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </span>
          </button>
        </div>

        {/* Collapsible Drawer: Title, Subtitle, Search, Track Selector, Piano Roll, Category Chips */}
        <div
          id="instruments-filters-drawer"
          data-testid="instruments-filters-drawer"
          aria-hidden={!filtersExpanded}
          className={`grid transition-[grid-template-rows,opacity] duration-200 motion-reduce:transition-none ${
            filtersExpanded
              ? 'grid-rows-[1fr] opacity-100'
              : 'grid-rows-[0fr] opacity-0 pointer-events-none'
          }`}
        >
          <div className="min-h-0 overflow-hidden">
            <div className="px-3 pb-2.5 pt-1.5 sm:px-4 space-y-2 border-t border-[var(--inst-border)]/60">
              {/* Top Row: Studio Title + Search + Target Track + Piano Roll */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-lg border border-[var(--studio-accent-border)] bg-[var(--studio-violet-tint)] flex items-center justify-center text-[var(--studio-violet-light)] shrink-0">
                    <Music2 className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm font-bold text-[var(--studio-text-strong)] truncate">
                      {lang === 'ar' ? 'استوديو الآلات والتصميم الصوتي' : 'Instruments & Sound Engine'}
                    </h2>
                    <p className="text-[11px] text-[var(--studio-text-muted)] truncate tabular-nums">
                      {lang === 'ar'
                        ? `${INSTRUMENT_REGISTRY.length} آلة موسيقية مستقلة عبر ${INSTRUMENT_CATEGORIES.length} تصنيفات`
                        : `${INSTRUMENT_REGISTRY.length} distinct instruments across ${INSTRUMENT_CATEGORIES.length} categories`}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap flex-1 sm:flex-initial justify-end">
                  {/* Search Bar */}
                  <div className="relative flex-1 min-w-[170px] sm:w-56 md:w-64">
                    <Search
                      aria-hidden="true"
                      className="w-3.5 h-3.5 text-[var(--studio-text-muted)] absolute top-1/2 -translate-y-1/2 start-2.5 pointer-events-none"
                    />
                    <input
                      type="search"
                      tabIndex={filtersExpanded ? 0 : -1}
                      value={searchInput}
                      onChange={(e) => setSearchInput(e.target.value)}
                      data-testid="instruments-search-input"
                      aria-label={lang === 'ar' ? 'ابحث عن آلة موسيقية' : 'Search instruments'}
                      placeholder={
                        lang === 'ar'
                          ? 'ابحث بالعربي أو الإنجليزي...'
                          : 'Search instruments or categories...'
                      }
                      className="w-full h-9 rounded-lg border border-[var(--inst-border)] bg-[var(--inst-surface)] ps-8 pe-8 text-xs text-[var(--studio-text-strong)] placeholder:text-[var(--studio-text-muted)] focus:outline-none focus:border-[var(--studio-accent-ring)]"
                    />
                    {searchInput && (
                      <button
                        type="button"
                        tabIndex={filtersExpanded ? 0 : -1}
                        data-testid="instruments-search-clear"
                        aria-label={lang === 'ar' ? 'مسح البحث' : 'Clear search'}
                        onClick={() => {
                          setSearchInput('');
                          setDebouncedQuery('');
                        }}
                        className="absolute top-1/2 -translate-y-1/2 end-1.5 w-6 h-6 rounded flex items-center justify-center text-[var(--studio-text-muted)] hover:text-[var(--studio-text-strong)]"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <select
                    aria-label={lang === 'ar' ? 'المسار المستهدف' : 'Target Instrument Track'}
                    data-testid="instruments-track-select"
                    tabIndex={filtersExpanded ? 0 : -1}
                    value={activeTrack?.id ?? ''}
                    onChange={(e) => onSelectTrack(e.target.value)}
                    className="h-9 max-w-[170px] rounded-lg border border-[var(--inst-border)] bg-[var(--inst-surface)] px-2.5 text-xs text-[var(--studio-text-strong)]"
                  >
                    {project.tracks.length === 0 && (
                      <option value="">
                        {lang === 'ar' ? 'معاينة حرة (بدون مسار)' : 'Standalone Preview'}
                      </option>
                    )}
                    {project.tracks.map((tr) => (
                      <option key={tr.id} value={tr.id}>
                        {tr.name} ({tr.type.toUpperCase()})
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    tabIndex={filtersExpanded ? 0 : -1}
                    onClick={onOpenPianoRoll}
                    className="h-9 px-3 rounded-lg studio-btn-primary text-xs font-semibold shrink-0"
                  >
                    {lang === 'ar' ? 'البيانو رول' : 'Piano Roll'}
                  </button>
                </div>
              </div>

              {/* Filter Chip Bar */}
              <div
                role="tablist"
                aria-label={lang === 'ar' ? 'تصنيفات الآلات' : 'Instrument Categories'}
                data-testid="instruments-chip-bar"
                className="inst-chip-bar flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 sm:flex-wrap"
              >
                {/* All Chip */}
                <button
                  type="button"
                  role="tab"
                  tabIndex={filtersExpanded ? 0 : -1}
                  aria-selected={activeFilter === 'all'}
                  data-chip-filter="all"
                  onClick={() => setActiveFilter('all')}
                  className={`inst-chip-item shrink-0 h-8 px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                    activeFilter === 'all'
                      ? 'border-[var(--studio-teal)] bg-[var(--studio-teal-tint)] text-[var(--studio-text-strong)]'
                      : 'border-[var(--inst-border)] bg-[var(--inst-surface)] text-[var(--studio-text-secondary)] hover:border-[var(--studio-accent-border)]'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5 text-[var(--studio-teal-text)]" />
                  <span>{lang === 'ar' ? 'الكل' : 'All'}</span>
                  <span className="text-[10px] font-mono tabular-nums opacity-80">
                    {INSTRUMENT_REGISTRY.length}
                  </span>
                </button>

                {/* Favorites Chip */}
                <button
                  type="button"
                  role="tab"
                  tabIndex={filtersExpanded ? 0 : -1}
                  aria-selected={activeFilter === 'favorites'}
                  data-chip-filter="favorites"
                  onClick={() => setActiveFilter('favorites')}
                  className={`inst-chip-item shrink-0 h-8 px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                    activeFilter === 'favorites'
                      ? 'border-[var(--inst-heart-active)] bg-[var(--inst-cat-percussion-tint)] text-[var(--studio-text-strong)]'
                      : 'border-[var(--inst-border)] bg-[var(--inst-surface)] text-[var(--studio-text-secondary)] hover:border-[var(--studio-accent-border)]'
                  }`}
                >
                  <Heart
                    className={`w-3.5 h-3.5 ${favorites.length > 0 ? 'fill-current' : ''}`}
                    style={{ color: 'var(--inst-heart-active)' }}
                  />
                  <span>{lang === 'ar' ? 'المفضلة' : 'Favorites'}</span>
                  <span className="text-[10px] font-mono tabular-nums opacity-80">
                    {favorites.length}
                  </span>
                </button>

                {/* Recent Chip */}
                <button
                  type="button"
                  role="tab"
                  tabIndex={filtersExpanded ? 0 : -1}
                  aria-selected={activeFilter === 'recent'}
                  data-chip-filter="recent"
                  onClick={() => setActiveFilter('recent')}
                  className={`inst-chip-item shrink-0 h-8 px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                    activeFilter === 'recent'
                      ? 'border-[var(--studio-accent-ring)] bg-[var(--studio-violet-tint)] text-[var(--studio-text-strong)]'
                      : 'border-[var(--inst-border)] bg-[var(--inst-surface)] text-[var(--studio-text-secondary)] hover:border-[var(--studio-accent-border)]'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5 text-[var(--studio-violet-light)]" />
                  <span>{lang === 'ar' ? 'الأخيرة' : 'Recent'}</span>
                  <span className="text-[10px] font-mono tabular-nums opacity-80">
                    {recentIds.length}
                  </span>
                </button>

                {/* 8 Studio Category Chips */}
                {INSTRUMENT_CATEGORIES.map((cat) => {
                  const active = activeFilter === cat.id;
                  const vars = getCategoryCssVars(cat.id) as React.CSSProperties;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      role="tab"
                      tabIndex={filtersExpanded ? 0 : -1}
                      aria-selected={active}
                      data-chip-filter={cat.id}
                      style={{
                        ...vars,
                        ...(active
                          ? {
                              borderColor: 'var(--cat-color)',
                              backgroundColor: 'var(--cat-tint)',
                              color: 'var(--studio-text-strong)',
                            }
                          : undefined),
                      }}
                      onClick={() => setActiveFilter(cat.id)}
                      className={`inst-chip-item shrink-0 h-8 px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                        active
                          ? ''
                          : 'border-[var(--inst-border)] bg-[var(--inst-surface)] text-[var(--studio-text-secondary)] hover:border-[var(--cat-border)]'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: 'var(--cat-color)' }}
                      />
                      <span>{lang === 'ar' ? cat.labelAr : cat.label}</span>
                      <span
                        className="text-[10px] font-mono tabular-nums"
                        style={{ color: active ? 'var(--cat-text)' : 'var(--studio-text-muted)' }}
                      >
                        {categoryCounts[cat.id]}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* BODY REGION BELOW CHIP BAR */}
      <div
        className={`flex-1 min-h-0 flex ${
          isDesktopSplit || isCompactLandscape ? 'flex-row' : 'flex-col'
        } overflow-hidden`}
      >
        {/* SCROLLABLE DISCOVERY AREA: Favorites + Recent Strip + Main Card Grid */}
        <div
          data-testid="instruments-grid-scroll"
          className="flex-1 min-w-0 min-h-0 overflow-y-auto studio-scroll p-3 sm:p-4 space-y-4"
        >
          {/* Favorites Shelf (shown when on All and no search query and non-empty) */}
          {activeFilter === 'all' && !debouncedQuery.trim() && favoriteDefs.length > 0 && (
            <section
              aria-label={lang === 'ar' ? 'الآلات المفضلة' : 'Favorite Instruments'}
              data-testid="favorites-section"
              className="space-y-2"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-[var(--studio-text-strong)] flex items-center gap-1.5">
                  <Heart
                    className="w-3.5 h-3.5 fill-current"
                    style={{ color: 'var(--inst-heart-active)' }}
                  />
                  <span>{lang === 'ar' ? 'المفضلة' : 'Favorites'}</span>
                  <span className="text-[11px] font-mono tabular-nums text-[var(--studio-text-muted)]">
                    ({favoriteDefs.length})
                  </span>
                </h3>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-2.5">
                {favoriteDefs.map((inst) => (
                  <InstrumentCard
                    key={`fav-${inst.id}`}
                    instrument={inst}
                    lang={lang}
                    selected={selectedInstrumentId === inst.id}
                    previewing={previewingId === inst.id}
                    isFavorite={true}
                    isModified={Boolean(project.instrumentSettings?.[inst.id])}
                    compact={isCompactLandscape}
                    onSelect={handleSelectInstrument}
                    onToggleFavorite={handleToggleFavorite}
                  />
                ))}
              </div>
            </section>
          )}

          {/* Recent Quick-Switch Strip (shown when non-empty on All & no search query) */}
          {activeFilter === 'all' && !debouncedQuery.trim() && recentDefs.length > 0 && (
            <section
              aria-label={lang === 'ar' ? 'الآلات المستخدمة مؤخراً' : 'Recently Used'}
              data-testid="recent-section"
              className="space-y-1.5"
            >
              <h3 className="text-[11px] font-bold text-[var(--studio-text-secondary)] flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[var(--studio-violet-light)]" />
                <span>{lang === 'ar' ? 'استخدمت مؤخراً' : 'Recent'}</span>
              </h3>
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {recentDefs.map((inst) => {
                  const active = selectedInstrumentId === inst.id;
                  const vars = getCategoryCssVars(inst.category) as React.CSSProperties;
                  return (
                    <button
                      key={`rec-${inst.id}`}
                      type="button"
                      data-recent-item={inst.id}
                      style={vars}
                      onClick={() => handleSelectInstrument(inst.id)}
                      className={`shrink-0 h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                        active
                          ? 'border-[var(--cat-color)] bg-[var(--cat-tint)] text-[var(--studio-text-strong)]'
                          : 'border-[var(--inst-border)] bg-[var(--inst-surface)] text-[var(--studio-text-secondary)] hover:border-[var(--cat-border)]'
                      }`}
                    >
                      <span style={{ color: 'var(--cat-text)' }}>
                        <InstrumentSvgIcon instrumentId={inst.id} className="w-3.5 h-3.5" />
                      </span>
                      <span>{lang === 'ar' ? inst.nameAr : inst.nameEn}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Main Instrument Catalog Grid */}
          <section aria-label={lang === 'ar' ? 'مكتبة الآلات' : 'Instrument Library'} className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-[var(--studio-text-strong)]">
                {activeFilter === 'all'
                  ? lang === 'ar'
                    ? 'جميع الآلات'
                    : 'All Instruments'
                  : activeFilter === 'favorites'
                  ? lang === 'ar'
                    ? 'المفضلة'
                    : 'Favorites'
                  : activeFilter === 'recent'
                  ? lang === 'ar'
                    ? 'المستخدمة مؤخراً'
                    : 'Recent Instruments'
                  : lang === 'ar'
                  ? INSTRUMENT_CATEGORIES.find((c) => c.id === activeFilter)?.labelAr
                  : INSTRUMENT_CATEGORIES.find((c) => c.id === activeFilter)?.label}
                <span className="ms-1.5 text-[11px] font-mono tabular-nums text-[var(--studio-text-muted)]">
                  ({filteredInstruments.length})
                </span>
              </h3>
            </div>

            {filteredInstruments.length === 0 ? (
              <div
                data-testid="instruments-empty-state"
                className="rounded-2xl border border-[var(--inst-border)] bg-[var(--inst-surface)] p-8 text-center space-y-2"
              >
                <p className="text-sm font-bold text-[var(--studio-text-strong)]">
                  {lang === 'ar' ? 'لا توجد آلات مطابقة' : 'No matching instruments'}
                </p>
                <p className="text-xs text-[var(--studio-text-muted)]">
                  {lang === 'ar'
                    ? 'جرّب كلمة بحث أخرى أو أعد ضبط الفلاتر'
                    : 'Try another search query or reset filters'}
                </p>
                {(debouncedQuery || activeFilter !== 'all') && (
                  <button
                    type="button"
                    data-testid="instruments-empty-reset"
                    onClick={() => {
                      setSearchInput('');
                      setDebouncedQuery('');
                      setActiveFilter('all');
                    }}
                    className="mt-2 h-8 px-3 rounded-lg studio-btn-primary text-xs font-semibold"
                  >
                    {lang === 'ar' ? 'إظهار جميع الآلات' : 'Show All Instruments'}
                  </button>
                )}
              </div>
            ) : (
              <div
                ref={mainGridRef}
                role="listbox"
                aria-label={lang === 'ar' ? 'قائمة الآلات' : 'Instruments Grid'}
                data-testid="instruments-grid"
                className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-2.5"
              >
                {filteredInstruments.map((inst, idx) => (
                  <InstrumentCard
                    key={inst.id}
                    instrument={inst}
                    lang={lang}
                    selected={selectedInstrumentId === inst.id}
                    previewing={previewingId === inst.id}
                    isFavorite={favorites.includes(inst.id)}
                    isModified={Boolean(project.instrumentSettings?.[inst.id])}
                    compact={isCompactLandscape}
                    cardRef={(el) => {
                      if (el) cardRefs.current.set(`main-${inst.id}`, el);
                      else cardRefs.current.delete(`main-${inst.id}`);
                    }}
                    onSelect={handleSelectInstrument}
                    onToggleFavorite={handleToggleFavorite}
                    onKeyDown={(e) => handleCardKeyDown(e, idx, filteredInstruments)}
                  />
                ))}
              </div>
            )}
          </section>
        </div>

        {/* RESPONSIVE COLLAPSIBLE CONTROL PANEL (ALL VIEWPORTS):
            1) Desktop >= 1024px: Collapsible Docked Side Panel (slim vertical bar when collapsed)
            2) Compact Landscape (800x360, 915x412): Collapsible Side Drawer (full scroll, zero clipping)
            3) Portrait Mobile / Tablet: Collapsible Bottom Sheet (slim bar when collapsed, full scroll when expanded)
        */}
        {isDesktopSplit && (
          <aside
            data-testid="instruments-desktop-panel"
            style={selectedCatVars}
            className={`shrink-0 border-s border-[var(--inst-border)] inst-panel-surface flex flex-col overflow-hidden transition-[width] duration-200 motion-reduce:transition-none ${
              panelExpanded ? 'w-[340px] xl:w-[390px] 2xl:w-[420px]' : 'w-11'
            }`}
          >
            {panelExpanded ? (
              <>
                <div className="shrink-0 px-3 py-1.5 border-b border-[var(--inst-border)] bg-[var(--inst-surface-subtle)] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-6 h-6 rounded-md border flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: 'var(--cat-tint)',
                        borderColor: 'var(--cat-border)',
                        color: 'var(--cat-text)',
                      }}
                    >
                      <InstrumentSvgIcon instrumentId={selectedInstrumentId} className="w-3.5 h-3.5" />
                    </span>
                    <span className="text-xs font-bold text-[var(--studio-text-strong)] truncate">
                      {lang === 'ar' ? selectedDef.nameAr : selectedDef.nameEn}
                    </span>
                  </div>
                  <button
                    type="button"
                    data-testid="inst-desktop-toggle"
                    aria-expanded={true}
                    aria-label={lang === 'ar' ? 'طي لوحة التحكم' : 'Collapse instrument controls'}
                    onClick={togglePanelExpanded}
                    className="w-8 h-8 rounded-lg border border-[var(--inst-border)] bg-[var(--inst-surface)] hover:bg-[var(--studio-hover)] flex items-center justify-center text-[var(--studio-text-secondary)] shrink-0"
                  >
                    <ChevronDown className="w-4 h-4 -rotate-90" />
                  </button>
                </div>
                <div className="flex-1 min-h-0 overflow-y-auto studio-scroll">
                  <InstrumentControlPanel
                    instrumentId={selectedInstrumentId}
                    lang={lang}
                    controls={controls}
                    isFavorite={favorites.includes(selectedInstrumentId)}
                    isPreviewing={previewingId === selectedInstrumentId}
                    isDrumTrack={isDrumKitActive}
                    octave={octave}
                    onChangeOctave={setOctave}
                    externalPressedPitches={externalPressedPitches}
                    onUpdateControl={handleUpdateControl}
                    onResetControl={handleResetControl}
                    onResetAllControls={handleResetAllControls}
                    onToggleFavorite={handleToggleFavorite}
                    onAudition={() => triggerAudition(selectedInstrumentId)}
                    onLiveNoteOn={handleLiveNoteOn}
                    onLiveNoteOff={handleLiveNoteOff}
                  />
                </div>
              </>
            ) : (
              <button
                type="button"
                data-testid="inst-desktop-toggle"
                aria-expanded={false}
                aria-label={lang === 'ar' ? 'فتح لوحة التحكم' : 'Expand instrument controls'}
                onClick={togglePanelExpanded}
                className="flex-1 py-3 px-1 flex flex-col items-center justify-start gap-2.5 text-[var(--studio-text-strong)] hover:bg-[var(--inst-surface-elevated)]"
              >
                <ChevronUp className="w-4 h-4 -rotate-90 text-[var(--studio-teal-text)] shrink-0" />
                <span
                  className="w-7 h-7 rounded-lg border flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: 'var(--cat-tint)',
                    borderColor: 'var(--cat-border)',
                    color: 'var(--cat-text)',
                  }}
                >
                  <InstrumentSvgIcon instrumentId={selectedInstrumentId} className="w-3.5 h-3.5" />
                </span>
                <span className="text-[11px] font-bold text-[var(--studio-text-secondary)] [writing-mode:vertical-rl] rotate-180 truncate max-h-[220px]">
                  {lang === 'ar' ? selectedDef.nameAr : selectedDef.nameEn}
                </span>
              </button>
            )}
          </aside>
        )}

        {isCompactLandscape && (
          <aside
            data-testid="instruments-landscape-drawer"
            style={selectedCatVars}
            className={`shrink-0 border-s border-[var(--inst-border)] inst-panel-surface flex flex-col overflow-hidden transition-[width] duration-200 motion-reduce:transition-none ${
              panelExpanded ? 'w-[310px] sm:w-[330px] max-w-[54vw]' : 'w-11'
            }`}
          >
            {panelExpanded ? (
              <>
                <div className="shrink-0 px-2.5 py-1 border-b border-[var(--inst-border)] bg-[var(--inst-surface-subtle)] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <InstrumentSvgIcon instrumentId={selectedInstrumentId} className="w-3.5 h-3.5 shrink-0" />
                    <span className="text-[11px] font-bold text-[var(--studio-text-strong)] truncate">
                      {lang === 'ar' ? selectedDef.nameAr : selectedDef.nameEn}
                    </span>
                  </div>
                  <button
                    type="button"
                    data-testid="inst-drawer-toggle"
                    aria-expanded={true}
                    aria-label={lang === 'ar' ? 'طي اللوحة' : 'Collapse drawer'}
                    onClick={togglePanelExpanded}
                    className="min-w-[44px] min-h-[36px] rounded-lg border border-[var(--inst-border)] bg-[var(--inst-surface)] flex items-center justify-center text-[var(--studio-text-secondary)] shrink-0 touch-hit-44"
                  >
                    <ChevronDown className="w-3.5 h-3.5 -rotate-90" />
                  </button>
                </div>
                <div className="flex-1 min-h-0 overflow-y-auto studio-scroll">
                  <InstrumentControlPanel
                    instrumentId={selectedInstrumentId}
                    lang={lang}
                    controls={controls}
                    isFavorite={favorites.includes(selectedInstrumentId)}
                    isPreviewing={previewingId === selectedInstrumentId}
                    isDrumTrack={isDrumKitActive}
                    octave={octave}
                    onChangeOctave={setOctave}
                    externalPressedPitches={externalPressedPitches}
                    compact={true}
                    onUpdateControl={handleUpdateControl}
                    onResetControl={handleResetControl}
                    onResetAllControls={handleResetAllControls}
                    onToggleFavorite={handleToggleFavorite}
                    onAudition={() => triggerAudition(selectedInstrumentId)}
                    onLiveNoteOn={handleLiveNoteOn}
                    onLiveNoteOff={handleLiveNoteOff}
                  />
                </div>
              </>
            ) : (
              <button
                type="button"
                data-testid="inst-drawer-toggle"
                aria-expanded={false}
                aria-label={lang === 'ar' ? 'فتح لوحة التحكم' : 'Expand instrument controls'}
                onClick={togglePanelExpanded}
                className="flex-1 py-2 px-1 flex flex-col items-center justify-start gap-2 text-[var(--studio-text-strong)] hover:bg-[var(--inst-surface-elevated)] touch-hit-44"
              >
                <ChevronUp className="w-4 h-4 -rotate-90 text-[var(--studio-teal-text)] shrink-0" />
                <InstrumentSvgIcon instrumentId={selectedInstrumentId} className="w-4 h-4 shrink-0" />
                <span className="text-[10px] font-bold text-[var(--studio-text-secondary)] [writing-mode:vertical-rl] rotate-180 truncate max-h-[160px]">
                  {lang === 'ar' ? selectedDef.nameAr : selectedDef.nameEn}
                </span>
              </button>
            )}
          </aside>
        )}

        {isPortraitOrTablet && (
          <section
            data-testid="instruments-bottom-sheet"
            style={selectedCatVars}
            className={`shrink-0 border-t border-[var(--inst-border)] bg-[var(--inst-sheet-bg)] flex flex-col overflow-hidden ${
              panelExpanded ? 'max-h-[68%]' : ''
            }`}
          >
            {/* Slim Bottom Sheet Summary Bar */}
            <div className="shrink-0 px-3 py-1.5 flex items-center justify-between gap-2 bg-[var(--inst-surface-subtle)]">
              <button
                type="button"
                data-testid="inst-sheet-toggle"
                aria-expanded={panelExpanded}
                onClick={togglePanelExpanded}
                className="flex-1 min-w-0 min-h-[40px] flex items-center gap-2 text-start touch-hit-44"
              >
                <span
                  className="w-8 h-8 rounded-lg border flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: 'var(--cat-tint)',
                    borderColor: 'var(--cat-border)',
                    color: 'var(--cat-text)',
                  }}
                >
                  <InstrumentSvgIcon instrumentId={selectedInstrumentId} className="w-4 h-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-[var(--studio-text-strong)] truncate">
                    {lang === 'ar' ? selectedDef.nameAr : selectedDef.nameEn}
                  </div>
                  <div className="text-[10px] text-[var(--studio-text-muted)] truncate">
                    {panelExpanded
                      ? lang === 'ar'
                        ? 'اضغط لتصغير لوحة التحكم والكيبورد'
                        : 'Tap to collapse controls & keyboard'
                      : lang === 'ar'
                      ? 'اضغط لفتح الفلتر والريفيرب والكيبورد'
                      : 'Tap to open controls & keyboard'}
                  </div>
                </div>
                <span className="w-8 h-8 rounded-lg border border-[var(--inst-border)] bg-[var(--inst-surface)] flex items-center justify-center text-[var(--studio-text-strong)] shrink-0">
                  {panelExpanded ? (
                    <ChevronDown className="w-4 h-4" />
                  ) : (
                    <ChevronUp className="w-4 h-4" />
                  )}
                </span>
              </button>
            </div>

            {panelExpanded && (
              <div className="flex-1 min-h-0 overflow-y-auto studio-scroll">
                <InstrumentControlPanel
                  instrumentId={selectedInstrumentId}
                  lang={lang}
                  controls={controls}
                  isFavorite={favorites.includes(selectedInstrumentId)}
                  isPreviewing={previewingId === selectedInstrumentId}
                  isDrumTrack={isDrumKitActive}
                  octave={octave}
                  onChangeOctave={setOctave}
                  externalPressedPitches={externalPressedPitches}
                  compact={viewport.width < 640}
                  onUpdateControl={handleUpdateControl}
                  onResetControl={handleResetControl}
                  onResetAllControls={handleResetAllControls}
                  onToggleFavorite={handleToggleFavorite}
                  onAudition={() => triggerAudition(selectedInstrumentId)}
                  onLiveNoteOn={handleLiveNoteOn}
                  onLiveNoteOff={handleLiveNoteOff}
                />
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
});
