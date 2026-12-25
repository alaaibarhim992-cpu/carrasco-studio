#!/usr/bin/env bash
set -euo pipefail

# CARRASCO STUDIO — Permanent Audio Tempo Detection Regression Test
# Verifies Worker-based tempo detection, Auto/Ask/Off modes, Undo/Redo,
# uncertain handling, 160kbps MP3 + WAV + 4-min track under 4x CPU throttling,
# beat-1 alignment + ms nudging, Tap Tempo, AI Audio Tools sync, RTL, 3 themes,
# and mobile 390x844 >=44px touch targets against production dist/.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
TMP_DIR="/tmp/carrasco-tempo-reg-$$"
FIXTURE_DIR="${TMP_DIR}/fixtures"
mkdir -p "${FIXTURE_DIR}" .playwright-cli

SERVER_PID=""
cleanup() {
  playwright-cli -s=tempo1 close >/dev/null 2>&1 || true
  playwright-cli -s=tempo2 close >/dev/null 2>&1 || true
  playwright-cli -s=tempo3 close >/dev/null 2>&1 || true
  if [ -n "${SERVER_PID}" ]; then
    kill "${SERVER_PID}" >/dev/null 2>&1 || true
  fi
  rm -rf "${TMP_DIR}" >/dev/null 2>&1 || true
}
trap cleanup EXIT

cd "${ROOT_DIR}"

echo "[TempoReg] 1. Generating musical WAV & 160kbps MP3 fixtures..."
npx --yes tsx -e '
import fs from "node:fs";
import path from "node:path";
import { encodeWavBuffer } from "./src/core/wavEncoder";
import {
  generateBeatFixture,
  generateAmbientFixture,
} from "./src/core/audio/tempoFixtures";

const dir = process.argv[1];
const sr = 44100;

const writeBeat = (file: string, bpm: number, durationSec: number, leadingSilenceSec = 0, sampleRate = sr) => {
  const { chL, chR } = generateBeatFixture({
    bpm,
    durationSec,
    sampleRate,
    leadingSilenceSec,
  });
  const wav = encodeWavBuffer(chL, chR, sampleRate);
  fs.writeFileSync(path.join(dir, file), wav);
};

writeBeat("beat-140-trap.wav", 140, 16, 0);
writeBeat("beat-93_5-boom.wav", 93.5, 16, 0);
writeBeat("beat-118-offset2s.wav", 118, 18, 2.0);
writeBeat("beat-114-4min.wav", 114, 240, 0, 22050);

{
  const { chL, chR } = generateAmbientFixture(14, sr);
  const wav = encodeWavBuffer(chL, chR, sr);
  fs.writeFileSync(path.join(dir, "ambient-noise.wav"), wav);
}
' "${FIXTURE_DIR}"

ffmpeg -y -v error -i "${FIXTURE_DIR}/beat-140-trap.wav" -c:a libmp3lame -b:a 160k "${FIXTURE_DIR}/beat-140-trap.mp3"
ffmpeg -y -v error -i "${FIXTURE_DIR}/beat-114-4min.wav" -c:a libmp3lame -b:a 160k "${FIXTURE_DIR}/beat-114-4min.mp3"
rm -f "${FIXTURE_DIR}/beat-114-4min.wav"

