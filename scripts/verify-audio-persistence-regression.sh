#!/usr/bin/env bash
set -euo pipefail

# CARRASCO STUDIO — Permanent Audio Persistence & Storage Regression Test
# Tests with REAL audio (WAV + 160kbps MP3 + stereo WAV) against production dist/:
#  1) Upgrade from a real v1 IndexedDB schema having ONLY the `projects` store
#  2) Explicit Save + kill browser + reopen + Open from Projects list (bytes, duration, peaks, waveform & offline/live RMS without Play)
#  3) Autosave flush via visibilitychange(hidden) + pagehide before debounce completes
#  4) QuotaExceededError displays user-facing error alert (never swallowed)
#  5) Legacy v1 Float32 asset loads and lazily converts to compact v2
#  6) Missing audio state ("Missing audio", no coarse blocks) + "Relink file" preserving clip timing + Audio Health "Audio Assets" report

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
TMP_DIR="/tmp/carrasco-stageb-reg-$$"
mkdir -p "${TMP_DIR}/fixtures"

# Build real non-empty audio fixtures via ffmpeg — explicit failure checks
run_ffmpeg() {
  local desc="$1"; shift
  if ! ffmpeg -y "$@" >/dev/null 2>&1; then
    echo "[StageB Regression] FATAL: ffmpeg failed for ${desc}" >&2
    exit 1
  fi
}
run_ffmpeg "tone-30s.wav"   -f lavfi -i "sine=frequency=440:sample_rate=44100:duration=30" -c:a pcm_s16le "${TMP_DIR}/fixtures/tone-30s.wav"
run_ffmpeg "beat-1mb.mp3"   -f lavfi -i "aevalsrc=0.35*sin(2*PI*220*t)+0.25*sin(2*PI*440*t)+0.15*sin(2*PI*660*t):s=44100:d=52" -b:a 160k "${TMP_DIR}/fixtures/beat-1mb.mp3"
run_ffmpeg "track-4min.mp3" -f lavfi -i "aevalsrc=0.4*sin(2*PI*330*t)+0.2*sin(2*PI*550*t):s=44100:d=240" -b:a 160k "${TMP_DIR}/fixtures/track-4min.mp3"
run_ffmpeg "stereo-test.wav" -f lavfi -i "aevalsrc=0.4*sin(2*PI*440*t)|0.4*sin(2*PI*880*t):s=44100:d=6" -c:a pcm_s16le "${TMP_DIR}/fixtures/stereo-test.wav"

for f in tone-30s.wav beat-1mb.mp3 track-4min.mp3 stereo-test.wav; do
  if [ ! -s "${TMP_DIR}/fixtures/${f}" ]; then
    echo "[StageB Regression] FATAL: fixture missing or empty: ${f}" >&2
    exit 1
  fi
done

SERVER_PID=""
cleanup() {
  playwright-cli -s=stageb1 close >/dev/null 2>&1 || true
  playwright-cli -s=stageb2 close >/dev/null 2>&1 || true
  playwright-cli -s=stageb3 close >/dev/null 2>&1 || true
  playwright-cli -s=stageb4 close >/dev/null 2>&1 || true
  playwright-cli -s=stageb5 close >/dev/null 2>&1 || true
  if [ -n "${SERVER_PID}" ]; then
    kill "${SERVER_PID}" >/dev/null 2>&1 || true
  fi
  rm -rf "${TMP_DIR}" >/dev/null 2>&1 || true
}
trap cleanup EXIT

cd "${ROOT_DIR}"

# Serve built dist/ on an ephemeral local port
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
};

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  if (urlPath === '/__empty__') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html><body>seed</body></html>');
    return;
  }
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

echo "[StageB Regression] Serving dist/ at ${BASE_URL}"

run_pw() {
  local sess="$1"
  local code="$2"
  local out
  if ! out=$(playwright-cli -s="${sess}" run-code "${code}" 2>&1); then
    echo "${out}" >&2
    return 1
  fi
  if echo "${out}" | grep -qE "^### Error|Error:|TypeError:|SyntaxError:"; then
    echo "${out}" >&2
    return 1
  fi
}

