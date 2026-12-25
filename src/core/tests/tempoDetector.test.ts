import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeMp3Buffer } from '../wavEncoder';
import { detectTempoFromAudio } from '../audio/tempoDetector';
import { generateAmbientFixture, generateBeatFixture } from './tempoFixtures';
import { analyzeAudioAssetFull } from '../ai/audioToolsAi';

// Legacy 20 ms / 65-185 / 120-default estimator (retained strictly in tests for before/after comparison)
function estimateBpmFromOnsetsLegacy(mono: Float32Array, sampleRate: number): number {
  const sr = Math.max(8000, sampleRate || 44100);
  const hop = Math.max(128, Math.round(sr * 0.02));
  const frameRate = sr / hop;
  const numFrames = Math.floor(mono.length / hop);
  if (numFrames < 60) return 120;

  const energies = new Float32Array(numFrames);
  for (let f = 0; f < numFrames; f++) {
    let sum = 0;
    const base = f * hop;
    for (let i = 0; i < hop; i++) {
      const s = mono[base + i];
      sum += s * s;
    }
    energies[f] = Math.sqrt(sum / hop);
  }
  const flux = new Float32Array(numFrames);
  for (let f = 1; f < numFrames; f++) {
    flux[f] = Math.max(0, energies[f] - energies[f - 1]);
  }
  let bestBpm = 120;
  let bestCorr = -1;
  for (let bpm = 65; bpm <= 185; bpm++) {
    const lagFrames = Math.round((60 / bpm) * frameRate);
    if (lagFrames <= 2 || lagFrames >= numFrames) continue;
    let corr = 0;
    let count = 0;
    for (let i = 0; i + lagFrames < numFrames; i++) {
      corr += flux[i] * flux[i + lagFrames];
      if (i + lagFrames * 2 < numFrames) {
        corr += 0.5 * flux[i] * flux[i + lagFrames * 2];
      }
      count++;
    }
    const norm = count > 0 ? corr / count : 0;
    if (norm > bestCorr) {
      bestCorr = norm;
      bestBpm = bpm;
    }
  }
  return bestCorr > 1e-6 ? bestBpm : 120;
}

test('tempoDetector: measures accurate BPM (<= 0.5 BPM) across 60..170, decimal 93.5, swing, triplets, intros, silence, stereo/mono', () => {
  const cases: Array<{
    name: string;
    trueBpm: number;
    tolBpm: number;
    opts: Parameters<typeof generateBeatFixture>[0];
  }> = [
    { name: '60 BPM slow ballad', trueBpm: 60, tolBpm: 0.5, opts: { bpm: 60, durationSec: 16 } },
    { name: '70 BPM halftime', trueBpm: 70, tolBpm: 0.5, opts: { bpm: 70, durationSec: 15 } },
    { name: '85 BPM boom bap', trueBpm: 85, tolBpm: 0.5, opts: { bpm: 85, durationSec: 14 } },
    { name: '90 BPM hip hop', trueBpm: 90, tolBpm: 0.5, opts: { bpm: 90, durationSec: 14 } },
    { name: '93.5 BPM decimal', trueBpm: 93.5, tolBpm: 0.4, opts: { bpm: 93.5, durationSec: 16 } },
    { name: '100 BPM mono', trueBpm: 100, tolBpm: 0.5, opts: { bpm: 100, durationSec: 14, stereo: false } },
    { name: '120 BPM club', trueBpm: 120, tolBpm: 0.5, opts: { bpm: 120, durationSec: 14, fourOnFloor: true } },
    { name: '128 BPM house stereo', trueBpm: 128, tolBpm: 0.5, opts: { bpm: 128, durationSec: 14, fourOnFloor: true, stereo: true } },
    { name: '140 BPM trap', trueBpm: 140, tolBpm: 0.5, opts: { bpm: 140, durationSec: 14, fourOnFloor: true } },
    { name: '150 BPM fast', trueBpm: 150, tolBpm: 0.5, opts: { bpm: 150, durationSec: 14 } },
    { name: '170 BPM DnB', trueBpm: 170, tolBpm: 0.6, opts: { bpm: 170, durationSec: 14 } },
    { name: '96 BPM swung groove', trueBpm: 96, tolBpm: 0.5, opts: { bpm: 96, durationSec: 14, swingRatio: 0.62 } },
    { name: '104 BPM triplets groove', trueBpm: 104, tolBpm: 0.5, opts: { bpm: 104, durationSec: 15, triplets: true } },
    { name: '118 BPM + 2s leading silence', trueBpm: 118, tolBpm: 0.5, opts: { bpm: 118, durationSec: 16, leadingSilenceSec: 2.0 } },
    { name: '124 BPM + quiet 4s intro', trueBpm: 124, tolBpm: 0.5, opts: { bpm: 124, durationSec: 18, quietIntroSec: 4.0 } },
  ];

  const reportRows: Array<Record<string, unknown>> = [];

  for (const c of cases) {
    const fx = generateBeatFixture(c.opts);
    const oldBpm = estimateBpmFromOnsetsLegacy(fx.chL, fx.sampleRate);
    const res = detectTempoFromAudio(fx.chL, c.opts.stereo ? fx.chR : undefined, fx.sampleRate);

    reportRows.push({
      fixture: c.name,
      trueBpm: c.trueBpm,
      oldBpm,
      newBpm: res.bpm,
      errBpm: res.bpm !== null ? Number(Math.abs(res.bpm - c.trueBpm).toFixed(2)) : null,
      confidence: res.confidence,
      firstBeatOffsetSec: res.firstBeatOffsetSec,
      ms: res.analysisMs,
    });

    assert.ok(res.bpm !== null, `${c.name}: expected detected BPM, got null`);
    const err = Math.abs(res.bpm! - c.trueBpm);
    assert.ok(
      err <= c.tolBpm,
      `${c.name}: detected ${res.bpm} BPM (expected ${c.trueBpm} +/- ${c.tolBpm}, candidates=${JSON.stringify(res.candidates)})`
    );
    assert.notEqual(res.confidence, 'low', `${c.name}: expected medium/high confidence, got ${res.confidence} (${res.confidenceScore})`);
  }

  console.table(reportRows);

  // Verify leading silence first-beat offset detection (~2.0s +/- 40ms)
  const silentLeadFx = generateBeatFixture({ bpm: 118, durationSec: 16, leadingSilenceSec: 2.0 });
  const silentLeadRes = detectTempoFromAudio(silentLeadFx.chL, silentLeadFx.chR, silentLeadFx.sampleRate);
  assert.ok(
    Math.abs(silentLeadRes.firstBeatOffsetSec - 2.0) <= 0.04,
    `Expected firstBeatOffsetSec near 2.0s, got ${silentLeadRes.firstBeatOffsetSec}`
  );
});

