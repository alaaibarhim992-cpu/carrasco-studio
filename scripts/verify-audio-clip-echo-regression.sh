#!/usr/bin/env bash
set -euo pipefail

# CARRASCO STUDIO — Permanent Audio Clip Screen-Switch Echo Regression Test
# Generates real WAV/MP3 fixtures, imports them via real UI file input into the
# production preview build, and validates under 1x/4x/6x CPU + 400ms main-thread
# stalls across all screens (desktop, Android landscape, Android portrait),
# themes, and Arabic RTL / English LTR that imported audio clips never stack
# or echo across screen switches.

PORT="${CARRASCO_TEST_PORT:-4173}"
LOG_FILE="/tmp/carrasco-echo-reg-preview-${PORT}.log"
FIXTURE_DIR="/tmp/carrasco-echo-reg-fixtures-$$"
mkdir -p "${FIXTURE_DIR}"

cleanup() {
  playwright-cli close >/dev/null 2>&1 || true
  if [ -n "${PREVIEW_PID:-}" ]; then
    kill "${PREVIEW_PID}" >/dev/null 2>&1 || true
  fi
  rm -rf "${FIXTURE_DIR}" "${LOG_FILE}" >/dev/null 2>&1 || true
}
trap cleanup EXIT

# 1. Generate real audio fixtures (30s click WAV, ~1MB MP3, 4-min 160kbps MP3, 10s stereo WAV)
node -e '
const fs = require("fs");
const path = require("path");
const dir = process.argv[1];

function writeWav(filePath, sampleRate, left, right) {
  const numFrames = left.length;
  const buf = Buffer.alloc(44 + numFrames * 4);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + numFrames * 4, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(numFrames * 4, 40);
  let off = 44;
  for (let i = 0; i < numFrames; i++) {
    const l = Math.max(-1, Math.min(1, left[i]));
    const r = Math.max(-1, Math.min(1, right[i]));
    buf.writeInt16LE(Math.round(l * 32767), off);
    buf.writeInt16LE(Math.round(r * 32767), off + 2);
    off += 4;
  }
  fs.writeFileSync(filePath, buf);
}

const sr = 48000;
// 30s sharp 12ms pulse every 500ms
{
  const dur = 30;
  const n = sr * dur;
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  for (let ms = 100; ms < dur * 1000 - 50; ms += 500) {
    const start = Math.floor((ms / 1000) * sr);
    const len = Math.floor(0.012 * sr);
    for (let k = 0; k < len; k++) {
      const env = Math.exp((-k / len) * 4.5);
      const s = 0.68 * env * Math.sin(2 * Math.PI * 1100 * (k / sr));
      L[start + k] += s;
      R[start + k] += s;
    }
  }
  writeWav(path.join(dir, "click-30s.wav"), sr, L, R);
}

// 10s asymmetric stereo WAV
{
  const dur = 10;
  const n = sr * dur;
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  for (let ms = 100; ms < dur * 1000 - 50; ms += 500) {
    const start = Math.floor((ms / 1000) * sr);
    const len = Math.floor(0.015 * sr);
    for (let k = 0; k < len; k++) {
      const env = Math.exp((-k / len) * 4.5);
      L[start + k] += 0.65 * env * Math.sin(2 * Math.PI * 880 * (k / sr));
      R[start + k] += 0.35 * env * Math.sin(2 * Math.PI * 1320 * (k / sr));
    }
  }
  writeWav(path.join(dir, "stereo-test.wav"), sr, L, R);
}

// 52s source WAV -> ~1MB 160kbps MP3, and 240s source WAV -> 4-min 160kbps MP3
for (const [name, dur] of [["raw-52s.wav", 52], ["raw-240s.wav", 240]]) {
  const n = sr * dur;
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  for (let ms = 0; ms < dur * 1000 - 50; ms += 500) {
    const start = Math.floor((ms / 1000) * sr);
    const len = Math.floor(0.025 * sr);
    for (let k = 0; k < len && start + k < n; k++) {
      const env = Math.exp((-k / len) * 3.5);
      const s = 0.55 * env * Math.sin(2 * Math.PI * 520 * (k / sr));
      L[start + k] += s;
      R[start + k] += s;
    }
  }
  writeWav(path.join(dir, name), sr, L, R);
}
' "${FIXTURE_DIR}"