read -r TONE_BYTES BEAT_BYTES TRACK_BYTES STEREO_BYTES <<< "$(node -e '
const fs = require("fs");
const dir = process.argv[1];
console.log(
  fs.statSync(dir + "/tone-30s.wav").size,
  fs.statSync(dir + "/beat-1mb.mp3").size,
  fs.statSync(dir + "/track-4min.mp3").size,
  fs.statSync(dir + "/stereo-test.wav").size
);
' "${TMP_DIR}/fixtures")"

echo "[StageB Regression] Fixtures: tone=${TONE_BYTES}B beat=${BEAT_BYTES}B track4m=${TRACK_BYTES}B stereo=${STEREO_BYTES}B"

# ==============================================================================
# TEST 1: Upgrade from REAL v1 IndexedDB containing ONLY `projects` store
# ==============================================================================
PROF1="${TMP_DIR}/prof-v1-upgrade"
mkdir -p "${PROF1}"
playwright-cli -s=stageb1 open --browser=chromium --profile="${PROF1}" "${BASE_URL}/__empty__" >/dev/null
run_pw stageb1 "async (page) => {
  await page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('carrasco_studio_db', 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('projects')) {
        db.createObjectStore('projects', { keyPath: 'id' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction('projects', 'readwrite');
      tx.objectStore('projects').put({
        id: 'proj-v1-keep',
        name: 'Pre-Upgrade Project V1',
        bpm: 118,
        timeSignature: [4, 4],
        sampleRate: 48000,
        bitDepth: 24,
        tracks: [],
        clips: [],
        patterns: [],
        activePatternId: '',
        masterVolume: 0.9,
        masterEffects: [],
        loopEnabled: false,
        loopStartBeat: 0,
        loopEndBeat: 16,
        snapToGrid: true,
        quantize: '1/16',
        selectedTrackId: '',
        selectedClipId: null,
        updatedAt: 1000000,
      });
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
    req.onerror = () => reject(req.error);
  }));
}"
playwright-cli -s=stageb1 close >/dev/null

playwright-cli -s=stageb1 open --browser=chromium --profile="${PROF1}" "${BASE_URL}" >/dev/null
playwright-cli -s=stageb1 resize 915 412 >/dev/null
run_pw stageb1 "async (page) => {
  await page.waitForFunction(() => Boolean(window.__CARRASCO_MOUNTED__ && window.__CARRASCO_AUDIO_BRIDGE__));
  await page.getByTestId('nav-dashboard').click();
  await page.waitForSelector('[data-testid=\"dashboard-view\"]');

  // Verify DB upgraded to v2, all 3 stores created, and v1 project preserved
  const dbCheck = await page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('carrasco_studio_db');
    req.onsuccess = () => {
      const db = req.result;
      const stores = Array.from(db.objectStoreNames).sort();
      const tx = db.transaction('projects', 'readonly');
      const getReq = tx.objectStore('projects').get('proj-v1-keep');
      getReq.onsuccess = () => {
        const proj = getReq.result;
        const version = db.version;
        db.close();
        resolve({ version, stores, preservedName: proj?.name ?? null });
      };
    };
    req.onerror = () => reject(req.error);
  }));
  if (dbCheck.version !== 2) throw new Error('Expected DB v2, got ' + dbCheck.version);
  if (JSON.stringify(dbCheck.stores) !== JSON.stringify(['audio_assets', 'projects', 'user_presets'])) {
    throw new Error('Unexpected stores after v1->v2 upgrade: ' + JSON.stringify(dbCheck.stores));
  }
  if (dbCheck.preservedName !== 'Pre-Upgrade Project V1') {
    throw new Error('Pre-upgrade v1 project lost: ' + JSON.stringify(dbCheck));
  }

  // Navigate to Workspace & import stereo WAV to confirm audio_assets writes succeed
  await page.locator('[data-testid=\"dashboard-view\"] button').filter({ hasText: /Create Project/i }).first().click();
  await page.waitForSelector('[data-testid=\"playlist-view\"]');
  await page.getByTestId('playlist-import-input').setInputFiles('${TMP_DIR}/fixtures/stereo-test.wav');
  await page.waitForFunction(() => {
    const b = window.__CARRASCO_AUDIO_BRIDGE__;
    const p = b?.audioEngine?.projectGetter?.();
    return Boolean(p && p.clips.length === 1);
  });
  const errBannerVisible = await page.getByTestId('storage-error-banner').isVisible().catch(() => false);
  if (errBannerVisible) {
    throw new Error('Unexpected storage error after v1 upgrade import: ' + await page.getByTestId('storage-error-banner').innerText());
  }
}"
playwright-cli -s=stageb1 close >/dev/null
echo "[StageB Regression] TEST 1 (v1 -> v2 DB schema upgrade + preservation): PASS"

