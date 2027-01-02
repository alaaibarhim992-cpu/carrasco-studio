import React, { useEffect, useMemo, useRef, useState } from 'react';
import { loadFavorites, toggleFavorite } from '../core/favorites';
import {
  Disc3,
  Download,
  FileAudio,
  FolderOpen,
  LayoutGrid,
  List,
  Music,
  Play,
  Plus,
  Search,
  Share2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { MySounds } from './MySounds';
import { audioEngine } from '../core/audioEngine';
import { decodeMidiFile, encodeMidiFile } from '../core/midiCodec';
import {
  DRUM_KITS,
  MASTER_PRESETS,
  MELODIC_LOOPS,
  PROJECT_TEMPLATES,
  VOCAL_PRESETS,
} from '../core/presets';
import { encodeMp3BufferAsync, encodeWavBuffer } from '../core/wavEncoder';
import { SUPPORTED_AUDIO_ACCEPT, validateAudioFile } from '../core/waveformCache';
import { AudioAssetRecord, Language, ProjectState } from '../core/types';
import { UI_TEXT } from '../core/i18n';
import { isDesktopApp } from '../desktop/apiBase';
import {
  openDesktopFiles,
  saveDesktopFile,
  saveDesktopStemsFolder,
} from '../desktop/fileBridge';
import { serializeProjectBundle } from '../desktop/projectBundle';

interface SoundLibraryViewProps {
  project: ProjectState;
  lang: Language;
  /** @deprecated Legacy prop kept optional for call-site compatibility; view is unified. */
  section?: 'sounds' | 'samples';
  audioAssets?: Record<string, AudioAssetRecord>;
  onLoadDrumKit: (kitId: string) => void;
  onInsertMelodicLoop: (loopId: string, includeOptionalLayer?: boolean) => void;
  onApplyVocalPreset: (presetId: string) => void;
  onApplyMasterPreset: (presetId: string) => void;
  onImportAudioClip: (file: File) => Promise<void>;
  onImportMidiFile: (file: File) => Promise<void>;
}

export const SoundLibraryView: React.FC<SoundLibraryViewProps> = React.memo(({
  lang,
  audioAssets = {},
  onLoadDrumKit,
  onInsertMelodicLoop,
  onApplyVocalPreset,
  onApplyMasterPreset,
  onImportAudioClip,
  onImportMidiFile,
}) => {
  const t = UI_TEXT[lang];
  const [genreFilter, setGenreFilter] = useState<string>('All');
  const [categoryTab, setCategoryTab] = useState<'all' | 'kits' | 'loops' | 'vocal' | 'master' | 'audio'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const audioInputRef = useRef<HTMLInputElement>(null);
  const midiInputRef = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState('');

  const genres = ['All', 'Trap', 'Drill', 'Boom Bap', 'Shaabi', 'Pop', 'R&B'];
  const [importError, setImportError] = useState('');
  const [favorites, setFavorites] = useState(loadFavorites);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const matchesFavorite = (id: string) => !favoritesOnly || favorites.includes(id);
  const star = (id: string) => (
    <button
      type="button"
      aria-pressed={favorites.includes(id)}
      aria-label={lang === 'ar' ? 'مفضلة' : 'Favorite'}
      onClick={() => setFavorites((list) => toggleFavorite(list, id))}
      className="h-8 w-8 shrink-0 text-base text-[var(--studio-accent)]"
    >
      {favorites.includes(id) ? '★' : '☆'}
    </button>
  );
  const [isDraggingAudio, setIsDraggingAudio] = useState(false);
  const dragDepthRef = useRef(0);

  const hasDraggedFiles = (e: React.DragEvent) =>
    Array.from(e.dataTransfer?.types ?? []).includes('Files');

  const handleValidatedAudio = async (f: File) => {
    setImportError('');
    const check = validateAudioFile(f);
    if (!check.valid) {
      setImportError(check.error ?? 'Unsupported audio file.');
      return;
    }
    try {
      await onImportAudioClip(f);
      setNotice(`Imported audio "${f.name}" onto Playlist`);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : `Failed to import "${f.name}".`);
    }
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const matchesGenre = (g: string) =>
    genreFilter === 'All' || g.toLowerCase().includes(genreFilter.toLowerCase());
  const matchesQuery = (...fields: string[]) =>
    !normalizedQuery || fields.some((f) => f.toLowerCase().includes(normalizedQuery));

  useEffect(() => {
    return () => {
      audioEngine.cancelLibraryPreviews();
    };
  }, []);

  const previewLoop = async (loopId: string) => {
    const loop = MELODIC_LOOPS.find((l) => l.id === loopId);
    if (!loop) return;
    await audioEngine.previewMelodicLoop(loop);
  };

  const previewDrumKit = async (kitId: string) => {
    const kit = DRUM_KITS.find((k) => k.id === kitId);
    if (!kit) return;
    await audioEngine.previewDrumKit(kit);
  };

  const previewAudioAsset = async (asset: AudioAssetRecord) => {
    await audioEngine.playAssetThroughMaster(asset, 1);
  };

  const filteredKits = useMemo(
    () => DRUM_KITS.filter((k) => matchesFavorite(k.id) && matchesGenre(k.genre) && matchesQuery(k.name, k.genre)),
    [genreFilter, normalizedQuery, favorites, favoritesOnly]
  );
  const filteredLoops = useMemo(
    () =>
      MELODIC_LOOPS.filter(
        (l) => matchesFavorite(l.id) && matchesGenre(l.genre) && matchesQuery(l.name, l.genre, l.instrument)
      ),
    [genreFilter, normalizedQuery, favorites, favoritesOnly]
  );
  const filteredVocalPresets = useMemo(
    () => VOCAL_PRESETS.filter((vp) => matchesGenre(vp.genre) && matchesQuery(vp.name, vp.genre)),
    [genreFilter, normalizedQuery]
  );
  const filteredMasterPresets = useMemo(
    () => MASTER_PRESETS.filter((mp) => matchesGenre(mp.genre) && matchesQuery(mp.name, mp.genre)),
    [genreFilter, normalizedQuery]
  );
  const filteredAudioAssets = useMemo(
    () => Object.values(audioAssets).filter((a) => matchesQuery(a.name)),
    [audioAssets, normalizedQuery]
  );

  return (
    <div
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className="flex flex-col flex-1 h-full min-h-0 bg-[var(--studio-bg)] overflow-y-auto studio-scroll p-3 md:p-4 space-y-4 relative"
      data-testid="library-view"
      onDragEnter={(e) => {
        if (!hasDraggedFiles(e)) return;
        e.preventDefault();
        dragDepthRef.current += 1;
        setIsDraggingAudio(true);
      }}
      onDragOver={(e) => {
        if (!hasDraggedFiles(e)) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      }}
      onDragLeave={(e) => {
        if (!hasDraggedFiles(e)) return;
        e.preventDefault();
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setIsDraggingAudio(false);
      }}
      onDrop={async (e) => {
        if (!hasDraggedFiles(e)) return;
        e.preventDefault();
        e.stopPropagation();
        dragDepthRef.current = 0;
        setIsDraggingAudio(false);
        const f = e.dataTransfer.files?.[0];
        if (f) await handleValidatedAudio(f);
      }}
    >
      {isDraggingAudio && (
        <div
          data-testid="library-drop-overlay"
          className="fixed inset-0 z-50 pointer-events-none bg-[var(--studio-bg)]/80 backdrop-blur-sm border-2 border-dashed border-[var(--studio-teal)] flex flex-col items-center justify-center gap-2 p-6 text-center"
        >
          <Upload className="w-7 h-7 text-[var(--studio-teal-text)]" />
          <div className="text-base font-bold text-[var(--studio-text-strong)]">Drop audio here</div>
          <p className="text-xs text-[var(--studio-text-muted)]">WAV, MP3, OGG, M4A, FLAC</p>
        </div>
      )}

      {/* Header & External Import */}
      <div className="shrink-0 rounded-xl studio-glass-panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2
            data-testid="library-title"
            className="text-base font-bold text-[var(--studio-text-strong)]"
          >
            {lang === 'ar' ? 'مكتبة الأصوات والعينات' : 'Sounds, Samples & Presets'}
          </h2>
          <p
            data-testid="library-audio-count"
            className="text-xs text-[var(--studio-text-muted)] mt-0.5"
          >
            <bdi className="tabular-nums font-mono font-semibold">
              {Object.keys(audioAssets).length}
            </bdi>{' '}
            {lang === 'ar' ? 'ملف صوتي بالمشروع' : 'audio files in project'} · {t.freeForever}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <input
            ref={audioInputRef}
            type="file"
            accept={SUPPORTED_AUDIO_ACCEPT}
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) await handleValidatedAudio(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={async () => {
              if (isDesktopApp()) {
                const picked = await openDesktopFiles({
                  title: 'Import Audio Clip',
                  filterName: 'Audio Files',
                  extensions: ['wav', 'mp3', 'm4a', 'ogg', 'flac'],
                });
                if (picked[0]) {
                  await handleValidatedAudio(picked[0]);
                }
                return;
              }
              audioInputRef.current?.click();
            }}
            className="h-9 px-3 rounded-lg studio-btn-primary text-xs font-semibold flex items-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{t.importAudio}</span>
          </button>

          <input
            ref={midiInputRef}
            type="file"
            accept=".mid,.midi"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) {
                await onImportMidiFile(f);
                setNotice(`Imported MIDI "${f.name}" onto MIDI Track`);
              }
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={async () => {
              if (isDesktopApp()) {
                const picked = await openDesktopFiles({
                  title: 'Import MIDI File',
                  filterName: 'MIDI Files',
                  extensions: ['mid', 'midi'],
                });
                if (picked[0]) {
                  await onImportMidiFile(picked[0]);
                  setNotice(`Imported MIDI "${picked[0].name}" onto MIDI Track`);
                }
                return;
              }
              midiInputRef.current?.click();
            }}
            className="h-9 px-3 rounded-lg bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-medium text-[var(--studio-text-secondary)] flex items-center gap-1.5"
          >
            <Music className="w-3.5 h-3.5 text-[var(--studio-teal-text)]" />
            <span>{t.importMidi}</span>
          </button>
        </div>
      </div>

      {notice && <div className="shrink-0 text-xs text-[var(--studio-teal-text)] px-1">{notice}</div>}
      {importError && (
        <div role="alert" data-testid="library-import-error" className="shrink-0 text-xs text-[var(--studio-rec-text)] px-1">
          {importError}
        </div>
      )}

      {/* Search + Category Tabs + View Mode Toggle */}
      <div className="shrink-0 rounded-xl studio-glass-card p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-[var(--studio-text-muted)] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
            <input
              type="search"
              data-testid="library-search"
              aria-label={lang === 'ar' ? 'ابحث في المكتبة' : 'Search library'}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={lang === 'ar' ? 'ابحث عن حزمة، لوب، أو عينة صوت...' : 'Search drum kits, loops, presets, samples...'}
              className="w-full h-9 ps-9 pe-3 rounded-lg bg-[var(--studio-well-bg)] border border-[var(--studio-border)] text-xs text-[var(--studio-text-strong)] placeholder:text-[var(--studio-text-muted)] focus:outline-none focus:border-[var(--studio-teal)]"
            />
          </div>

          <div className="flex items-center gap-1" role="group" aria-label="View layout">
            <button
              type="button"
              data-testid="library-view-mode-grid"
              onClick={() => setViewMode('grid')}
              aria-pressed={viewMode === 'grid'}
              className={`h-9 px-2.5 rounded-lg border text-xs flex items-center gap-1 ${
                viewMode === 'grid'
                  ? 'bg-[var(--studio-teal-tint)] border-[var(--studio-teal-border)] text-[var(--studio-teal-text)]'
                  : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-muted)]'
              }`}
              title="Grid View"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              data-testid="library-view-mode-list"
              onClick={() => setViewMode('list')}
              aria-pressed={viewMode === 'list'}
              className={`h-9 px-2.5 rounded-lg border text-xs flex items-center gap-1 ${
                viewMode === 'list'
                  ? 'bg-[var(--studio-teal-tint)] border-[var(--studio-teal-border)] text-[var(--studio-teal-text)]'
                  : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-text-muted)]'
              }`}
              title="List View"
            >
              <List className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Category Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto sm:flex-wrap sm:overflow-visible pb-0.5">
          {[
            { id: 'all', label: lang === 'ar' ? 'الكل' : 'All' },
            { id: 'kits', label: lang === 'ar' ? 'أطقم الدرامز' : 'Drum Kits' },
            { id: 'loops', label: lang === 'ar' ? 'لوبات لحنية' : 'MIDI Loops' },
            { id: 'vocal', label: lang === 'ar' ? 'قوالب الفوكال' : 'Vocal FX' },
            { id: 'master', label: lang === 'ar' ? 'الماسترينج' : 'Mastering' },
            {
              id: 'audio',
              label:
                lang === 'ar'
                  ? `ملفات المشروع (${filteredAudioAssets.length})`
                  : `Project Files (${filteredAudioAssets.length})`,
            },
          ].map((tabItem) => (
            <button
              key={tabItem.id}
              type="button"
              data-testid={`library-cat-${tabItem.id}`}
              onClick={() => setCategoryTab(tabItem.id as typeof categoryTab)}
              className={`shrink-0 h-8 px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                categoryTab === tabItem.id
                  ? 'bg-[var(--studio-teal)] text-[var(--studio-teal-contrast)]'
                  : 'bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)]'
              }`}
            >
              {tabItem.label}
            </button>
          ))}
        </div>

        {/* Genre Filter */}
        <div className="flex items-center gap-1.5 overflow-x-auto pt-0.5">
          <button
            type="button"
            aria-pressed={favoritesOnly}
            onClick={() => setFavoritesOnly((v) => !v)}
            className={`shrink-0 h-7 px-2.5 rounded-md text-[11px] font-medium whitespace-nowrap border border-[var(--studio-border)] ${
              favoritesOnly ? 'bg-[var(--studio-secondary)] text-[var(--studio-accent-contrast)]' : 'text-[var(--studio-text-muted)]'
            }`}
          >
            {lang === 'ar' ? '★ مفضلة الإيقاعات واللوبات' : '★ Favorite kits & loops'}
          </button>
          {genres.map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => setGenreFilter(g)}
              className={`shrink-0 h-7 px-2.5 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors ${
                genreFilter === g
                  ? 'bg-[var(--studio-secondary)] text-[var(--studio-accent-contrast)]'
                  : 'bg-[var(--studio-well-bg)] border border-[var(--studio-border)] text-[var(--studio-text-muted)] hover:text-[var(--studio-text-strong)]'
              }`}
            >
              {g}
            </button>
          ))}
        </div>
      </div>

      {/* Filtered / Content Region */}
      {(() => {
        const isDefaultAllUnfiltered =
          categoryTab === 'all' && genreFilter === 'All' && !normalizedQuery;
        const showAudio =
          (categoryTab === 'all' || categoryTab === 'audio') &&
          (categoryTab === 'audio' || filteredAudioAssets.length > 0);
        const showKits =
          categoryTab === 'kits' ||
          (categoryTab === 'all' && (isDefaultAllUnfiltered || filteredKits.length > 0));
        const showLoops =
          categoryTab === 'loops' ||
          (categoryTab === 'all' && (isDefaultAllUnfiltered || filteredLoops.length > 0));
        const showVocal =
          categoryTab === 'vocal' ||
          (categoryTab === 'all' && (isDefaultAllUnfiltered || filteredVocalPresets.length > 0));
        const showMaster =
          categoryTab === 'master' ||
          (categoryTab === 'all' && (isDefaultAllUnfiltered || filteredMasterPresets.length > 0));

        const singleSectionActive =
          categoryTab !== 'all' ||
          [showAudio, showKits, showLoops, showVocal, showMaster].filter(Boolean).length === 1;

        const multiColCardsClass =
          viewMode === 'list'
            ? 'space-y-2'
            : singleSectionActive
            ? 'grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5'
            : 'space-y-2';

        const kitsLoopsTwoCol = showKits && showLoops && viewMode === 'grid';
        const vocalMasterTwoCol = showVocal && showMaster && viewMode === 'grid';
        const nothingMatched =
          categoryTab === 'all' &&
          !isDefaultAllUnfiltered &&
          !showAudio &&
          !showKits &&
          !showLoops &&
          !showVocal &&
          !showMaster;

        return (
          <div
            data-testid="library-sections-container"
            className={`space-y-4 ${singleSectionActive ? 'flex-1 min-h-0 flex flex-col' : ''}`}
          >
            {nothingMatched && (
              <div
                data-testid="library-empty-state"
                className="flex-1 min-h-[180px] rounded-xl studio-glass-card p-6 flex flex-col items-center justify-center text-center gap-2"
              >
                <div className="text-sm font-bold text-[var(--studio-text-strong)]">
                  {lang === 'ar' ? 'لا توجد نتائج مطابقة للفلتر المحدد' : 'No matching sounds for the selected filter'}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setCategoryTab('all');
                    setGenreFilter('All');
                    setSearchQuery('');
                  }}
                  className="h-8 px-3 rounded-lg studio-btn-primary text-xs font-semibold"
                >
                  {lang === 'ar' ? 'إظهار الكل' : 'Show All'}
                </button>
              </div>
            )}

            {/* Session Imported Audio Assets */}
            {showAudio && (
              <section
                data-testid="library-section-audio"
                className={`rounded-xl studio-glass-card p-4 space-y-2.5 ${
                  categoryTab === 'audio' ? 'flex-1 min-h-0 flex flex-col' : ''
                }`}
              >
                <h3 className="text-sm font-bold text-[var(--studio-text-strong)] shrink-0">
                  {lang === 'ar' ? 'الملفات الصوتية بالجلسة' : 'Session Audio Clips & Samples'}
                </h3>
                {filteredAudioAssets.length === 0 ? (
                  <div className="flex-1 flex items-center justify-center text-xs text-[var(--studio-text-muted)] py-6">
                    {lang === 'ar'
                      ? 'لم يتم استيراد ملفات صوتية لهذه الجلسة بعد.'
                      : 'No imported session audio clips yet.'}
                  </div>
                ) : (
                  <div
                    className={
                      viewMode === 'grid'
                        ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5'
                        : 'space-y-2'
                    }
                  >
                    {filteredAudioAssets.map((asset) => (
                      <div
                        key={asset.id}
                        className="flex items-center justify-between gap-2 p-3 rounded-lg bg-[var(--studio-elevated)] border border-[var(--studio-border)]"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[var(--studio-text-strong)] truncate">
                            {asset.name}
                          </div>
                          <div className="text-[11px] font-mono text-[var(--studio-text-muted)]" dir="ltr">
                            {asset.durationSec.toFixed(2)}s · {Math.round(asset.sampleRate / 1000)}kHz
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => previewAudioAsset(asset)}
                          className="h-8 px-2.5 rounded-md bg-[var(--studio-teal-tint)] border border-[var(--studio-teal-border)] text-xs font-semibold text-[var(--studio-teal-text)] flex items-center gap-1 shrink-0"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          <span>{lang === 'ar' ? 'استماع' : 'Audition'}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {showKits && <MySounds lang={lang} onAdd={onImportAudioClip} />}

            {/* Drum Kits + Melodic Loops */}
            {(showKits || showLoops) && (
              <div
                className={
                  kitsLoopsTwoCol
                    ? 'grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4'
                    : singleSectionActive
                    ? 'flex-1 min-h-0 flex flex-col'
                    : 'space-y-3'
                }
              >
                {showKits && (
                  <section
                    data-testid="library-section-kits"
                    className={`rounded-xl studio-glass-card p-4 space-y-3 ${
                      !kitsLoopsTwoCol && singleSectionActive ? 'flex-1 min-h-0 flex flex-col' : ''
                    }`}
                  >
                    <h3 className="text-sm font-bold text-[var(--studio-text-strong)] shrink-0">
                      {lang === 'ar' ? 'أطقم الدرامز والون شوت' : 'Drum Kits & One-Shot Packs'}
                    </h3>
                    {filteredKits.length === 0 ? (
                      <div className="flex-1 flex items-center justify-center text-xs text-[var(--studio-text-muted)] py-6 text-center">
                        {lang === 'ar' ? 'لا توجد أطقم مطابقة.' : 'No matching kits found.'}
                      </div>
                    ) : (
                      <div className={multiColCardsClass}>
                        {filteredKits.map((kit) => (
                          <div
                            key={kit.id}
                            className="flex items-center justify-between gap-2 p-3 rounded-lg bg-[var(--studio-elevated)] border border-[var(--studio-border)]"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-[var(--studio-text-strong)] truncate">
                                {kit.name}
                              </div>
                              <div className="text-[11px] text-[var(--studio-text-muted)]" dir="ltr">
                                {kit.genre} · {kit.lanes.length} lanes · {kit.bpm} BPM
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {star(kit.id)}
                              <button
                                type="button"
                                data-testid={`kit-audition-${kit.id}`}
                                onClick={() => previewDrumKit(kit.id)}
                                className="h-8 px-2.5 rounded-md bg-[var(--studio-well-bg)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs text-[var(--studio-text-secondary)]"
                              >
                                {lang === 'ar' ? 'استماع' : 'Audition'}
                              </button>
                              <button
                                type="button"
                                data-testid={`kit-load-${kit.id}`}
                                onClick={() => {
                                  onLoadDrumKit(kit.id);
                                  setNotice(`Loaded "${kit.name}" into Beat Maker`);
                                }}
                                className="h-8 px-3 rounded-md studio-btn-primary text-xs font-semibold whitespace-nowrap"
                              >
                                {lang === 'ar' ? 'تحميل الطقم' : 'Load Kit'}
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                )}

                {showLoops && (
                  <section
                    data-testid="library-section-loops"
                    className={`rounded-xl studio-glass-card p-4 space-y-3 ${
                      !kitsLoopsTwoCol && singleSectionActive ? 'flex-1 min-h-0 flex flex-col' : ''
                    }`}
                  >
                    <h3 className="text-sm font-bold text-[var(--studio-text-strong)] shrink-0">
                      {lang === 'ar' ? 'لوبات لحنية و 808 MIDI' : 'Melodic & 808 MIDI Loops'}
                    </h3>
                    {filteredLoops.length === 0 ? (
                      <div className="flex-1 flex items-center justify-center text-xs text-[var(--studio-text-muted)] py-6 text-center">
                        {lang === 'ar' ? 'لا توجد لوبات مطابقة.' : 'No matching loops found.'}
                      </div>
                    ) : (
                      <div className={multiColCardsClass}>
                        {filteredLoops.map((loop) => (
                          <div
                            key={loop.id}
                            className="flex items-center justify-between gap-2 p-3 rounded-lg bg-[var(--studio-elevated)] border border-[var(--studio-border)]"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-[var(--studio-text-strong)] truncate">
                                {loop.name}
                              </div>
                              <div className="text-[11px] text-[var(--studio-text-muted)]" dir="ltr">
                                {loop.genre} · {loop.instrument}
                                {loop.optionalLayerInstrument ? ` (+${loop.optionalLayerInstrument})` : ''} · {loop.notes.length} notes
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {star(loop.id)}
                              <button
                                type="button"
                                data-testid={`loop-audition-${loop.id}`}
                                onClick={() => previewLoop(loop.id)}
                                className="h-8 px-2.5 rounded-md bg-[var(--studio-well-bg)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs text-[var(--studio-text-secondary)]"
                              >
                                {lang === 'ar' ? 'استماع' : 'Audition'}
                              </button>
                              {loop.optionalLayerInstrument && (
                                <button
                                  type="button"
                                  data-testid={`loop-insert-layer-${loop.id}`}
                                  onClick={() => {
                                    onInsertMelodicLoop(loop.id, true);
                                    setNotice(`Added "${loop.name}" + ${loop.optionalLayerInstrument} layer to Playlist`);
                                  }}
                                  title={
                                    lang === 'ar'
                                      ? `إضافة مع طبقة ${loop.optionalLayerInstrument} اختيارية`
                                      : `Insert with optional ${loop.optionalLayerInstrument} layer track`
                                  }
                                  className="h-8 px-2 rounded-md bg-[var(--studio-well-bg)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-[11px] font-medium text-[var(--studio-text-secondary)] whitespace-nowrap"
                                >
                                  +{loop.optionalLayerInstrument}
                                </button>
                              )}
                              <button
                                type="button"
                                data-testid={`loop-insert-${loop.id}`}
                                onClick={() => {
                                  onInsertMelodicLoop(loop.id, false);
                                  setNotice(`Added "${loop.name}" to Playlist`);
                                }}
                                className="h-8 px-3 rounded-md bg-[var(--studio-secondary)] hover:bg-[var(--studio-secondary-hover)] text-xs font-semibold text-[var(--studio-accent-contrast)] whitespace-nowrap"
                              >
                                {lang === 'ar' ? 'إضافة للمسار' : 'Insert'}
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                )}
              </div>
            )}

            {/* Vocal & Master Presets */}
            {(showVocal || showMaster) && (
              <div
                className={
                  vocalMasterTwoCol
                    ? 'grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4'
                    : singleSectionActive
                    ? 'flex-1 min-h-0 flex flex-col'
                    : 'space-y-3'
                }
              >
                {showVocal && (
                  <section
                    data-testid="library-section-vocal"
                    className={`rounded-xl studio-glass-card p-4 space-y-2.5 ${
                      !vocalMasterTwoCol && singleSectionActive ? 'flex-1 min-h-0 flex flex-col' : ''
                    }`}
                  >
                    <h3 className="text-sm font-bold text-[var(--studio-text-strong)] shrink-0">
                      {lang === 'ar' ? 'قوالب معالجة الفوكال' : 'Vocal Chain Presets'}
                    </h3>
                    {filteredVocalPresets.length === 0 ? (
                      <div className="flex-1 flex items-center justify-center text-xs text-[var(--studio-text-muted)] py-6 text-center">
                        {lang === 'ar' ? 'لا توجد قوالب فوكال مطابقة.' : 'No matching vocal presets found.'}
                      </div>
                    ) : (
                      <div className={multiColCardsClass}>
                        {filteredVocalPresets.map((vp) => (
                          <div
                            key={vp.id}
                            className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[var(--studio-elevated)] border border-[var(--studio-border)]"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-[var(--studio-text-strong)] truncate">
                                {vp.name}
                              </div>
                              <div className="text-[11px] text-[var(--studio-text-muted)]" dir="ltr">
                                {vp.genre} · {vp.effects.length} effects
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                onApplyVocalPreset(vp.id);
                                setNotice(`Applied "${vp.name}" to Lead Vocal track`);
                              }}
                              className="h-8 px-3 rounded-md bg-[var(--studio-teal-tint)] hover:opacity-90 border border-[var(--studio-teal-border)] text-[var(--studio-teal-text)] text-xs font-semibold shrink-0"
                            >
                              {lang === 'ar' ? 'تطبيق' : 'Apply'}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                )}

                {showMaster && (
                  <section
                    data-testid="library-section-master"
                    className={`rounded-xl studio-glass-card p-4 space-y-2.5 ${
                      !vocalMasterTwoCol && singleSectionActive ? 'flex-1 min-h-0 flex flex-col' : ''
                    }`}
                  >
                    <h3 className="text-sm font-bold text-[var(--studio-text-strong)] shrink-0">
                      {lang === 'ar' ? 'قوالب الماسترينج' : 'Mastering Presets'}
                    </h3>
                    {filteredMasterPresets.length === 0 ? (
                      <div className="flex-1 flex items-center justify-center text-xs text-[var(--studio-text-muted)] py-6 text-center">
                        {lang === 'ar' ? 'لا توجد قوالب ماسترينج مطابقة.' : 'No matching mastering presets found.'}
                      </div>
                    ) : (
                      <div className={multiColCardsClass}>
                        {filteredMasterPresets.map((mp) => (
                          <div
                            key={mp.id}
                            className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[var(--studio-elevated)] border border-[var(--studio-border)]"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-[var(--studio-text-strong)] truncate">
                                {mp.name}
                              </div>
                              <div className="text-[11px] text-[var(--studio-text-muted)]" dir="ltr">
                                {mp.genre} · {mp.effects.length} processors
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                onApplyMasterPreset(mp.id);
                                setNotice(`Applied "${mp.name}" to Master Channel`);
                              }}
                              className="h-8 px-3 rounded-md bg-[var(--studio-secondary-tint)] hover:opacity-90 border border-[var(--studio-secondary-border)] text-[var(--studio-blue-text)] text-xs font-semibold shrink-0"
                            >
                              {lang === 'ar' ? 'تطبيق للماستر' : 'Apply Master'}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                )}
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
});

interface ProjectsAndExportModalProps {
  lang?: Language;
  mode: 'projects' | 'export';
  project: ProjectState;
  savedProjects: ProjectState[];
  audioAssets?: Record<string, AudioAssetRecord>;
  onClose: () => void;
  onRenameProject: (name: string) => void;
  onSaveProjectNow: () => Promise<void>;
  onLoadProject: (proj: ProjectState) => void;
  onCreateBlankProject?: () => void;
  onCreateFromTemplate: (templateId: string) => void;
  onDeleteProject: (id: string) => void;
  onUpdateProjectSettings: (patch: Partial<ProjectState>) => void;
  onImportProjectBundle?: (file: File) => Promise<void>;
  onEnsureAssetsLoaded?: () => Promise<void>;
}

export const ProjectsAndExportModal: React.FC<ProjectsAndExportModalProps> = ({
  lang = 'en',
  mode,
  project,
  savedProjects,
  audioAssets = {},
  onClose,
  onRenameProject,
  onSaveProjectNow,
  onLoadProject,
  onCreateBlankProject,
  onCreateFromTemplate,
  onDeleteProject,
  onUpdateProjectSettings,
  onImportProjectBundle,
  onEnsureAssetsLoaded,
}) => {
  const [tab, setTab] = useState<'projects' | 'export'>(mode);
  const [busyMessage, setBusyMessage] = useState('');
  const [working, setWorking] = useState(false);
  const [progress, setProgress] = useState(0);
  // Moves the bar to a point between 0 and 1; it never goes backwards during one export.
  const report = (fraction: number) =>
    setProgress((prev) => Math.max(prev, Math.min(100, Math.round(fraction * 100))));
  const renderSteps = (from: number, to: number) => ({
    onProgress: (f: number) => report(from + f * (to - from)),
  });
  const saveSteps = (f: number) => report(0.9 + f * 0.1);
  const [selectedStemTrackId, setSelectedStemTrackId] = useState(project.tracks[0]?.id ?? '');
  const projectBundleInputRef = useRef<HTMLInputElement>(null);

  const safeName = (name: string) =>
    name.trim().toLowerCase().replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '');
  const [exportName, setExportName] = useState('');
  const safeSlug = safeName(exportName) || safeName(project.name) || 'carrasco-studio-track';

  // Runs one export with a visible progress screen; the pause lets it paint before the heavy work.
  const withProgress = (task: () => Promise<void>) => async () => {
    if (working) return;
    setProgress(1);
    setWorking(true);
    try {
      await new Promise((resolve) => setTimeout(resolve, 60));
      await task();
    } catch (err) {
      setBusyMessage(
        `${lang === 'ar' ? 'التصدير فشل' : 'Export failed'}: ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      setWorking(false);
    }
  };

  const handleExportProjectBundle = async () => {
    setBusyMessage('Packing project and vocal takes...');
    try {
      await onEnsureAssetsLoaded?.();
      const bytes = serializeProjectBundle(project, audioAssets);
      const result = await saveDesktopFile({
        onProgress: saveSteps,
        bytes,
        defaultFilename: `${safeSlug}.carrasco.json`,
        filterName: 'CARRASCO Project Archive',
        extensions: ['json'],
        mime: 'application/json',
        dialogTitle: 'Export Project Archive',
      });
      setBusyMessage(
        result === 'cancelled'
          ? 'Export cancelled.'
          : `Exported "${project.name}" project file (ready to transfer between Phone & PC).`
      );
    } catch (err) {
      setBusyMessage(err instanceof Error ? err.message : 'Project export failed');
    }
  };

  const handleTriggerImportProjectBundle = async () => {
    if (!onImportProjectBundle) return;
    if (isDesktopApp()) {
      const picked = await openDesktopFiles({
        title: 'Import CARRASCO Project Archive',
        filterName: 'CARRASCO Project Archive',
        extensions: ['json', 'carrasco'],
      });
      if (picked[0]) {
        try {
          await onImportProjectBundle(picked[0]);
          setBusyMessage(`Imported project "${picked[0].name}".`);
        } catch (err) {
          setBusyMessage(err instanceof Error ? err.message : 'Could not import project file.');
        }
      }
      return;
    }
    projectBundleInputRef.current?.click();
  };

  const handleExportMasterWav = async () => {
    setBusyMessage(`Rendering ${project.bitDepth}-bit / ${project.sampleRate / 1000}kHz WAV...`);
    try {
      await onEnsureAssetsLoaded?.();
      const { left, right, sampleRate } = await audioEngine.renderOfflineMix(project, undefined, renderSteps(0, 0.85));
      const wav = encodeWavBuffer(left, right, sampleRate, project.bitDepth);
      const result = await saveDesktopFile({
        onProgress: saveSteps,
        bytes: wav,
        defaultFilename: `${safeSlug}-${project.bitDepth}bit.wav`,
        filterName: 'WAV Audio',
        extensions: ['wav'],
        mime: 'audio/wav',
        dialogTitle: 'Export Master WAV',
      });
      setBusyMessage(result === 'cancelled' ? 'WAV export cancelled.' : 'WAV export complete (0 watermarks).');
    } catch (err) {
      setBusyMessage(err instanceof Error ? err.message : 'WAV export failed');
    }
  };

  const handleExportMasterMp3 = async () => {
    setBusyMessage('Encoding 320kbps MP3...');
    try {
      await onEnsureAssetsLoaded?.();
      setBusyMessage(lang === 'ar' ? 'جاري تجميع الصوت...' : 'Rendering audio...');
      const { left, right, sampleRate } = await audioEngine.renderOfflineMix(project, undefined, renderSteps(0, 0.7));
      const mp3 = await encodeMp3BufferAsync(left, right, sampleRate, 320, (f) =>
        report(0.7 + f * 0.2)
      );
      const result = await saveDesktopFile({
        onProgress: saveSteps,
        bytes: mp3,
        defaultFilename: `${safeSlug}.mp3`,
        filterName: 'MP3 Audio',
        extensions: ['mp3'],
        mime: 'audio/mpeg',
        dialogTitle: 'Export Master MP3',
      });
      setBusyMessage(result === 'cancelled' ? 'MP3 export cancelled.' : 'MP3 export complete.');
    } catch (err) {
      setBusyMessage(err instanceof Error ? err.message : 'MP3 export failed');
    }
  };

  const handleExportAllStems = async () => {
    setBusyMessage('Rendering individual track stems...');
    try {
      await onEnsureAssetsLoaded?.();
      const stems: Array<{ filename: string; bytes: Uint8Array }> = [];
      for (const [i, tr] of project.tracks.entries()) {
        const share = 0.9 / project.tracks.length;
        const { left, right, sampleRate } = await audioEngine.renderOfflineMix(
          project,
          tr.id,
          renderSteps(i * share, (i + 1) * share)
        );
        const wav = encodeWavBuffer(left, right, sampleRate, project.bitDepth);
        stems.push({
          filename: `${safeSlug}-stem-${safeName(tr.name)}.wav`,
          bytes: wav,
        });
      }
      const result = await saveDesktopStemsFolder(stems, saveSteps);
      setBusyMessage(
        result === 'cancelled'
          ? 'Stem export cancelled.'
          : `Exported ${project.tracks.length} individual track stems.`
      );
    } catch (err) {
      setBusyMessage(err instanceof Error ? err.message : 'Stem export failed');
    }
  };

  const handleExportSelectedTrack = async () => {
    const tr = project.tracks.find((t) => t.id === selectedStemTrackId);
    if (!tr) return;
    setBusyMessage(`Rendering ${tr.name}...`);
    try {
      await onEnsureAssetsLoaded?.();
      const { left, right, sampleRate } = await audioEngine.renderOfflineMix(project, tr.id, renderSteps(0, 0.85));
      const wav = encodeWavBuffer(left, right, sampleRate, project.bitDepth);
      const result = await saveDesktopFile({
        onProgress: saveSteps,
        bytes: wav,
        defaultFilename: `${safeSlug}-${safeName(tr.name)}.wav`,
        filterName: 'WAV Audio',
        extensions: ['wav'],
        mime: 'audio/wav',
        dialogTitle: `Export ${tr.name} WAV`,
      });
      setBusyMessage(result === 'cancelled' ? 'Track export cancelled.' : `Exported ${tr.name} WAV.`);
    } catch (err) {
      setBusyMessage(err instanceof Error ? err.message : 'Track export failed');
    }
  };

  const handleExportMidi = async () => {
    const midiNotes = project.clips
      .filter((c) => c.type === 'midi' && c.notes)
      .flatMap((c) =>
        (c.notes ?? []).map((n) => ({
          ...n,
          startBeat: c.startBeat + n.startBeat,
        }))
      );
    const bytes = encodeMidiFile(midiNotes, project.bpm, project.name);
    const result = await saveDesktopFile({
      onProgress: saveSteps,
      bytes,
      defaultFilename: `${safeSlug}.mid`,
      filterName: 'MIDI Arrangement',
      extensions: ['mid', 'midi'],
      mime: 'audio/midi',
      dialogTitle: 'Export MIDI Arrangement',
    });
    setBusyMessage(result === 'cancelled' ? 'MIDI export cancelled.' : 'MIDI file exported.');
  };

  const handleShareMix = async () => {
    setBusyMessage('Preparing mix for sharing...');
    try {
      await onEnsureAssetsLoaded?.();
      const { left, right, sampleRate } = await audioEngine.renderOfflineMix(project, undefined, renderSteps(0, 0.85));
      const wav = encodeWavBuffer(left, right, sampleRate, 16);
      const copy = new Uint8Array(wav.length);
      copy.set(wav);
      const file = new File([copy.buffer], `${safeSlug}.wav`, { type: 'audio/wav' });
      if (!isDesktopApp() && navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ title: project.name, files: [file] });
        setBusyMessage('Shared successfully.');
      } else {
        const result = await saveDesktopFile({
          onProgress: saveSteps,
          bytes: wav,
          defaultFilename: `${safeSlug}.wav`,
          filterName: 'WAV Audio',
          extensions: ['wav'],
          mime: 'audio/wav',
          dialogTitle: 'Save Mix WAV',
        });
        setBusyMessage(
          result === 'cancelled'
            ? 'Save cancelled.'
            : isDesktopApp()
            ? 'Saved WAV mix to selected location.'
            : 'Downloaded WAV (Web Share not supported on this desktop browser).'
        );
      }
    } catch (err) {
      setBusyMessage(err instanceof Error ? err.message : 'Share mix failed');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2 sm:p-4">
      <div className="w-full max-w-2xl max-h-[94dvh] flex flex-col rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] studio-hw-card shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="shrink-0 px-3 py-2 sm:px-4 sm:py-3 border-b border-[var(--studio-border)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setTab('projects')}
              className={`h-8 px-2.5 sm:px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                tab === 'projects'
                  ? 'studio-btn-primary'
                  : 'bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>Projects & Templates</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('export')}
              className={`h-8 px-2.5 sm:px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                tab === 'export'
                  ? 'bg-[var(--studio-secondary)] text-[var(--studio-accent-contrast)]'
                  : 'bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)]'
              }`}
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Audio & Stems</span>
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-8 h-8 rounded-lg bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-strong)] flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto studio-scroll p-3 sm:p-4 space-y-3 sm:space-y-4">
          {tab === 'projects' ? (
            <>
              {/* Current Project Save */}
              <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-3.5 space-y-2.5">
                <div className="text-xs font-semibold text-[var(--studio-text-secondary)]">Active Project</div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={project.name}
                    aria-label="Project Name"
                    onChange={(e) => onRenameProject(e.target.value)}
                    className="flex-1 h-9 rounded-lg bg-[var(--studio-well-bg)] border border-[var(--studio-border)] px-3 text-xs font-semibold text-[var(--studio-text-strong)]"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      setBusyMessage('Saving project and verifying audio files...');
                      try {
                        await onSaveProjectNow();
                        setBusyMessage('Project saved and verified in offline storage.');
                      } catch (err) {
                        setBusyMessage(
                          err instanceof Error ? err.message : 'Failed to save project offline.'
                        );
                      }
                    }}
                    className="h-9 px-4 rounded-lg bg-[var(--studio-teal)] hover:brightness-110 text-[var(--studio-teal-contrast)] text-xs font-bold"
                  >
                    Save Now
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    data-testid="export-project-bundle-btn"
                    onClick={withProgress(handleExportProjectBundle)}
                    className="h-8 px-3 rounded-lg bg-[var(--studio-surface)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-semibold text-[var(--studio-text-strong)] flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5 text-[var(--studio-teal-text)]" />
                    <span>Export Project (.carrasco.json)</span>
                  </button>
                  {onImportProjectBundle && (
                    <>
                      <input
                        ref={projectBundleInputRef}
                        type="file"
                        accept=".json,.carrasco,.carrasco.json"
                        className="hidden"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (f) {
                            try {
                              await onImportProjectBundle(f);
                              setBusyMessage(`Imported project "${f.name}".`);
                            } catch (err) {
                              setBusyMessage(err instanceof Error ? err.message : 'Could not import project file.');
                            }
                          }
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        data-testid="import-project-bundle-btn"
                        onClick={handleTriggerImportProjectBundle}
                        className="h-8 px-3 rounded-lg bg-[var(--studio-surface)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-semibold text-[var(--studio-text-strong)] flex items-center gap-1.5"
                      >
                        <Upload className="w-3.5 h-3.5 text-[var(--studio-violet-light)]" />
                        <span>Import Project (.carrasco.json)</span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Blank Project + Optional Templates */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-[var(--studio-text-secondary)] uppercase tracking-wider">
                    New Project & Optional Templates
                  </h3>
                  {onCreateBlankProject && (
                    <button
                      type="button"
                      data-testid="modal-new-blank-project-btn"
                      onClick={() => {
                        onCreateBlankProject();
                        onClose();
                      }}
                      className="h-8 px-3 rounded-lg studio-btn-primary text-xs font-bold flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>New Blank Project</span>
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {PROJECT_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => {
                        onCreateFromTemplate(tpl.id);
                        setBusyMessage(`Created new "${tpl.name}" session.`);
                      }}
                      className="flex items-center justify-between p-3 rounded-xl bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-left"
                    >
                      <div>
                        <div className="text-xs font-semibold text-[var(--studio-text-strong)]">{tpl.name}</div>
                        <div className="text-[11px] text-[var(--studio-text-muted)]">
                          {tpl.genre} · {tpl.bpm} BPM
                        </div>
                      </div>
                      <Plus className="w-4 h-4 text-[var(--studio-violet-light)]" />
                    </button>
                  ))}
                </div>
              </div>

              {/* Saved Projects */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold text-[var(--studio-text-secondary)] uppercase tracking-wider">
                  Saved Local Projects ({savedProjects.length})
                </h3>
                {savedProjects.length === 0 ? (
                  <p className="text-xs text-[var(--studio-text-muted)]">
                    Auto-save keeps your current session safe offline. Click Save Now to pin additional projects.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {savedProjects.map((sp) => (
                      <div
                        key={sp.id}
                        className="flex items-center justify-between gap-2 p-3 rounded-xl bg-[var(--studio-elevated)] border border-[var(--studio-border)]"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[var(--studio-text-strong)] truncate">{sp.name}</div>
                          <div className="text-[11px] font-mono text-[var(--studio-text-muted)]">
                            {sp.bpm} BPM · {sp.tracks.length} tracks ·{' '}
                            {new Date(sp.updatedAt).toLocaleDateString()}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              onLoadProject(sp);
                              onClose();
                            }}
                            className="h-8 px-3 rounded-md bg-[var(--studio-secondary)] hover:bg-[var(--studio-secondary-hover)] text-xs font-semibold text-[var(--studio-accent-contrast)]"
                          >
                            Open
                          </button>
                          {sp.id !== project.id && (
                            <button
                              type="button"
                              onClick={() => onDeleteProject(sp.id)}
                              aria-label={`Delete project ${sp.name}`}
                              className="w-8 h-8 rounded-md bg-[var(--studio-rec-bg)] text-[var(--studio-rec-text)] flex items-center justify-center"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              {/* Audio Export Settings */}
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-3.5">
                <label className="text-xs text-[var(--studio-text-secondary)]">
                  Sample Rate
                  <select
                    value={project.sampleRate}
                    onChange={(e) =>
                      onUpdateProjectSettings({
                        sampleRate: Number(e.target.value) as 44100 | 48000 | 96000,
                      })
                    }
                    className="mt-1 w-full h-9 rounded-lg bg-[var(--studio-well-bg)] border border-[var(--studio-border)] px-2.5 font-mono text-xs text-[var(--studio-text-strong)]"
                  >
                    <option value={44100}>44.1 kHz (CD / Streaming)</option>
                    <option value={48000}>48 kHz (Studio Standard)</option>
                    <option value={96000}>96 kHz (Hi-Res Mastering)</option>
                  </select>
                </label>

                <label className="text-xs text-[var(--studio-text-secondary)]">
                  WAV Bit Depth
                  <select
                    value={project.bitDepth}
                    onChange={(e) =>
                      onUpdateProjectSettings({ bitDepth: Number(e.target.value) as 16 | 24 })
                    }
                    className="mt-1 w-full h-9 rounded-lg bg-[var(--studio-well-bg)] border border-[var(--studio-border)] px-2.5 font-mono text-xs text-[var(--studio-text-strong)]"
                  >
                    <option value={16}>16-bit PCM</option>
                    <option value={24}>24-bit Studio PCM</option>
                  </select>
                </label>
              </div>

              <label className="block text-xs text-[var(--studio-text-secondary)]">
                {lang === 'ar' ? 'اسم الملف' : 'File name'}
                <input
                  type="text"
                  dir="auto"
                  value={exportName}
                  onChange={(e) => setExportName(e.target.value)}
                  placeholder={project.name}
                  className="mt-1 w-full h-9 rounded-lg bg-[var(--studio-well-bg)] border border-[var(--studio-border)] px-2.5 text-xs text-[var(--studio-text-strong)]"
                />
              </label>

              {/* Export Actions */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={withProgress(handleExportMasterWav)}
                  className="h-12 px-4 rounded-xl studio-btn-primary text-xs font-bold flex items-center justify-center gap-2"
                >
                  <FileAudio className="w-4 h-4" />
                  <span>Export Master WAV ({project.bitDepth}-bit)</span>
                </button>

                <button
                  type="button"
                  onClick={withProgress(handleExportMasterMp3)}
                  className="h-12 px-4 rounded-xl bg-[var(--studio-secondary)] hover:bg-[var(--studio-secondary-hover)] text-xs font-bold text-[var(--studio-accent-contrast)] flex items-center justify-center gap-2"
                >
                  <Disc3 className="w-4 h-4" />
                  <span>Export Master MP3 (320kbps)</span>
                </button>

                <button
                  type="button"
                  onClick={withProgress(handleExportAllStems)}
                  className="h-11 px-4 rounded-xl bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-semibold text-[var(--studio-text-strong)] flex items-center justify-center gap-2"
                >
                  <Download className="w-4 h-4 text-[var(--studio-teal-text)]" />
                  <span>Export All Track Stems (WAV)</span>
                </button>

                <button
                  type="button"
                  onClick={withProgress(handleExportMidi)}
                  className="h-11 px-4 rounded-xl bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-semibold text-[var(--studio-text-strong)] flex items-center justify-center gap-2"
                >
                  <Music className="w-4 h-4 text-[var(--studio-violet-light)]" />
                  <span>Export MIDI Arrangement (.mid)</span>
                </button>
              </div>

              {/* Selected Track Export + Share */}
              <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-3.5 flex flex-wrap items-center gap-2">
                <select
                  aria-label="Select track to export"
                  value={selectedStemTrackId}
                  onChange={(e) => setSelectedStemTrackId(e.target.value)}
                  className="flex-1 h-9 rounded-lg bg-[var(--studio-well-bg)] border border-[var(--studio-border)] px-2.5 text-xs text-[var(--studio-text-strong)]"
                >
                  {project.tracks.map((tr) => (
                    <option key={tr.id} value={tr.id}>
                      {tr.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={withProgress(handleExportSelectedTrack)}
                  className="h-9 px-3 rounded-lg bg-[var(--studio-surface)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-semibold text-[var(--studio-text-strong)]"
                >
                  Export Selected Track
                </button>
                <button
                  type="button"
                  onClick={withProgress(handleShareMix)}
                  className="h-9 px-3 rounded-lg bg-[var(--studio-teal-tint)] hover:bg-[var(--studio-teal)]/25 text-xs font-semibold text-[var(--studio-teal-text)] flex items-center gap-1.5"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Share</span>
                </button>
              </div>
            </>
          )}

          {(working || busyMessage) && (
            <div
              className="fixed inset-0 z-[220] bg-black/70 flex items-center justify-center p-4"
              data-testid="export-progress"
            >
              <div
                role="status"
                aria-live="polite"
                className="w-full max-w-xs rounded-2xl bg-[var(--studio-elevated)] border border-[var(--studio-accent-border)] p-4 flex flex-col items-center gap-3 text-center shadow-2xl"
              >
                {working && (
                  <span className="text-sm font-bold text-[var(--studio-text-strong)]">
                    {lang === 'ar' ? 'جاري تجهيز الملف...' : 'Preparing your file...'}
                  </span>
                )}
                {working && (
                  <div
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={progress}
                    dir={lang === 'ar' ? 'rtl' : 'ltr'}
                    className="w-full h-3 rounded-full bg-[var(--studio-border)] overflow-hidden"
                  >
                    <div
                      className="h-full rounded-full bg-[var(--studio-accent)] transition-[width] duration-300"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                )}
                {working && (
                  <span className="text-sm font-mono text-[var(--studio-text-strong)]">{progress}%</span>
                )}
                <span dir="auto" className="text-xs text-[var(--studio-text)] break-words max-w-full">
                  {busyMessage}
                </span>
                {!working && (
                  <button
                    type="button"
                    onClick={() => setBusyMessage('')}
                    className="h-10 w-full rounded-lg studio-btn-primary text-xs font-bold"
                  >
                    {lang === 'ar' ? 'تمام' : 'OK'}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