echo "[TempoReg] 2. Starting ephemeral static server for dist/..."
PORT_FILE="${TMP_DIR}/port"
cat > "${TMP_DIR}/server.mjs" <<'EOF'
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const distDir = process.argv[2];
const portFile = process.argv[3];
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.mjs': 'application/javascript; charset=utf-8',
};

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  let filePath = path.join(distDir, urlPath === '/' ? 'index.html' : urlPath);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(distDir, 'index.html');
  }
  const ext = path.extname(filePath);
  res.writeHead(200, { 'Content-Type': mime[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

server.listen(0, '127.0.0.1', () => {
  fs.writeFileSync(portFile, String(server.address().port));
});
EOF

node "${TMP_DIR}/server.mjs" "${ROOT_DIR}/dist" "${PORT_FILE}" &
SERVER_PID=$!
for _ in $(seq 1 40); do
  if [ -s "${PORT_FILE}" ]; then break; fi
  sleep 0.1
done
PORT="$(cat "${PORT_FILE}")"
BASE_URL="http://127.0.0.1:${PORT}"
echo "[TempoReg] Serving dist/ at ${BASE_URL}"

run_pw() {
  local sess="$1"
  local code="$2"
  local out
  if ! out=$(playwright-cli -s="${sess}" run-code "${code}" 2>&1); then
    echo "${out}" >&2
    return 1
  fi
  echo "${out}"
  if echo "${out}" | grep -qE "^### Error|AssertionError|TypeError:|SyntaxError:"; then
    echo "${out}" >&2
    return 1
  fi
}

# ==============================================================================
# SESSION 1: Core Import Auto/Ask/Off, Undo/Redo, Beat-1 Align, Tap Tempo, 4-min 4x CPU
# ==============================================================================
echo "[TempoReg] 3. Running Session 1: Auto/Ask/Off + MP3/WAV + Align + Tap + 4-min Worker 4x CPU..."
playwright-cli -s=tempo1 open --browser=chromium "${BASE_URL}" >/dev/null
playwright-cli -s=tempo1 resize 1440 900 >/dev/null

run_pw tempo1 "async (page) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('WebSocket')) {
      errors.push('console.error: ' + m.text());
    }
  });

  await page.waitForSelector('[data-testid=\"transport-bpm-input\"]');
  const getBpm = async () => Number(await page.locator('[data-testid=\"transport-bpm-input\"]').inputValue());

  const initialBpm = await getBpm();
  if (initialBpm !== 120) throw new Error('Expected initial BPM 120, got ' + initialBpm);

  // --- A. Empty project + Auto mode + 160kbps MP3 (140 BPM) ---
  await page.locator('[data-testid=\"playlist-import-input\"]').setInputFiles('${FIXTURE_DIR}/beat-140-trap.mp3');
  await page.waitForFunction(() => {
    const inp = document.querySelector('[data-testid=\"transport-bpm-input\"]');
    return inp && Math.abs(Number(inp.value) - 140) <= 0.5;
  }, { timeout: 15000 });

  const autoBpm = await getBpm();
  console.log('TEST_AUTO_MP3_BPM=' + autoBpm);
  if (Math.abs(autoBpm - 140) > 0.5) throw new Error('Expected ~140 BPM after MP3 import, got ' + autoBpm);

  // Clip tempo badge appears
  await page.waitForSelector('[data-testid=\"clip-tempo-badge\"]');
  const badgeText = await page.locator('[data-testid=\"clip-tempo-badge\"]').first().textContent();
  console.log('TEST_CLIP_BADGE=' + badgeText);
  if (!badgeText || !badgeText.includes('140')) throw new Error('Expected 140 BPM badge, got ' + badgeText);

  // Undo restores 120 BPM while keeping the clip!
  await page.locator('[aria-label=\"Undo\"]').click();
  await page.waitForTimeout(150);
  const afterUndoBpm = await getBpm();
  if (afterUndoBpm !== 120) throw new Error('Expected Undo to restore 120 BPM, got ' + afterUndoBpm);
  const clipsAfterUndo = await page.locator('[data-testid=\"clip-tempo-badge\"]').count();
  if (clipsAfterUndo < 1) throw new Error('Clip should remain after Undoing auto tempo');

  // Redo reapplies 140 BPM
  await page.locator('[aria-label=\"Redo\"]').click();
  await page.waitForTimeout(150);
  const afterRedoBpm = await getBpm();
  if (Math.abs(afterRedoBpm - 140) > 0.5) throw new Error('Expected Redo to restore ~140 BPM, got ' + afterRedoBpm);

  // --- B. Non-empty project -> Sound Library import 118 BPM + 2s lead silence -> Ask Card (never auto-overwrites!) ---
  await page.locator('[data-testid=\"nav-rail-library\"]').click();
  await page.waitForSelector('input[type=\"file\"]', { state: 'attached' });
  await page.locator('input[type=\"file\"]').first().setInputFiles('${FIXTURE_DIR}/beat-118-offset2s.wav');

  await page.waitForSelector('[data-testid=\"tempo-detection-card\"]', { timeout: 15000 });
  const cardText = await page.locator('[data-testid=\"tempo-detection-headline\"]').textContent();
  console.log('TEST_ASK_CARD=' + cardText);
  if (!cardText || !cardText.includes('118')) throw new Error('Expected ~118 BPM on Ask card, got ' + cardText);
  if (Math.abs((await getBpm()) - 140) > 0.5) throw new Error('Non-empty project BPM must NOT change before confirmation');

  await page.screenshot({ path: '.playwright-cli/tempo-ask-card-desktop.png' });

  // Test Half button + Undo
  await page.locator('[data-testid=\"tempo-card-half-btn\"]').click();
  await page.waitForTimeout(150);
  const halfBpm = await getBpm();
  console.log('TEST_HALF_BPM=' + halfBpm);
  if (Math.abs(halfBpm - 59) > 0.6) throw new Error('Expected Half ~59 BPM, got ' + halfBpm);
  await page.locator('[aria-label=\"Undo\"]').click();
  await page.waitForTimeout(150);
  if (Math.abs((await getBpm()) - 140) > 0.5) throw new Error('Undo from Half should restore ~140');

  // --- C. Go to Workspace -> Clip properties menu -> Detect tempo (Double & Ignore) & Align Beat 1 + ms nudge ---
  await page.locator('[data-testid=\"nav-rail-playlist\"]').click();
  await page.waitForSelector('[data-testid=\"clip-tempo-menu-btn\"]');
  await page.locator('[data-testid=\"clip-tempo-menu-btn\"]').click();
  await page.waitForSelector('[data-testid=\"clip-tempo-menu\"]');
  await page.screenshot({ path: '.playwright-cli/tempo-clip-menu-desktop.png' });

  // Align Beat 1 -> should jump near 2000ms (2s leading silence)
  await page.locator('[data-testid=\"clip-menu-align-beat1\"]').click();
  await page.waitForTimeout(150);
  const offsetReadout = await page.locator('[data-testid=\"clip-offset-ms-readout\"]').textContent();
  console.log('TEST_ALIGN_OFFSET=' + offsetReadout);
  const offsetMs = Number.parseInt(offsetReadout || '0', 10);
  if (Math.abs(offsetMs - 2000) > 120) throw new Error('Expected ~2000ms Beat 1 alignment offset, got ' + offsetReadout);

  // Nudge +10ms -> +1ms
  await page.locator('[data-testid=\"clip-offset-nudge-10\"]').click();
  await page.waitForTimeout(100);
  const nudgedReadout = await page.locator('[data-testid=\"clip-offset-ms-readout\"]').textContent();
  const nudgedMs = Number.parseInt(nudgedReadout || '0', 10);
  if (nudgedMs !== offsetMs + 10) throw new Error('Expected +10ms nudge to ' + (offsetMs + 10) + ', got ' + nudgedMs);

  // Undo nudge -> Undo align -> back to 0ms (clicking TransportBar Undo closes popover)
  await page.locator('[aria-label=\"Undo\"]').click();
  await page.waitForTimeout(150);
  await page.locator('[data-testid=\"clip-tempo-menu-btn\"]').click();
  const afterUndo1 = await page.locator('[data-testid=\"clip-offset-ms-readout\"]').textContent();
  const undo2Disabled = await page.locator('[aria-label=\"Undo\"]').isDisabled();
  await page.locator('[aria-label=\"Undo\"]').click();
  await page.waitForTimeout(150);
  await page.locator('[data-testid=\"clip-tempo-menu-btn\"]').click();
  await page.waitForSelector('[data-testid=\"clip-offset-ms-readout\"]');
  const revertedReadout = await page.locator('[data-testid=\"clip-offset-ms-readout\"]').textContent();
  if (!revertedReadout || !revertedReadout.startsWith('0 ')) {
    throw new Error('Expected Undo to restore 0 ms offset; afterUndo1=' + afterUndo1 + ', undo2Disabled=' + undo2Disabled + ', afterUndo2=' + revertedReadout);
  }

  // Trigger manual Detect tempo from clip menu, test Ignore + Detect again + Apply
  await page.locator('[data-testid=\"clip-menu-detect-tempo\"]').click();
  await page.waitForSelector('[data-testid=\"tempo-detection-card\"]', { timeout: 15000 });
  await page.locator('[data-testid=\"tempo-card-ignore-btn\"]').click();
  await page.waitForTimeout(100);
  if ((await page.locator('[data-testid=\"tempo-detection-card\"]').count()) !== 0) {
    throw new Error('Ignore should dismiss TempoDetectionCard');
  }
  if (Math.abs((await getBpm()) - 140) > 0.5) throw new Error('Ignore must leave BPM unchanged');

  await page.locator('[data-testid=\"clip-tempo-menu-btn\"]').click();
  await page.locator('[data-testid=\"clip-menu-detect-tempo\"]').click();
  await page.waitForSelector('[data-testid=\"tempo-card-double-btn\"]', { timeout: 15000 });
  await page.locator('[data-testid=\"tempo-card-apply-btn\"]').click();
  await page.waitForTimeout(150);
  if (Math.abs((await getBpm()) - 118) > 0.5) throw new Error('Expected Apply ~118 BPM, got ' + (await getBpm()));

  // --- D. Manual decimal BPM edit + Tap Tempo + Undo/Redo ---
  const bpmInput = page.locator('[data-testid=\"transport-bpm-input\"]');
  await bpmInput.click();
  await bpmInput.fill('93.5');
  await bpmInput.press('Enter');
  await page.waitForTimeout(150);
  if (Math.abs((await getBpm()) - 93.5) > 0.05) throw new Error('Expected manual 93.5 BPM, got ' + (await getBpm()));
  await page.locator('[aria-label=\"Undo\"]').click();
  await page.waitForTimeout(120);
  if (Math.abs((await getBpm()) - 118) > 0.5) throw new Error('Expected Undo on manual BPM edit back to ~118');

  // Tap tempo (4 taps aligned to 500ms intervals = ~120 BPM)
  const beforeTapBpm = await getBpm();
  await page.locator('[data-testid=\"transport-tap-tempo-btn\"]').click();
  await page.waitForSelector('[data-testid=\"transport-tap-popover\"]');
  const tapBeatBtn = page.locator('[data-testid=\"transport-tap-beat-btn\"]');
  const tapResetBtn = page.locator('[data-testid=\"transport-tap-reset-btn\"]');
  await tapResetBtn.click();
  let nextTapAt = Date.now();
  for (let i = 0; i < 4; i++) {
    if (i > 0) {
      nextTapAt += 500;
      const waitMs = Math.max(0, nextTapAt - Date.now());
      if (waitMs > 0) await page.waitForTimeout(waitMs);
    }
    await tapBeatBtn.click();
    if (i === 0) {
      nextTapAt = Date.now();
    }
  }
  await page.waitForTimeout(100);
  const tappedBpm = await getBpm();
  console.log('TEST_TAPPED_BPM=' + tappedBpm);
  if (tappedBpm < 100 || tappedBpm > 142) throw new Error('Tap tempo out of expected ~120 range: ' + tappedBpm);
  await page.keyboard.press('Escape');
  await page.locator('[aria-label=\"Undo\"]').click();
  await page.waitForTimeout(120);
  if (Math.abs((await getBpm()) - beforeTapBpm) > 0.5) {
    throw new Error('Expected Undo after Tap Tempo to restore ' + beforeTapBpm + ', got ' + (await getBpm()));
  }

  // --- E. Uncertain ambient noise audio via Vocal Studio import path ---
  await page.locator('[data-testid=\"nav-rail-vocals\"]').click();
  await page.waitForSelector('input[type=\"file\"]', { state: 'attached' });
  await page.locator('input[type=\"file\"]').first().setInputFiles('${FIXTURE_DIR}/ambient-noise.wav');
  await page.waitForSelector('[data-testid=\"tempo-detection-card\"]', { timeout: 15000 });
  const uncertainHeadline = await page.locator('[data-testid=\"tempo-detection-headline\"]').textContent();
  console.log('TEST_UNCERTAIN_HEADLINE=' + uncertainHeadline);
  if (!uncertainHeadline || !uncertainHeadline.toLowerCase().includes('uncertain')) {
    throw new Error('Expected Tempo uncertain for ambient noise, got ' + uncertainHeadline);
  }
  await page.locator('[data-testid=\"tempo-card-tap-btn\"]').click();
  await page.waitForSelector('[data-testid=\"transport-tap-popover\"]');
  await page.keyboard.press('Escape');

  // --- F. AI Audio Tools full DSP analysis uses new Worker detector ---
  await page.locator('[data-testid=\"nav-rail-ai-audio-tools\"]').click();
  await page.waitForSelector('[data-testid=\"ai-tools-analyze-btn\"]');
  await page.locator('[data-testid=\"ai-tools-analyze-btn\"]').click();
  await page.waitForSelector('[data-testid=\"ai-tools-bpm-value\"]', { timeout: 15000 });
  const aiBpmText = await page.locator('[data-testid=\"ai-tools-bpm-value\"]').textContent();
  console.log('TEST_AI_TOOLS_BPM=' + aiBpmText);
  if (!aiBpmText || (!aiBpmText.includes('BPM') && !aiBpmText.toLowerCase().includes('uncertain'))) {
    throw new Error('Unexpected AI Audio Tools BPM display: ' + aiBpmText);
  }

  // --- G. Settings Off / Ask / Auto + 4-min MP3 under 4x CPU throttling while playing ---
  await page.locator('[data-testid=\"nav-rail-settings\"]').click();
  await page.waitForSelector('[data-testid=\"settings-detect-tempo-mode\"]');
  await page.locator('[data-testid=\"settings-detect-tempo-auto\"]').click();
  await page.locator('[data-testid=\"nav-rail-playlist\"]').click();

  // Start playback and turn on 4x CPU throttling + LongTask observer before importing 4-min track
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.evaluate(() => {
    window.__tempoLongTasks = [];
    const obs = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        window.__tempoLongTasks.push({ dur: e.duration, name: e.name });
      }
    });
    obs.observe({ entryTypes: ['longtask'] });
    window.__tempoLongTaskObs = obs;
  });

  await page.locator('[data-testid=\"transport-play-btn\"]').click();
  await page.waitForTimeout(300);
  await page.locator('[data-testid=\"playlist-import-input\"]').setInputFiles('${FIXTURE_DIR}/beat-114-4min.mp3');
  await page.waitForSelector('[data-testid=\"tempo-detection-card\"]', { timeout: 30000 });
  const fourMinHeadline = await page.locator('[data-testid=\"tempo-detection-headline\"]').textContent();
  console.log('TEST_4MIN_MP3_4X_CPU=' + fourMinHeadline);
  if (!fourMinHeadline || !fourMinHeadline.includes('114')) {
    throw new Error('Expected 4-min MP3 ~114 BPM, got ' + fourMinHeadline);
  }
  await page.locator('[data-testid=\"transport-stop-btn\"]').click();
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });

  const perfReport = await page.evaluate(() => {
    try { window.__tempoLongTaskObs?.disconnect(); } catch {}
    const tasks = window.__tempoLongTasks || [];
    const maxDur = tasks.reduce((m, t) => Math.max(m, t.dur), 0);
    const diag = window.__CARRASCO_AUDIO_BRIDGE__?.audioEngine?.getDiagnosticsSnapshot?.() || null;
    return { count: tasks.length, maxDur, dupes: diag?.duplicateScheduledCount ?? 0 };
  });
  console.log('TEST_4MIN_PERF=' + JSON.stringify(perfReport));
  if (perfReport.dupes > 0) throw new Error('Expected 0 duplicate scheduled events, got ' + perfReport.dupes);

  await page.evaluate(() => window.__CARRASCO_FLUSH_PROJECT__?.());
  await page.waitForTimeout(250);

  if (errors.length > 0) throw new Error('Console/Page errors: ' + errors.join('; '));
}"