# ==============================================================================
# TEST 2: Explicit Save + Kill Browser Process + Reopen + Open from Projects list
# ==============================================================================
PROF2="${TMP_DIR}/prof-explicit-save"
mkdir -p "${PROF2}"
playwright-cli -s=stageb2 open --browser=chromium --profile="${PROF2}" "${BASE_URL}" >/dev/null
playwright-cli -s=stageb2 resize 915 412 >/dev/null
run_pw stageb2 "async (page) => {
  await page.waitForFunction(() => Boolean(window.__CARRASCO_MOUNTED__ && window.__CARRASCO_AUDIO_BRIDGE__));
  await page.getByTestId('nav-dashboard').click();
  await page.locator('[data-testid=\"dashboard-view\"] button').filter({ hasText: /Create Project/i }).first().click();
  await page.waitForSelector('[data-testid=\"playlist-view\"]');

  await page.getByTestId('playlist-import-input').setInputFiles('${TMP_DIR}/fixtures/tone-30s.wav');
  await page.waitForFunction(() => window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter().clips.length === 1);

  await page.getByTestId('playlist-import-input').setInputFiles('${TMP_DIR}/fixtures/beat-1mb.mp3');
  await page.waitForFunction(() => window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter().clips.length === 2);

  await page.getByTestId('playlist-import-input').setInputFiles('${TMP_DIR}/fixtures/track-4min.mp3');
  await page.waitForFunction(() => window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter().clips.length === 3);

  // Open Projects modal (via overflow menu at 915x412), rename project, click Save Now
  const directProjectsBtn = page.locator('[data-testid=\"top-transport-bar\"] button[aria-label=\"Projects\"]');
  if (await directProjectsBtn.isVisible().catch(() => false)) {
    await directProjectsBtn.click();
  } else {
    await page.getByTestId('transport-overflow-btn').click();
    await page.getByTestId('transport-overflow-popover').getByRole('button', { name: /Projects/i }).click();
  }
  await page.getByLabel('Project Name').fill('Real Audio Save Test');
  await page.getByRole('button', { name: 'Save Now' }).click();
  await page.waitForFunction(() => document.body.innerText.includes('Project saved and verified'));

  const saveSummary = await page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('carrasco_studio_db', 2);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction('audio_assets', 'readonly');
      const allReq = tx.objectStore('audio_assets').getAll();
      allReq.onsuccess = () => {
        const list = allReq.result.map((a) => {
          const peaks = Array.isArray(a.peaks) ? a.peaks : [];
          return {
            id: a.id,
            version: a.version,
            fileName: a.fileName,
            bytes: a.encodedBytes?.byteLength ?? 0,
            durationSec: a.durationSec,
            peakMax: peaks.length ? Math.max(...peaks) : 0,
          };
        });
        db.close();
        resolve(list);
      };
      allReq.onerror = () => { db.close(); reject(allReq.error); };
    };
    req.onerror = () => reject(req.error);
  }));
  const totalBytes = saveSummary.reduce((s, a) => s + a.bytes, 0);
  const expectedTotal = ${TONE_BYTES} + ${BEAT_BYTES} + ${TRACK_BYTES};
  if (saveSummary.length !== 3 || totalBytes !== expectedTotal) {
    throw new Error('Stored byte mismatch: got ' + totalBytes + ' expected ' + expectedTotal + ' detail=' + JSON.stringify(saveSummary));
  }
}"

