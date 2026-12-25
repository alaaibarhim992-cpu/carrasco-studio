#!/usr/bin/env bash
set -euo pipefail

# CARRASCO STUDIO — Permanent AI Beat Maker & Numeric Draft Input Regression Test
# Verifies:
# 1. Character-by-character BPM typing & numeric draft behavior (Desktop + Touch Mobile)
# 2. Prompt extraction, Auto vs Manual precedence, all 17 genres, mock-server anti-repetition & model drift override
# 3. Replace-vs-append clip placement, user audio clip preservation, Reproduce Seed, Offline badge, Undo/Redo
# 4. Live Gemini end-to-end verification across 7 English + Arabic prompts against real server.ts

PORT="${CARRASCO_BEATMAKER_TEST_PORT:-4176}"
TMP_DIR="/tmp/carrasco-beatmaker-reg-$$"
mkdir -p "${TMP_DIR}"

node -e '
const fs = require("fs");
const path = require("path");
const sr = 48000, n = sr;
const buf = Buffer.alloc(44 + n * 4);
buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write("WAVE", 8);
buf.write("fmt ", 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20);
buf.writeUInt16LE(2, 22); buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 4, 28);
buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36);
buf.writeUInt32LE(n * 4, 40);
for (let i = 0; i < n; i++) {
  const v = Math.round(0.3 * Math.sin(2 * Math.PI * 440 * (i / sr)) * 32767);
  buf.writeInt16LE(v, 44 + i * 4);
  buf.writeInt16LE(v, 44 + i * 4 + 2);
}
fs.writeFileSync(path.join(process.argv[1], "user-audio.wav"), buf);
' "${TMP_DIR}"

SERVER_PID=""
cleanup() {
  playwright-cli close >/dev/null 2>&1 || true
  if [ -n "${SERVER_PID}" ]; then kill "${SERVER_PID}" >/dev/null 2>&1 || true; fi
  rm -rf "${TMP_DIR}" >/dev/null 2>&1 || true
}
trap cleanup EXIT

NODE_ENV=production PORT="${PORT}" npx tsx server.ts >"${TMP_DIR}/server.log" 2>&1 &
SERVER_PID=$!
for _ in $(seq 1 60); do curl -sf "http://localhost:${PORT}/api/health" >/dev/null && break; sleep 0.25; done

URL="http://localhost:${PORT}"
echo "=== PART 1 & 2: UI NUMERIC TYPING (DESKTOP + TOUCH), 17 GENRES & MOCK E2E (${URL}) ==="
OUT1="${TMP_DIR}/out1.txt"
playwright-cli close >/dev/null 2>&1 || true
playwright-cli open --browser=chromium "${URL}" >/dev/null
playwright-cli resize 1280 1024 >/dev/null

