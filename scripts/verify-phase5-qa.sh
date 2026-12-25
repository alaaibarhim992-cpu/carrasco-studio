#!/usr/bin/env bash
set -euo pipefail

# CARRASCO STUDIO — Phase 5 Release QA & Regression Verification
# Verifies offline DSP/audio math (66 instruments, 7 kits, 26 FX, BS.1770 LUFS/dBTP, swing tempo),
# production dist/ leak/security checks, Service Worker registration, Playlist sticky header vs
# selected clip z-index, portal track popover bounds/rename, TransportBar zero overflow across all
# 9 viewports, OfflineIndicator non-blocking placement, Settings Audio Health (Audio/Assets/AI),
# desktop '?' shortcut modal, and ErrorBoundary reset-cache recovery UI.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
TMP_DIR="/tmp/carrasco-phase5-qa-$$"
mkdir -p "${TMP_DIR}" .playwright-cli

PORT="${CARRASCO_PHASE5_PORT:-4199}"
LOG_FILE="${TMP_DIR}/preview.log"
PREVIEW_PID=""

cleanup() {
  npx --no-install playwright-cli -s=phase5qa close >/dev/null 2>&1 || true
  if [ -n "${PREVIEW_PID}" ]; then
    kill "${PREVIEW_PID}" >/dev/null 2>&1 || true
  fi
  rm -rf "${TMP_DIR}" >/dev/null 2>&1 || true
}
trap cleanup EXIT

cd "${ROOT_DIR}"

echo "[Phase5QA] 1. Checking production dist/ bundle for leaked secrets or dev modules..."
if grep -rnIE 'GEMINI_API_KEY|AIzaSy|@google/genai|createViteServer' dist/ >/dev/null 2>&1; then
  echo "FAIL: Secret or server-only token detected in dist/"
  exit 1
fi
if ! grep -q 'root-error-reset-cache-btn' src/components/ErrorBoundary.tsx; then
  echo "FAIL: ErrorBoundary missing root-error-reset-cache-btn recovery action"
  exit 1
fi

echo "[Phase5QA] 2. Verifying 26 DSP effects catalog, BS.1770 LUFS/dBTP metrics, and pure tempo detector..."
npx --yes tsx -e '
import { EFFECT_CATALOG } from "./src/core/presets";
import { measureStereoMetrics } from "./src/core/ai/mixAndMasterAi";
import { processTrackBufferThroughEffectsOffline } from "./src/core/audioEngine";
import { detectTempoFromAudio } from "./src/core/audio/tempoDetector";

if (EFFECT_CATALOG.length !== 26) throw new Error("Expected 26 effects, got " + EFFECT_CATALOG.length);
if (typeof processTrackBufferThroughEffectsOffline !== "function") {
  throw new Error("processTrackBufferThroughEffectsOffline export missing");
}

// Exact ITU-R BS.1770 1 kHz stereo reference at -23 LUFS
const sr = 48000;
const len = sr * 2;
const l = new Float32Array(len);
const r = new Float32Array(len);
const amp = Math.pow(10, -23 / 20);
for (let i = 0; i < len; i++) {
  const v = Math.sin(2 * Math.PI * 1000 * (i / sr)) * amp;
  l[i] = v;
  r[i] = v;
}
const metrics = measureStereoMetrics(l, r, sr);
if (Math.abs(metrics.lufs - (-23.0)) > 0.3) {
  throw new Error("Expected ~ -23.0 LUFS for BS.1770 reference, got " + metrics.lufs);
}

// Silence must safely report uncertain tempo with null bpm
const silent = detectTempoFromAudio(new Float32Array(sr * 4), undefined, sr);
if (!silent.uncertain || silent.bpm !== null) {
  throw new Error("Silence must return uncertain tempo, got " + JSON.stringify(silent));
}