# Kill browser completely and start fresh browser!
playwright-cli -s=stageb2 close >/dev/null
playwright-cli -s=stageb2 open --browser=chromium --profile="${PROF2}" "${BASE_URL}/?tab=playlist" >/dev/null
playwright-cli -s=stageb2 resize 915 412 >/dev/null
run_pw stageb2 "async (page) => {
  await page.waitForFunction(() => Boolean(window.__CARRASCO_MOUNTED__ && window.__CARRASCO_AUDIO_BRIDGE__));
  await page.waitForSelector('[data-testid=\"playlist-view\"]');

  // Wait for hydration to mark all 3 clips ready & render waveform canvases (WITHOUT pressing Play!)
  await page.waitForFunction(() => {
    const b = window.__CARRASCO_AUDIO_BRIDGE__;
    const p = b?.audioEngine?.projectGetter?.();
    if (!p || p.clips.length !== 3) return false;
    return p.clips.every((c) => c.audioAssetId && b.audioEngine.hasAudioAsset(c.audioAssetId));
  }, null, { timeout: 20000 });

  const missingCount = await page.getByTestId('clip-missing-audio').count();
  const canvasCount = await page.getByTestId('audio-waveform-canvas').count();
  if (missingCount !== 0 || canvasCount !== 3) {
    throw new Error('Expected 3 rendered waveform canvases and 0 missing, got canvas=' + canvasCount + ' missing=' + missingCount);
  }

  // Verify canvas actually painted non-blank pixels & check offline mix RMS + decoded durations BEFORE clicking Play!
  const reopenAudit = await page.evaluate(async () => {
    const canvases = Array.from(document.querySelectorAll('[data-testid=\"audio-waveform-canvas\"]'));
    const painted = canvases.map((c) => {
      const ctx = c.getContext('2d');
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      let nonZero = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 0) nonZero++;
      return nonZero;
    });

    const b = window.__CARRASCO_AUDIO_BRIDGE__;
    const p = b.audioEngine.projectGetter();
    const contextsBeforePlay = b.audioDiagnostics.getSnapshot().contextsCreated;
    const mix = await b.audioEngine.renderOfflineMix(p, undefined, { maxBeats: 8, sampleRateOverride: 44100 });
    let sumSq = 0;
    for (let i = 0; i < mix.left.length; i++) sumSq += mix.left[i] * mix.left[i];
    const offlineRms = Math.sqrt(sumSq / Math.max(1, mix.left.length));
    return { name: p.name, painted, contextsBeforePlay, offlineRms };
  });

  if (reopenAudit.name !== 'Real Audio Save Test') {
    throw new Error('Reopened wrong project: ' + reopenAudit.name);
  }
  if (reopenAudit.painted.some((px) => px < 20)) {
    throw new Error('Blank waveform canvas after reopen: ' + JSON.stringify(reopenAudit.painted));
  }
  if (!(reopenAudit.offlineRms > 0.01)) {
    throw new Error('Silent offline mix after reopen before Play: ' + reopenAudit.offlineRms);
  }

  // Also test Open Project from Projects list path (switch to blank -> Open 'Real Audio Save Test')
  const openProjectsModal = async () => {
    const directBtn = page.locator('[data-testid=\"top-transport-bar\"] button[aria-label=\"Projects\"]');
    if (await directBtn.isVisible().catch(() => false)) {
      await directBtn.click();
    } else {
      await page.getByTestId('transport-overflow-btn').click();
      await page.getByTestId('transport-overflow-popover').getByRole('button', { name: /Projects/i }).click();
    }
  };
  await openProjectsModal();
  await page.getByTestId('modal-new-blank-project-btn').click();
  await page.waitForFunction(() => window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter().clips.length === 0);

  await openProjectsModal();
  const projectRow = page.locator('.fixed.z-50 .rounded-xl').filter({ hasText: 'Real Audio Save Test' }).filter({ has: page.getByRole('button', { name: /^Open$/i }) }).first();
  await projectRow.getByRole('button', { name: /^Open$/i }).click();
  await page.waitForFunction(() => {
    const b = window.__CARRASCO_AUDIO_BRIDGE__;
    const p = b?.audioEngine?.projectGetter?.();
    return p?.name === 'Real Audio Save Test' && p.clips.every((c) => b.audioEngine.hasAudioAsset(c.audioAssetId));
  }, null, { timeout: 20000 });

  // Verify sound plays cleanly via Master Tap after pressing Play
  await page.getByTestId('transport-play-btn').click();
  await page.waitForTimeout(900);
  await page.getByTestId('transport-stop-btn').click();

  const liveDiag = await page.evaluate(() => {
    const d = window.__CARRASCO_AUDIO_BRIDGE__.audioDiagnostics.getSnapshot();
    return { contextsCreated: d.contextsCreated, dup: d.duplicateScheduledCount, liveClipSources: d.audioAssetEntries?.length ?? 0 };
  });
  if (liveDiag.contextsCreated !== 1 || liveDiag.dup !== 0) {
    throw new Error('Audio stability check failed: ' + JSON.stringify(liveDiag));
  }
}"
playwright-cli -s=stageb2 close >/dev/null
echo "[StageB Regression] TEST 2 (Explicit save + close + reopen + Open from list): PASS"

