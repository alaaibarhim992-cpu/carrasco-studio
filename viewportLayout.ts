export type ScreenOrientation = 'portrait' | 'landscape';
export type ViewportLayoutMode = 'portrait-mobile' | 'compact-landscape' | 'desktop';

export interface ViewportMetrics {
  width: number;
  height: number;
  orientation: ScreenOrientation;
  layoutMode: ViewportLayoutMode;
  isPortrait: boolean;
  isLandscape: boolean;
  isCompactLandscape: boolean;
  isSmallLandscape: boolean;
  isPortraitMobile: boolean;
  recommendedPianoRowHeight: number;
}

/**
 * Pure classification of viewport dimensions into responsive DAW studio layout modes.
 * Kept pure so unit tests can deterministically verify Portrait (390x844, 412x915),
 * Small Landscape (640x360), Landscape phone (844x390, 915x412), and Tablet/Desktop geometries.
 */
export function classifyViewportLayout(width: number, height: number): ViewportMetrics {
  const safeW = Math.max(240, Math.round(width || 1280));
  const safeH = Math.max(240, Math.round(height || 800));
  const isLandscape = safeW > safeH;
  const orientation: ScreenOrientation = isLandscape ? 'landscape' : 'portrait';
  const isCompactLandscape = isLandscape && safeH <= 540;
  const isSmallLandscape = isLandscape && safeW <= 740 && safeH <= 420;
  const isPortraitMobile = !isLandscape && safeW < 768;

  const layoutMode: ViewportLayoutMode = isCompactLandscape
    ? 'compact-landscape'
    : isPortraitMobile
    ? 'portrait-mobile'
    : 'desktop';

  const recommendedPianoRowHeight = isSmallLandscape
    ? 20
    : isCompactLandscape
    ? 22
    : isPortraitMobile
    ? 23
    : 24;

  return {
    width: safeW,
    height: safeH,
    orientation,
    layoutMode,
    isPortrait: !isLandscape,
    isLandscape,
    isCompactLandscape,
    isSmallLandscape,
    isPortraitMobile,
    recommendedPianoRowHeight,
  };
}

/**
 * Determines whether the non-destructive Landscape recommendation overlay should be displayed
 * when Portrait mode is locked (default) and the user rotates into Portrait.
 */
export function shouldShowLandscapeGate(
  metrics: Pick<ViewportMetrics, 'isPortrait'>,
  allowPortrait: boolean
): boolean {
  return metrics.isPortrait && !allowPortrait;
}

/**
 * Computes minimum horizontal grid width and effective beat span for Piano Roll
 * so the grid always fills available landscape/portrait workspace width cleanly.
 */
export function computePianoGridDimensions(
  totalClipBeats: number,
  pxPerBeat: number,
  availableGridWidth: number
): {
  gridWidthPx: number;
  displayBeats: number;
} {
  const clipWidth = Math.max(1, totalClipBeats) * Math.max(24, pxPerBeat);
  const availWidth = Math.max(0, availableGridWidth);
  const gridWidthPx = Math.max(clipWidth, availWidth);
  const displayBeats = Math.max(totalClipBeats, Math.ceil(gridWidthPx / Math.max(24, pxPerBeat)));
  return { gridWidthPx, displayBeats };
}

export interface FullscreenCapableElement {
  requestFullscreen?: () => Promise<void> | void;
  webkitRequestFullscreen?: () => Promise<void> | void;
  msRequestFullscreen?: () => Promise<void> | void;
}

export interface OrientationDocumentLike {
  fullscreenElement?: Element | null;
  webkitFullscreenElement?: Element | null;
  documentElement?: FullscreenCapableElement | null;
}

export interface OrientationScreenLike {
  orientation?: {
    lock?: (orientation: string) => Promise<void>;
  };
  lockOrientation?: (orientation: string) => boolean;
  mozLockOrientation?: (orientation: string) => boolean;
  msLockOrientation?: (orientation: string) => boolean;
}

export interface LandscapeLockResult {
  ok: boolean;
  fullscreenEntered: boolean;
  reason?: 'unsupported' | 'denied';
}

/**
 * Requests fullscreen on documentElement first (required by Android Chrome/WebView/PWA
 * for ScreenOrientation.lock), then calls screen.orientation.lock('landscape') within
 * the same user gesture, with graceful try/catch fallbacks.
 */
export async function requestLandscapeOrientationLock(
  doc: OrientationDocumentLike | undefined = typeof document !== 'undefined'
    ? (document as unknown as OrientationDocumentLike)
    : undefined,
  scr: OrientationScreenLike | undefined = typeof window !== 'undefined'
    ? (window.screen as unknown as OrientationScreenLike)
    : undefined
): Promise<LandscapeLockResult> {
  let fullscreenEntered = Boolean(doc?.fullscreenElement || doc?.webkitFullscreenElement);

  const rootEl = doc?.documentElement;
  const requestFs =
    rootEl?.requestFullscreen ?? rootEl?.webkitRequestFullscreen ?? rootEl?.msRequestFullscreen;

  if (!fullscreenEntered && requestFs && rootEl) {
    try {
      await requestFs.call(rootEl);
      fullscreenEntered = true;
    } catch {
      // Standalone PWAs or restricted WebViews may reject fullscreen; still attempt orientation.lock
    }
  }

  let hasLockApi = false;

  if (scr?.orientation?.lock) {
    hasLockApi = true;
    try {
      await scr.orientation.lock('landscape');
      return { ok: true, fullscreenEntered };
    } catch {
      try {
        await scr.orientation.lock('landscape-primary');
        return { ok: true, fullscreenEntered };
      } catch {
        // Fall through to legacy lock APIs / error feedback
      }
    }
  }

  const legacyLock = scr?.lockOrientation ?? scr?.mozLockOrientation ?? scr?.msLockOrientation;
  if (legacyLock && scr) {
    hasLockApi = true;
    try {
      const ok = Boolean(legacyLock.call(scr, 'landscape'));
      if (ok) {
        return { ok: true, fullscreenEntered };
      }
    } catch {
      // Legacy API rejected
    }
  }

  return {
    ok: false,
    fullscreenEntered,
    reason: hasLockApi ? 'denied' : 'unsupported',
  };
}

export const VALID_WORKSPACE_TABS = [
  'dashboard',
  'playlist',
  'sequencer',
  'pianoroll',
  'mixer',
  'vocals',
  'library',
  'instruments',
  'effects',
  'mastering',
  'ai-assistant',
  'ai-beatmaker',
  'ai-audio-tools',
  'settings',
] as const;

export type ValidWorkspaceTab = (typeof VALID_WORKSPACE_TABS)[number];

/**
 * Normalizes legacy and persisted workspace route IDs cleanly:
 * - Legacy 'samples' (including '#samples' / casing) redirects to merged 'library' (Sounds)
 * - Known workspace tabs are preserved
 * - Empty or unknown values safely fall back to 'dashboard'
 */
export function resolveWorkspaceTabRoute(rawTab: string | null | undefined): ValidWorkspaceTab {
  if (!rawTab) return 'dashboard';
  const normalized = rawTab.trim().toLowerCase().replace(/^#\/?/, '');
  if (!normalized) return 'dashboard';
  if (normalized === 'samples') return 'library';
  return (VALID_WORKSPACE_TABS as readonly string[]).includes(normalized)
    ? (normalized as ValidWorkspaceTab)
    : 'dashboard';
}