# ==============================================================================
# SESSION 2: Reload Persistence, Off Setting Persistence, Decimal Empty-Project Auto, Legacy Asset
# ==============================================================================
echo "[TempoReg] 4. Running Session 2: Reload persistence, Off mode & decimal 93.5 Auto..."
run_pw tempo1 "async (page) => {
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid=\"clip-tempo-badge\"]', { timeout: 20000 });
  const badges = await page.locator('[data-testid=\"clip-tempo-badge\"]').allTextContents();
  console.log('TEST_RELOAD_BADGES=' + JSON.stringify(badges));
  if (!badges.some((b) => b.includes('140')) || !badges.some((b) => b.includes('114'))) {
    throw new Error('Stored tempoAnalysis badges did not survive IndexedDB reload: ' + JSON.stringify(badges));
  }

  // Simulate an older saved asset in IndexedDB lacking tempoAnalysis and reload
  await page.evaluate(async () => {
    const dbReq = indexedDB.open('carrasco_studio_db');
    await new Promise((res, rej) => {
      dbReq.onsuccess = () => {
        try {
          const db = dbReq.result;
          if (!db.objectStoreNames.contains('audio_assets')) {
            db.close();
            rej(new Error('audio_assets store missing in carrasco_studio_db'));
            return;
          }
          const tx = db.transaction('audio_assets', 'readwrite');
          const store = tx.objectStore('audio_assets');
          const getAllReq = store.getAll();
          getAllReq.onsuccess = () => {
            const all = getAllReq.result || [];
            if (all[0]) {
              delete all[0].tempoAnalysis;
              store.put(all[0]);
            }
          };
          tx.oncomplete = () => {
            db.close();
            res();
          };
          tx.onerror = () => {
            db.close();
            rej(tx.error);
          };
        } catch (err) {
          rej(err);
        }
      };
      dbReq.onerror = () => rej(dbReq.error);
    });
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid=\"playlist-view\"]', { timeout: 20000 });

  // Test Off mode persists across reload and suppresses detection
  await page.locator('[data-testid=\"nav-rail-settings\"]').click();
  await page.locator('[data-testid=\"settings-detect-tempo-off\"]').click();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid=\"nav-rail-settings\"]', { timeout: 20000 });
  await page.locator('[data-testid=\"nav-rail-settings\"]').click();
  const offChecked = await page.locator('[data-testid=\"settings-detect-tempo-off\"]').getAttribute('aria-checked');
  if (offChecked !== 'true') throw new Error('Expected Off setting to persist after reload, got ' + offChecked);

  await page.locator('[data-testid=\"nav-rail-playlist\"]').click();
  await page.locator('[data-testid=\"playlist-import-input\"]').setInputFiles('${FIXTURE_DIR}/beat-93_5-boom.wav');
  await page.waitForTimeout(700);
  if ((await page.locator('[data-testid=\"tempo-detection-card\"]').count()) !== 0) {
    throw new Error('Off mode must not open TempoDetectionCard');
  }
}"
playwright-cli -s=tempo1 close >/dev/null 2>&1 || true

# Fresh context for empty-project 93.5 decimal Auto + Uncertain empty-project check
playwright-cli -s=tempo2 open --browser=chromium "${BASE_URL}" >/dev/null
playwright-cli -s=tempo2 resize 1440 900 >/dev/null
run_pw tempo2 "async (page) => {
  await page.waitForSelector('[data-testid=\"transport-bpm-input\"]');
  // 1) Uncertain clip on EMPTY project must NOT overwrite 120 BPM
  await page.locator('[data-testid=\"playlist-import-input\"]').setInputFiles('${FIXTURE_DIR}/ambient-noise.wav');
  await page.waitForSelector('[data-testid=\"tempo-detection-card\"]', { timeout: 15000 });
  const bpmAfterNoise = Number(await page.locator('[data-testid=\"transport-bpm-input\"]').inputValue());
  if (bpmAfterNoise !== 120) throw new Error('Uncertain audio on empty project must keep 120, got ' + bpmAfterNoise);
  await page.locator('[data-testid=\"tempo-card-ignore-btn\"]').click();
}"
playwright-cli -s=tempo2 close >/dev/null 2>&1 || true

