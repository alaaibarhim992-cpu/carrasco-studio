import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { applyStudioThemeToDocument, readStoredTheme } from './core/theme';
import { audioEngine, renderInstrumentAuditionOffline } from './core/audioEngine';
import { audioDiagnostics, AudioDiagnosticsSnapshot } from './core/audioDiagnostics';
import { runFullOfflineVerificationSuite, verifyDrumKitsOffline } from './core/instruments/offlineVerify';
import { INSTRUMENT_REGISTRY } from './core/instruments/registry';
import { isDesktopApp } from './desktop/apiBase';
import './index.css';

declare global {
  interface Window {
    __CARRASCO_MOUNTED__?: boolean;
    __CARRASCO_SHOW_BOOT_ERROR__?: (msg: string) => void;
    __CARRASCO_FLUSH_PROJECT__?: () => void;
    __CARRASCO_AUDIO_BRIDGE__?: {
      audioEngine: typeof audioEngine;
      audioDiagnostics: typeof audioDiagnostics;
      renderInstrumentAuditionOffline: typeof renderInstrumentAuditionOffline;
      runFullOfflineVerificationSuite: typeof runFullOfflineVerificationSuite;
      verifyDrumKitsOffline: typeof verifyDrumKitsOffline;
      INSTRUMENT_REGISTRY: typeof INSTRUMENT_REGISTRY;
      AudioDiagnosticsSnapshot?: AudioDiagnosticsSnapshot;
    };
  }
}

applyStudioThemeToDocument(readStoredTheme());

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </StrictMode>
  );
}

window.__CARRASCO_MOUNTED__ = true;
window.__CARRASCO_AUDIO_BRIDGE__ = {
  audioEngine,
  audioDiagnostics,
  renderInstrumentAuditionOffline,
  runFullOfflineVerificationSuite,
  verifyDrumKitsOffline,
  INSTRUMENT_REGISTRY,
};
const bootLoader = document.getElementById('boot-loading');
if (bootLoader) {
  bootLoader.remove();
}

if (typeof window !== 'undefined' && 'caches' in window && !isDesktopApp()) {
  window.caches
    .keys()
    .then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.includes('maestro') || k.includes('workbox'))
          .map((k) => window.caches.delete(k))
      )
    )
    .catch(() => undefined);
}

if (typeof window !== 'undefined' && 'serviceWorker' in navigator && import.meta.env.PROD && !isDesktopApp()) {
  const registerStudioSw = () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => {
        const notifyUpdate = () => {
          window.dispatchEvent(new CustomEvent('carrasco-sw-update'));
        };
        if (reg.waiting && navigator.serviceWorker.controller) {
          notifyUpdate();
        }
        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              notifyUpdate();
            }
          });
        });
      })
      .catch(() => undefined);
  };
  if (document.readyState === 'complete') {
    registerStudioSw();
  } else {
    window.addEventListener('load', registerStudioSw, { once: true });
  }
}
