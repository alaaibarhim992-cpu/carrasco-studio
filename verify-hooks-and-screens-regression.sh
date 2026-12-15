#!/usr/bin/env bash
set -euo pipefail

# CARRASCO STUDIO — Permanent Rules-of-Hooks, Screen Stability & i18n Regression Test
# Tests BOTH production (vite preview) and development (vite dev) builds across:
# - Empty project -> Beat Maker -> Load Kit / New Pattern / Undo transitions (Error #310 trigger)
# - Audio-clip-only project -> Beat Maker -> New Pattern
# - MIDI + Drum project (Midnight Trap) while stopped and playing
# - Every screen (14 tabs) opened 20+ times across Desktop (1280x1024),
#   Android Landscape (800x360), and Android Portrait (360x800)
# - All 3 themes (dark, light, obsidian-orange) + Arabic RTL / English LTR sync on <html>
# - meta[name="google"][content="notranslate"] & html[translate="no"]
# - Auto-save & reload recovery preserving active project and language

PROD_PORT="${CARRASCO_HOOK_PROD_PORT:-4174}"
DEV_PORT="${CARRASCO_HOOK_DEV_PORT:-4177}"
TMP_DIR="/tmp/carrasco-hooks-reg-$$"
mkdir -p "${TMP_DIR}"

# Generate a tiny real 2s WAV clip so we test audio-clip-only project state too
node -e '
const fs = require("fs");
const path = require("path");
const sr = 48000, n = sr * 2;
const buf = Buffer.alloc(44 + n * 4);
buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write("WAVE", 8);
buf.write("fmt ", 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20);
buf.writeUInt16LE(2, 22); buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 4, 28);
buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36);
buf.writeUInt32LE(n * 4, 40);
for (let i = 0; i < n; i++) {
  const v = Math.round(0.35 * Math.sin(2 * Math.PI * 440 * (i / sr)) * 32767);
  buf.writeInt16LE(v, 44 + i * 4);
  buf.writeInt16LE(v, 44 + i * 4 + 2);
}
fs.writeFileSync(path.join(process.argv[1], "tone-2s.wav"), buf);
' "${TMP_DIR}"

PROD_PID=""
DEV_PID=""

cleanup() {
  playwright-cli close >/dev/null 2>&1 || true
  if [ -n "${PROD_PID}" ]; then kill "${PROD_PID}" >/dev/null 2>&1 || true; fi
  if [ -n "${DEV_PID}" ]; then kill "${DEV_PID}" >/dev/null 2>&1 || true; fi
  rm -rf "${TMP_DIR}" >/dev/null 2>&1 || true
}
trap cleanup EXIT