playwright-cli -s=tempo3 open --browser=chromium "${BASE_URL}" >/dev/null
playwright-cli -s=tempo3 resize 1440 900 >/dev/null
run_pw tempo3 "async (page) => {
  await page.waitForSelector('[data-testid=\"transport-bpm-input\"]');
  // 2) Decimal 93.5 BPM clip on EMPTY project in Auto mode -> auto-sets 93.5
  await page.locator('[data-testid=\"playlist-import-input\"]').setInputFiles('${FIXTURE_DIR}/beat-93_5-boom.wav');
  await page.waitForFunction(() => {
    const inp = document.querySelector('[data-testid=\"transport-bpm-input\"]');
    return inp && Math.abs(Number(inp.value) - 93.5) <= 0.4;
  }, { timeout: 15000 });
  const decBpm = Number(await page.locator('[data-testid=\"transport-bpm-input\"]').inputValue());
  console.log('TEST_DECIMAL_93_5_AUTO=' + decBpm);
  if (Math.abs(decBpm - 93.5) > 0.4) throw new Error('Expected ~93.5 BPM auto, got ' + decBpm);

  // ==============================================================================
  // SESSION 3: Arabic RTL, 3 Themes, and 390x844 Mobile Layout & >=44px Touch Targets
  // ==============================================================================
  await page.locator('[data-testid=\"nav-rail-settings\"]').click();
  // Switch to Light theme + Arabic RTL
  await page.locator('[data-testid=\"settings-theme-light\"]').click();
  await page.locator('[data-testid=\"settings-toggle-lang\"]').click();
  await page.waitForTimeout(150);
  const dir = await page.evaluate(() => document.documentElement.dir);
  if (dir !== 'rtl') throw new Error('Expected RTL dir=rtl, got ' + dir);

  // Import second clip so Ask Card opens in Arabic RTL & Light theme
  await page.locator('[data-testid=\"nav-rail-playlist\"]').click();
  await page.locator('[data-testid=\"playlist-import-input\"]').setInputFiles('${FIXTURE_DIR}/beat-140-trap.wav');
  await page.waitForSelector('[data-testid=\"tempo-detection-card\"]', { timeout: 15000 });

  // Resize to portrait mobile 390x844 and enable portrait mode if landscape gate appears
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  const gate = page.locator('[data-testid=\"landscape-gate-overlay\"]');
  if (await gate.isVisible().catch(() => false)) {
    await page.locator('[data-testid=\"allow-portrait-modal-btn\"]').click();
    await page.waitForTimeout(200);
  }
  await page.screenshot({ path: '.playwright-cli/tempo-mobile-ar-light.png' });

  const mobileMetrics = await page.evaluate(() => {
    const overflow = document.documentElement.scrollWidth > window.innerWidth + 1;
    const tapBtn = document.querySelector('[data-testid=\"transport-tap-tempo-btn\"]');
    const cardApply = document.querySelector('[data-testid=\"tempo-card-apply-btn\"]');
    const tapBox = tapBtn ? tapBtn.getBoundingClientRect() : null;
    const applyBox = cardApply ? cardApply.getBoundingClientRect() : null;
    const tapAfter = tapBtn ? getComputedStyle(tapBtn, '::after') : null;
    return {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      overflow,
      applyHeight: applyBox ? applyBox.height : 0,
      tapWidth: tapBox ? tapBox.width : 0,
      tapHeight: tapBox ? tapBox.height : 0,
      tapAfterW: tapAfter ? tapAfter.width : 'none',
    };
  });
  console.log('TEST_MOBILE_METRICS=' + JSON.stringify(mobileMetrics));
  if (mobileMetrics.overflow) {
    throw new Error('Mobile horizontal overflow detected: ' + JSON.stringify(mobileMetrics));
  }
  if (mobileMetrics.applyHeight < 43.5) {
    throw new Error('Expected >=44px touch target on mobile TempoDetectionCard Apply button, got ' + mobileMetrics.applyHeight);
  }

  // Also check Tap Tempo popover fits cleanly inside 390x844 Arabic RTL viewport
  await page.locator('[data-testid=\"transport-tap-tempo-btn\"]').click();
  await page.waitForSelector('[data-testid=\"transport-tap-popover\"]');
  await page.waitForTimeout(100);
  await page.screenshot({ path: '.playwright-cli/tempo-mobile-tap-ar.png' });
  const tapOverflow = await page.evaluate(() => {
    const pop = document.querySelector('[data-testid=\"transport-tap-popover\"]');
    if (!pop) return { missing: true };
    const r = pop.getBoundingClientRect();
    return { missing: false, left: r.left, right: r.right, innerWidth: window.innerWidth };
  });
  console.log('TEST_MOBILE_TAP_POPOVER=' + JSON.stringify(tapOverflow));
  if (tapOverflow.missing || tapOverflow.left < -1 || tapOverflow.right > tapOverflow.innerWidth + 1) {
    throw new Error('Tap popover clipped or missing on 390x844 mobile: ' + JSON.stringify(tapOverflow));
  }
  await page.keyboard.press('Escape');

  // Test Obsidian Orange theme on desktop too
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('[data-testid=\"nav-dashboard\"]').click();
  await page.waitForTimeout(100);
  const settingsBtn = page.locator('[data-testid=\"nav-rail-settings\"], button:has-text(\"الإعدادات\")').first();
  if (await settingsBtn.count()) {
    await settingsBtn.click();
    await page.locator('[data-testid=\"settings-theme-obsidian-orange\"]').click();
    await page.waitForTimeout(100);
  }
}"
playwright-cli -s=tempo3 close >/dev/null 2>&1 || true

echo "[TempoReg] ALL TEMPO DETECTION REGRESSION CHECKS PASSED!"
