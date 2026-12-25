#!/usr/bin/env bash
set -euo pipefail

# CARRASCO STUDIO — Permanent Sound Library Drum Kits & MIDI Loops Regression Test
# Verifies:
# 1. Offline 5-kit acoustic separation (cross-kit <0.95, intra-kit <0.90, preview <0.95), v1 backcompat & 66-instrument suite
# 2. Sounds Library Audition rapid switching, clean cancellation & unmount cleanup (0 stuck voices, 0 project mutation)
# 3. Loading Drum Kits (Shaabi Darbuka/Sagat/Tabla, Trap, Drill, Boom Bap, R&B) -> Sequencer pads, live Play/Stop, + Playlist & WAV export mix
# 4. Melodic Loop insertion (canonical IDs, optional layer, non-destructive track matching, Undo)

PORT="${CARRASCO_SOUNDLIB_TEST_PORT:-4182}"
TMP_DIR="/tmp/carrasco-soundlib-reg-$$"
mkdir -p "${TMP_DIR}"

SERVER_PID=""
cleanup() {
  playwright-cli -s=soundlibreg close >/dev/null 2>&1 || true
  if [ -n "${SERVER_PID}" ]; then kill "${SERVER_PID}" >/dev/null 2>&1 || true; fi
  rm -rf "${TMP_DIR}" >/dev/null 2>&1 || true
}
trap cleanup EXIT

NODE_ENV=production PORT="${PORT}" npx tsx server.ts >"${TMP_DIR}/server.log" 2>&1 &
SERVER_PID=$!
for _ in $(seq 1 60); do curl -sf "http://localhost:${PORT}/api/health" >/dev/null && break; sleep 0.25; done

URL="http://localhost:${PORT}"
OUT="${TMP_DIR}/out.txt"
playwright-cli -s=soundlibreg close >/dev/null 2>&1 || true
playwright-cli -s=soundlibreg open --browser=chromium "${URL}" >/dev/null
playwright-cli -s=soundlibreg resize 1280 1024 >/dev/null