run_suite_against_url() {
  local MODE="$1"
  local URL="$2"
  local OUT_FILE="${TMP_DIR}/out-${MODE}.txt"

  playwright-cli close >/dev/null 2>&1 || true
  playwright-cli open --browser=chromium "${URL}" >/dev/null
  playwright-cli resize 1280 1024 >/dev/null

  if ! playwright-cli run-code "async (page) => {
    await page.waitForFunction(() => Boolean(window.__CARRASCO_MOUNTED__ && window.__CARRASCO_AUDIO_BRIDGE__));
    const wavPath = '${TMP_DIR}/tone-2s.wav';
    const consoleErrors = [];
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
    page.on('pageerror', (e) => consoleErrors.push(String(e)));

    async function gotoTab(tab) {
      const rail = page.getByTestId('nav-rail-' + tab);
      if (await rail.isVisible().catch(() => false)) {
        await rail.click();
        return;
      }
      if (tab === 'dashboard') {
        await page.locator('nav[aria-label=\"Mobile Studio Navigation\"] button').first().click();
        return;
      }
      await page.locator('nav[aria-label=\"Mobile Studio Navigation\"] button').last().click();
      await page.getByTestId('more-menu-item-' + tab).click();
    }

    // 0. Verify notranslate meta & attribute
    const metaNoTrans = await page.evaluate(() => ({
      meta: document.querySelector('meta[name=\"google\"]')?.getAttribute('content'),
      htmlTranslate: document.documentElement.getAttribute('translate'),
      htmlLang: document.documentElement.lang,
      htmlDir: document.documentElement.dir,
    }));
    if (metaNoTrans.meta !== 'notranslate' || metaNoTrans.htmlTranslate !== 'no') {
      throw new Error('Missing notranslate metadata: ' + JSON.stringify(metaNoTrans));
    }

    // 1. Empty project -> Beat Maker -> Load Kit -> Undo -> New Pattern (exact Error #310/#300 trigger!)
    await gotoTab('dashboard');
    await page.locator('[data-testid=\"dashboard-view\"] button').filter({ hasText: /Create Project|إنشاء مشروع جديد/i }).first().click();
    await page.waitForSelector('[data-testid=\"playlist-view\"]');
    await gotoTab('sequencer');
    await page.waitForSelector('[data-testid=\"sequencer-empty-state\"]');
    await page.locator('[data-testid=\"sequencer-empty-state\"] button').filter({ hasText: /Load Kit/i }).click();
    await page.waitForSelector('[data-testid=\"sequencer-view\"]');

    // Navigate back & forth, test Undo/New Pattern transition
    await page.keyboard.press('Control+z');
    await page.waitForSelector('[data-testid=\"sequencer-empty-state\"]');
    await page.locator('[data-testid=\"sequencer-empty-state\"] button').filter({ hasText: /New Pattern/i }).click();
    await page.waitForSelector('[data-testid=\"sequencer-view\"]');

    // 2. Project with Audio Clip only (no pattern) -> Beat Maker -> New Pattern
    await gotoTab('dashboard');
    await page.locator('[data-testid=\"dashboard-view\"] button').filter({ hasText: /Create Project|إنشاء مشروع جديد/i }).first().click();
    await page.waitForSelector('[data-testid=\"playlist-view\"]');
    await page.getByTestId('playlist-import-input').setInputFiles(wavPath);
    await page.waitForFunction(() => {
      const b = window.__CARRASCO_AUDIO_BRIDGE__;
      const p = b.audioEngine.projectGetter && b.audioEngine.projectGetter();
      return Boolean(p && p.clips.length === 1);
    });
    await gotoTab('sequencer');
    await page.waitForSelector('[data-testid=\"sequencer-empty-state\"]');
    await page.locator('[data-testid=\"sequencer-empty-state\"] button').filter({ hasText: /New Pattern/i }).click();
    await page.waitForSelector('[data-testid=\"sequencer-view\"]');

    // 3. MIDI + Drum tracks (Midnight Trap), stopped + playing, 20+ screen opens across ALL 14 screens
    await gotoTab('dashboard');
    await page.locator('[data-testid=\"dashboard-view\"] button').filter({ hasText: /Trap · 140 BPM/ }).first().click();
    await page.waitForSelector('[data-testid=\"playlist-view\"]');

    const allScreens = [
      'dashboard', 'playlist', 'pianoroll', 'mixer', 'effects', 'library',
      'instruments', 'vocals', 'sequencer', 'mastering', 'ai-assistant',
      'ai-beatmaker', 'ai-audio-tools', 'settings'
    ];
    let screenOpens = 0;

    // Stopped tour + Beat Maker after every screen
    for (const tab of allScreens) {
      await gotoTab(tab);
      screenOpens++;
      await gotoTab('sequencer');
      screenOpens++;
      await page.waitForSelector('[data-testid=\"sequencer-view\"]');
    }

    // Playing tour across Desktop (1280x1024), Android Landscape (800x360), Android Portrait (360x800)
    await page.getByTestId('transport-play-btn').click();
    for (const tab of allScreens) {
      await gotoTab(tab);
      screenOpens++;
    }
    await page.setViewportSize({ width: 800, height: 360 });
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    for (const tab of ['sequencer', 'instruments', 'vocals', 'mastering', 'settings', 'sequencer']) {
      await gotoTab(tab);
      screenOpens++;
    }
    await page.setViewportSize({ width: 360, height: 800 });
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    await page.waitForSelector('nav[aria-label=\"Mobile Studio Navigation\"]', { timeout: 5000 });
    const gate = page.getByTestId('landscape-gate-overlay');
    if (await gate.isVisible().catch(() => false)) {
      await page.getByTestId('allow-portrait-modal-btn').click();
      await gate.waitFor({ state: 'detached', timeout: 3000 }).catch(() => undefined);
    }
    for (const tab of ['sequencer', 'instruments', 'vocals', 'mastering', 'settings', 'playlist']) {
      await gotoTab(tab);
      screenOpens++;
    }
    await page.setViewportSize({ width: 1280, height: 1024 });
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    await page.getByTestId('transport-stop-btn').click();

    // 4. Switch themes + Arabic RTL -> verify <html lang=\"ar\" dir=\"rtl\"> -> reload recovery check!
    await gotoTab('settings');
    await page.getByTestId('settings-theme-obsidian-orange').click();
    await page.getByTestId('settings-theme-light').click();
    await page.getByTestId('settings-theme-dark').click();
    await page.getByTestId('settings-toggle-lang').click();
    const arHtml = await page.evaluate(() => ({
      lang: document.documentElement.lang,
      dir: document.documentElement.dir,
      translate: document.documentElement.getAttribute('translate'),
      projName: window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter().name,
      projTracks: window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter().tracks.length,
    }));
    if (arHtml.lang !== 'ar' || arHtml.dir !== 'rtl' || arHtml.translate !== 'no') {
      throw new Error('Arabic HTML lang/dir mismatch: ' + JSON.stringify(arHtml));
    }

    // Open Beat Maker in Arabic RTL before reload
    await gotoTab('sequencer');
    screenOpens++;
    await page.waitForSelector('[data-testid=\"sequencer-view\"]');

    // Reload page -> verify saved project AND Arabic html lang/dir are restored (never falls back to empty Untitled Project!)
    await page.reload();
    await page.waitForFunction(() => Boolean(window.__CARRASCO_MOUNTED__ && window.__CARRASCO_AUDIO_BRIDGE__));
    await page.waitForTimeout(250);
    const afterReload = await page.evaluate(() => ({
      lang: document.documentElement.lang,
      dir: document.documentElement.dir,
      translate: document.documentElement.getAttribute('translate'),
      projName: window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter().name,
      projTracks: window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter().tracks.length,
    }));
    if (afterReload.lang !== 'ar' || afterReload.dir !== 'rtl' || afterReload.projTracks !== arHtml.projTracks || afterReload.projName === 'Untitled Project') {
      throw new Error('Reload did not preserve project or lang/dir: before=' + JSON.stringify(arHtml) + ' after=' + JSON.stringify(afterReload));
    }

    // Restore English for clean teardown
    await gotoTab('settings');
    await page.getByTestId('settings-toggle-lang').click();
    const enHtml = await page.evaluate(() => ({ lang: document.documentElement.lang, dir: document.documentElement.dir }));
    if (enHtml.lang !== 'en' || enHtml.dir !== 'ltr') {
      throw new Error('English restore HTML lang/dir mismatch: ' + JSON.stringify(enHtml));
    }

    if (consoleErrors.length > 0) {
      throw new Error('${MODE} console/page errors: ' + consoleErrors.join(' | '));
    }

    return {
      mode: '${MODE}',
      passed: true,
      screenOpens,
      arHtml,
      afterReload,
      enHtml,
    };
  }" >"${OUT_FILE}" 2>&1; then
    cat "${OUT_FILE}" >&2
    exit 1
  fi

  awk '/^### Result/{flag=1} /^### Ran Playwright code/{flag=0} flag' "${OUT_FILE}" || cat "${OUT_FILE}"
}

# Start production preview
npx vite preview --port "${PROD_PORT}" --strictPort >"${TMP_DIR}/prod.log" 2>&1 &
PROD_PID=$!
for _ in $(seq 1 40); do curl -sf "http://localhost:${PROD_PORT}" >/dev/null && break; sleep 0.25; done
echo "=== PROD BUILD (${PROD_PORT}) ==="
run_suite_against_url "prod" "http://localhost:${PROD_PORT}"
kill "${PROD_PID}" >/dev/null 2>&1 || true
PROD_PID=""

# Start development server (React development mode validates strict hook ordering)
npx vite --port "${DEV_PORT}" --strictPort >"${TMP_DIR}/dev.log" 2>&1 &
DEV_PID=$!
for _ in $(seq 1 40); do curl -sf "http://localhost:${DEV_PORT}" >/dev/null && break; sleep 0.25; done
echo "=== DEV BUILD (${DEV_PORT}) ==="
run_suite_against_url "dev" "http://localhost:${DEV_PORT}"