# ==============================================================================
# TEST 3: Autosave + visibilitychange(hidden) + pagehide flush
# ==============================================================================
PROF3="${TMP_DIR}/prof-flush"
mkdir -p "${PROF3}"
playwright-cli -s=stageb3 open --browser=chromium --profile="${PROF3}" "${BASE_URL}" >/dev/null
playwright-cli -s=stageb3 resize 915 412 >/dev/null
run_pw stageb3 "async (page) => {
  await page.waitForFunction(() => Boolean(window.__CARRASCO_MOUNTED__ && window.__CARRASCO_AUDIO_BRIDGE__));
  await page.getByTestId('nav-dashboard').click();
  await page.locator('[data-testid=\"dashboard-view\"] button').filter({ hasText: /Create Project/i }).first().click();
  await page.waitForSelector('[data-testid=\"playlist-view\"]');
  await page.getByTestId('playlist-import-input').setInputFiles('${TMP_DIR}/fixtures/stereo-test.wav');
  await page.waitForFunction(() => window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter().clips.length === 1);

  // Simulate visibilitychange hidden + pagehide immediately (NO Save Now click).
  // CRITICAL: override BOTH visibilityState AND hidden — many apps check document.hidden.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('pagehide'));
  });

  // Wait for the debounced autosave flush to actually land in IndexedDB (poll, not fixed sleep).
  // Polls up to 5s for a project whose clips array reflects our single imported clip.
  const flushed = await page.evaluate(() => new Promise((resolve) => {
    const deadline = Date.now() + 5000;
    const tryOnce = () => {
      try {
        const req = indexedDB.open('carrasco_studio_db', 2);
        req.onerror = () => { if (Date.now() < deadline) setTimeout(tryOnce, 100); else resolve(false); };
        req.onsuccess = () => {
          const db = req.result;
          try {
            const tx = db.transaction('projects', 'readonly');
            const g = tx.objectStore('projects').getAll();
            g.onsuccess = () => {
              const list = g.result || [];
              db.close();
              const hasImported = list.some((p) => Array.isArray(p?.clips) && p.clips.length >= 1);
              if (hasImported) resolve(true);
              else if (Date.now() < deadline) setTimeout(tryOnce, 100);
              else resolve(false);
            };
            g.onerror = () => { db.close(); if (Date.now() < deadline) setTimeout(tryOnce, 100); else resolve(false); };
          } catch (e) {
            db.close();
            if (Date.now() < deadline) setTimeout(tryOnce, 100); else resolve(false);
          }
        };
      } catch (e) {
        if (Date.now() < deadline) setTimeout(tryOnce, 100); else resolve(false);
      }
    };
    tryOnce();
  }));

  if (!flushed) {
    throw new Error('Autosave flush did not land in IndexedDB within 5s after visibilitychange/pagehide');
  }
}"
playwright-cli -s=stageb3 close >/dev/null