if ! playwright-cli -s=soundlibreg run-code "async (page) => {
  await page.waitForFunction(() => Boolean(window.__CARRASCO_MOUNTED__ && window.__CARRASCO_AUDIO_BRIDGE__));
  const consoleErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => consoleErrors.push(String(e)));

  // 1. Offline 5-Kit Acoustic Verification & 66-Instrument + 8-Pad Suite
  const offlineReports = await page.evaluate(async () => {
    const kitReport = await window.__CARRASCO_AUDIO_BRIDGE__.verifyDrumKitsOffline(48000);
    const fullSuite = await window.__CARRASCO_AUDIO_BRIDGE__.runFullOfflineVerificationSuite();
    return {
      kitPassed: kitReport.passed,
      maxCrossKitCosine: kitReport.maxCrossKitCosine,
      maxIntraKitCosine: kitReport.maxIntraKitCosine,
      maxPreviewCosine: kitReport.maxPreviewCosine,
      v1Backcompat: kitReport.v1Backcompat,
      fullSuiteAllPassed: fullSuite.allPassed,
      passedCount: fullSuite.passedCount,
      totalInstruments: fullSuite.totalInstruments,
      drumPadsPassed: fullSuite.drumPadsCheck.passed,
    };
  });
  if (!offlineReports.kitPassed || !offlineReports.v1Backcompat.passed || !offlineReports.fullSuiteAllPassed) {
    throw new Error('Offline audio verification failed: ' + JSON.stringify(offlineReports));
  }

  // 2. Sounds Library Audition rapid switching, clean cancellation & zero project mutation
  await page.getByTestId('nav-rail-library').click();
  await page.waitForSelector('[data-testid=\"library-view\"]');

  const beforeAudition = await page.evaluate(() => {
    const p = window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter();
    return { tracks: p.tracks.length, clips: p.clips.length, patterns: p.patterns.length };
  });

  await page.getByTestId('kit-audition-kit-trap').click();
  await page.waitForTimeout(80);
  const handlesDuringTrap = await page.evaluate(() => window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.getActiveLibraryPreviewHandleCount());
  await page.getByTestId('kit-audition-kit-shaabi').click();
  await page.waitForTimeout(80);
  const handlesDuringShaabi = await page.evaluate(() => window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.getActiveLibraryPreviewHandleCount());

  if (handlesDuringTrap <= 0 || handlesDuringShaabi <= 0) {
    throw new Error('Expected active library preview handles during kit audition: ' + JSON.stringify({ handlesDuringTrap, handlesDuringShaabi }));
  }

  // Cancel explicitly + verify cleanup on unmount
  await page.getByTestId('nav-rail-playlist').click();
  await page.waitForSelector('[data-testid=\"playlist-view\"]');
  await page.waitForTimeout(120);
  const afterLeave = await page.evaluate(() => {
    const b = window.__CARRASCO_AUDIO_BRIDGE__;
    const p = b.audioEngine.projectGetter();
    return {
      handlesAfterUnmount: b.audioEngine.getActiveLibraryPreviewHandleCount(),
      diag: b.audioDiagnostics.getSnapshot(0),
      tracks: p.tracks.length,
      clips: p.clips.length,
      patterns: p.patterns.length,
    };
  });
  if (afterLeave.handlesAfterUnmount !== 0) {
    throw new Error('Library preview handles leaked after leaving library: ' + JSON.stringify(afterLeave));
  }
  if (afterLeave.tracks !== beforeAudition.tracks || afterLeave.clips !== beforeAudition.clips || afterLeave.patterns !== beforeAudition.patterns) {
    throw new Error('Audition mutated project state: ' + JSON.stringify({ beforeAudition, afterLeave }));
  }

  // 3. Create fresh blank project -> Load Shaabi Kit -> Sequencer lanes, pad preview, Play/Stop, + Playlist & Offline Export Mix
  await page.getByTestId('nav-rail-dashboard').click();
  await page.locator('[data-testid=\"dashboard-view\"] button').filter({ hasText: /Create Project|إنشاء مشروع جديد/i }).first().click();
  await page.waitForSelector('[data-testid=\"playlist-view\"]');

  await page.getByTestId('nav-rail-library').click();
  await page.waitForSelector('[data-testid=\"library-view\"]');
  await page.getByTestId('kit-load-kit-shaabi').click();

  await page.getByTestId('nav-rail-sequencer').click();
  await page.waitForSelector('[data-testid=\"sequencer-view\"]');

  const shaabiState = await page.evaluate(() => {
    const p = window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter();
    const pat = p.patterns.find((x) => x.id === p.activePatternId);
    return {
      bpm: p.bpm,
      kitId: pat?.kitId,
      kitVoiceVersion: pat?.kitVoiceVersion,
      laneNames: pat?.lanes.map((l) => l.name) ?? [],
      laneMethods: pat?.lanes.map((l) => l.voice?.method) ?? [],
    };
  });
  if (
    shaabiState.kitId !== 'kit-shaabi' ||
    shaabiState.kitVoiceVersion !== 2 ||
    !shaabiState.laneNames.includes('Darbuka Tak') ||
    !shaabiState.laneNames.includes('Sagat 16th') ||
    !shaabiState.laneNames.includes('Tabla Roll') ||
    !shaabiState.laneMethods.includes('darbuka-tak') ||
    !shaabiState.laneMethods.includes('sagat') ||
    !shaabiState.laneMethods.includes('tabla-roll')
  ) {
    throw new Error('Loaded Shaabi kit metadata/lanes mismatch: ' + JSON.stringify(shaabiState));
  }

  // Trigger Darbuka Tak pad live preview
  await page.locator('[data-testid=\"sequencer-view\"] button').filter({ hasText: 'Darbuka Tak' }).first().click();
  await page.waitForTimeout(60);

  // Live Pattern Audition Play -> Stop -> zero stuck voices / zero duplicates
  await page.getByTestId('sequencer-mode-pattern').click();
  await page.getByTestId('sequencer-play-btn').click();
  await page.waitForFunction(() => {
    const b = document.querySelector('[data-testid=\"sequencer-play-btn\"]');
    return b && /Stop|إيقاف/i.test(b.textContent || '');
  }, null, { timeout: 4000 });
  await page.waitForTimeout(350);
  const duringPlaySnap = await page.evaluate(() => window.__CARRASCO_AUDIO_BRIDGE__.audioDiagnostics.getSnapshot(0));
  await page.getByTestId('sequencer-play-btn').click();
  await page.waitForFunction(() => {
    const b = document.querySelector('[data-testid=\"sequencer-play-btn\"]');
    return b && !/Stop|إيقاف/i.test(b.textContent || '');
  }, null, { timeout: 4000 });
  await page.waitForTimeout(140);
  const afterStopSnap = await page.evaluate(() => window.__CARRASCO_AUDIO_BRIDGE__.audioDiagnostics.getSnapshot(0));
  if (duringPlaySnap.duplicateScheduledCount !== 0 || duringPlaySnap.duplicateBeatIterCount !== 0) {
    throw new Error('Duplicate scheduling detected during Shaabi kit playback: ' + JSON.stringify(duringPlaySnap));
  }
  if (afterStopSnap.activeLiveVoices !== 0 || afterStopSnap.activeScheduledVoices !== 0 || afterStopSnap.sourcesAlive !== 0 || afterStopSnap.oscillatorsAlive !== 0) {
    throw new Error('Stuck voices after Stop: ' + JSON.stringify(afterStopSnap));
  }

  // Add to Playlist + Render Offline Mix (verify non-zero finite WAV export mix)
  await page.getByTestId('sequencer-add-to-playlist-btn').click();
  await page.waitForSelector('[data-testid=\"sequencer-added-confirm\"]');
  const shaabiExportMix = await page.evaluate(async () => {
    const eng = window.__CARRASCO_AUDIO_BRIDGE__.audioEngine;
    const proj = eng.projectGetter();
    const { left, right, sampleRate } = await eng.renderOfflineMix(proj);
    let peak = 0;
    let sq = 0;
    let hasNonFinite = false;
    for (let i = 0; i < left.length; i++) {
      const l = left[i], r = right[i];
      if (!Number.isFinite(l) || !Number.isFinite(r)) hasNonFinite = true;
      const a = Math.max(Math.abs(l), Math.abs(r));
      if (a > peak) peak = a;
      sq += 0.5 * (l * l + r * r);
    }
    const rmsDb = 20 * Math.log10(Math.max(1e-7, Math.sqrt(sq / Math.max(1, left.length))));
    window.__SHAABI_MIX_SAMPLE__ = left;
    return { sampleRate, frames: left.length, peak: Number(peak.toFixed(4)), rmsDb: Number(rmsDb.toFixed(2)), hasNonFinite };
  });
  if (shaabiExportMix.hasNonFinite || shaabiExportMix.peak <= 0.05 || shaabiExportMix.peak >= 0.99 || shaabiExportMix.rmsDb < -36) {
    throw new Error('Shaabi offline export mix check failed: ' + JSON.stringify(shaabiExportMix));
  }

  // Switch loaded kit to Trap Kit -> re-render offline mix -> confirm rendered mix genuinely differs
  await page.getByTestId('nav-rail-library').click();
  await page.waitForSelector('[data-testid=\"library-view\"]');
  await page.getByTestId('kit-load-kit-trap').click();
  const trapVsShaabiMixDiff = await page.evaluate(async () => {
    const eng = window.__CARRASCO_AUDIO_BRIDGE__.audioEngine;
    const proj = eng.projectGetter();
    const { left } = await eng.renderOfflineMix(proj);
    const prev = window.__SHAABI_MIX_SAMPLE__;
    const n = Math.min(left.length, prev.length);
    let diffSq = 0;
    for (let i = 0; i < n; i++) {
      const d = left[i] - prev[i];
      diffSq += d * d;
    }
    const diffRms = Math.sqrt(diffSq / Math.max(1, n));
    delete window.__SHAABI_MIX_SAMPLE__;
    return Number(diffRms.toFixed(4));
  });
  if (trapVsShaabiMixDiff < 0.02) {
    throw new Error('Loaded Trap vs Shaabi offline mixes are unexpectedly similar: diffRms=' + trapVsShaabiMixDiff);
  }

  // 4. Melodic Loops Safe Insertion + Optional Layer + Undo in Fresh Project
  await page.getByTestId('nav-rail-dashboard').click();
  await page.locator('[data-testid=\"dashboard-view\"] button').filter({ hasText: /Create Project|إنشاء مشروع جديد/i }).first().click();
  await page.waitForSelector('[data-testid=\"playlist-view\"]');

  const baseState = await page.evaluate(() => {
    const p = window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter();
    return {
      tracks: p.tracks.map((t) => ({ id: t.id, type: t.type, instrument: t.instrument })),
      clipsCount: p.clips.length,
    };
  });

  await page.getByTestId('nav-rail-library').click();
  await page.waitForSelector('[data-testid=\"library-view\"]');
  await page.getByTestId('loop-insert-loop-drill-808').click();
  await page.getByTestId('loop-insert-layer-loop-oud-pluck').click();

  const afterLoops = await page.evaluate(() => {
    const p = window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter();
    return {
      tracks: p.tracks.map((t) => ({ id: t.id, type: t.type, instrument: t.instrument })),
      clipsCount: p.clips.length,
    };
  });

  // Verify original tracks untouched and new 808-sub, oud, plucks tracks created
  for (const orig of baseState.tracks) {
    const found = afterLoops.tracks.find((t) => t.id === orig.id);
    if (!found || found.instrument !== orig.instrument) {
      throw new Error('Existing track instrument mutated on loop insert: ' + JSON.stringify({ orig, found }));
    }
  }
  const has808 = afterLoops.tracks.some((t) => t.instrument === '808-sub');
  const hasOud = afterLoops.tracks.some((t) => t.instrument === 'oud');
  const hasPlucks = afterLoops.tracks.some((t) => t.instrument === 'plucks');
  if (!has808 || !hasOud || !hasPlucks || afterLoops.clipsCount < baseState.clipsCount + 3) {
    throw new Error('Melodic loops missing expected canonical instruments/clips: ' + JSON.stringify(afterLoops));
  }

  // Undo last insert (oud + plucks) -> plucks & oud revert cleanly
  await page.keyboard.press('Control+z');
  const afterUndo = await page.evaluate(() => {
    const p = window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter();
    return {
      hasOud: p.tracks.some((t) => t.instrument === 'oud'),
      hasPlucks: p.tracks.some((t) => t.instrument === 'plucks'),
      has808: p.tracks.some((t) => t.instrument === '808-sub'),
    };
  });
  if (afterUndo.hasOud || afterUndo.hasPlucks || !afterUndo.has808) {
    throw new Error('Undo did not revert optional-layer loop cleanly: ' + JSON.stringify(afterUndo));
  }

  if (consoleErrors.length > 0) throw new Error('Console/page errors: ' + consoleErrors.join(' | '));
  return {
    passed: true,
    offlineReports,
    handlesDuringTrap,
    handlesDuringShaabi,
    handlesAfterUnmount: afterLeave.handlesAfterUnmount,
    shaabiState,
    shaabiExportMix,
    afterUndo,
  };
}" >"${OUT}" 2>&1; then
  cat "${OUT}" >&2
  exit 1
fi

awk '/^### Result/{flag=1} /^### Ran Playwright code/{flag=0} flag' "${OUT}" || cat "${OUT}"
echo "PASS: verify-sound-library-regression"