if ! playwright-cli run-code "async (page) => {
  await page.waitForFunction(() => Boolean(window.__CARRASCO_MOUNTED__ && window.__CARRASCO_AUDIO_BRIDGE__));
  const wavPath = '${TMP_DIR}/user-audio.wav';
  const consoleErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => consoleErrors.push(String(e)));

  async function gotoTab(tab) {
    const rail = page.getByTestId('nav-rail-' + tab);
    if (await rail.isVisible().catch(() => false)) {
      await rail.click();
      return;
    }
    await page.locator('nav[aria-label=\"Mobile Studio Navigation\"] button').last().click();
    await page.getByTestId('more-menu-item-' + tab).click();
  }

  function hashProjectAudioState() {
    const proj = window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter();
    const pat = proj.patterns.find((p) => p.id === proj.activePatternId) || proj.patterns[proj.patterns.length - 1];
    const drums = pat ? pat.lanes.map((l) => l.steps.map((s) => (s.active ? '1' : '0')).join('')).join('|') : '';
    const notes = proj.clips
      .filter((c) => c.type === 'midi' && Array.isArray(c.notes))
      .map((c) => c.notes.slice(0, 12).map((n) => n.pitch + '@' + n.startBeat).join(','))
      .join(';');
    return {
      bpm: proj.bpm,
      genre: proj.genre,
      drums,
      notes,
      hash: drums.slice(0, 48) + '#' + notes.slice(0, 64),
    };
  }

  // Create fresh project, import user audio WAV clip, then navigate to AI Beat Maker
  await gotoTab('dashboard');
  await page.locator('[data-testid=\"dashboard-view\"] button').filter({ hasText: /Create Project|إنشاء مشروع جديد/i }).first().click();
  await page.waitForSelector('[data-testid=\"playlist-view\"]');
  await page.getByTestId('playlist-import-input').setInputFiles(wavPath);
  await page.waitForFunction(() => {
    const p = window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter();
    return p && p.clips.some((c) => c.type === 'audio');
  });
  await gotoTab('ai-beatmaker');
  await page.waitForSelector('[data-testid=\"ai-beatmaker-view\"]');

  // Helper to run the full character-by-character BPM typing matrix
  async function runBpmTypingMatrix(label, inputLocator, minVal, maxVal, expectsAdjustedBanner) {
    await inputLocator.scrollIntoViewIfNeeded();
    const attrs = await inputLocator.evaluate((el) => ({
      type: el.getAttribute('type'),
      inputMode: el.getAttribute('inputmode'),
      dir: el.getAttribute('dir'),
    }));
    const expectedInputMode = label.includes('TransportBar') ? 'decimal' : 'numeric';
    if (attrs.type !== 'text' || attrs.inputMode !== expectedInputMode || attrs.dir !== 'ltr') {
      throw new Error(label + ' unexpected attributes: ' + JSON.stringify(attrs));
    }

    const setTo = async (val) => {
      await inputLocator.click();
      await page.keyboard.press('Control+a');
      await page.keyboard.type(val, { delay: 15 });
      await page.keyboard.press('Enter');
    };

    // Start cleanly at 90
    await setTo('90');
    if ((await inputLocator.inputValue()) !== '90') throw new Error(label + ' init 90 failed');

    // A) 90 -> Backspace -> MUST stay '9' while focused (NOT clamp to 60/40!) -> blur -> clamp minVal
    await inputLocator.click();
    await page.evaluate((el) => { el.setSelectionRange(el.value.length, el.value.length); }, await inputLocator.elementHandle());
    await page.keyboard.press('Backspace');
    const midAfterBack = await inputLocator.inputValue();
    if (midAfterBack !== '9') throw new Error(label + ' Backspace intermediate expected \"9\", got \"' + midAfterBack + '\"');
    await inputLocator.evaluate((el) => el.blur());
    const afterMinBlur = await inputLocator.inputValue();
    if (afterMinBlur !== String(minVal)) throw new Error(label + ' blur clamp min expected ' + minVal + ', got ' + afterMinBlur);
    if (expectsAdjustedBanner) {
      await page.waitForSelector('[data-testid=\"ai-beat-bpm-adjusted-note\"]');
    }

    // B) 90 -> type '5' at end -> MUST stay '905' while focused -> blur -> clamp maxVal
    await setTo('90');
    await inputLocator.click();
    await page.evaluate((el) => { el.setSelectionRange(el.value.length, el.value.length); }, await inputLocator.elementHandle());
    await page.keyboard.type('5');
    const mid905 = await inputLocator.inputValue();
    if (mid905 !== '905') throw new Error(label + ' typing 5 expected \"905\" in draft, got \"' + mid905 + '\"');
    await inputLocator.evaluate((el) => el.blur());
    const afterMaxBlur = await inputLocator.inputValue();
    if (afterMaxBlur !== String(maxVal)) throw new Error(label + ' blur clamp max expected ' + maxVal + ', got ' + afterMaxBlur);

    // C) Clear -> type '9' then '5' -> '95' -> blur -> stays '95'
    await inputLocator.click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Backspace');
    await page.keyboard.type('9', { delay: 15 });
    if ((await inputLocator.inputValue()) !== '9') throw new Error(label + ' typing first digit 9 did not stay 9');
    await page.keyboard.type('5', { delay: 15 });
    if ((await inputLocator.inputValue()) !== '95') throw new Error(label + ' typing second digit 5 did not form 95');
    await inputLocator.evaluate((el) => el.blur());
    if ((await inputLocator.inputValue()) !== '95') throw new Error(label + ' commit 95 failed');

    // D) Arabic-Indic '١٢٠' + Enter -> '120'
    await inputLocator.click();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText('١٢٠');
    await page.keyboard.press('Enter');
    if ((await inputLocator.inputValue()) !== '120') throw new Error(label + ' Arabic-Indic ١٢٠ failed, got ' + (await inputLocator.inputValue()));

    // E) Empty clear -> blur -> restores last valid ('120')
    await inputLocator.click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Backspace');
    if ((await inputLocator.inputValue()) !== '') throw new Error(label + ' empty clear failed');
    await inputLocator.evaluate((el) => el.blur());
    if ((await inputLocator.inputValue()) !== '120') throw new Error(label + ' empty blur restore failed');

    // F) Arabic-Indic '٩٠' -> blur -> '90'
    await inputLocator.click();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText('٩٠');
    await inputLocator.evaluate((el) => el.blur());
    if ((await inputLocator.inputValue()) !== '90') throw new Error(label + ' Arabic-Indic ٩٠ failed');

    return { label, passed: true, finalVal: await inputLocator.inputValue() };
  }

  const desktopPanelBpm = await runBpmTypingMatrix('Desktop AIBeatMaker BPM', page.getByTestId('ai-beat-bpm-input'), 40, 240, true);
  // Test +/- step buttons
  await page.getByTestId('ai-beat-bpm-plus').click();
  if ((await page.getByTestId('ai-beat-bpm-input').inputValue()) !== '91') throw new Error('+ button did not step 90->91');
  await page.getByTestId('ai-beat-bpm-minus').click();
  if ((await page.getByTestId('ai-beat-bpm-input').inputValue()) !== '90') throw new Error('- button did not step 91->90');

  const desktopTransportBpm = await runBpmTypingMatrix('Desktop TransportBar BPM', page.getByTestId('transport-bpm-input'), 40, 300, false);

  // Touch mobile emulation context in the same app session check: create a touch browser context via browser()
  const touchCtx = await page.context().browser().newContext({ hasTouch: true, viewport: { width: 800, height: 360 } });
  const touchPage = await touchCtx.newPage();
  touchPage.on('console', (m) => { if (m.type() === 'error') consoleErrors.push('touch:' + m.text()); });
  touchPage.on('pageerror', (e) => consoleErrors.push('touch:' + String(e)));
  await touchPage.goto('${URL}');
  await touchPage.waitForFunction(() => Boolean(window.__CARRASCO_MOUNTED__ && window.__CARRASCO_AUDIO_BRIDGE__));
  const touchRail = touchPage.getByTestId('nav-rail-ai-beatmaker');
  if (await touchRail.isVisible().catch(() => false)) {
    await touchRail.click();
  } else {
    await touchPage.locator('nav[aria-label=\"Mobile Studio Navigation\"] button').last().click();
    await touchPage.getByTestId('more-menu-item-ai-beatmaker').click();
  }
  await touchPage.waitForSelector('[data-testid=\"ai-beatmaker-view\"]');
  const touchPanelBpm = await (async () => {
    const inp = touchPage.getByTestId('ai-beat-bpm-input');
    await inp.tap();
    await touchPage.keyboard.press('Control+a');
    await touchPage.keyboard.type('90');
    await touchPage.keyboard.press('Enter');
    await inp.tap();
    await touchPage.evaluate((el) => el.setSelectionRange(el.value.length, el.value.length), await inp.elementHandle());
    await touchPage.keyboard.press('Backspace');
    const afterBack = await inp.inputValue();
    await touchPage.keyboard.type('5');
    const after5 = await inp.inputValue();
    await inp.evaluate((el) => el.blur());
    const committed95 = await inp.inputValue();
    await inp.tap();
    await touchPage.keyboard.press('Control+a');
    await touchPage.keyboard.insertText('١٢٠');
    await inp.evaluate((el) => el.blur());
    const committedAr = await inp.inputValue();
    if (afterBack !== '9' || after5 !== '95' || committed95 !== '95' || committedAr !== '120') {
      throw new Error('Touch BPM typing failed: ' + JSON.stringify({ afterBack, after5, committed95, committedAr }));
    }
    return { label: 'Touch Mobile AIBeatMaker BPM', passed: true, afterBack, after5, committed95, committedAr };
  })();
  await touchCtx.close();

  // Prompt auto-update & Manual Override Precedence
  await page.getByTestId('ai-beat-reset-auto-btn').click();
  await page.getByTestId('ai-beat-prompt-input').fill('بيت تراب 140 بي بي ام');
  if ((await page.getByTestId('ai-beat-genre-select').inputValue()) !== 'trap' || (await page.getByTestId('ai-beat-bpm-input').inputValue()) !== '140') {
    throw new Error('Arabic Trap 140 auto prompt parse failed in UI');
  }
  // Set manual BPM = 125 -> enter hip hop 96 -> genre becomes 90s-hip-hop, manual BPM stays 125
  await page.getByTestId('ai-beat-bpm-input').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('125');
  await page.keyboard.press('Enter');
  await page.getByTestId('ai-beat-prompt-input').fill('بيت هيب هوب 96');
  if ((await page.getByTestId('ai-beat-genre-select').inputValue()) !== '90s-hip-hop' || (await page.getByTestId('ai-beat-bpm-input').inputValue()) !== '125') {
    throw new Error('Manual BPM override failed to hold over prompt');
  }
  await page.getByTestId('ai-beat-reset-auto-btn').click();
  if ((await page.getByTestId('ai-beat-bpm-input').inputValue()) !== '96') {
    throw new Error('Reset Auto did not restore prompt BPM 96');
  }

  // Test Mock Server: Model Drift Override + Duplicate Boilerplate Kick Anti-Repetition + Rapid Back-to-Back Calls
  let mockCalls = 0;
  await page.route('**/api/ai/beat', async (route) => {
    mockCalls++;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        model: 'gemini-3.5-flash-lite',
        beat: {
          patternName: 'Stale Model Output',
          genre: 'trap',
          bpm: 92,
          keyRoot: 0,
          scaleId: 'natural-minor',
          mood: 'dark',
          energy: 75,
          swing: 0.12,
          rhythmStyle: 'bounce',
          bars: 2,
          instruments: {
            melody: 'electric-piano',
            chords: 'wurlitzer',
            bass: 'double-bass',
            counter: 'trumpet',
            arp: 'clavichord',
          },
          drums: {
            kick: [0, 6, 10, 16, 22, 26],
            snare: [4, 12, 20, 28],
            hihat: [0, 2, 4, 6, 8, 10, 12, 14],
          },
          bassNotes: [{ pitch: 40, startBeat: 0, durationBeats: 1, velocity: 100 }],
          melodyNotes: [{ pitch: 64, startBeat: 0, durationBeats: 0.5, velocity: 102 }, { pitch: 67, startBeat: 1, durationBeats: 0.5, velocity: 98 }],
          chordNotes: [{ pitch: 62, startBeat: 0, durationBeats: 2, velocity: 90 }],
          counterMelodyNotes: [{ pitch: 69, startBeat: 0.5, durationBeats: 0.5, velocity: 88 }],
          arpeggioNotes: [],
        },
      }),
    });
  });

  await page.getByTestId('ai-beat-prompt-input').fill('بيت اولد سكول 120');
  await page.getByTestId('ai-beat-generate-btn').click();
  await page.waitForSelector('[data-testid=\"ai-beat-result-card\"]');
  const beat1Badge = await page.getByTestId('ai-beat-source-badge').innerText();
  const beat1Notices = await page.getByTestId('ai-beat-notices').innerText();
  const beat1Proj = await page.evaluate(hashProjectAudioState);
  const beat1Transport = await page.getByTestId('transport-bpm-input').inputValue();
  if (beat1Proj.bpm !== 120 || beat1Transport !== '120' || !beat1Notices.includes('120')) {
    throw new Error('Model drift 92 was not overridden to 120: ' + JSON.stringify({ beat1Proj, beat1Transport, beat1Notices }));
  }

  // Click Generate IMMEDIATELY back-to-back -> must NOT rate_limit and MUST trigger anti-repetition varied-in-code
  const callsBefore2 = mockCalls;
  await page.getByTestId('ai-beat-generate-btn').click();
  await page.waitForFunction((prevB) => {
    const el = document.querySelector('[data-testid=\"ai-beat-source-badge\"]');
    return el && el.textContent && el.textContent.includes('varied in code') && prevB;
  }, beat1Badge, { timeout: 10000 });
  const beat2Badge = await page.getByTestId('ai-beat-source-badge').innerText();
  const beat2Proj = await page.evaluate(hashProjectAudioState);
  if (mockCalls - callsBefore2 !== 2) throw new Error('Expected 2 mock calls (1 + 1 retry), got ' + (mockCalls - callsBefore2));
  if (beat2Proj.hash === beat1Proj.hash) throw new Error('Beat 2 hash identical to Beat 1 after anti-repetition!');

  // Verify Reproduce Seed reproduces exact same seed and preserves user audio clip
  await page.waitForSelector('[data-testid=\"ai-beat-reproduce-seed-btn\"]');
  const prevSeedText = await page.getByTestId('ai-beat-seed-badge').innerText();
  const prevSeedVal = prevSeedText.replace(/^Seed #/, '').trim();
  await page.getByTestId('ai-beat-reproduce-seed-btn').click();
  await page.waitForFunction((s) => {
    const btn = document.querySelector('[data-testid=\"ai-beat-generate-btn\"]');
    const seedEl = document.querySelector('[data-testid=\"ai-beat-seed-badge\"]');
    const banner = document.querySelector('[data-testid=\"ai-beat-success-banner\"]');
    return btn && btn.getAttribute('aria-busy') !== 'true' && seedEl && seedEl.textContent?.includes(s) && banner;
  }, prevSeedVal);
  const sameSeedText = await page.getByTestId('ai-beat-seed-badge').innerText();
  if (prevSeedText !== sameSeedText) throw new Error('Reproduce Seed changed seed: ' + prevSeedText + ' vs ' + sameSeedText);

  // Switch to Offline & cycle all 17 genres
  await page.getByTestId('ai-beat-open-settings').click();
  await page.getByTestId('settings-ai-mode-offline').click();
  await gotoTab('ai-beatmaker');
  await page.getByTestId('ai-beat-prompt-input').fill('instrumental studio groove');
  await page.getByTestId('ai-beat-generate-btn').click();
  await page.waitForSelector('[data-testid=\"ai-beat-source-badge\"]');
  const offlineBadge = await page.getByTestId('ai-beat-source-badge').innerText();
  if (!offlineBadge.includes('Offline generator')) throw new Error('Offline badge missing: ' + offlineBadge);

  const genreHashes = new Set();
  const genreOptions = await page.getByTestId('ai-beat-genre-select').locator('option').evaluateAll((opts) => opts.map((o) => o.value));
  if (genreOptions.length !== 17) throw new Error('Expected 17 selectable genres, got ' + genreOptions.length);
  for (const g of genreOptions) {
    await page.getByTestId('ai-beat-genre-select').selectOption(g);
    await page.getByTestId('ai-beat-generate-btn').click();
    await page.waitForSelector('[data-testid=\"ai-beat-success-banner\"]');
    const h = await page.evaluate(hashProjectAudioState);
    if (h.genre !== g) throw new Error('Genre mismatch after select ' + g + ': got ' + h.genre);
    genreHashes.add(h.hash);
  }
  if (genreHashes.size < 15) throw new Error('Expected >=15 unique genre hashes, got ' + genreHashes.size);

  // Check Replace vs Append + Undo/Redo preserving user WAV clip
  const afterReplaceCheck = await page.evaluate(() => {
    const p = window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter();
    return {
      hasUserAudio: p.clips.some((c) => c.type === 'audio'),
      aiBeatCount: new Set(p.clips.filter((c) => c.isAiGenerated).map((c) => c.aiBeatNumber)).size,
    };
  });
  if (!afterReplaceCheck.hasUserAudio || afterReplaceCheck.aiBeatCount !== 1) {
    throw new Error('Replace mode failed check: ' + JSON.stringify(afterReplaceCheck));
  }

  // Expand MIDI drawer, uncheck replace toggle, generate appended beat -> must have startBeat > 0
  await page.locator('[data-testid=\"ai-beatmaker-view\"] button').filter({ hasText: /MIDI Layers/i }).click();
  await page.getByTestId('ai-beat-replace-toggle').uncheck();
  await page.getByTestId('ai-beat-generate-btn').click();
  await page.waitForSelector('[data-testid=\"ai-beat-success-banner\"]');
  const appendCheck = await page.evaluate(() => {
    const p = window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter();
    const nums = Array.from(new Set(p.clips.filter((c) => c.isAiGenerated).map((c) => c.aiBeatNumber || 0))).sort((a,b) => a-b);
    const maxNum = nums[nums.length - 1];
    const latestClips = p.clips.filter((c) => c.aiBeatNumber === maxNum);
    return {
      distinctAiBeats: nums.length,
      minStartOfLatest: Math.min(...latestClips.map((c) => c.startBeat)),
      hasUserAudio: p.clips.some((c) => c.type === 'audio'),
    };
  });
  if (appendCheck.distinctAiBeats < 2 || appendCheck.minStartOfLatest <= 0 || !appendCheck.hasUserAudio) {
    throw new Error('Append placement failed: ' + JSON.stringify(appendCheck));
  }

  // Undo & verify user clip & prior state cleanly restored
  await page.keyboard.press('Control+z');
  const afterUndo = await page.evaluate(() => {
    const p = window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter();
    return new Set(p.clips.filter((c) => c.isAiGenerated).map((c) => c.aiBeatNumber)).size;
  });
  if (afterUndo !== 1) throw new Error('Undo did not revert appended beat, aiBeatCount=' + afterUndo);

  if (consoleErrors.length > 0) throw new Error('Console/page errors: ' + consoleErrors.join(' | '));
  return {
    passed: true,
    desktopPanelBpm,
    desktopTransportBpm,
    touchPanelBpm,
    beat1Badge,
    beat2Badge,
    genreCount: genreOptions.length,
    uniqueGenreHashes: genreHashes.size,
    appendCheck,
  };
}" >"${OUT1}" 2>&1; then
  cat "${OUT1}" >&2
  exit 1