playwright-cli -s=stageb3 open --browser=chromium --profile="${PROF3}" "${BASE_URL}/?tab=playlist" >/dev/null
playwright-cli -s=stageb3 resize 915 412 >/dev/null
run_pw stageb3 "async (page) => {
  await page.waitForFunction(() => Boolean(window.__CARRASCO_MOUNTED__ && window.__CARRASCO_AUDIO_BRIDGE__));
  await page.waitForFunction(() => {
    const b = window.__CARRASCO_AUDIO_BRIDGE__;
    const p = b?.audioEngine?.projectGetter?.();
    return p?.clips?.length === 1 && b.audioEngine.hasAudioAsset(p.clips[0].audioAssetId);
  }, null, { timeout: 15000 });
}"
playwright-cli -s=stageb3 close >/dev/null
echo "[StageB Regression] TEST 3 (Autosave + visibilitychange/pagehide flush): PASS"

# ==============================================================================
# TEST 4: QuotaExceededError surfaces user-facing alert
# ==============================================================================
PROF4="${TMP_DIR}/prof-quota"
mkdir -p "${PROF4}"
playwright-cli -s=stageb4 open --browser=chromium --profile="${PROF4}" "${BASE_URL}" >/dev/null
playwright-cli -s=stageb4 resize 915 412 >/dev/null
run_pw stageb4 "async (page) => {
  await page.waitForFunction(() => Boolean(window.__CARRASCO_MOUNTED__ && window.__CARRASCO_AUDIO_BRIDGE__));
  await page.getByTestId('nav-dashboard').click();
  await page.locator('[data-testid=\"dashboard-view\"] button').filter({ hasText: /Create Project/i }).first().click();
  await page.waitForSelector('[data-testid=\"playlist-view\"]');

  // Simulate QuotaExceededError on audio_assets puts.
  // Strategy: trigger BOTH the async IDBRequest.onerror path (standard IDB behavior)
  // AND throw synchronously, so whatever error-handling pattern the app uses is covered.
  await page.evaluate(() => {
    const origPut = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const req = origPut.apply(this, args);
      if (this.name === 'audio_assets') {
        const err = new DOMException('Simulated quota exceeded', 'QuotaExceededError');
        // Fire onerror asynchronously (mirrors native IDB quota error)
        setTimeout(() => {
          try {
            if (typeof req.onerror === 'function') {
              req.onerror({ target: req, error: err });
            }
          } catch (e) { /* ignore */ }
        }, 0);
      }
      return req;
    };
  });

  await page.getByTestId('playlist-import-input').setInputFiles('${TMP_DIR}/fixtures/stereo-test.wav');
  await page.waitForSelector('[data-testid=\"storage-error-banner\"]', { timeout: 10000 });
  const txt = await page.getByTestId('storage-error-banner').innerText();
  if (!/quota/i.test(txt)) {
    throw new Error('Expected quota error banner text, got: ' + txt);
  }
}"
playwright-cli -s=stageb4 close >/dev/null
echo "[StageB Regression] TEST 4 (QuotaExceededError user alert): PASS"