// 104 BPM swing pattern accuracy check
const swingDur = 14;
const swingBuf = new Float32Array(sr * swingDur);
const beatSec = 60 / 104;
for (let b = 0; b * beatSec < swingDur - 0.1; b++) {
  const onBeat = Math.floor(b * beatSec * sr);
  const swingOff = Math.floor((b * beatSec + beatSec * 0.62) * sr);
  for (let i = 0; i < 600 && onBeat + i < swingBuf.length; i++) {
    swingBuf[onBeat + i] += Math.sin(2 * Math.PI * 120 * (i / sr)) * Math.exp(-i / 180) * 0.85;
  }
  if (swingOff < swingBuf.length - 600) {
    for (let i = 0; i < 400; i++) {
      swingBuf[swingOff + i] += Math.sin(2 * Math.PI * 380 * (i / sr)) * Math.exp(-i / 110) * 0.45;
    }
  }
}
const swingRes = detectTempoFromAudio(swingBuf, undefined, sr);
if (!swingRes.bpm || Math.abs(swingRes.bpm - 104) > 1.5) {
  throw new Error("Expected ~104 BPM on swing click track, got " + JSON.stringify(swingRes));
}

console.log(JSON.stringify({
  effectsCount: EFFECT_CATALOG.length,
  bs1770Lufs: metrics.lufs,
  bs1770TruePeakDb: metrics.truePeakDb,
  swingDetectedBpm: swingRes.bpm,
  swingConfidence: swingRes.confidence,
}));
'

echo "[Phase5QA] 3. Starting Vite preview server on :${PORT} and testing browser & Web Audio regressions..."
npx vite preview --port "${PORT}" --strictPort >"${LOG_FILE}" 2>&1 &
PREVIEW_PID=$!
for _ in $(seq 1 40); do
  curl -sf "http://localhost:${PORT}" >/dev/null && break
  sleep 0.25
done