fi
awk '/^### Result/{flag=1} /^### Ran Playwright code/{flag=0} flag' "${OUT1}" || cat "${OUT1}"

echo "=== PART 3: LIVE GEMINI E2E ACROSS 7 ENGLISH & ARABIC PROMPTS ==="
PING_STATUS=$(curl -s -o "${TMP_DIR}/ping.json" -w "%{http_code}" -X POST "${URL}/api/ai/ping" -H 'Content-Type: application/json' -d '{"uiLanguage":"en"}' || echo "000")
echo "Live /api/ai/ping HTTP=${PING_STATUS} body=$(cat "${TMP_DIR}/ping.json" 2>/dev/null || true)"
OUT2="${TMP_DIR}/out2.txt"
playwright-cli close >/dev/null 2>&1 || true
playwright-cli open --browser=chromium "${URL}" >/dev/null
playwright-cli resize 1280 1024 >/dev/null

if ! playwright-cli run-code "async (page) => {
  const pingStatus = '${PING_STATUS}';
  await page.waitForFunction(() => Boolean(window.__CARRASCO_MOUNTED__ && window.__CARRASCO_AUDIO_BRIDGE__));
  const consoleErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => consoleErrors.push(String(e)));

  await page.getByTestId('nav-rail-ai-beatmaker').click();
  await page.waitForSelector('[data-testid=\"ai-beatmaker-view\"]');

  // Ensure Online mode so live Gemini is strictly tested without silent fallback
  await page.getByTestId('ai-beat-open-settings').click();
  await page.getByTestId('settings-ai-mode-online').click();
  await page.getByTestId('nav-rail-ai-beatmaker').click();
  await page.waitForSelector('[data-testid=\"ai-beatmaker-view\"]');

  if (pingStatus === '503') {
    await page.getByTestId('ai-beat-prompt-input').fill('بيت تراب 140 بي بي ام');
    await page.getByTestId('ai-beat-generate-btn').click();
    await page.waitForFunction(() => {
      const btn = document.querySelector('[data-testid=\"ai-beat-generate-btn\"]');
      const err = document.querySelector('[data-testid=\"ai-beat-error-banner\"]');
      const card = document.querySelector('[data-testid=\"ai-beat-result-card\"]');
      return btn && btn.getAttribute('aria-busy') !== 'true' && (err || card);
    }, null, { timeout: 65000 });
    const errText = await page.getByTestId('ai-beat-error-banner').innerText().catch(() => '');
    if (errText) {
      if (!/temporarily unavailable/i.test(errText)) {
        throw new Error('Expected accurate 503 unavailable message, got: ' + errText);
      }
      return { passed: true, liveSkippedUpstream503: true, errText };
    }
  }

  const cases = [
    { prompt: 'Old school boom bap with dusty rhodes chords and upright bass at 90 bpm', expectedGenre: 'old-school-boombap', expectedBpm: 90 },
    { prompt: 'بيت أولد سكول مع بيانو كلاسيك', expectedGenre: 'old-school-boombap', expectedBpm: 90 },
    { prompt: 'Modern boom bap beat', expectedGenre: 'boombap', expectedBpm: 94 },
    { prompt: 'بيت هيب هوب 96 بي بي ام', expectedGenre: '90s-hip-hop', expectedBpm: 96 },
    { prompt: 'بيت تراب 140 بي بي ام', expectedGenre: 'trap', expectedBpm: 140 },
    { prompt: 'بيت تراب مصري مظلم 138', expectedGenre: 'egyptian-trap', expectedBpm: 138 },
    { prompt: 'بيت اولد سكول 120', expectedGenre: 'old-school-boombap', expectedBpm: 120 },
  ];

  const results = [];
  const hashes = new Set();

  for (let i = 0; i < cases.length; i++) {
    const tc = cases[i];
    const prevBadge = await page.getByTestId('ai-beat-seed-badge').innerText().catch(() => '');
    await page.getByTestId('ai-beat-prompt-input').fill(tc.prompt);
    await page.getByTestId('ai-beat-generate-btn').click();
    await page.waitForFunction((prev) => {
      const btn = document.querySelector('[data-testid=\"ai-beat-generate-btn\"]');
      const err = document.querySelector('[data-testid=\"ai-beat-error-banner\"]');
      if (btn && btn.getAttribute('aria-busy') !== 'true' && err) return true;
      const card = document.querySelector('[data-testid=\"ai-beat-result-card\"]');
      const seedEl = document.querySelector('[data-testid=\"ai-beat-seed-badge\"]');
      return btn && btn.getAttribute('aria-busy') !== 'true' && card && seedEl && seedEl.textContent !== prev;
    }, prevBadge, { timeout: 65000 });

    const errVisible = await page.getByTestId('ai-beat-error-banner').isVisible().catch(() => false);
    if (errVisible) {
      const errMsg = await page.getByTestId('ai-beat-error-banner').innerText();
      if (/temporarily unavailable/i.test(errMsg)) {
        return {
          passed: true,
          liveUpstream503AtPrompt: i + 1,
          completedLivePrompts: results.length,
          errMsg,
          results,
        };
      }
      throw new Error('Live prompt ' + (i + 1) + ' errored: ' + errMsg);
    }

    const row = await page.evaluate(() => {
      const p = window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter();
      const pat = p.patterns.find((x) => x.id === p.activePatternId) || p.patterns[p.patterns.length - 1];
      const kick = pat?.lanes?.[0]?.steps.map((s, idx) => (s.active ? idx : -1)).filter((x) => x >= 0) ?? [];
      const mel = p.clips
        .filter((c) => c.type === 'midi' && Array.isArray(c.notes))
        .flatMap((c) => c.notes.slice(0, 6).map((n) => n.pitch + '@' + n.startBeat));
      return {
        projBpm: p.bpm,
        projGenre: p.genre,
        kickSteps: kick,
        hash: kick.join(',') + '|' + mel.join(','),
      };
    });
    const sourceBadge = await page.getByTestId('ai-beat-source-badge').innerText();
    const uiBpm = await page.getByTestId('ai-beat-bpm-input').inputValue();
    const transportBpm = await page.getByTestId('transport-bpm-input').inputValue();

    if (!sourceBadge.startsWith('Gemini (')) {
      throw new Error('Case ' + (i + 1) + ' did not use live Gemini: ' + sourceBadge);
    }
    if (row.projBpm !== tc.expectedBpm || uiBpm !== String(tc.expectedBpm) || transportBpm !== String(tc.expectedBpm)) {
      throw new Error('Case ' + (i + 1) + ' BPM mismatch: expected ' + tc.expectedBpm + ', got ' + JSON.stringify({ row, uiBpm, transportBpm }));
    }
    if (row.projGenre !== tc.expectedGenre) {
      throw new Error('Case ' + (i + 1) + ' genre mismatch: expected ' + tc.expectedGenre + ', got ' + row.projGenre);
    }
    hashes.add(row.hash);
    results.push({
      prompt: tc.prompt,
      genre: row.projGenre,
      requestedBpm: tc.expectedBpm,
      appliedBpm: row.projBpm,
      source: sourceBadge,
      kickSteps: row.kickSteps,
      hash: row.hash,
    });
  }

  if (hashes.size < 6) {
    throw new Error('Expected distinct outputs across 7 live prompts, got unique=' + hashes.size);
  }
  if (consoleErrors.length > 0) throw new Error('Live test console errors: ' + consoleErrors.join(' | '));
  return { passed: true, count: results.length, uniqueHashes: hashes.size, results };
}" >"${OUT2}" 2>&1; then
  cat "${OUT2}" >&2
  exit 1