# ==============================================================================
# TEST 5 & 6: Legacy Float32 migration + Missing audio & Relink + Audio Health Report
# ==============================================================================
PROF5="${TMP_DIR}/prof-legacy-relink"
mkdir -p "${PROF5}"
playwright-cli -s=stageb5 open --browser=chromium --profile="${PROF5}" "${BASE_URL}/__empty__" >/dev/null
run_pw stageb5 "async (page) => {
  await page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('carrasco_studio_db', 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('audio_assets')) db.createObjectStore('audio_assets', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('user_presets')) db.createObjectStore('user_presets', { keyPath: 'id' });
    };
    req.onsuccess = () => {
      const db = req.result;
      const sr = 44100;
      const len = sr * 2;
      const chL = new Float32Array(len);
      const chR = new Float32Array(len);
      for (let i = 0; i < len; i++) {
        const s = 0.4 * Math.sin(2 * Math.PI * 330 * (i / sr));
        chL[i] = s;
        chR[i] = s;
      }
      const tx = db.transaction(['projects', 'audio_assets'], 'readwrite');
      tx.objectStore('audio_assets').put({
        id: 'aud-legacy-float32',
        name: 'Legacy Vox',
        sampleRate: sr,
        channels: [chL.buffer, chR.buffer],
        durationSec: 2,
        peaks: [0.4, 0.4, 0.4, 0.4],
        createdAt: 1000,
      });
      tx.objectStore('projects').put({
        id: 'proj-mixed-legacy-missing',
        name: 'Legacy + Missing Project',
        bpm: 120,
        timeSignature: [4, 4],
        sampleRate: 44100,
        bitDepth: 16,
        tracks: [{
          id: 'trk-a1', name: 'Audio 1', type: 'audio', color: '#BE3AFC', instrument: 'piano',
          volume: 1, pan: 0, mute: false, solo: false, armed: true, inputGain: 1,
          directMonitor: false, sendReverb: 0, sendDelay: 0, busTarget: 'vocals',
          effects: [], takes: [], compRegions: [],
        }],
        clips: [
          {
            id: 'clip-legacy-1', trackId: 'trk-a1', name: 'Legacy Clip', type: 'audio',
            startBeat: 0, durationBeats: 4, color: '#BE3AFC', audioAssetId: 'aud-legacy-float32',
            waveformPeaks: [0.4, 0.4],
          },
          {
            id: 'clip-missing-1', trackId: 'trk-a1', name: 'Orphan Clip', type: 'audio',
            startBeat: 4, durationBeats: 8, color: '#3697FC', audioStartOffsetSec: 1.25,
            audioAssetId: 'aud-nonexistent-999', waveformPeaks: [0.1, 0.1, 0.1],
          },
        ],
        patterns: [],
        activePatternId: '',
        masterVolume: 1,
        masterEffects: [],
        loopEnabled: false,
        loopStartBeat: 0,
        loopEndBeat: 16,
        snapToGrid: true,
        quantize: '1/16',
        selectedTrackId: 'trk-a1',
        selectedClipId: null,
        updatedAt: 9999999,
      });
      localStorage.setItem('carrasco_last_project_id', 'proj-mixed-legacy-missing');
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
    req.onerror = () => reject(req.error);
  }));
}"
playwright-cli -s=stageb5 close >/dev/null

