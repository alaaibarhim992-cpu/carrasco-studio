import React from 'react';
import { Language } from '../core/types';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const message =
      error instanceof Error ? error.message : String(error || 'Unexpected application error.');
    return { hasError: true, errorMessage: message };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error('CARRASCO STUDIO render error:', error, info.componentStack);
    try {
      window.__CARRASCO_FLUSH_PROJECT__?.();
    } catch {
      // ignore flush failure during crash recovery
    }
    window.__CARRASCO_MOUNTED__ = true;
    const loader = document.getElementById('boot-loading');
    if (loader) loader.remove();
  }

  private handleReload = (): void => {
    try {
      window.__CARRASCO_FLUSH_PROJECT__?.();
    } catch {
      // ignore flush failure
    }
    window.location.reload();
  };

  private handleResetAppCache = async (): Promise<void> => {
    try {
      window.__CARRASCO_FLUSH_PROJECT__?.();
    } catch {
      // ignore flush failure
    }
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      if ('caches' in window) {
        const keys = await window.caches.keys();
        await Promise.all(keys.map((k) => window.caches.delete(k)));
      }
    } catch {
      // ignore cache cleanup error and still reload cleanly
    }
    window.location.reload();
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="min-h-dvh w-full flex flex-col items-center justify-center bg-[var(--studio-bg)] text-[var(--studio-text)] p-6 text-center"
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--studio-accent-border)] bg-[var(--studio-surface)] studio-hw-card p-6 space-y-4">
            <img src="/pwa-192x192.png" alt="CARRASCO STUDIO" className="w-12 h-12 rounded-xl mx-auto" />
            <h1 className="text-lg font-bold text-[var(--studio-text-strong)]">Unable to Load CARRASCO STUDIO</h1>
            <p className="text-xs sm:text-sm text-[var(--studio-text-muted)] break-words">
              {this.state.errorMessage || 'A runtime error prevented the studio from rendering.'}
            </p>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                data-testid="root-error-reload-btn"
                onClick={this.handleReload}
                className="min-h-[44px] w-full rounded-xl studio-btn-primary px-4 py-2.5 text-sm font-bold transition"
              >
                Reload Studio
              </button>
              <button
                type="button"
                data-testid="root-error-reset-cache-btn"
                onClick={() => {
                  void this.handleResetAppCache();
                }}
                className="min-h-[44px] w-full rounded-xl bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] px-4 py-2.5 text-xs font-semibold text-[var(--studio-text)] transition"
              >
                Reset app cache (keeps projects)
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

interface ScreenErrorBoundaryProps {
  screenKey: string;
  screenLabel?: string;
  lang: Language;
  onBack: () => void;
  onBeforeError?: () => void;
  children: React.ReactNode;
}

interface ScreenErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  lastScreenKey: string;
}

export class ScreenErrorBoundary extends React.Component<
  ScreenErrorBoundaryProps,
  ScreenErrorBoundaryState
> {
  constructor(props: ScreenErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      lastScreenKey: props.screenKey,
    };
  }

  static getDerivedStateFromProps(
    props: ScreenErrorBoundaryProps,
    state: ScreenErrorBoundaryState
  ): Partial<ScreenErrorBoundaryState> | null {
    if (props.screenKey !== state.lastScreenKey) {
      return {
        hasError: false,
        errorMessage: '',
        lastScreenKey: props.screenKey,
      };
    }
    return null;
  }

  static getDerivedStateFromError(error: unknown): Partial<ScreenErrorBoundaryState> {
    const message =
      error instanceof Error ? error.message : String(error || 'Unexpected screen render error.');
    return { hasError: true, errorMessage: message };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error(`CARRASCO STUDIO screen error (${this.props.screenKey}):`, error, info.componentStack);
    try {
      this.props.onBeforeError?.();
      window.__CARRASCO_FLUSH_PROJECT__?.();
    } catch {
      // ignore flush error
    }
  }

  private handleBack = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
    this.props.onBack();
  };

  private handleRetry = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      const isAr = this.props.lang === 'ar';
      const title = isAr
        ? `تعذّر عرض شاشة ${this.props.screenLabel ?? this.props.screenKey}`
        : `Could not display ${this.props.screenLabel ?? this.props.screenKey}`;
      const hint = isAr
        ? 'تم حفظ مشروعك تلقائياً. يمكنك العودة إلى مساحة العمل أو إعادة المحاولة دون فقدان العمل.'
        : 'Your active project has been saved. You can go back to the studio workspace or retry without losing work.';
      return (
        <div
          role="alert"
          dir={isAr ? 'rtl' : 'ltr'}
          data-testid={`screen-error-boundary-${this.props.screenKey}`}
          className="flex-1 h-full min-h-0 flex items-center justify-center bg-[var(--studio-deep-bg)] p-6 text-center"
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--studio-accent-border)] bg-[var(--studio-surface)] studio-hw-card p-6 space-y-4">
            <h2 className="text-base font-bold text-[var(--studio-text-strong)]">{title}</h2>
            <p className="text-xs text-[var(--studio-text-muted)] break-words">
              {this.state.errorMessage || hint}
            </p>
            <p className="text-[11px] text-[var(--studio-text-secondary)]">{hint}</p>
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                data-testid="screen-error-back-btn"
                onClick={this.handleBack}
                className="min-h-[44px] flex-1 rounded-xl studio-btn-primary px-4 py-2 text-xs font-bold"
              >
                {isAr ? 'العودة' : 'Back'}
              </button>
              <button
                type="button"
                data-testid="screen-error-retry-btn"
                onClick={this.handleRetry}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-xs font-semibold text-[var(--studio-text-strong)]"
              >
                {isAr ? 'إعادة المحاولة' : 'Retry'}
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