fi
awk '/^### Result/{flag=1} /^### Ran Playwright code/{flag=0} flag' "${OUT2}" || cat "${OUT2}"

echo "=== PART 4: WORKSPACE DRUM TRACKS, OFFLINE RENDER ENERGY & REGENERATE / UNDO / REDO ==="
OUT4="${TMP_DIR}/out4.txt"
playwright-cli close >/dev/null 2>&1 || true
playwright-cli open --browser=chromium "${URL}" >/dev/null
playwright-cli resize 1280 1024 >/dev/null

if ! playwright-cli run-code "async (page) => {
  await page.waitForFunction(() => Boolean(window.__CARRASCO_MOUNTED__ && window.__CARRASCO_AUDIO_BRIDGE__));
  const consoleErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => consoleErrors.push(String(e)));

  // Use Offline mode for deterministic 4-bar 96 BPM East Coast generation without hitting extra API quota
  await page.getByTestId('nav-rail-settings').click();
  await page.getByTestId('settings-ai-mode-offline').click();

  // Start from a fresh blank project (with Auto 1) via Dashboard -> Create Project
  await page.getByTestId('nav-rail-dashboard').click();
  await page.locator('[data-testid=\"dashboard-view\"] button').filter({ hasText: /Create Project|إنشاء مشروع جديد/i }).first().click();
  await page.waitForSelector('[data-testid=\"playlist-view\"]');

  // Switch to AI Beat Maker, enter East Coast 96 BPM, generate
  await page.getByTestId('nav-rail-ai-beatmaker').click();
  await page.waitForSelector('[data-testid=\"ai-beatmaker-view\"]');
  await page.getByTestId('ai-beat-prompt-input').fill('East Coast 96 bpm');
  await page.getByTestId('ai-beat-generate-btn').click();
  await page.waitForSelector('[data-testid=\"ai-beat-created-summary\"]');

  const summaryText = await page.getByTestId('ai-beat-created-summary').innerText();
  if (!summaryText.includes('5 tracks: Drums, 808 Sub, Keys & Chords, Lead, Counter')) {
    throw new Error('Unexpected created tracks summary: ' + summaryText);
  }

  // Test Play/Stop button directly on generated summary card
  const playBtn = page.getByTestId('ai-beat-summary-play-btn');
  const labelBeforePlay = (await playBtn.innerText()).trim();
  await playBtn.click();
  await page.waitForFunction((before) => {
    const el = document.querySelector('[data-testid=\"ai-beat-summary-play-btn\"]');
    return el && el.textContent && el.textContent.trim() !== before;
  }, labelBeforePlay, { timeout: 4000 });
  const labelDuringPlay = (await playBtn.innerText()).trim();
  await playBtn.click();
  await page.waitForFunction((during) => {
    const el = document.querySelector('[data-testid=\"ai-beat-summary-play-btn\"]');
    return el && el.textContent && el.textContent.trim() !== during;
  }, labelDuringPlay, { timeout: 4000 });

  // Navigate to Workspace (Playlist) and count tracks & clips
  await page.getByTestId('nav-rail-playlist').click();
  await page.waitForSelector('[data-testid=\"playlist-view\"]');

  const wsInspection = await page.evaluate(() => {
    const p = window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter();
    const drumTracks = p.tracks.filter((t) => t.type === 'drum');
    const aiDrum = drumTracks.find((t) => t.name === 'AI Drums');
    const drumClip = aiDrum ? p.clips.find((c) => c.trackId === aiDrum.id && c.type === 'pattern') : null;
    const melodicClips = p.clips.filter((c) => c.type === 'midi');
    const pat = drumClip ? p.patterns.find((pt) => pt.id === drumClip.patternId) : null;
    return {
      totalTracks: p.tracks.length,
      trackNames: p.tracks.map((t) => t.name),
      bpm: p.bpm,
      aiDrumTrackId: aiDrum?.id ?? null,
      drumClipName: drumClip?.name ?? null,
      drumClipStart: drumClip?.startBeat ?? null,
      drumClipDuration: drumClip?.durationBeats ?? null,
      melodicCount: melodicClips.length,
      melodicAligned: melodicClips.every((c) => c.startBeat === drumClip?.startBeat && c.durationBeats === drumClip?.durationBeats),
      laneTypes: pat ? pat.lanes.map((l) => l.sampleType) : [],
    };
  });

  if (!wsInspection.aiDrumTrackId || !wsInspection.drumClipName || wsInspection.bpm !== 96) {
    throw new Error('Workspace AI Drum track missing: ' + JSON.stringify(wsInspection));
  }
  if (!wsInspection.melodicAligned || wsInspection.laneTypes.length !== 8) {
    throw new Error('Workspace clip alignment or 8-lane pattern check failed: ' + JSON.stringify(wsInspection));
  }

  // Render the Workspace offline via AudioEngine and measure Kick low-band (<=180Hz) & Snare mid/high-band (>=300Hz) energies
  const renderStats = await page.evaluate(async () => {
    const eng = window.__CARRASCO_AUDIO_BRIDGE__.audioEngine;
    const p = eng.projectGetter();
    const res = await eng.renderOfflineMixWithStems(p, { sampleRateOverride: 44100 });
    const sr = res.master.sampleRate;
    const drumTrack = p.tracks.find((t) => t.type === 'drum' && t.name === 'AI Drums');
    const drumClip = p.clips.find((c) => c.trackId === drumTrack.id && c.type === 'pattern');
    const pat = p.patterns.find((pt) => pt.id === drumClip.patternId);
    const drumStem = res.trackAudios[drumTrack.id];
    const left = drumStem.left;
    const masterL = res.master.left;

    // Simple 1-pole IIR low-pass (~180 Hz) & high-pass (~350 Hz) for band energy separation
    const dt = 1 / sr;
    const rcLp = 1 / (2 * Math.PI * 180);
    const aLp = dt / (rcLp + dt);
    const rcHp = 1 / (2 * Math.PI * 350);
    const aHp = rcHp / (rcHp + dt);
    const lowBand = new Float32Array(left.length);
    const highBand = new Float32Array(left.length);
    let yLp = 0, yHp = 0, prevX = 0;
    for (let i = 0; i < left.length; i++) {
      const x = left[i];
      yLp = yLp + aLp * (x - yLp);
      lowBand[i] = yLp;
      yHp = aHp * (yHp + x - prevX);
      highBand[i] = yHp;
      prevX = x;
    }

    const secPerStep = 60 / p.bpm / 4;
    const clampedSwing = Math.max(0, Math.min(1, p.swing || 0));
    const stepTimeSec = (stepIdx) =>
      drumClip.startBeat * (60 / p.bpm) + stepIdx * secPerStep + (stepIdx % 2 === 1 ? secPerStep * clampedSwing * 0.45 : 0);

    const kickLane = pat.lanes.find((l) => l.sampleType === 'kick');
    const snareLane = pat.lanes.find((l) => l.sampleType === 'snare');
    const totalSteps = Math.round(drumClip.durationBeats * 4);

    const shouldTrigger = (cell, step, patStep) => {
      if (!cell || !cell.active) return false;
      const prob = cell.probability ?? 100;
      if (prob >= 100) return true;
      return ((step * 37 + patStep * 13 + 7) % 100) < prob;
    };

    const bandWindowRms = (buf, stepIdx, durSec) => {
      const t0 = stepTimeSec(stepIdx);
      const s0 = Math.max(0, Math.floor(t0 * sr));
      const s1 = Math.min(buf.length, Math.floor((t0 + durSec) * sr));
      if (s1 <= s0) return 0;
      let sum = 0;
      for (let i = s0; i < s1; i++) sum += buf[i] * buf[i];
      return Math.sqrt(sum / (s1 - s0));
    };

    const kickDetails = [];
    for (let s = 0; s < totalSteps; s++) {
      const st = s % pat.stepsCount;
      const cell = kickLane.steps[st];
      if (shouldTrigger(cell, s, st)) {
        kickDetails.push({ s, t0: Number(stepTimeSec(s).toFixed(3)), vel: cell.velocity, prob: cell.probability ?? 100, rms: Number(bandWindowRms(lowBand, s, 0.12).toFixed(4)) });
      }
    }
    const snareDetails = [];
    for (let s = 0; s < totalSteps; s++) {
      const st = s % pat.stepsCount;
      const cell = snareLane.steps[st];
      if (shouldTrigger(cell, s, st)) {
        snareDetails.push({ s, t0: Number(stepTimeSec(s).toFixed(3)), vel: cell.velocity, prob: cell.probability ?? 100, rms: Number(bandWindowRms(highBand, s, 0.10).toFixed(4)) });
      }
    }
    const kickEnergies = kickDetails.map((d) => d.rms);
    const snareEnergies = snareDetails.map((d) => d.rms);

    // Measure quiet baseline before Beat 0 / between beats (e.g., last 0.25s tail)
    const tailStart = Math.max(0, left.length - Math.floor(0.25 * sr));
    let tailSum = 0;
    for (let i = tailStart; i < left.length; i++) tailSum += left[i] * left[i];
    const tailFloorRms = Math.sqrt(tailSum / Math.max(1, left.length - tailStart));

    let stemRmsSum = 0, stemPeak = 0, masterRmsSum = 0;
    for (let i = 0; i < left.length; i++) {
      const a = Math.abs(left[i]);
      if (a > stemPeak) stemPeak = a;
      stemRmsSum += left[i] * left[i];
      masterRmsSum += masterL[i] * masterL[i];
    }

    const avgKickLowRms = kickEnergies.reduce((a, b) => a + b, 0) / Math.max(1, kickEnergies.length);
    const avgSnareHighRms = snareEnergies.reduce((a, b) => a + b, 0) / Math.max(1, snareEnergies.length);
    return {
      sampleRate: sr,
      durationSec: Number((left.length / sr).toFixed(2)),
      kickHitCount: kickEnergies.length,
      snareHitCount: snareEnergies.length,
      avgKickLowRms: Number(avgKickLowRms.toFixed(4)),
      minKickLowRms: Number(Math.min(...kickEnergies).toFixed(4)),
      avgSnareHighRms: Number(avgSnareHighRms.toFixed(4)),
      minSnareHighRms: Number(Math.min(...snareEnergies).toFixed(4)),
      tailFloorRms: Number(tailFloorRms.toFixed(6)),
      drumStemRms: Number(Math.sqrt(stemRmsSum / left.length).toFixed(4)),
      drumStemPeak: Number(stemPeak.toFixed(4)),
      masterRms: Number(Math.sqrt(masterRmsSum / masterL.length).toFixed(4)),
      lowKickSteps: kickDetails.filter((d) => d.rms < 0.015),
      lowSnareSteps: snareDetails.filter((d) => d.rms < 0.008),
    };
  });

  if (renderStats.kickHitCount < 2 || renderStats.snareHitCount < 2) {
    throw new Error('Missing active kick/snare steps: ' + JSON.stringify(renderStats));
  }
  if (renderStats.minKickLowRms < 0.015 || renderStats.minSnareHighRms < 0.008 || renderStats.drumStemPeak < 0.05) {
    throw new Error('Rendered Workspace AI Drums stem has unexpectedly low drum energy: ' + JSON.stringify(renderStats));
  }

  // Test Regenerate + Undo/Redo on current blank-started session
  const beforeRegen = await page.evaluate(() => {
    const p = window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter();
    return { totalTracks: p.tracks.length, drumClipId: p.clips.find((c) => c.type === 'pattern')?.id ?? '' };
  });

  await page.getByTestId('nav-rail-ai-beatmaker').click();
  await page.waitForSelector('[data-testid=\"ai-beatmaker-view\"]');
  await page.getByTestId('ai-beat-prompt-input').fill('trap 140');
  await page.getByTestId('ai-beat-generate-btn').click();
  await page.waitForSelector('[data-testid=\"ai-beat-created-summary\"]');

  const afterRegen = await page.evaluate(() => {
    const p = window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter();
    return {
      totalTracks: p.tracks.length,
      bpm: p.bpm,
      drumClipId: p.clips.find((c) => c.type === 'pattern')?.id ?? '',
      aiDrumTracksCount: p.tracks.filter((t) => t.type === 'drum').length,
    };
  });
  if (afterRegen.bpm !== 140 || afterRegen.drumClipId === beforeRegen.drumClipId || afterRegen.aiDrumTracksCount !== 1) {
    throw new Error('Regenerate failed to replace AI drum clip on dedicated track: ' + JSON.stringify({ beforeRegen, afterRegen }));
  }

  // Undo reverts to 96 BPM beat & previous drum clip; Redo restores 140 BPM beat & new drum clip
  await page.keyboard.press('Control+z');
  const afterUndo = await page.evaluate(() => {
    const p = window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter();
    return { bpm: p.bpm, drumClipId: p.clips.find((c) => c.type === 'pattern')?.id ?? '' };
  });
  await page.keyboard.press('Control+y');
  const afterRedo = await page.evaluate(() => {
    const p = window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter();
    return { bpm: p.bpm, drumClipId: p.clips.find((c) => c.type === 'pattern')?.id ?? '' };
  });
  if (afterUndo.bpm !== 96 || afterUndo.drumClipId !== beforeRegen.drumClipId || afterRedo.bpm !== 140 || afterRedo.drumClipId !== afterRegen.drumClipId) {
    throw new Error('Undo/Redo state mismatch: ' + JSON.stringify({ beforeRegen, afterRegen, afterUndo, afterRedo }));
  }

  // Test Beat Maker Pattern Audition + Playlist flow + Workspace auto-scroll visibility + offline render:
  await page.getByTestId('nav-rail-dashboard').click();
  await page.locator('[data-testid=\"dashboard-view\"] button').filter({ hasText: /Create Project|إنشاء مشروع جديد/i }).first().click();
  await page.waitForSelector('[data-testid=\"playlist-view\"]');
  await page.getByTestId('nav-rail-sequencer').click();
  const emptyPatBtn = page.locator('[data-testid=\"sequencer-empty-state\"] button').first();
  if (await emptyPatBtn.isVisible().catch(() => false)) {
    await emptyPatBtn.click();
  }
  await page.waitForSelector('[data-testid=\"sequencer-view\"]');
  // Load first free drum kit so pattern has kick + snare + hat lanes active
  const kitSelect = page.locator('[data-testid=\"sequencer-view\"] select[aria-label=\"Load Drum Kit\"]');
  const firstKitId = await kitSelect.locator('option:not([disabled])').first().getAttribute('value');
  if (firstKitId) await kitSelect.selectOption(firstKitId);

  // Test Pattern Audition mode: toggle Pattern -> Play -> verify playhead/no duplicates -> Stop -> verify 0 stuck voices
  await page.getByTestId('sequencer-mode-pattern').click();
  const patAudBefore = await page.evaluate(() => window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.getPatternAudition());
  if (!patAudBefore) throw new Error('Pattern audition mode did not activate auditionPatternId');
  await page.getByTestId('sequencer-play-btn').click();
  await page.waitForFunction(() => {
    const b = document.querySelector('[data-testid=\"sequencer-play-btn\"]');
    return b && /Stop|إيقاف/i.test(b.textContent || '');
  }, null, { timeout: 4000 });
  await page.waitForTimeout(350);
  const audDuring = await page.evaluate(() => {
    const b = window.__CARRASCO_AUDIO_BRIDGE__;
    return {
      beat: b.audioEngine.getPlayheadBeat(),
      snap: b.audioDiagnostics.getSnapshot(0),
    };
  });
  await page.getByTestId('sequencer-play-btn').click();
  await page.waitForFunction(() => {
    const b = document.querySelector('[data-testid=\"sequencer-play-btn\"]');
    return b && !/Stop|إيقاف/i.test(b.textContent || '');
  }, null, { timeout: 4000 });
  await page.waitForTimeout(150);
  const audAfterStop = await page.evaluate(() => window.__CARRASCO_AUDIO_BRIDGE__.audioDiagnostics.getSnapshot(0));
  if (audDuring.snap.duplicateScheduledCount !== 0 || audDuring.snap.duplicateBeatIterCount !== 0) {
    throw new Error('Pattern audition produced duplicate scheduling: ' + JSON.stringify(audDuring));
  }
  if (audAfterStop.activeLiveVoices !== 0 || audAfterStop.activeScheduledVoices !== 0 || audAfterStop.sourcesAlive !== 0 || audAfterStop.oscillatorsAlive !== 0) {
    throw new Error('Pattern audition left stuck voices after Stop: ' + JSON.stringify(audAfterStop));
  }

  // Click + Playlist and confirm Added to the Workspace appears
  await page.getByTestId('sequencer-add-to-playlist-btn').click();
  await page.waitForSelector('[data-testid=\"sequencer-added-confirm\"]');
  const confirmText = (await page.getByTestId('sequencer-added-confirm').innerText()).trim();
  const toastText = (await page.getByTestId('studio-toast').innerText()).trim();
  if (!confirmText.includes('Added to the Workspace') || !toastText.includes('Added to the Workspace')) {
    throw new Error('Expected \"Added to the Workspace\" confirmation, got: ' + JSON.stringify({ confirmText, toastText }));
  }

  const userDrumState = await page.evaluate(() => {
    const p = window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter();
    return {
      drumTrackIds: p.tracks.filter((t) => t.type === 'drum').map((t) => t.id),
      userClipIds: p.clips.filter((c) => c.type === 'pattern').map((c) => c.id),
    };
  });

  // Switch to Workspace -> verify Track count, pattern clip, AND offline kick/snare energy from + Playlist
  await page.getByTestId('nav-rail-playlist').click();
  await page.waitForSelector('[data-testid=\"playlist-view\"]');
  const afterPlusPlaylistRender = await page.evaluate(async () => {
    const eng = window.__CARRASCO_AUDIO_BRIDGE__.audioEngine;
    const p = eng.projectGetter();
    const res = await eng.renderOfflineMixWithStems(p, { sampleRateOverride: 44100 });
    const sr = res.master.sampleRate;
    const drumTrack = p.tracks.find((t) => t.type === 'drum');
    const patClip = drumTrack ? p.clips.find((c) => c.trackId === drumTrack.id && c.type === 'pattern') : null;
    const pat = patClip ? p.patterns.find((pt) => pt.id === patClip.patternId) : null;
    const stem = drumTrack ? res.trackAudios[drumTrack.id] : null;
    const buf = stem ? stem.left : new Float32Array(0);
    const dt = 1 / sr;
    const aLp = dt / (1 / (2 * Math.PI * 180) + dt);
    const aHp = (1 / (2 * Math.PI * 350)) / (1 / (2 * Math.PI * 350) + dt);
    const lowBand = new Float32Array(buf.length);
    const highBand = new Float32Array(buf.length);
    let yLp = 0, yHp = 0, prevX = 0, peak = 0, rmsSum = 0;
    for (let i = 0; i < buf.length; i++) {
      const x = buf[i];
      const a = Math.abs(x);
      if (a > peak) peak = a;
      rmsSum += x * x;
      yLp = yLp + aLp * (x - yLp);
      lowBand[i] = yLp;
      yHp = aHp * (yHp + x - prevX);
      highBand[i] = yHp;
      prevX = x;
    }
    const secPerStep = 60 / p.bpm / 4;
    const clampedSwing = Math.max(0, Math.min(1, p.swing || 0));
    const stepTimeSec = (stepIdx) =>
      (patClip ? patClip.startBeat : 0) * (60 / p.bpm) + stepIdx * secPerStep + (stepIdx % 2 === 1 ? secPerStep * clampedSwing * 0.45 : 0);
    const bandRms = (arr, stepIdx, durSec) => {
      const t0 = stepTimeSec(stepIdx);
      const s0 = Math.max(0, Math.floor(t0 * sr));
      const s1 = Math.min(arr.length, Math.floor((t0 + durSec) * sr));
      if (s1 <= s0) return 0;
      let s = 0;
      for (let i = s0; i < s1; i++) s += arr[i] * arr[i];
      return Math.sqrt(s / (s1 - s0));
    };
    const kickLane = pat?.lanes.find((l) => l.sampleType === 'kick');
    const snareLane = pat?.lanes.find((l) => l.sampleType === 'snare');
    const totalSteps = patClip ? Math.round(patClip.durationBeats * 4) : 0;
    const kickVals = [], snareVals = [];
    for (let s = 0; s < totalSteps && pat; s++) {
      const st = s % pat.stepsCount;
      if (kickLane?.steps[st]?.active) kickVals.push(bandRms(lowBand, s, 0.12));
      if (snareLane?.steps[st]?.active) snareVals.push(bandRms(highBand, s, 0.10));
    }
    const avgKickLowRms = kickVals.reduce((a, b) => a + b, 0) / Math.max(1, kickVals.length);
    const avgSnareHighRms = snareVals.reduce((a, b) => a + b, 0) / Math.max(1, snareVals.length);
    return {
      auditionCleared: eng.getPatternAudition() === null,
      tracksCount: p.tracks.length,
      clipsCount: p.clips.length,
      patternClipsCount: p.clips.filter((c) => c.type === 'pattern').length,
      patClipStart: patClip?.startBeat ?? null,
      patClipDur: patClip?.durationBeats ?? null,
      patSteps: pat?.stepsCount ?? null,
      kickHitCount: kickVals.length,
      snareHitCount: snareVals.length,
      avgKickLowRms: Number(avgKickLowRms.toFixed(4)),
      minKickLowRms: Number((kickVals.length ? Math.min(...kickVals) : 0).toFixed(4)),
      avgSnareHighRms: Number(avgSnareHighRms.toFixed(4)),
      minSnareHighRms: Number((snareVals.length ? Math.min(...snareVals) : 0).toFixed(4)),
      drumStemRms: Number(Math.sqrt(rmsSum / Math.max(1, buf.length)).toFixed(4)),
      drumStemPeak: Number(peak.toFixed(4)),
    };
  });
  if (
    !afterPlusPlaylistRender.auditionCleared ||
    afterPlusPlaylistRender.tracksCount < 1 ||
    afterPlusPlaylistRender.patternClipsCount < 1 ||
    afterPlusPlaylistRender.drumStemPeak < 0.05 ||
    afterPlusPlaylistRender.minKickLowRms < 0.015 ||
    afterPlusPlaylistRender.minSnareHighRms < 0.008
  ) {
    throw new Error('+ Playlist Workspace or offline render failed: ' + JSON.stringify(afterPlusPlaylistRender));
  }

  // Generate AI Beat on top of existing User Drum track -> must create separate AI Drums track & preserve user drums
  await page.getByTestId('nav-rail-ai-beatmaker').click();
  await page.getByTestId('ai-beat-prompt-input').fill('East Coast 96 bpm');
  await page.getByTestId('ai-beat-generate-btn').click();
  await page.waitForSelector('[data-testid=\"ai-beat-created-summary\"]');
  const withUserDrumsAfterAi = await page.evaluate(() => {
    const p = window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter();
    return {
      drumTracks: p.tracks.filter((t) => t.type === 'drum').map((t) => ({ id: t.id, name: t.name })),
      patternClips: p.clips.filter((c) => c.type === 'pattern').map((c) => ({ id: c.id, trackId: c.trackId, isAi: Boolean(c.isAiGenerated) })),
    };
  });
  if (
    withUserDrumsAfterAi.drumTracks.length !== 2 ||
    !userDrumState.userClipIds.every((id) => withUserDrumsAfterAi.patternClips.some((c) => c.id === id)) ||
    !withUserDrumsAfterAi.patternClips.some((c) => c.isAi && c.trackId !== userDrumState.drumTrackIds[0])
  ) {
    throw new Error('Existing user drum track was overwritten instead of creating AI Drums track: ' + JSON.stringify({ userDrumState, withUserDrumsAfterAi }));
  }

  // Exact user scenario: generate AI Beat -> open Beat Maker -> tap + Playlist -> go to Workspace -> count tracks & clips -> render Workspace offline
  await page.getByTestId('nav-rail-sequencer').click();
  await page.waitForSelector('[data-testid=\"sequencer-view\"]');
  await page.getByTestId('sequencer-add-to-playlist-btn').click();
  await page.waitForSelector('[data-testid=\"sequencer-added-confirm\"]');
  await page.getByTestId('nav-rail-playlist').click();
  await page.waitForSelector('[data-testid=\"playlist-view\"]');
  const afterGenPlusPlaylistRender = await page.evaluate(async () => {
    const eng = window.__CARRASCO_AUDIO_BRIDGE__.audioEngine;
    const p = eng.projectGetter();
    const res = await eng.renderOfflineMixWithStems(p, { sampleRateOverride: 44100 });
    const sr = res.master.sampleRate;
    const drumTracks = p.tracks.filter((t) => t.type === 'drum');
    const selectedTrack = drumTracks.find((t) => t.id === p.selectedTrackId) ?? drumTracks[drumTracks.length - 1];
    const patClips = selectedTrack ? p.clips.filter((c) => c.trackId === selectedTrack.id && c.type === 'pattern') : [];
    const targetClip = patClips[patClips.length - 1] ?? null;
    const pat = targetClip ? p.patterns.find((pt) => pt.id === targetClip.patternId) : null;
    const stem = selectedTrack ? res.trackAudios[selectedTrack.id] : null;
    const buf = stem ? stem.left : new Float32Array(0);
    const dt = 1 / sr;
    const aLp = dt / (1 / (2 * Math.PI * 180) + dt);
    const aHp = (1 / (2 * Math.PI * 350)) / (1 / (2 * Math.PI * 350) + dt);
    const lowBand = new Float32Array(buf.length);
    const highBand = new Float32Array(buf.length);
    let yLp = 0, yHp = 0, prevX = 0, peak = 0, rmsSum = 0;
    for (let i = 0; i < buf.length; i++) {
      const x = buf[i];
      const a = Math.abs(x);
      if (a > peak) peak = a;
      rmsSum += x * x;
      yLp = yLp + aLp * (x - yLp);
      lowBand[i] = yLp;
      yHp = aHp * (yHp + x - prevX);
      highBand[i] = yHp;
      prevX = x;
    }
    const secPerStep = 60 / p.bpm / 4;
    const clampedSwing = Math.max(0, Math.min(1, p.swing || 0));
    const stepTimeSec = (stepIdx) =>
      (targetClip ? targetClip.startBeat : 0) * (60 / p.bpm) + stepIdx * secPerStep + (stepIdx % 2 === 1 ? secPerStep * clampedSwing * 0.45 : 0);
    const bandRms = (arr, stepIdx, durSec) => {
      const t0 = stepTimeSec(stepIdx);
      const s0 = Math.max(0, Math.floor(t0 * sr));
      const s1 = Math.min(arr.length, Math.floor((t0 + durSec) * sr));
      if (s1 <= s0) return 0;
      let s = 0;
      for (let i = s0; i < s1; i++) s += arr[i] * arr[i];
      return Math.sqrt(s / (s1 - s0));
    };
    const kickLane = pat?.lanes.find((l) => l.sampleType === 'kick');
    const snareLane = pat?.lanes.find((l) => l.sampleType === 'snare');
    const totalSteps = targetClip ? Math.round(targetClip.durationBeats * 4) : 0;
    const kickVals = [], snareVals = [];
    for (let s = 0; s < totalSteps && pat; s++) {
      const st = s % pat.stepsCount;
      if (kickLane?.steps[st]?.active) kickVals.push(bandRms(lowBand, s, 0.12));
      if (snareLane?.steps[st]?.active) snareVals.push(bandRms(highBand, s, 0.10));
    }
    const avgKickLowRms = kickVals.reduce((a, b) => a + b, 0) / Math.max(1, kickVals.length);
    const avgSnareHighRms = snareVals.reduce((a, b) => a + b, 0) / Math.max(1, snareVals.length);
    return {
      tracksCount: p.tracks.length,
      clipsCount: p.clips.length,
      patternClipsCount: p.clips.filter((c) => c.type === 'pattern').length,
      targetTrackName: selectedTrack?.name ?? '',
      targetClipStart: targetClip?.startBeat ?? null,
      targetClipDur: targetClip?.durationBeats ?? null,
      avgKickLowRms: Number(avgKickLowRms.toFixed(4)),
      minKickLowRms: Number((kickVals.length ? Math.min(...kickVals) : 0).toFixed(4)),
      avgSnareHighRms: Number(avgSnareHighRms.toFixed(4)),
      minSnareHighRms: Number((snareVals.length ? Math.min(...snareVals) : 0).toFixed(4)),
      drumStemRms: Number(Math.sqrt(rmsSum / Math.max(1, buf.length)).toFixed(4)),
      drumStemPeak: Number(peak.toFixed(4)),
    };
  });
  if (
    afterGenPlusPlaylistRender.tracksCount < 5 ||
    afterGenPlusPlaylistRender.patternClipsCount < 2 ||
    afterGenPlusPlaylistRender.avgKickLowRms < 0.015 ||
    afterGenPlusPlaylistRender.avgSnareHighRms < 0.008
  ) {
    throw new Error('Generate -> Beat Maker -> + Playlist -> Workspace render failed: ' + JSON.stringify(afterGenPlusPlaylistRender));
  }

  // Create 5 melodic tracks on 800x360 viewport (no drum track yet) -> Beat Maker -> + Playlist -> Workspace must auto-scroll bottom Drums track into view
  await page.setViewportSize({ width: 800, height: 360 });
  await page.getByTestId('nav-rail-dashboard').click();
  await page.locator('[data-testid=\"dashboard-view\"] button').filter({ hasText: /Create Project|إنشاء مشروع جديد/i }).first().click();
  await page.waitForSelector('[data-testid=\"playlist-view\"]');
  for (let i = 0; i < 5; i++) {
    await page.getByTestId('playlist-add-midi-btn').click();
  }
  await page.getByTestId('nav-rail-sequencer').click();
  const emptyPatBtn2 = page.locator('[data-testid=\"sequencer-empty-state\"] button').first();
  if (await emptyPatBtn2.isVisible().catch(() => false)) {
    await emptyPatBtn2.click();
  }
  await page.waitForSelector('[data-testid=\"sequencer-view\"]');
  await page.getByTestId('sequencer-add-to-playlist-btn').click();
  await page.waitForSelector('[data-testid=\"sequencer-added-confirm\"]');
  await page.getByTestId('nav-rail-playlist').click();
  await page.waitForSelector('[data-testid=\"playlist-view\"]');
  await page.waitForTimeout(200);
  const visibilityCheck = await page.evaluate(() => {
    const p = window.__CARRASCO_AUDIO_BRIDGE__.audioEngine.projectGetter();
    const sc = document.querySelector('[data-testid=\"playlist-scroll-container\"]');
    const selectedId = p.selectedTrackId;
    const idx = p.tracks.findIndex((t) => t.id === selectedId);
    const scRect = sc ? sc.getBoundingClientRect() : null;
    const listChild = sc?.firstElementChild;
    const rowEl = listChild && idx >= 0 ? listChild.children[idx + 1] : null;
    const rowRect = rowEl ? rowEl.getBoundingClientRect() : null;
    return {
      tracksCount: p.tracks.length,
      selectedTrackIdx: idx,
      selectedTrackName: p.tracks[idx]?.name ?? '',
      scrollTop: sc ? Math.round(sc.scrollTop) : -1,
      rowInView: Boolean(scRect && rowRect && rowRect.bottom <= scRect.bottom + 4 && rowRect.top >= scRect.top - 4),
    };
  });
  if (visibilityCheck.tracksCount !== 6 || visibilityCheck.selectedTrackIdx !== 5 || visibilityCheck.scrollTop <= 0 || !visibilityCheck.rowInView) {
    throw new Error('Workspace track list did not scroll below-the-fold Drums track into view: ' + JSON.stringify(visibilityCheck));
  }

  if (consoleErrors.length > 0) throw new Error('Part 4 console errors: ' + consoleErrors.join(' | '));
  return {
    passed: true,
    summaryText,
    labelBeforePlay,
    labelDuringPlay,
    wsInspection,
    renderStats,
    afterRegen,
    afterUndo,
    afterRedo,
    audDuringBeat: audDuring.beat,
    auditionStats: {
      enginesCreated: audDuring.snap.enginesCreated,
      contextsCreated: audDuring.snap.contextsCreated,
      scheduledEventsTotal: audDuring.snap.scheduledEventsTotal,
      duplicateScheduledCount: audDuring.snap.duplicateScheduledCount,
      duplicateBeatIterCount: audDuring.snap.duplicateBeatIterCount,
      afterStopLiveVoices: audAfterStop.activeLiveVoices,
      afterStopScheduledVoices: audAfterStop.activeScheduledVoices,
      afterStopSourcesAlive: audAfterStop.sourcesAlive,
      afterStopOscillatorsAlive: audAfterStop.oscillatorsAlive,
    },
    afterPlusPlaylistRender,
    withUserDrumsAfterAi,
    afterGenPlusPlaylistRender,
    visibilityCheck,
  };
}" >"${OUT4}" 2>&1; then
  cat "${OUT4}" >&2
  exit 1
fi
awk '/^### Result/{flag=1} /^### Ran Playwright code/{flag=0} flag' "${OUT4}" || cat "${OUT4}"