cat > "${TMP_DIR}/test.js" << 'JS'
async (page) => {
  await page.waitForFunction(() => Boolean(window.__CARRASCO_MOUNTED__ && window.__CARRASCO_AUDIO_BRIDGE__));

  // Verify 66 instruments & 7 drum kits offline suites in real Web Audio OfflineAudioContext
  const audioSuites = await page.evaluate(async () => {
    const b = window.__CARRASCO_AUDIO_BRIDGE__;
    const inst = await b.runFullOfflineVerificationSuite();
    const kits = await b.verifyDrumKitsOffline();
    return {
      instPassed: inst.allPassed,
      instCount: inst.results.length,
      failedInsts: inst.results.filter((r) => !r.passed).map((r) => r.id),
      maxPadCosine: Number(inst.drumPadsCheck.maxPairwiseCosine.toFixed(4)),
      chokeDropDb: Number(inst.drumPadsCheck.chokeDropDb.toFixed(2)),
      polyPeak: Number(inst.polyphony16Check.peak.toFixed(4)),
      leaks: inst.voiceLeakCheck.activeVoicesAtEnd,
      migrationPassed: inst.migrationCheck.passed,
      kitsPassed: kits.passed,
      maxCrossKitCosine: kits.maxCrossKitCosine,
      maxIntraKitCosine: kits.maxIntraKitCosine,
      maxPreviewCosine: kits.maxPreviewCosine,
      v1BackcompatPassed: kits.v1Backcompat.passed,
    };
  });
  if (!audioSuites.instPassed || audioSuites.instCount !== 66 || !audioSuites.kitsPassed || !audioSuites.migrationPassed) {
    throw new Error('Offline audio verification failed: ' + JSON.stringify(audioSuites));
  }

  // Verify Service Worker registers reliably on production build
  await page.waitForTimeout(700);
  const swRegistered = await page.evaluate(async () => {
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
    return Boolean(reg);
  });
  if (!swRegistered) throw new Error('Expected Service Worker to be registered on production build');

  // Verify Settings Audio Health displays Audio, Assets, and AI sections
  await page.getByTestId('nav-rail-settings').click();
  await page.waitForSelector('[data-testid="settings-audio-health"]');
  const healthSections = await page.evaluate(() => ({
    audio: Boolean(document.querySelector('[data-testid="settings-audio-health"]')),
    assets: Boolean(document.querySelector('[data-testid="settings-audio-health-assets"]')),
    ai: Boolean(document.querySelector('[data-testid="settings-audio-health-ai"]')),
  }));
  if (!healthSections.audio || !healthSections.assets || !healthSections.ai) {
    throw new Error('Missing Audio Health sections: ' + JSON.stringify(healthSections));
  }

  // Verify OfflineIndicator never intercepts clicks to nav-rail-settings
  await page.context().setOffline(true);
  await page.waitForTimeout(150);
  const settingsClickableOffline = await page.evaluate(() => {
    const btn = document.querySelector('[data-testid="nav-rail-settings"]');
    if (!btn) return false;
    const r = btn.getBoundingClientRect();
    const topEl = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return Boolean(topEl && (btn === topEl || btn.contains(topEl)));
  });
  await page.context().setOffline(false);
  if (!settingsClickableOffline) {
    throw new Error('OfflineIndicator still blocks nav-rail-settings clicks!');
  }

  // Load Midnight Trap 808 and verify '?' desktop keyboard shortcut opens help modal
  await page.getByTestId('nav-rail-dashboard').click();
  await page.locator('[data-testid="dashboard-view"] button').filter({ hasText: /Trap · 140 BPM/ }).first().click();
  await page.waitForSelector('[data-testid="playlist-view"]');
  await page.locator('[data-testid="playlist-view"]').click({ position: { x: 24, y: 24 } });
  await page.keyboard.press('?');
  await page.waitForTimeout(100);
  const shortcutsModalOpen = await page.evaluate(() =>
    Boolean(document.querySelector('[data-testid="keyboard-shortcuts-modal"]'))
  );
  if (!shortcutsModalOpen) {
    throw new Error('Expected keyboard-shortcuts-modal to open on ? key');
  }
  await page.keyboard.press('Escape');
  await page.waitForTimeout(80);
  const shortcutsModalStillOpen = await page.evaluate(() =>
    Boolean(document.querySelector('[data-testid="keyboard-shortcuts-modal"]'))
  );
  if (shortcutsModalStillOpen) {
    throw new Error('Expected keyboard-shortcuts-modal to close on Escape');
  }

  // Verify sticky track header beats selected clip on z-index
  await page.locator('[data-testid="playlist-view"] [style*="left:"][style*="width:"]').first().click({ force: true });
  await page.waitForTimeout(80);
  const headerBeatsClip = await page.evaluate(() => {
    const sc = document.querySelector('[data-testid="playlist-scroll-container"]');
    const sel = document.querySelector('[data-testid="playlist-view"] [class*="ring-1"][style*="left:"]');
    if (sc && sel) {
      const leftPx = parseFloat(sel.style.left || '0');
      sc.scrollTop = 0;
      sc.scrollLeft = Math.max(20, leftPx + 45);
    }
    const btns = Array.from(document.querySelectorAll('button[aria-label^="Add clip to "]'));
    const targetBtn = btns[1] || btns[0];
    if (!targetBtn) return { ok: false, reason: 'no targetBtn' };
    const r = targetBtn.getBoundingClientRect();
    const topEl = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return {
      ok: Boolean(topEl && (targetBtn === topEl || targetBtn.contains(topEl))),
      label: targetBtn.getAttribute('aria-label'),
      rect: { top: r.top, left: r.left, bottom: r.bottom, right: r.right },
      topTag: topEl?.tagName ?? null,
      topTestId: topEl?.getAttribute?.('data-testid') ?? null,
      topClass: String(topEl?.className ?? '').slice(0, 120),
      topText: String(topEl?.textContent ?? '').slice(0, 60),
    };
  });
  if (!headerBeatsClip.ok) {
    throw new Error('Selected clip occluded sticky track header + Clip button: ' + JSON.stringify(headerBeatsClip));
  }
  await page.setViewportSize({ width: 1280, height: 1024 });
  await page.waitForTimeout(100);
  await page.screenshot({ path: '.playwright-cli/phase5-1280x1024.png' });

  // Verify Portal Track Options Popover stays inside 800x360 viewport & inline rename works
  await page.setViewportSize({ width: 800, height: 360 });
  await page.evaluate(() => window.dispatchEvent(new Event('resize')));
  await page.waitForTimeout(150);
  const gate = page.getByTestId('landscape-gate-overlay');
  if (await gate.isVisible().catch(() => false)) {
    await page.getByTestId('allow-portrait-modal-btn').click().catch(() => {});
  }
  await page.evaluate(() => {
    const sc = document.querySelector('[data-testid="playlist-scroll-container"]');
    if (sc) { sc.scrollLeft = 0; sc.scrollTop = sc.scrollHeight; }
  });
  const optBtns = page.locator('button[aria-label^="Track options for "]');
  await optBtns.nth((await optBtns.count()) - 1).click();
  await page.waitForSelector('[data-testid="track-options-popover"]');
  const popBounds = await page.evaluate(() => {
    const pop = document.querySelector('[data-testid="track-options-popover"]');
    if (!pop) return null;
    const r = pop.getBoundingClientRect();
    return {
      top: Math.round(r.top),
      bottom: Math.round(r.bottom),
      left: Math.round(r.left),
      right: Math.round(r.right),
      ih: window.innerHeight,
      iw: window.innerWidth,
      hasNameInput: Boolean(pop.querySelector('input[type="text"]')),
    };
  });
  if (!popBounds || !popBounds.hasNameInput || popBounds.top < 0 || popBounds.bottom > popBounds.ih || popBounds.left < 0 || popBounds.right > popBounds.iw) {
    throw new Error('Portal track popover clipped or missing name input: ' + JSON.stringify(popBounds));
  }
  await page.screenshot({ path: '.playwright-cli/phase5-800x360.png' });
  await page.keyboard.press('Escape');

  // Verify TransportBar & Document have ZERO horizontal overflow across all 9 target viewports
  const viewports = [
    [360, 800],
    [412, 915],
    [800, 360],
    [915, 412],
    [768, 1024],
    [1024, 768],
    [1280, 1024],
    [1366, 768],
    [1920, 1080],
  ];
  for (const [w, h] of viewports) {
    await page.setViewportSize({ width: w, height: h });
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    await page.waitForTimeout(100);
    const g = page.getByTestId('landscape-gate-overlay');
    if (await g.isVisible().catch(() => false)) {
      await page.getByTestId('allow-portrait-modal-btn').click().catch(() => {});
    }
    const ov = await page.evaluate(() => {
      const bar = document.querySelector('[data-testid="top-transport-bar"]');
      return {
        docOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        barOverflow: bar ? bar.scrollWidth > bar.clientWidth + 1 : false,
        barSw: bar ? bar.scrollWidth : 0,
        barCw: bar ? bar.clientWidth : 0,
      };
    });
    if (ov.docOverflow || ov.barOverflow) {
      throw new Error(`Overflow at ${w}x${h}: ` + JSON.stringify(ov));
    }
    if (w === 360 && h === 800) {
      await page.screenshot({ path: '.playwright-cli/phase5-360x800.png' });
    }
  }

  return {
    audioSuites,
    swRegistered,
    healthSections,
    settingsClickableOffline,
    shortcutsModalOpen,
    headerBeatsClip,
    popBounds,
    all9ViewportsClean: true,
  };
}
JS

npx --no-install playwright-cli -s=phase5qa open --browser=chromium "http://localhost:${PORT}" >/dev/null
npx --no-install playwright-cli -s=phase5qa resize 1280 900 >/dev/null
npx --no-install playwright-cli -s=phase5qa run-code --filename="${TMP_DIR}/test.js" > "${TMP_DIR}/out.log" 2>&1 || true

if ! grep -q '^### Result' "${TMP_DIR}/out.log"; then
  cat "${TMP_DIR}/out.log"
  exit 1
fi
awk '/^### Result/{flag=1;next} /^### Ran/{flag=0} flag' "${TMP_DIR}/out.log"
echo "[Phase5QA] ALL PHASE 5 QA CHECKS PASSED!"
