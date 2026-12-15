#!/usr/bin/env bash
set -euo pipefail

# CARRASCO STUDIO — Permanent 20x Screen-Switch & Audio Stability Regression Test
# Verifies desktop (1280x1024), Android landscape (800x360), Android portrait (360x800),
# 8-track playback/recording, 66-instrument offline verification, WAV export, legacy migration,
# and Settings Audio Health copy report in production preview mode.

PORT="${CARRASCO_TEST_PORT:-4173}"
LOG_FILE="/tmp/carrasco-regression-preview-${PORT}.log"

npx vite preview --port "${PORT}" --strictPort >"${LOG_FILE}" 2>&1 &
PREVIEW_PID=$!

cleanup() {
  playwright-cli close >/dev/null 2>&1 || true
  kill "${PREVIEW_PID}" >/dev/null 2>&1 || true
  rm -f "${LOG_FILE}" >/dev/null 2>&1 || true
}
trap cleanup EXIT

for _ in $(seq 1 40); do
  if curl -sf "http://localhost:${PORT}" >/dev/null; then
    break
  fi
  sleep 0.25
done

playwright-cli open --browser=chromium "http://localhost:${PORT}" >/dev/null
playwright-cli resize 1280 1024 >/dev/null

playwright-cli run-code "async (page) => {
  await page.waitForFunction(() => Boolean(window.__CARRASCO_MOUNTED__ && window.__CARRASCO_AUDIO_BRIDGE__));

  const consoleErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => consoleErrors.push(String(e)));

  // 1. Open Home dashboard, load 6-track ready-made beat template and expand to 8 tracks
  await page.getByTestId('nav-rail-dashboard').click();
  await page.locator('[data-testid=\"dashboard-view\"] button').filter({ hasText: /Trap · 140 BPM/ }).first().click();
  await page.waitForSelector('[data-testid=\"playlist-view\"]');
  await page.waitForTimeout(150);

  // Add 2 extra tracks (MIDI + Audio) so project has 8 active tracks
  const midiBtn = page.locator('[data-testid=\"playlist-view\"] button').filter({ hasText: /^MIDI$/ }).first();
  const audioBtn = page.locator('[data-testid=\"playlist-view\"] button').filter({ hasText: /^Audio$/ }).first();
  await midiBtn.click();
  await page.waitForTimeout(80);
  await audioBtn.click();
  await page.waitForTimeout(80);

  // Enable diagnostics + same-event timing trap
  await page.evaluate(() => {
    window.__CARRASCO_AUDIO_DEBUG__ = true;
    const bridge = window.__CARRASCO_AUDIO_BRIDGE__;
    bridge.audioDiagnostics.setEnabled(true);
    bridge.audioDiagnostics.resetCounters(true);

    const origRecord = bridge.audioDiagnostics.recordScheduledEvent.bind(bridge.audioDiagnostics);
    const evWhenCounts = new Map();
    window.__REGRESSION_HOOK__ = { maxSameWhenSameEvent: 0 };
    bridge.audioDiagnostics.recordScheduledEvent = (params) => {
      const k = params.kind + '|' + params.trackId + '|' + params.clipId + '|' + params.itemKey + '|' + Math.round(params.whenSec * 1000);
      const next = (evWhenCounts.get(k) || 0) + 1;
      evWhenCounts.set(k, next);
      window.__REGRESSION_HOOK__.maxSameWhenSameEvent = Math.max(window.__REGRESSION_HOOK__.maxSameWhenSameEvent, next);
      return origRecord(params);
    };
  });

  // Start playback
  await page.getByTestId('transport-play-btn').click();
  await page.waitForTimeout(450);

  // 2. 20x Screen Switch Cycle across Desktop (1280x1024), Landscape (800x360), Portrait (360x800)
  const desktopTabs = [
    'instruments', 'vocals', 'sequencer', 'mastering', 'settings',
    'mixer', 'pianoroll', 'effects', 'library', 'playlist',
    'ai-assistant', 'ai-beatmaker', 'ai-audio-tools', 'dashboard', 'playlist'
  ];
  let totalSwitches = 0;
  for (const tab of desktopTabs) {
    await page.getByTestId('nav-rail-' + tab).click();
    totalSwitches++;
    await page.waitForTimeout(140);
  }

  // Landscape (800x360)
  await page.setViewportSize({ width: 800, height: 360 });
  await page.waitForTimeout(250);
  for (const tab of ['instruments', 'vocals', 'sequencer', 'mastering', 'settings']) {
    await page.getByTestId('nav-rail-' + tab).click();
    totalSwitches++;
    await page.waitForTimeout(140);
  }

  // Portrait (360x800)
  await page.setViewportSize({ width: 360, height: 800 });
  await page.evaluate(() => window.dispatchEvent(new Event('resize')));
  await page.waitForSelector('nav[aria-label=\"Mobile Studio Navigation\"]', { timeout: 5000 }).catch(async () => {
    const dbg = await page.evaluate(() => ({ iw: window.innerWidth, ih: window.innerHeight, navs: Array.from(document.querySelectorAll('nav')).map(n => n.getAttribute('aria-label')) }));
    throw new Error('Portrait nav missing after resize: ' + JSON.stringify(dbg));
  });
  const gate = page.getByTestId('landscape-gate-overlay');
  if (await gate.isVisible().catch(() => false)) {
    await page.getByTestId('allow-portrait-modal-btn').click();
    await gate.waitFor({ state: 'detached', timeout: 3000 }).catch(() => undefined);
  }
  for (const tab of ['instruments', 'vocals', 'sequencer', 'mastering', 'settings', 'playlist']) {
    await page.locator('nav[aria-label=\"Mobile Studio Navigation\"] button').last().click();
    await page.getByTestId('more-menu-item-' + tab).click();
    totalSwitches++;
    await page.waitForTimeout(140);
  }

  // 3. Active Recording + Screen Switch on 8-track project
  await page.setViewportSize({ width: 1280, height: 1024 });
  await page.waitForTimeout(250);
  await page.getByTestId('nav-rail-vocals').click();
  totalSwitches++;
  await page.waitForTimeout(150);

  await page.evaluate(() => {
    if (!navigator.mediaDevices) return;
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.ctx || new AudioContext();
      const osc = ctx.createOscillator();
      osc.frequency.value = 220;
      const dest = ctx.createMediaStreamDestination();
      osc.connect(dest);
      osc.start();
      window.__REGRESSION_MIC_OSC__ = osc;
      return dest.stream;
    };
  });

  const recBtn = page.locator('[data-testid=\"vocals-view\"] button').filter({ hasText: /Record Vocal Take|تسجيل صوت/i }).first();
  if (!(await recBtn.isVisible().catch(() => false))) {
    throw new Error('Record Vocal Take button not visible');
  }
  await recBtn.click();
  await page.waitForTimeout(450);
  const stopRecBtn = page.locator('[data-testid=\"vocals-view\"] button').filter({ hasText: /Stop & Save Take|إيقاف وحفظ اللقطة/i }).first();
  await stopRecBtn.waitFor({ state: 'visible', timeout: 3000 });
  await page.getByTestId('nav-rail-mixer').click();
  totalSwitches++;
  await page.waitForTimeout(220);
  await page.getByTestId('nav-rail-vocals').click();
  totalSwitches++;
  await page.waitForTimeout(220);
  await stopRecBtn.click();
  await page.waitForTimeout(200);

  // Stop & Play recovery check
  await page.getByTestId('transport-stop-btn').click();
  await page.waitForTimeout(150);
  await page.getByTestId('transport-play-btn').click();
  await page.waitForTimeout(300);

  // Check Settings Audio Health Copy button
  await page.getByTestId('nav-rail-settings').click();
  totalSwitches++;
  await page.waitForSelector('[data-testid=\"settings-copy-audio-report\"]');
  await page.getByTestId('settings-copy-audio-report').click();
  await page.waitForTimeout(150);
  const copyBtnText = await page.getByTestId('settings-copy-audio-report').textContent();

  await page.getByTestId('transport-stop-btn').click();

  const diagResult = await page.evaluate(async () => {
    if (window.__REGRESSION_MIC_OSC__) { try { window.__REGRESSION_MIC_OSC__.stop(); } catch {} }
    const b = window.__CARRASCO_AUDIO_BRIDGE__;
    const snap = b.audioDiagnostics.getSnapshot(0);
    const proj = b.audioEngine.projectGetter ? b.audioEngine.projectGetter() : null;

    // 4. 66-instrument & legacy migration offline suite
    const offlineSuite = await b.runFullOfflineVerificationSuite();

    // 5. Real WAV offline export render check
    const wavMix = await b.audioEngine.renderOfflineMix(proj);
    let wavPeak = 0;
    for (let i = 0; i < wavMix.left.length; i++) {
      const a = Math.abs(wavMix.left[i]);
      if (a > wavPeak) wavPeak = a;
    }

    return {
      tracksCount: proj ? proj.tracks.length : 0,
      snap: {
        enginesCreated: snap.enginesCreated,
        contextsCreated: snap.contextsCreated,
        contextsAlive: snap.contextsAlive,
        schedulerLoopsRunning: snap.schedulerLoopsRunning,
        duplicateScheduledCount: snap.duplicateScheduledCount,
        duplicateBeatIterCount: snap.duplicateBeatIterCount,
        droppedLateEventsCount: snap.droppedLateEventsCount,
        recording: snap.recording,
      },
      hook: window.__REGRESSION_HOOK__,
      offlineSuite: {
        totalInstruments: offlineSuite.totalInstruments,
        passedCount: offlineSuite.passedCount,
        failedCount: offlineSuite.failedCount,
        migrationPassed: offlineSuite.migrationCheck?.passed,
        allPassed: offlineSuite.allPassed,
      },
      wavExport: {
        samples: wavMix.left.length,
        sampleRate: wavMix.sampleRate,
        wavPeak: Number(wavPeak.toFixed(4)),
      },
    };
  });

  // Strict invariants
  if (consoleErrors.length > 0) throw new Error('Console errors: ' + consoleErrors.join(' | '));
  if (diagResult.tracksCount < 8) throw new Error('Expected >= 8 tracks, got ' + diagResult.tracksCount);
  if (totalSwitches < 20) throw new Error('Expected >= 20 screen switches, got ' + totalSwitches);
  if (diagResult.snap.enginesCreated !== 1) throw new Error('Expected 1 engine, got ' + diagResult.snap.enginesCreated);
  if (diagResult.snap.contextsAlive !== 1) throw new Error('Expected 1 live AudioContext, got ' + diagResult.snap.contextsAlive);
  if (diagResult.snap.duplicateScheduledCount !== 0) throw new Error('Duplicate scheduled events > 0');
  if (diagResult.snap.duplicateBeatIterCount !== 0) throw new Error('Duplicate beat/iter events > 0');
  if (diagResult.hook.maxSameWhenSameEvent !== 1) throw new Error('Same-event same-ms duplicate > 1');
  if (diagResult.snap.recording.droppedChunks !== 0) throw new Error('Dropped recording chunks > 0');
  if (!diagResult.offlineSuite.allPassed || diagResult.offlineSuite.passedCount !== 66) {
    throw new Error('66-instrument offline verification failed');
  }
  if (!diagResult.offlineSuite.migrationPassed) throw new Error('Legacy schema migration check failed');
  if (diagResult.wavExport.samples <= 0 || diagResult.wavExport.wavPeak <= 0) {
    throw new Error('WAV export render produced silent or empty buffer');
  }

  return {
    passed: true,
    totalSwitches,
    copyBtnText: copyBtnText ? copyBtnText.trim() : '',
    ...diagResult,
  };
}" | head -n 4