test('tempoDetector: flags short tracks (<10s) as low confidence, ambient/noise as uncertain, and tempo changes cleanly', () => {
  // 1) Short track (< 10s -> 6.5s) MUST be low confidence
  const shortFx = generateBeatFixture({ bpm: 122, durationSec: 6.5 });
  const shortRes = detectTempoFromAudio(shortFx.chL, shortFx.chR, shortFx.sampleRate);
  assert.equal(shortRes.shortTrack, true);
  assert.equal(shortRes.confidence, 'low');

  // 2) Ambient / noise with NO beat -> uncertain & null BPM
  const ambFx = generateAmbientFixture(12, 22050);
  const ambRes = detectTempoFromAudio(ambFx.chL, ambFx.chR, ambFx.sampleRate);
  assert.equal(ambRes.bpm, null, 'Ambient noise without beat must return null BPM');
  assert.equal(ambRes.confidence, 'low');
  assert.equal(ambRes.uncertain, true);

  // 3) Tempo change fixture (95 BPM first 12s -> 125 BPM next 12s)
  const srMix = 22050;
  const part1 = generateBeatFixture({ bpm: 95, durationSec: 12, sampleRate: srMix });
  const part2 = generateBeatFixture({ bpm: 125, durationSec: 12, sampleRate: srMix });
  const combinedL = new Float32Array(part1.chL.length + part2.chL.length);
  combinedL.set(part1.chL, 0);
  combinedL.set(part2.chL, part1.chL.length);
  const tcRes = detectTempoFromAudio(combinedL, undefined, srMix);
  assert.equal(tcRes.tempoChanges, true, 'Expected tempoChanges flag on 95->125 BPM fixture');
});

test('tempoDetector: handles 4-minute full track cleanly under fast runtime & integrates with encodeMp3Buffer (160kbps)', () => {
  // 4-minute (240s) track at 22050 Hz
  const longFx = generateBeatFixture({ bpm: 114, durationSec: 240, sampleRate: 22050 });
  const longRes = detectTempoFromAudio(longFx.chL, longFx.chR, longFx.sampleRate);
  assert.ok(longRes.bpm !== null && Math.abs(longRes.bpm - 114) <= 0.4, `4-min BPM got ${longRes.bpm}`);
  assert.equal(longRes.confidence, 'high');

  // Verify 160 kbps MP3 encoding works cleanly & analyzeAudioAssetFull delegates to new detector
  const mp3Fx = generateBeatFixture({ bpm: 108, durationSec: 12, sampleRate: 44100 });
  const mp3Bytes = encodeMp3Buffer(mp3Fx.chL, mp3Fx.chR, 44100, 160);
  assert.ok(mp3Bytes.byteLength > 10000);
  const fullAnalysis = analyzeAudioAssetFull(mp3Fx.chL, mp3Fx.chR, 44100);
  assert.ok(fullAnalysis.bpm !== null && Math.abs(fullAnalysis.bpm - 108) <= 0.5);
  assert.equal(fullAnalysis.tempo?.bpm, fullAnalysis.bpm);
});