ffmpeg -y -v error -i "${FIXTURE_DIR}/raw-52s.wav" -c:a libmp3lame -b:a 160k "${FIXTURE_DIR}/beat-1mb.mp3"
ffmpeg -y -v error -i "${FIXTURE_DIR}/raw-240s.wav" -c:a libmp3lame -b:a 160k "${FIXTURE_DIR}/track-4min.mp3"
rm -f "${FIXTURE_DIR}/raw-52s.wav" "${FIXTURE_DIR}/raw-240s.wav"

# 2. Launch production Vite preview server
npx vite preview --port "${PORT}" --strictPort >"${LOG_FILE}" 2>&1 &
PREVIEW_PID=$!

for _ in $(seq 1 40); do
  if curl -sf "http://localhost:${PORT}" >/dev/null; then
    break
  fi
  sleep 0.25
done

playwright-cli open --browser=chromium "http://localhost:${PORT}" >/dev/null
playwright-cli resize 1280 1024 >/dev/null

# 3. Execute full browser verification with real audio fixtures, taps, CDP CPU throttling & stalls
RUN_OUT="${FIXTURE_DIR}/pw-out.txt"
if ! playwright-cli run-code "async (page) => {
  await page.waitForFunction(() => Boolean(window.__CARRASCO_MOUNTED__ && window.__CARRASCO_AUDIO_BRIDGE__));
  const fixtureDir = '${FIXTURE_DIR}';

  const consoleErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => consoleErrors.push(String(e)));

  // Install non-invasive WebAudio source & graph telemetry BEFORE touching transport
  await page.evaluate(() => {
    window.__CARRASCO_AUDIO_DEBUG__ = true;
    const bridge = window.__CARRASCO_AUDIO_BRIDGE__;
    bridge.audioDiagnostics.setEnabled(true);
    bridge.audioDiagnostics.resetCounters(true);

    const nodeIdMap = new WeakMap();
    let nextId = 1;
    function getNodeId(node) {
      if (!node || typeof node !== 'object') return 'unknown';
      let id = nodeIdMap.get(node);
      if (!id) {
        id = (node.constructor && node.constructor.name ? node.constructor.name : 'AudioNode') + '#' + (nextId++);
        nodeIdMap.set(node, id);
      }
      return id;
    }

    const edges = new Map(); // srcId -> Set<dstId>
    const origConnect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function(dest, ...rest) {
      try {
        if (dest && typeof dest === 'object' && 'context' in dest) {
          const sId = getNodeId(this);
          const dId = getNodeId(dest);
          if (!edges.has(sId)) edges.set(sId, new Set());
          edges.get(sId).add(dId);
        }
      } catch {}
      return origConnect.apply(this, [dest, ...rest]);
    };
    const origDisconnect = AudioNode.prototype.disconnect;
    AudioNode.prototype.disconnect = function(dest, ...rest) {
      try {
        const sId = getNodeId(this);
        if (dest && typeof dest === 'object' && 'context' in dest) {
          const set = edges.get(sId);
          if (set) set.delete(getNodeId(dest));
        } else if (dest === undefined) {
          edges.delete(sId);
        }
      } catch {}
      return origDisconnect.apply(this, [dest, ...rest]);
    };

    const liveSources = new Set();
    const origStart = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function(...args) {
      const id = getNodeId(this);
      const dur = this.buffer ? this.buffer.duration : 0;
      const isLongClip = dur >= 5;
      const info = { id, dur, isLongClip, ended: false };
      if (isLongClip) liveSources.add(info);
      this.addEventListener('ended', () => {
        info.ended = true;
        liveSources.delete(info);
      }, { once: true });
      return origStart.apply(this, args);
    };
    const origStop = AudioBufferSourceNode.prototype.stop;
    AudioBufferSourceNode.prototype.stop = function(...args) {
      return origStop.apply(this, args);
    };

    window.__ECHO_REG__ = {
      getLiveLongClipSources: () => Array.from(liveSources).filter(s => !s.ended),
      getEdgeCount: () => {
        let total = 0;
        edges.forEach((s) => { total += s.size; });
        return total;
      },
      computeTapMetrics: (tap, offlineEnv) => {
        const l = tap.left;
        const sr = tap.sampleRate || 48000;
        let sumSq = 0, peak = 0;
        for (let i = 0; i < l.length; i++) {
          const v = l[i];
          sumSq += v * v;
          const a = Math.abs(v);
          if (a > peak) peak = a;
        }
        const rms = Math.sqrt(sumSq / Math.max(1, l.length));

        // Count click bursts (refractory 180ms)
        let pulses = 0;
        let lastPulse = -sr;
        const thresh = 0.08;
        for (let i = 0; i < l.length; i++) {
          if (Math.abs(l[i]) > thresh && i - lastPulse > Math.floor(0.18 * sr)) {
            pulses++;
            lastPulse = i;
          }
        }

        // Echo slapback autocorrelation over lags 25ms..420ms (outside 12ms pulse width, below 500ms pulse period)
        const minLag = Math.floor(0.025 * sr);
        const maxLag = Math.min(l.length - 1, Math.floor(0.420 * sr));
        let maxEchoRatio = 0;
        let maxEchoLagMs = 0;
        const e0 = Math.max(1e-9, sumSq);
        for (let lag = minLag; lag <= maxLag; lag += 4) {
          let cross = 0;
          for (let i = 0; i < l.length - lag; i += 4) {
            cross += Math.abs(l[i] * l[i + lag]);
          }
          const ratio = cross / (e0 / 4);
          if (ratio > maxEchoRatio) {
            maxEchoRatio = ratio;
            maxEchoLagMs = Math.round((lag / sr) * 1000);
          }
        }

        // Cross-correlate 20ms RMS envelope against offline reference mix envelope
        const binSize = Math.max(1, Math.floor(0.02 * sr));
        const numBins = Math.floor(l.length / binSize);
        const env = new Float32Array(numBins);
        for (let b = 0; b < numBins; b++) {
          let s = 0;
          const base = b * binSize;
          for (let j = 0; j < binSize; j++) s += l[base + j] * l[base + j];
          env[b] = Math.sqrt(s / binSize);
        }
        let maxCorr = 0;
        if (offlineEnv && offlineEnv.length >= numBins && numBins > 20) {
          const maxShift = Math.max(1, offlineEnv.length - numBins);
          let normEnv = 0;
          for (let b = 0; b < numBins; b++) normEnv += env[b] * env[b];
          normEnv = Math.sqrt(Math.max(1e-12, normEnv));
          for (let sh = 0; sh < maxShift; sh++) {
            let dot = 0, normRef = 0;
            for (let b = 0; b < numBins; b++) {
              const r = offlineEnv[sh + b];
              dot += env[b] * r;
              normRef += r * r;
            }
            const corr = dot / (normEnv * Math.sqrt(Math.max(1e-12, normRef)));
            if (corr > maxCorr) maxCorr = corr;
          }
        }

        return {
          sampleRate: sr,
          samples: l.length,
          rms: Number(rms.toFixed(5)),
          peak: Number(peak.toFixed(5)),
          pulses,
          maxEchoRatio: Number(maxEchoRatio.toFixed(4)),
          maxEchoLagMs,
          maxEnvelopeCorr: Number(maxCorr.toFixed(4)),
        };
      },
      buildOfflineEnv: (buf, tapSr) => {
        const l = buf.left;
        const binSize = Math.max(1, Math.floor(0.02 * (buf.sampleRate || tapSr)));
        const n = Math.floor(l.length / binSize);
        const env = new Float32Array(n);
        for (let b = 0; b < n; b++) {
          let s = 0;
          const base = b * binSize;
          for (let j = 0; j < binSize; j++) s += l[base + j] * l[base + j];
          env[b] = Math.sqrt(s / binSize);
        }
        return env;
      }
    };
  });

  // Helper: navigate tab regardless of desktop rail or portrait overflow menu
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
    const moreBtn = page.locator('nav[aria-label=\"Mobile Studio Navigation\"] button').last();
    await moreBtn.click();
    await page.getByTestId('more-menu-item-' + tab).click();
  }

  async function measureTap(ms, offlineEnv) {
    await page.evaluate(() => window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.startMasterTap());
    await page.waitForTimeout(ms);
    return await page.evaluate((envArr) => {
      const tap = window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.stopMasterTap();
      const env = envArr ? new Float32Array(envArr) : null;
      return window.__ECHO_REG__.computeTapMetrics(tap, env);
    }, offlineEnv ? Array.from(offlineEnv) : null);
  }

  // Navigate to Home Dashboard & create blank project -> opens Playlist
  await gotoTab('dashboard');
  await page.locator('[data-testid=\"dashboard-view\"] button').filter({ hasText: /Create Project|إنشاء مشروع جديد/i }).first().click();
  await page.waitForSelector('[data-testid=\"playlist-view\"]');
  await page.waitForTimeout(150);

  // Import real 30s click WAV onto Track 1 (\"Audio 1\")
  await page.getByTestId('playlist-import-input').setInputFiles(fixtureDir + '/click-30s.wav');
  await page.waitForFunction(() => {
    const b = window.__CARRASCO_AUDIO_BRIDGE__;
    const p = b.audioEngine.projectGetter && b.audioEngine.projectGetter();
    return Boolean(p && p.clips.length === 1 && b.audioEngine.audioBuffers && b.audioEngine.audioBuffers.get(p.clips[0].audioAssetId));
  });

  // Ensure loop is OFF so 30s click clip plays cleanly without wrap interference
  const loopState = await page.evaluate(() => window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter().loopEnabled);
  if (loopState) {
    await page.getByTestId('transport-loop-btn').click();
    await page.waitForTimeout(100);
  }

  // Compute offline mix envelope once at 1x CPU
  const offlineEnvArr = await page.evaluate(async () => {
    const b = window.__CARRASCO_AUDIO_BRIDGE__;
    const proj = b.audioEngine.projectGetter();
    const mix = await b.audioEngine.renderOfflineMix(proj);
    const ctxSr = (b.audioEngine.ctx && b.audioEngine.ctx.sampleRate) || mix.sampleRate;
    return Array.from(window.__ECHO_REG__.buildOfflineEnv(mix, ctxSr));
  });

  const cdp = await page.context().newCDPSession(page);

  // --- SCENARIO 1: 1x CPU Natural across trigger switches ---
  await page.getByTestId('transport-play-btn').click();
  await page.waitForTimeout(250);
  const s1Before = await measureTap(3200, offlineEnvArr);
  const s1SnapBefore = await page.evaluate(() => ({
    diag: window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.getDiagnosticsSnapshot(),
    webAudioLive: window.__ECHO_REG__.getLiveLongClipSources().length,
  }));

  let instHeaderText = '';
  for (const tab of ['instruments', 'playlist', 'vocals', 'playlist', 'sequencer', 'playlist', 'mastering', 'playlist']) {
    await gotoTab(tab);
    await page.waitForTimeout(140);
    if (tab === 'instruments' && !instHeaderText) {
      instHeaderText = await page.locator('[data-testid=\"instruments-view\"]').innerText().catch(() => '');
    }
  }
  const s1After = await measureTap(3200, offlineEnvArr);
  const s1SnapAfter = await page.evaluate(() => ({
    diag: window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.getDiagnosticsSnapshot(),
    webAudioLive: window.__ECHO_REG__.getLiveLongClipSources().length,
    playheadBeat: window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.getPlayheadBeat(),
    clips: window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter().clips.map(c => ({ id: c.id, start: c.startBeat, dur: c.durationBeats })),
    bufDur: window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.audioBuffers.get(window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter().clips[0]?.audioAssetId)?.duration,
  }));
  if (s1SnapBefore.diag.liveClipSourcesTotal !== 1 || s1SnapAfter.diag.liveClipSourcesTotal !== 1) {
    throw new Error('Scenario 1 fail-fast: before=' + s1SnapBefore.diag.liveClipSourcesTotal + ' after=' + s1SnapAfter.diag.liveClipSourcesTotal + ' s1Before=' + JSON.stringify(s1Before) + ' s1After=' + JSON.stringify(s1After) + ' snapAfter=' + JSON.stringify(s1SnapAfter));
  }
  await page.getByTestId('transport-stop-btn').click();
  await page.waitForTimeout(150);

  // --- SCENARIO 2: 4x CPU + 400ms mount stalls across 10+ trigger switches ---
  await page.getByTestId('transport-play-btn').click();
  await page.waitForTimeout(200);
  const s2Before = await measureTap(2500, offlineEnvArr);
  const s2EdgesBefore = await page.evaluate(() => window.__ECHO_REG__.getEdgeCount());

  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const triggerCycle = [
    'instruments', 'playlist', 'vocals', 'playlist', 'sequencer', 'playlist', 'mastering', 'playlist',
    'instruments', 'vocals', 'playlist'
  ];
  const liveDuringStalls = [];
  for (const tab of triggerCycle) {
    await gotoTab(tab);
    await page.evaluate(() => { const end = performance.now() + 400; while (performance.now() < end) {} });
    await page.waitForTimeout(80);
    const stats = await page.evaluate(() => ({
      engineClips: window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.getDiagnosticsSnapshot().liveClipSourcesTotal,
      webAudioClips: window.__ECHO_REG__.getLiveLongClipSources().length,
    }));
    liveDuringStalls.push({ tab, ...stats });
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const s2After = await measureTap(2500, offlineEnvArr);
  const s2SnapAfter = await page.evaluate(() => ({
    diag: window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.getDiagnosticsSnapshot(),
    webAudioLive: window.__ECHO_REG__.getLiveLongClipSources().length,
    edgesAfter: window.__ECHO_REG__.getEdgeCount(),
    playheadBeat: window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.getPlayheadBeat(),
  }));

  // Tour ALL remaining screens across Android Landscape (800x360) and Portrait (360x800) while still playing
  await page.setViewportSize({ width: 800, height: 360 });
  await page.waitForTimeout(120);
  for (const tab of ['pianoroll', 'mixer', 'effects', 'library', 'settings']) {
    await gotoTab(tab);
    await page.evaluate(() => { const end = performance.now() + 200; while (performance.now() < end) {} });
    await page.waitForTimeout(80);
  }
  await page.setViewportSize({ width: 360, height: 800 });
  await page.evaluate(() => window.dispatchEvent(new Event('resize')));
  await page.waitForSelector('nav[aria-label=\"Mobile Studio Navigation\"]', { timeout: 5000 });
  const gate = page.getByTestId('landscape-gate-overlay');
  if (await gate.isVisible().catch(() => false)) {
    await page.getByTestId('allow-portrait-modal-btn').click();
    await gate.waitFor({ state: 'detached', timeout: 3000 }).catch(() => undefined);
  }
  for (const tab of ['ai-assistant', 'ai-beatmaker', 'ai-audio-tools', 'dashboard', 'playlist']) {
    await gotoTab(tab);
    await page.waitForTimeout(100);
  }
  await page.setViewportSize({ width: 1280, height: 1024 });
  await page.waitForTimeout(150);

  await page.getByTestId('transport-stop-btn').click();
  await page.waitForTimeout(150);
  const s2AfterStop = await page.evaluate(() => ({
    engineClips: window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.getDiagnosticsSnapshot().liveClipSourcesTotal,
    webAudioClips: window.__ECHO_REG__.getLiveLongClipSources().length,
  }));

  // --- SCENARIO 3: 6x CPU + 450ms Stalls on click-30s ---
  await page.getByTestId('transport-play-btn').click();
  await page.waitForTimeout(250);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  for (const tab of ['instruments', 'vocals', 'sequencer', 'mastering', 'playlist']) {
    await gotoTab(tab);
    await page.evaluate(() => { const end = performance.now() + 450; while (performance.now() < end) {} });
    await page.waitForTimeout(120);
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const s3After = await measureTap(3000, offlineEnvArr);
  const s3Snap = await page.evaluate(() => ({
    diag: window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.getDiagnosticsSnapshot(),
    webAudioLive: window.__ECHO_REG__.getLiveLongClipSources().length,
  }));
  await page.getByTestId('transport-stop-btn').click();
  await page.waitForTimeout(150);

  // --- SCENARIO 4: Real MP3 (~1MB), 4-min MP3 (160kbps), and Stereo WAV at 6x CPU + 400ms stalls ---
  await gotoTab('dashboard');
  await page.locator('[data-testid=\"dashboard-view\"] button').filter({ hasText: /Create Project|إنشاء مشروع جديد/i }).first().click();
  await page.waitForSelector('[data-testid=\"playlist-view\"]');
  await page.waitForTimeout(150);
  const audioTrackBtn = page.locator('[data-testid=\"playlist-view\"] button').filter({ hasText: /^Audio$/ }).first();
  for (const fname of ['beat-1mb.mp3', 'track-4min.mp3', 'stereo-test.wav']) {
    await audioTrackBtn.click();
    await page.waitForTimeout(80);
    await page.getByTestId('playlist-import-input').setInputFiles(fixtureDir + '/' + fname);
    await page.waitForTimeout(250);
  }
  await page.waitForFunction(() => {
    const b = window.__CARRASCO_AUDIO_BRIDGE__;
    const p = b.audioEngine.projectGetter && b.audioEngine.projectGetter();
    return Boolean(p && p.clips.length === 3 && p.clips.every(c => b.audioEngine.audioBuffers.has(c.audioAssetId)));
  }, { timeout: 15000 });

  await page.getByTestId('transport-play-btn').click();
  await page.waitForTimeout(300);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  for (const tab of ['instruments', 'vocals', 'sequencer', 'mastering', 'playlist']) {
    await gotoTab(tab);
    await page.evaluate(() => { const end = performance.now() + 400; while (performance.now() < end) {} });
    await page.waitForTimeout(100);
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const s4Snap = await page.evaluate(() => {
    const b = window.__CARRASCO_AUDIO_BRIDGE__;
    const p = b.audioEngine.projectGetter();
    return {
      decodedDurations: p.clips.map(c => Number((b.audioEngine.audioBuffers.get(c.audioAssetId)?.duration || 0).toFixed(2))),
      diag: b.audioEngine.getDiagnosticsSnapshot(),
      webAudioLive: window.__ECHO_REG__.getLiveLongClipSources().length,
    };
  });
  await page.getByTestId('transport-stop-btn').click();
  await page.waitForTimeout(150);

  // --- SCENARIO 5: Midnight Trap control + Audio Health Copy Report + 3 Themes + Arabic RTL ---
  await gotoTab('dashboard');
  await page.locator('[data-testid=\"dashboard-view\"] button').filter({ hasText: /Trap · 140 BPM/ }).first().click();
  await page.waitForSelector('[data-testid=\"playlist-view\"]');
  await page.getByTestId('transport-play-btn').click();
  await page.waitForTimeout(300);
  for (const tab of ['instruments', 'vocals', 'sequencer', 'mastering', 'playlist']) {
    await gotoTab(tab);
    await page.waitForTimeout(140);
  }
  const trapClipsLive = await page.evaluate(() => window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.getDiagnosticsSnapshot().liveClipSourcesTotal);
  await page.getByTestId('transport-stop-btn').click();

  await gotoTab('settings');
  await page.waitForSelector('[data-testid=\"settings-copy-audio-report\"]');
  await page.evaluate(() => {
    window.__COPIED_REPORT__ = '';
    if (navigator.clipboard) {
      navigator.clipboard.writeText = async (txt) => { window.__COPIED_REPORT__ = txt; };
    }
  });
  await page.getByTestId('settings-copy-audio-report').click();
  await page.waitForTimeout(150);
  const reportText = await page.evaluate(() => window.__COPIED_REPORT__);

  // Check all 3 themes & RTL toggle
  for (const themeId of ['light', 'obsidian-orange', 'dark']) {
    await page.getByTestId('settings-theme-' + themeId).click();
    await page.waitForTimeout(80);
  }
  const themeAfterCycle = await page.evaluate(() => document.documentElement.dataset.theme || document.documentElement.getAttribute('data-theme'));
  await page.getByTestId('settings-toggle-lang').click();
  await page.waitForTimeout(100);
  const dirArabic = await page.locator('[data-testid=\"settings-view\"]').getAttribute('dir');
  await page.getByTestId('settings-toggle-lang').click();
  await page.waitForTimeout(100);
  const dirEnglish = await page.locator('[data-testid=\"settings-view\"]').getAttribute('dir');

  // Strict Assertions
  if (consoleErrors.length > 0) throw new Error('Console errors: ' + consoleErrors.join(' | '));
  if (s1SnapBefore.diag.liveClipSourcesTotal !== 1 || s1SnapAfter.diag.liveClipSourcesTotal !== 1) {
    const dbg = await page.evaluate(() => ({
      playhead: window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.getPlayheadBeat(),
      clips: window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter().clips.map(c => ({ id: c.id, start: c.startBeat, dur: c.durationBeats })),
      recent: window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.getDiagnosticsSnapshot().recentEvents.slice(-10),
    }));
    throw new Error('Scenario 1 liveClipSourcesTotal mismatch: before=' + s1SnapBefore.diag.liveClipSourcesTotal + ' after=' + s1SnapAfter.diag.liveClipSourcesTotal + ' s1Before=' + JSON.stringify(s1Before) + ' s1After=' + JSON.stringify(s1After) + ' dbg=' + JSON.stringify(dbg));
  }
  if (s1After.maxEchoRatio >= 0.12) throw new Error('Scenario 1 echo detected: ' + s1After.maxEchoRatio);
  if (s1After.maxEnvelopeCorr < 0.7) throw new Error('Scenario 1 low offline envelope correlation: ' + s1After.maxEnvelopeCorr);

  const maxLiveDuringStalls = Math.max(...liveDuringStalls.map(x => Math.max(x.engineClips, x.webAudioClips)));
  if (maxLiveDuringStalls > 1) throw new Error('Scenario 2 live clip sources exceeded 1 during stalls: ' + JSON.stringify(liveDuringStalls));
  if (s2SnapAfter.diag.liveClipSourcesTotal !== 1 || s2SnapAfter.webAudioLive !== 1) {
    throw new Error('Scenario 2 post-stall live sources != 1: ' + JSON.stringify(s2SnapAfter));
  }
  if (s2After.maxEchoRatio >= 0.12) throw new Error('Scenario 2 echo detected: ' + JSON.stringify(s2After));
  if (s2After.rms / Math.max(1e-6, s2Before.rms) > 1.3 || s2After.peak >= 1.0) {
    throw new Error('Scenario 2 RMS/peak anomaly: before=' + JSON.stringify(s2Before) + ' after=' + JSON.stringify(s2After));
  }
  if (s2After.maxEnvelopeCorr < 0.7) throw new Error('Scenario 2 low offline correlation: ' + s2After.maxEnvelopeCorr);
  if (s2AfterStop.engineClips !== 0 || s2AfterStop.webAudioClips !== 0) {
    throw new Error('Scenario 2 sources alive after Stop: ' + JSON.stringify(s2AfterStop));
  }

  if (s3Snap.diag.liveClipSourcesTotal !== 1 || s3Snap.webAudioLive !== 1 || s3After.maxEchoRatio >= 0.12) {
    throw new Error('Scenario 3 (6x CPU) failed: ' + JSON.stringify({ s3Snap, s3After }));
  }

  const maxPerClipS4 = Math.max(0, ...Object.values(s4Snap.diag.liveClipSourceCounts || {}));
  if (maxPerClipS4 > 1 || s4Snap.diag.liveClipSourcesTotal > 3 || s4Snap.webAudioLive > 3) {
    throw new Error('Scenario 4 (MP3 + 4min + Stereo WAV) duplicate clip sources: ' + JSON.stringify(s4Snap));
  }
  if (trapClipsLive !== 0) throw new Error('Scenario 5 Midnight Trap had live clip sources: ' + trapClipsLive);

  for (const required of ['Audio Clips: liveSourcesTotal=', 'dupClipBlocked=', 'graphPaths=', 'lagOverLookahead=', 'droppedLate=', 'Recent Events (']) {
    if (!reportText || !reportText.includes(required)) {
      throw new Error('Audio Health report missing field: ' + required + ' in:\n' + reportText);
    }
  }
  if (dirArabic !== 'rtl' || dirEnglish !== 'ltr') {
    throw new Error('RTL/LTR toggle mismatch: ' + dirArabic + ' / ' + dirEnglish);
  }

  return {
    passed: true,
    s1: { before: s1Before, after: s1After, liveBefore: s1SnapBefore.diag.liveClipSourcesTotal, liveAfter: s1SnapAfter.diag.liveClipSourcesTotal, instHasAudio1: instHeaderText.includes('Audio 1') },
    s2: { before: s2Before, after: s2After, maxLiveDuringStalls, liveAfter: s2SnapAfter.diag.liveClipSourcesTotal, webAudioLive: s2SnapAfter.webAudioLive, edgesBefore: s2EdgesBefore, edgesAfter: s2SnapAfter.edgesAfter, afterStop: s2AfterStop },
    s3: { after: s3After, liveAfter: s3Snap.diag.liveClipSourcesTotal, webAudioLive: s3Snap.webAudioLive, tickMaxMs: s3Snap.diag.tickMaxMs, longTaskMaxMs: s3Snap.diag.longTaskMaxMs },
    s4: { decodedDurations: s4Snap.decodedDurations, liveCounts: s4Snap.diag.liveClipSourceCounts, liveTotal: s4Snap.diag.liveClipSourcesTotal, webAudioLive: s4Snap.webAudioLive },
    s5: { trapClipsLive, themeAfterCycle, dirArabic, dirEnglish, reportLines: reportText.split('\n').slice(0, 12) },
  };
}" >"${RUN_OUT}" 2>&1; then
  cat "${RUN_OUT}" >&2
  exit 1
fi

awk '/^### Result/{flag=1} /^### Ran Playwright code/{flag=0} flag' "${RUN_OUT}" || cat "${RUN_OUT}"