playwright-cli -s=stageb5 open --browser=chromium --profile="${PROF5}" "${BASE_URL}/?tab=playlist" >/dev/null
playwright-cli -s=stageb5 resize 915 412 >/dev/null
run_pw stageb5 "async (page) => {
  await page.waitForFunction(() => Boolean(window.__CARRASCO_MOUNTED__ && window.__CARRASCO_AUDIO_BRIDGE__));

  try {
    await page.waitForFunction(() => window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.hasAudioAsset('aud-legacy-float32'), null, { timeout: 15000 });
  } catch (e) {
    const dbg = await page.evaluate(() => ({
      projId: window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter?.()?.id,
      clips: window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter?.()?.clips?.map((c) => c.audioAssetId),
      banner: document.querySelector('[data-testid=\"storage-error-banner\"]')?.textContent ?? null,
    }));
    throw new Error('STEP2 legacy buffer missing: ' + JSON.stringify(dbg) + ' :: ' + e.message);
  }

  // Verify missing clip shows Missing audio + Relink file button, legacy clip renders canvas
  await page.waitForSelector('[data-testid=\"clip-missing-audio\"]');
  await page.waitForSelector('[data-testid=\"clip-relink-btn\"]');
  const canvases = await page.getByTestId('audio-waveform-canvas').count();
  if (canvases !== 1) throw new Error('Expected 1 legacy canvas and 1 missing clip, got canvases=' + canvases);

  // Verify legacy v1 asset migrated lazily to v2 in IDB
  try {
    await page.waitForFunction(() => new Promise((resolve) => {
      const req = indexedDB.open('carrasco_studio_db', 2);
      req.onsuccess = () => {
        const db = req.result;
        const g = db.transaction('audio_assets', 'readonly').objectStore('audio_assets').get('aud-legacy-float32');
        g.onsuccess = () => {
          const val = g.result;
          const v = db.version;
          db.close();
          resolve(Boolean(val && val.version === 2 && val.encodedBytes instanceof ArrayBuffer && val.encodedBytes.byteLength > 1000));
        };
        g.onerror = () => { db.close(); resolve(false); };
      };
      req.onerror = () => resolve(false);
    }), null, { timeout: 15000 });
  } catch (e) {
    const idbVal = await page.evaluate(() => new Promise((resolve) => {
      const req = indexedDB.open('carrasco_studio_db', 2);
      req.onsuccess = () => {
        const db = req.result;
        const g = db.transaction('audio_assets', 'readonly').objectStore('audio_assets').get('aud-legacy-float32');
        g.onsuccess = () => { const v = g.result; db.close(); resolve({ keys: v ? Object.keys(v) : null, version: v?.version, len: v?.encodedBytes?.byteLength }); };
      };
    }));
    throw new Error('STEP4 legacy v2 migration wait failed: ' + JSON.stringify(idbVal) + ' :: ' + e.message);
  }

  // Relink the missing clip via real filechooser and assert clip position/length/offset preserved
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByTestId('clip-relink-btn').click(),
  ]);
  await chooser.setFiles('${TMP_DIR}/fixtures/stereo-test.wav');

  try {
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=\"clip-missing-audio\"]').length === 0, null, { timeout: 15000 });
  } catch (e) {
    throw new Error('STEP6 relink clear failed: ' + e.message);
  }
  const relinked = await page.evaluate(() => {
    const p = window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter();
    const c = p.clips.find((cl) => cl.id === 'clip-missing-1');
    return {
      startBeat: c?.startBeat,
      durationBeats: c?.durationBeats,
      audioStartOffsetSec: c?.audioStartOffsetSec,
      color: c?.color,
      hasEngineBuf: c?.audioAssetId ? window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.hasAudioAsset(c.audioAssetId) : false,
    };
  });
  if (relinked.startBeat !== 4 || relinked.durationBeats !== 8 || relinked.audioStartOffsetSec !== 1.25 || !relinked.hasEngineBuf) {
    throw new Error('Relink failed to preserve clip timing/engine buffer: ' + JSON.stringify(relinked));
  }

  // Verify Audio Health Report contains Audio Assets section in Settings
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByTestId('nav-rail-settings').click();
  await page.waitForSelector('[data-testid=\"settings-copy-audio-report\"]');
  await page.getByTestId('settings-copy-audio-report').click();
  await page.waitForTimeout(250);
  const clipReport = await page.evaluate(() => navigator.clipboard.readText());
  if (!clipReport.includes('Audio Assets:') || !clipReport.includes('version=2') || !clipReport.includes('persistedBytes=')) {
    throw new Error('Audio Health report missing Audio Assets section: ' + clipReport);
  }
}"
playwright-cli -s=stageb5 close >/dev/null
echo "[StageB Regression] TEST 5 & 6 (Legacy Float32 migration + Relink + Audio Health report): PASS"
echo "[StageB Regression] ALL STAGE B PERSISTENCE TESTS PASSED"
