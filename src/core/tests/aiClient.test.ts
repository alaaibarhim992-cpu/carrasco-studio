import test from 'node:test';
import assert from 'node:assert/strict';
import { audioDiagnostics } from '../audioDiagnostics';
import { formatAudioHealthReport } from '../audioInputLogic';
import {
  getAiClientSnapshot,
  requestStructuredAi,
  resetAiClientForTests,
  testAiConnection,
  updateAiSettings,
} from '../ai/aiClient';

test('aiClient Stage B: defaults to auto mode, validates & retries once on schema error, never retries 429', async () => {
  resetAiClientForTests();
  const initial = getAiClientSnapshot();
  assert.equal(initial.settings.mode, 'auto');
  assert.equal(initial.settings.language, 'app');

  const originalFetch = globalThis.fetch;
  try {
    // 1. Validation retry succeeds on 2nd attempt
    let attempt = 0;
    let sawRetryValidation = false;
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      attempt += 1;
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (attempt === 1) {
        return new Response(JSON.stringify({ ok: true, model: 'gemini-3.5-flash-lite', value: -5 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      sawRetryValidation = Array.isArray(body.retryValidationErrors) && body.retryValidationErrors.length > 0;
      return new Response(JSON.stringify({ ok: true, model: 'gemini-3.5-flash-lite', value: 42 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const okRes = await requestStructuredAi<{ value: number }>({
      tool: 'beat',
      endpoint: '/api/ai/beat',
      body: { prompt: 'secret-test-prompt-never-log' },
      validate: (raw) => {
        const obj = raw as { value?: number };
        if (typeof obj?.value !== 'number' || obj.value <= 0) {
          return { ok: false, errors: ['value must be > 0'] };
        }
        return { ok: true, data: { value: obj.value } };
      },
      lang: 'en',
      bypassDebounce: true,
    });

    assert.equal(okRes.ok, true);
    if (okRes.ok) {
      assert.equal(okRes.data.value, 42);
      assert.equal(okRes.source, 'online-ai');
    }
    assert.equal(attempt, 2);
    assert.equal(sawRetryValidation, true);

    // 2. 429 quota NEVER retries and sets shouldFallback=true in auto, false in online
    let quotaCalls = 0;
    globalThis.fetch = (async () => {
      quotaCalls += 1;
      return new Response(JSON.stringify({ ok: false, code: 'quota', error: 'Daily quota exceeded' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const autoQuota = await requestStructuredAi({
      tool: 'assistant',
      endpoint: '/api/ai/assist',
      body: { prompt: 'another-private-prompt' },
      validate: (raw) => ({ ok: true, data: raw }),
      lang: 'en',
      bypassDebounce: true,
    });
    assert.equal(autoQuota.ok, false);
    if (!autoQuota.ok) {
      assert.equal(autoQuota.code, 'quota');
      assert.equal(autoQuota.shouldFallback, true);
    }
    assert.equal(quotaCalls, 1);

    updateAiSettings({ mode: 'online' });
    const onlineQuota = await requestStructuredAi({
      tool: 'audio',
      endpoint: '/api/ai/audio/explain',
      body: { metrics: { lufs: -14 } },
      validate: (raw) => ({ ok: true, data: raw }),
      lang: 'en',
      bypassDebounce: true,
    });
    assert.equal(onlineQuota.ok, false);
    if (!onlineQuota.ok) {
      assert.equal(onlineQuota.code, 'quota');
      assert.equal(onlineQuota.shouldFallback, false);
    }

    // 3. Offline mode never calls fetch
    updateAiSettings({ mode: 'offline' });
    let fetchCalledInOffline = false;
    globalThis.fetch = (async () => {
      fetchCalledInOffline = true;
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    const offlineRes = await requestStructuredAi({
      tool: 'beat',
      endpoint: '/api/ai/beat',
      body: { prompt: 'boom bap' },
      validate: (raw) => ({ ok: true, data: raw }),
      lang: 'en',
      bypassDebounce: true,
    });
    assert.equal(fetchCalledInOffline, false);
    assert.equal(offlineRes.ok, false);
    if (!offlineRes.ok) {
      assert.equal(offlineRes.shouldFallback, true);
    }

    // 4. Audio Health report contains AI section with NO prompts or keys
    const report = formatAudioHealthReport(audioDiagnostics.getSnapshot());
    assert.match(report, /^AI:/m);
    assert.match(report, /Requests \(\d+\/20\):/);
    assert.equal(report.includes('secret-test-prompt-never-log'), false);
    assert.equal(report.includes('another-private-prompt'), false);
    assert.equal(report.includes('AIza'), false);

    // 5. testAiConnection against mock health + ping
    globalThis.fetch = (async (url: string | URL | Request) => {
      const s = String(url);
      if (s.includes('/api/health')) {
        return new Response(JSON.stringify({ ok: true, hasApiKey: true, model: 'gemini-3.5-flash-lite' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ok: true, hasApiKey: true, model: 'gemini-3.5-flash-lite' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const ping = await testAiConnection('en');
    assert.equal(ping.ok, true);
    assert.equal(ping.modelId, 'gemini-3.5-flash-lite');

    const { formatAiErrorMessage } = await import('../ai/aiClient');
    assert.match(
      formatAiErrorMessage('unavailable', 'Server GEMINI_API_KEY is not configured.', 'en'),
      /API key not configured/i
    );
    assert.match(
      formatAiErrorMessage('unavailable', 'Gemini service temporarily unavailable.', 'en'),
      /temporarily unavailable/i
    );
  } finally {
    globalThis.fetch = originalFetch;
    resetAiClientForTests();
  }
});
