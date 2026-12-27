import React, { useEffect, useState } from 'react';
import { Download, WifiOff, X } from 'lucide-react';
import { Language } from '../core/types';
import { isDesktopApp } from '../desktop/apiBase';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const handlePrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const handleInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handlePrompt);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handlePrompt);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return { isInstallable: !!deferredPrompt, isInstalled, isIOS, install };
}

export const PWAInstallButton: React.FC<{ lang?: Language }> = ({ lang = 'en' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled || isDesktopApp()) return null;

  const label = lang === 'ar' ? 'تثبيت التطبيق' : 'Install App';

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        aria-label={label}
        className="h-8 flex items-center gap-1.5 rounded-lg border border-[var(--studio-teal)]/45 bg-[var(--studio-teal)]/15 hover:bg-[var(--studio-teal)]/25 px-2.5 text-[11px] font-semibold text-[var(--studio-teal-text)] transition-colors whitespace-nowrap shrink-0"
      >
        <Download className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">{label}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowGuide(true)}
          aria-label={label}
          className="h-8 flex items-center gap-1.5 rounded-lg border border-[var(--studio-accent-border)] bg-[var(--studio-elevated)] px-2.5 text-[11px] font-medium text-[var(--studio-text)] hover:bg-[var(--studio-hover)] transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5 text-[var(--studio-teal-text)]" />
          <span className="hidden sm:inline">{label}</span>
        </button>
        {showGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
            <div className="w-full max-w-sm rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-[var(--studio-text-strong)]">
                  {lang === 'ar' ? 'تثبيت CARRASCO STUDIO' : 'Install CARRASCO STUDIO'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  aria-label="Close install guide"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center text-[var(--studio-text-muted)] hover:text-[var(--studio-text-strong)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="mt-3 text-sm text-[var(--studio-text-secondary)] leading-relaxed">
                {lang === 'ar'
                  ? 'اضغط على زر المشاركة في متصفح Safari ثم اختر "إضافة إلى الشاشة الرئيسية" لتشغيل CARRASCO STUDIO كتطبيق مستقل.'
                  : 'Tap Share in Safari toolbar and select Add to Home Screen to launch CARRASCO STUDIO in standalone full-screen mode.'}
              </p>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC<{ lang?: Language }> = ({ lang = 'en' }) => {
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);

  useEffect(() => {
    const on = () => setIsOnline(true);
    const off = () => setIsOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  // A passing notice: shown on launch (or when the connection drops), then hidden.
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => {
    setDismissed(false);
    if (isOnline) return;
    const timer = window.setTimeout(() => setDismissed(true), 4000);
    return () => window.clearTimeout(timer);
  }, [isOnline]);

  if (isOnline || dismissed) return null;

  return (
    <div
      data-testid="offline-indicator"
      className="pointer-events-none fixed bottom-16 md:bottom-4 end-4 z-40 flex items-center gap-2 rounded-lg border border-[var(--studio-teal)]/45 bg-[var(--studio-surface)]/95 px-3 py-2 text-xs font-medium text-[var(--studio-teal-text)] shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5" />
      <span>{lang === 'ar' ? 'وضع عدم الاتصال — الاستوديو المحلي يعمل' : 'Offline Mode — Local DAW Ready'}</span>
    </div>
  );
};
