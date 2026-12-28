import { resolveApiUrl } from '../../desktop/apiBase';
import { audioDiagnostics } from '../audioDiagnostics';
import { Language } from '../types';
import {
  AIErrorCode,
  AILanguagePreference,
  AIMode,
  AIRequestLogEntry,
  AISettingsState,
  AIToolId,
  ValidationResult,
} from '../types';

export const DEFAULT_AI_MODEL_ID = 'gemini-3.5-flash-lite';
export const AI_SETTINGS_STORAGE_KEY = 'carrasco-ai-settings-v1';
export const AI_REQUEST_LOG_STORAGE_KEY = 'carrasco-ai-requests-v1';
export const OFFLINE_GENERATOR_LABEL_EN = 'Offline generator (not AI)';
export const OFFLINE_GENERATOR_LABEL_AR = 'المولد المحلي بدون إنترنت (ليس ذكاءً اصطناعياً)';

export const COPYRIGHT_GUARDRAIL_TEXT =
  'Never copy or reproduce existing copyrighted songs, melodies, or lyrics. If the user asks for "like [a specific song or artist]", compose an original arrangement inspired only by the general genre era, tempo, mood, and instrumentation.';

export interface AIServerHealthInfo {
  checkedAt: number | null;
  reachable: boolean;
  hasApiKey: boolean | null;
  modelId: string;
}

export interface AIClientSnapshot {
  settings: AISettingsState;
  health: AIServerHealthInfo;
  requests: AIRequestLogEntry[];
  onlineDetected: boolean;
}

export class AiServiceError extends Error {
  public readonly code: AIErrorCode;
  public readonly status?: number;
  public readonly validationErrors?: string[];

  constructor(code: AIErrorCode, message: string, opts?: { status?: number; validationErrors?: string[] }) {
    super(message);
    this.name = 'AiServiceError';
    this.code = code;
    this.status = opts?.status;
    this.validationErrors = opts?.validationErrors;
  }
}

function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function createEmptyCounts(): Record<AIToolId, number> {
  return { beat: 0, assistant: 0, audio: 0, ping: 0 };
}

function defaultSettings(): AISettingsState {
  return {
    mode: 'auto',
    language: 'app',
    creativity: 0.85,
    dailyDate: getTodayDateString(),
    dailyCounts: createEmptyCounts(),
    lastQuotaError: null,
    lastQuotaErrorAt: null,
  };
}

function safeStorageGet(key: string): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(key: string, value: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(key, value);
  } catch {
    // ignore storage quota failures
  }
}

function loadPersistedSettings(): AISettingsState {
  const def = defaultSettings();
  const raw = safeStorageGet(AI_SETTINGS_STORAGE_KEY);
  if (!raw) return def;
  try {
    const parsed = JSON.parse(raw) as Partial<AISettingsState>;
    const today = getTodayDateString();
    const sameDay = parsed.dailyDate === today;
    const mode: AIMode =
      parsed.mode === 'online' || parsed.mode === 'offline' || parsed.mode === 'auto'
        ? parsed.mode
        : 'auto';
    const language: AILanguagePreference =
      parsed.language === 'en' || parsed.language === 'ar' || parsed.language === 'app'
        ? parsed.language
        : 'app';
    const creativity =
      typeof parsed.creativity === 'number' && Number.isFinite(parsed.creativity)
        ? Math.max(0, Math.min(1, Number(parsed.creativity)))
        : 0.75;
    const rawCounts = sameDay && parsed.dailyCounts ? parsed.dailyCounts : createEmptyCounts();
    return {
      mode,
      language,
      creativity,
      dailyDate: today,
      dailyCounts: {
        beat: Number(rawCounts.beat) || 0,
        assistant: Number(rawCounts.assistant) || 0,
        audio: Number(rawCounts.audio) || 0,
        ping: Number(rawCounts.ping) || 0,
      },
      lastQuotaError: sameDay && typeof parsed.lastQuotaError === 'string' ? parsed.lastQuotaError : null,
      lastQuotaErrorAt: sameDay && typeof parsed.lastQuotaErrorAt === 'number' ? parsed.lastQuotaErrorAt : null,
    };
  } catch {
    return def;
  }
}

function loadPersistedRequests(): AIRequestLogEntry[] {
  const raw = safeStorageGet(AI_REQUEST_LOG_STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((it): it is AIRequestLogEntry => Boolean(it && typeof it === 'object' && typeof it.tool === 'string'))
      .slice(-20);
  } catch {
    return [];
  }
}

let settingsState: AISettingsState = loadPersistedSettings();
let requestLogs: AIRequestLogEntry[] = loadPersistedRequests();
let healthState: AIServerHealthInfo = {
  checkedAt: null,
  reachable: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  hasApiKey: null,
  modelId: DEFAULT_AI_MODEL_ID,
};

const listeners = new Set<() => void>();
const recentRequestTimestamps: number[] = [];
const lastToolTriggerAt: Partial<Record<AIToolId, number>> = {};
const inflightTools = new Set<AIToolId>();

function syncDiagnostics(): void {
  audioDiagnostics.updateAiStatus({
    mode: settingsState.mode,
    modelId: healthState.modelId,
    keyStatus:
      healthState.hasApiKey === true
        ? 'present'
        : healthState.hasApiKey === false
        ? 'missing'
        : 'unknown',
    dailyDate: settingsState.dailyDate,
    dailyCounts: { ...settingsState.dailyCounts },
    lastQuotaError: settingsState.lastQuotaError,
  });
  audioDiagnostics.setAiRequests(requestLogs);
}

syncDiagnostics();

function notifyListeners(): void {
  syncDiagnostics();
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore listener errors
    }
  });
}

function ensureCurrentDate(): void {
  const today = getTodayDateString();
  if (settingsState.dailyDate !== today) {
    settingsState = {
      ...settingsState,
      dailyDate: today,
      dailyCounts: createEmptyCounts(),
      lastQuotaError: null,
      lastQuotaErrorAt: null,
    };
    safeStorageSet(AI_SETTINGS_STORAGE_KEY, JSON.stringify(settingsState));
  }
}

export function getAiClientSnapshot(): AIClientSnapshot {
  ensureCurrentDate();
  const navOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  return {
    settings: {
      ...settingsState,
      dailyCounts: { ...settingsState.dailyCounts },
    },
    health: { ...healthState },
    requests: requestLogs.slice(-20),
    onlineDetected: navOnline && healthState.reachable,
  };
}

export function subscribeAiClientState(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function updateAiSettings(patch: Partial<Pick<AISettingsState, 'mode' | 'language' | 'creativity'>>): AISettingsState {
  ensureCurrentDate();
  settingsState = {
    ...settingsState,
    ...(patch.mode ? { mode: patch.mode } : {}),
    ...(patch.language ? { language: patch.language } : {}),
    ...(typeof patch.creativity === 'number' && Number.isFinite(patch.creativity)
      ? { creativity: Math.max(0, Math.min(1, Number(patch.creativity))) }
      : {}),
  };
  safeStorageSet(AI_SETTINGS_STORAGE_KEY, JSON.stringify(settingsState));
  notifyListeners();
  return getAiClientSnapshot().settings;
}

export function clearAiQuotaError(): void {
  settingsState = {
    ...settingsState,
    lastQuotaError: null,
    lastQuotaErrorAt: null,
  };
  safeStorageSet(AI_SETTINGS_STORAGE_KEY, JSON.stringify(settingsState));
  notifyListeners();
}

export function resetAiClientForTests(): void {
  settingsState = defaultSettings();
  requestLogs = [];
  healthState = {
    checkedAt: null,
    reachable: true,
    hasApiKey: null,
    modelId: DEFAULT_AI_MODEL_ID,
  };
  recentRequestTimestamps.length = 0;
  inflightTools.clear();
  Object.keys(lastToolTriggerAt).forEach((k) => {
    delete lastToolTriggerAt[k as AIToolId];
  });
  safeStorageSet(AI_SETTINGS_STORAGE_KEY, JSON.stringify(settingsState));
  safeStorageSet(AI_REQUEST_LOG_STORAGE_KEY, '[]');
  notifyListeners();
}

export function resolveAiLanguage(appLang: Language): Language {
  if (settingsState.language === 'en' || settingsState.language === 'ar') {
    return settingsState.language;
  }
  return appLang;
}

export function getEffectiveTemperature(): number {
  // Maps creativity [0..1] to Gemini temperature [0.20..1.15] (0.85 -> 1.01)
  return Number((0.2 + settingsState.creativity * 0.95).toFixed(2));
}

export function recordAiRequestLog(entry: Omit<AIRequestLogEntry, 'id' | 'ts'>): void {
  ensureCurrentDate();
  const full: AIRequestLogEntry = {
    id: `aireq-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    ts: Date.now(),
    ...entry,
    validationErrors: entry.validationErrors ? entry.validationErrors.slice(0, 180) : null,
  };
  requestLogs = [...requestLogs.slice(-19), full];
  safeStorageSet(AI_REQUEST_LOG_STORAGE_KEY, JSON.stringify(requestLogs));
  if (entry.mode === 'online' || entry.status === 'ok' || entry.status === 'fallback') {
    settingsState = {
      ...settingsState,
      dailyCounts: {
        ...settingsState.dailyCounts,
        [entry.tool]: (settingsState.dailyCounts[entry.tool] ?? 0) + 1,
      },
    };
    safeStorageSet(AI_SETTINGS_STORAGE_KEY, JSON.stringify(settingsState));
  }
  notifyListeners();
}

export function formatAiErrorMessage(code: AIErrorCode, detail: string | undefined, lang: Language): string {
  const isAr = lang === 'ar';
  switch (code) {
    case 'offline':
      return isAr
        ? 'أنت غير متصل بالإنترنت أو الخادم غير متاح. يمكنك التبديل إلى وضع Auto أو Offline.'
        : 'Offline or server unreachable. Switch to Auto or Offline mode to continue locally.';
    case 'invalid_key':
      return isAr
        ? 'مفتاح Gemini على الخادم غير صالح أو مرفوض. تحقق من إعدادات الخادم.'
        : 'Server Gemini API key is invalid or unauthorized. Check server configuration.';
    case 'quota':
      return isAr
        ? 'تم الوصول إلى الحد اليومي لـ Gemini (429)، جرّب لاحقاً أو بدّل إلى وضع Offline.'
        : 'Daily Gemini limit reached (429). Try later or switch to Offline mode.';
    case 'rate_limit':
      return isAr
        ? 'طلبات كثيرة متتالية. انتظر لحظات قبل المحاولة مرة أخرى.'
        : 'Too many requests in a short time. Please wait a moment and try again.';
    case 'timeout':
      return isAr
        ? 'انتهت مهلة الاتصال بنموذج الذكاء الاصطناعي. حاول مجدداً.'
        : 'AI request timed out. Please try again.';
    case 'blocked':
      return isAr
        ? 'تم رفض الطلب بواسطة مرشح الأمان للمحتوى. عدّل الصياغة وجرّب وصفاً موسيقياً أصلياً.'
        : 'Request was blocked by content safety rules. Rephrase with an original musical description.';
    case 'invalid':
      return isAr
        ? `استجابة غير صالحة من النموذج${detail ? `: ${detail}` : '.'}`
        : `Model returned an invalid structured response${detail ? `: ${detail}` : '.'}`;
    case 'unavailable':
      if (detail && !/api[_\s-]?key|not configured|غير مضبوط/i.test(detail)) {
        return isAr
          ? 'خدمة Gemini غير متاحة مؤقتاً حالياً. يمكنك التبديل إلى وضع Auto أو Offline أو المحاولة لاحقاً.'
          : 'Gemini service is temporarily unavailable. Switch to Auto or Offline mode or retry shortly.';
      }
      return isAr
        ? 'خدمة الذكاء الاصطناعي على الخادم غير مهيأة حالياً (مفقود API Key).'
        : 'Server AI service is unavailable (API key not configured on server).';
    case 'forbidden':
      return isAr
        ? 'تم رفض الطلب بسبب سياسة المصدر (Origin).'
        : 'Request rejected by server origin policy.';
    case 'cancelled':
      return isAr ? 'تم إلغاء الطلب.' : 'Request cancelled.';
    default:
      return detail || (isAr ? 'حدث خطأ غير متوقع في خدمة الذكاء الاصطناعي.' : 'Unexpected AI service error.');
  }
}

function classifyHttpError(status: number, bodyCode?: string, bodyMessage?: string): AIErrorCode {
  if (bodyCode === 'quota' || status === 429) {
    if (bodyCode === 'rate_limit') return 'rate_limit';
    return 'quota';
  }
  if (bodyCode === 'invalid_key' || status === 401) return 'invalid_key';
  if (bodyCode === 'forbidden' || status === 403) {
    if (/key|permission|api/i.test(bodyMessage ?? '')) return 'invalid_key';
    return 'forbidden';
  }
  if (bodyCode === 'timeout' || status === 504 || status === 408) return 'timeout';
  if (bodyCode === 'blocked' || status === 422) return 'blocked';
  if (bodyCode === 'invalid' || status === 400) return 'invalid';
  if (bodyCode === 'unavailable' || status === 503) return 'unavailable';
  if (/quota|429|resource_exhausted/i.test(bodyMessage ?? '')) return 'quota';
  if (/timeout|timed out/i.test(bodyMessage ?? '')) return 'timeout';
  if (/api key|invalid.*key|permission_denied/i.test(bodyMessage ?? '')) return 'invalid_key';
  if (/safety|blocked/i.test(bodyMessage ?? '')) return 'blocked';
  return 'unknown';
}

function createMergedAbortSignal(
  externalSignal: AbortSignal | undefined,
  timeoutMs: number
): { signal: AbortSignal; didTimeout: () => boolean; cleanup: () => void } {
  const controller = new AbortController();
  let timedOut = false;
  const timer = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort(new DOMException('AI request timeout', 'AbortError'));
  }, Math.max(1000, timeoutMs));

  const onExtAbort = () => {
    controller.abort(externalSignal?.reason ?? new DOMException('Aborted', 'AbortError'));
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      onExtAbort();
    } else {
      externalSignal.addEventListener('abort', onExtAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      globalThis.clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExtAbort);
      }
    },
  };
}

function isClientNavigatorOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function checkClientRateLimit(tool: AIToolId, bypassDebounce?: boolean): AIErrorCode | null {
  const now = Date.now();
  // Never falsely block rapid sequential Beat clicks once the prior request finished;
  // still block concurrent duplicate triggers while in flight.
  const minDebounceMs = tool === 'ping' ? 200 : tool === 'beat' ? 0 : 450;
  if (!bypassDebounce) {
    const prev = lastToolTriggerAt[tool] ?? 0;
    if (inflightTools.has(tool) || (minDebounceMs > 0 && now - prev < minDebounceMs)) {
      return 'rate_limit';
    }
  }
  while (recentRequestTimestamps.length > 0 && now - recentRequestTimestamps[0] > 60_000) {
    recentRequestTimestamps.shift();
  }
  if (recentRequestTimestamps.length >= 45) {
    return 'rate_limit';
  }
  recentRequestTimestamps.push(now);
  lastToolTriggerAt[tool] = now;
  return null;
}

export async function fetchServerAiHealth(signal?: AbortSignal): Promise<AIServerHealthInfo> {
  if (isClientNavigatorOffline()) {
    healthState = { ...healthState, checkedAt: Date.now(), reachable: false };
    notifyListeners();
    return { ...healthState };
  }
  const merged = createMergedAbortSignal(signal, 7000);
  try {
    const res = await fetch(resolveApiUrl('/api/health'), {
      method: 'GET',
      signal: merged.signal,
    });
    if (!res.ok) {
      healthState = { ...healthState, checkedAt: Date.now(), reachable: false };
      notifyListeners();
      return { ...healthState };
    }
    const data = (await res.json()) as {
      ok?: boolean;
      hasApiKey?: boolean;
      model?: string;
    };
    healthState = {
      checkedAt: Date.now(),
      reachable: Boolean(data.ok),
      hasApiKey: typeof data.hasApiKey === 'boolean' ? data.hasApiKey : healthState.hasApiKey,
      modelId: typeof data.model === 'string' && data.model.trim() ? data.model.trim() : healthState.modelId,
    };
    notifyListeners();
    return { ...healthState };
  } catch {
    healthState = { ...healthState, checkedAt: Date.now(), reachable: false };
    notifyListeners();
    return { ...healthState };
  } finally {
    merged.cleanup();
  }
}

export async function testAiConnection(
  lang: Language = 'en',
  signal?: AbortSignal
): Promise<{
  ok: boolean;
  latencyMs: number;
  modelId: string;
  hasApiKey: boolean;
  code?: AIErrorCode;
  message: string;
}> {
  const uiLang = resolveAiLanguage(lang);
  const start = Date.now();
  if (isClientNavigatorOffline()) {
    const latencyMs = Date.now() - start;
    healthState = { ...healthState, checkedAt: Date.now(), reachable: false };
    recordAiRequestLog({
      tool: 'ping',
      mode: 'online',
      status: 'error',
      latencyMs,
      validationErrors: null,
      errorCode: 'offline',
    });
    return {
      ok: false,
      latencyMs,
      modelId: healthState.modelId,
      hasApiKey: Boolean(healthState.hasApiKey),
      code: 'offline',
      message: formatAiErrorMessage('offline', undefined, uiLang),
    };
  }

  const merged = createMergedAbortSignal(signal, 15000);
  try {
    const health = await fetchServerAiHealth(merged.signal);
    const res = await fetch(resolveApiUrl('/api/ai/ping'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uiLanguage: uiLang }),
      signal: merged.signal,
    });
    const latencyMs = Date.now() - start;
    const payload = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      model?: string;
      hasApiKey?: boolean;
      code?: string;
      error?: string;
    };
    if (!res.ok || !payload.ok) {
      const code = classifyHttpError(res.status, payload.code, payload.error);
      if (code === 'quota') {
        settingsState = {
          ...settingsState,
          lastQuotaError: formatAiErrorMessage('quota', payload.error, uiLang),
          lastQuotaErrorAt: Date.now(),
        };
        safeStorageSet(AI_SETTINGS_STORAGE_KEY, JSON.stringify(settingsState));
      }
      if (typeof payload.hasApiKey === 'boolean') {
        healthState = { ...healthState, hasApiKey: payload.hasApiKey };
      }
      recordAiRequestLog({
        tool: 'ping',
        mode: 'online',
        status: 'error',
        latencyMs,
        validationErrors: null,
        errorCode: code,
      });
      return {
        ok: false,
        latencyMs,
        modelId: payload.model || health.modelId,
        hasApiKey: payload.hasApiKey ?? Boolean(health.hasApiKey),
        code,
        message: formatAiErrorMessage(code, payload.error, uiLang),
      };
    }

    healthState = {
      checkedAt: Date.now(),
      reachable: true,
      hasApiKey: true,
      modelId: payload.model || health.modelId,
    };
    clearAiQuotaError();
    recordAiRequestLog({
      tool: 'ping',
      mode: 'online',
      status: 'ok',
      latencyMs,
      validationErrors: null,
      errorCode: null,
    });
    return {
      ok: true,
      latencyMs,
      modelId: healthState.modelId,
      hasApiKey: true,
      message:
        uiLang === 'ar'
          ? `الاتصال ناجح (${healthState.modelId}) · ${latencyMs} ms`
          : `Connected (${healthState.modelId}) · ${latencyMs} ms`,
    };
  } catch (err) {
    const latencyMs = Date.now() - start;
    const abortedByUser = Boolean(signal?.aborted);
    const code: AIErrorCode = abortedByUser ? 'cancelled' : merged.didTimeout() ? 'timeout' : 'offline';
    if (code === 'offline') {
      healthState = { ...healthState, checkedAt: Date.now(), reachable: false };
    }
    recordAiRequestLog({
      tool: 'ping',
      mode: 'online',
      status: abortedByUser ? 'cancelled' : 'error',
      latencyMs,
      validationErrors: null,
      errorCode: code,
    });
    return {
      ok: false,
      latencyMs,
      modelId: healthState.modelId,
      hasApiKey: Boolean(healthState.hasApiKey),
      code,
      message: formatAiErrorMessage(code, err instanceof Error ? err.message : undefined, uiLang),
    };
  } finally {
    merged.cleanup();
  }
}

export type StructuredAiOutcome<T> =
  | {
      ok: true;
      data: T;
      source: 'online-ai';
      modelId: string;
      latencyMs: number;
    }
  | {
      ok: false;
      shouldFallback: boolean;
      code: AIErrorCode;
      error: string;
      validationErrors?: string[];
    };

export async function requestStructuredAi<T>(opts: {
  tool: AIToolId;
  endpoint: string;
  body: Record<string, unknown>;
  validate: (raw: unknown) => ValidationResult<T>;
  extractPayload?: (responseJson: Record<string, unknown>) => unknown;
  lang: Language;
  signal?: AbortSignal;
  timeoutMs?: number;
  bypassDebounce?: boolean;
}): Promise<StructuredAiOutcome<T>> {
  const uiLang = resolveAiLanguage(opts.lang);
  const mode = settingsState.mode;
  const start = Date.now();

  if (mode === 'offline') {
    return {
      ok: false,
      shouldFallback: true,
      code: 'offline',
      error: uiLang === 'ar' ? OFFLINE_GENERATOR_LABEL_AR : OFFLINE_GENERATOR_LABEL_EN,
    };
  }

  if (isClientNavigatorOffline()) {
    healthState = { ...healthState, checkedAt: Date.now(), reachable: false };
    const msg = formatAiErrorMessage('offline', undefined, uiLang);
    recordAiRequestLog({
      tool: opts.tool,
      mode: 'online',
      status: mode === 'auto' ? 'fallback' : 'error',
      latencyMs: Date.now() - start,
      validationErrors: null,
      errorCode: 'offline',
    });
    return {
      ok: false,
      shouldFallback: mode === 'auto',
      code: 'offline',
      error: msg,
    };
  }

  const rateIssue = checkClientRateLimit(opts.tool, opts.bypassDebounce);
  if (rateIssue) {
    return {
      ok: false,
      shouldFallback: false,
      code: rateIssue,
      error: formatAiErrorMessage(rateIssue, undefined, uiLang),
    };
  }

  inflightTools.add(opts.tool);
  const timeoutMs = opts.timeoutMs ?? 28000;
  let transientRetried = false;
  let validationRetried = false;
  let pendingValidationErrors: string[] | undefined;

  try {
    while (true) {
      if (opts.signal?.aborted) {
        recordAiRequestLog({
          tool: opts.tool,
          mode: 'online',
          status: 'cancelled',
          latencyMs: Date.now() - start,
          validationErrors: null,
          errorCode: 'cancelled',
        });
        return {
          ok: false,
          shouldFallback: false,
          code: 'cancelled',
          error: formatAiErrorMessage('cancelled', undefined, uiLang),
        };
      }

      const merged = createMergedAbortSignal(opts.signal, timeoutMs);
      try {
        const res = await fetch(resolveApiUrl(opts.endpoint), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...opts.body,
            uiLanguage: uiLang,
            temperature: getEffectiveTemperature(),
            ...(pendingValidationErrors ? { retryValidationErrors: pendingValidationErrors } : {}),
          }),
          signal: merged.signal,
        });

        const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        if (!res.ok) {
          const serverMsg = typeof payload.error === 'string' ? payload.error : undefined;
          const serverCode = typeof payload.code === 'string' ? payload.code : undefined;
          const code = classifyHttpError(res.status, serverCode, serverMsg);

          if ((res.status === 503 || res.status === 504) && code !== 'unavailable' && !transientRetried) {
            transientRetried = true;
            await new Promise((r) => globalThis.setTimeout(r, 450));
            continue;
          }

          if (code === 'quota') {
            settingsState = {
              ...settingsState,
              lastQuotaError: formatAiErrorMessage('quota', serverMsg, uiLang),
              lastQuotaErrorAt: Date.now(),
            };
            safeStorageSet(AI_SETTINGS_STORAGE_KEY, JSON.stringify(settingsState));
          }
          if (code === 'unavailable') {
            healthState = { ...healthState, checkedAt: Date.now(), hasApiKey: false };
          }

          const canFallback =
            mode === 'auto' && (code === 'offline' || code === 'quota' || code === 'unavailable' || code === 'timeout' || code === 'invalid_key');
          const latencyMs = Date.now() - start;
          recordAiRequestLog({
            tool: opts.tool,
            mode: 'online',
            status: canFallback ? 'fallback' : 'error',
            latencyMs,
            validationErrors: null,
            errorCode: code,
          });
          return {
            ok: false,
            shouldFallback: canFallback,
            code,
            error: formatAiErrorMessage(code, serverMsg, uiLang),
          };
        }

        const candidate = opts.extractPayload ? opts.extractPayload(payload) : payload;
        const checked = opts.validate(candidate);
        if (checked.ok === false) {
          const errs = checked.errors.slice(0, 8);
          if (!validationRetried) {
            validationRetried = true;
            pendingValidationErrors = errs;
            continue;
          }
          const errSummary = errs.join('; ');
          recordAiRequestLog({
            tool: opts.tool,
            mode: 'online',
            status: 'error',
            latencyMs: Date.now() - start,
            validationErrors: errSummary,
            errorCode: 'invalid',
          });
          return {
            ok: false,
            shouldFallback: false,
            code: 'invalid',
            error: formatAiErrorMessage('invalid', errSummary, uiLang),
            validationErrors: errs,
          };
        }

        const modelId =
          typeof payload.model === 'string' && payload.model.trim()
            ? payload.model.trim()
            : healthState.modelId;
        healthState = {
          checkedAt: Date.now(),
          reachable: true,
          hasApiKey: true,
          modelId,
        };
        const latencyMs = Date.now() - start;
        recordAiRequestLog({
          tool: opts.tool,
          mode: 'online',
          status: 'ok',
          latencyMs,
          validationErrors: pendingValidationErrors ? `retried(${pendingValidationErrors.join('; ')})` : null,
          errorCode: null,
        });
        return {
          ok: true,
          data: checked.data,
          source: 'online-ai',
          modelId,
          latencyMs,
        };
      } catch (err) {
        const abortedByUser = Boolean(opts.signal?.aborted);
        if (abortedByUser) {
          recordAiRequestLog({
            tool: opts.tool,
            mode: 'online',
            status: 'cancelled',
            latencyMs: Date.now() - start,
            validationErrors: null,
            errorCode: 'cancelled',
          });
          return {
            ok: false,
            shouldFallback: false,
            code: 'cancelled',
            error: formatAiErrorMessage('cancelled', undefined, uiLang),
          };
        }

        const isTimeout = merged.didTimeout();
        if (!transientRetried && !isTimeout) {
          transientRetried = true;
          await new Promise((r) => globalThis.setTimeout(r, 350));
          continue;
        }

        const code: AIErrorCode = isTimeout ? 'timeout' : 'offline';
        if (code === 'offline') {
          healthState = { ...healthState, checkedAt: Date.now(), reachable: false };
        }
        const canFallback = mode === 'auto';
        recordAiRequestLog({
          tool: opts.tool,
          mode: 'online',
          status: canFallback ? 'fallback' : 'error',
          latencyMs: Date.now() - start,
          validationErrors: null,
          errorCode: code,
        });
        return {
          ok: false,
          shouldFallback: canFallback,
          code,
          error: formatAiErrorMessage(code, err instanceof Error ? err.message : undefined, uiLang),
        };
      } finally {
        merged.cleanup();
      }
    }
  } finally {
    inflightTools.delete(opts.tool);
  }
}

export async function streamAiAssistantChat(opts: {
  endpoint: string;
  body: Record<string, unknown>;
  lang: Language;
  signal?: AbortSignal;
  timeoutMs?: number;
  onToken: (chunkText: string) => void;
}): Promise<
  | { ok: true; text: string; modelId: string; latencyMs: number }
  | { ok: false; shouldFallback: boolean; code: AIErrorCode; error: string }
> {
  const uiLang = resolveAiLanguage(opts.lang);
  const mode = settingsState.mode;
  const start = Date.now();

  if (mode === 'offline') {
    return {
      ok: false,
      shouldFallback: true,
      code: 'offline',
      error: uiLang === 'ar' ? OFFLINE_GENERATOR_LABEL_AR : OFFLINE_GENERATOR_LABEL_EN,
    };
  }

  if (isClientNavigatorOffline()) {
    healthState = { ...healthState, checkedAt: Date.now(), reachable: false };
    recordAiRequestLog({
      tool: 'assistant',
      mode: 'online',
      status: mode === 'auto' ? 'fallback' : 'error',
      latencyMs: Date.now() - start,
      validationErrors: null,
      errorCode: 'offline',
    });
    return {
      ok: false,
      shouldFallback: mode === 'auto',
      code: 'offline',
      error: formatAiErrorMessage('offline', undefined, uiLang),
    };
  }

  const rateIssue = checkClientRateLimit('assistant', false);
  if (rateIssue) {
    return {
      ok: false,
      shouldFallback: false,
      code: rateIssue,
      error: formatAiErrorMessage(rateIssue, undefined, uiLang),
    };
  }

  inflightTools.add('assistant');
  const merged = createMergedAbortSignal(opts.signal, opts.timeoutMs ?? 35000);
  try {
    const res = await fetch(resolveApiUrl(opts.endpoint), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...opts.body,
        uiLanguage: uiLang,
        temperature: getEffectiveTemperature(),
      }),
      signal: merged.signal,
    });

    if (!res.ok) {
      const payload = (await res.json().catch(() => ({}))) as { code?: string; error?: string };
      const code = classifyHttpError(res.status, payload.code, payload.error);
      if (code === 'quota') {
        settingsState = {
          ...settingsState,
          lastQuotaError: formatAiErrorMessage('quota', payload.error, uiLang),
          lastQuotaErrorAt: Date.now(),
        };
        safeStorageSet(AI_SETTINGS_STORAGE_KEY, JSON.stringify(settingsState));
      }
      const canFallback = mode === 'auto' && (code === 'offline' || code === 'quota' || code === 'unavailable' || code === 'timeout' || code === 'invalid_key');
      recordAiRequestLog({
        tool: 'assistant',
        mode: 'online',
        status: canFallback ? 'fallback' : 'error',
        latencyMs: Date.now() - start,
        validationErrors: null,
        errorCode: code,
      });
      return {
        ok: false,
        shouldFallback: canFallback,
        code,
        error: formatAiErrorMessage(code, payload.error, uiLang),
      };
    }

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('text/event-stream') || !res.body) {
      const data = (await res.json().catch(() => ({}))) as { text?: string; model?: string };
      const text = typeof data.text === 'string' ? data.text : '';
      if (text) opts.onToken(text);
      const modelId = typeof data.model === 'string' && data.model ? data.model : healthState.modelId;
      healthState = { checkedAt: Date.now(), reachable: true, hasApiKey: true, modelId };
      recordAiRequestLog({
        tool: 'assistant',
        mode: 'online',
        status: 'ok',
        latencyMs: Date.now() - start,
        validationErrors: null,
        errorCode: null,
      });
      return { ok: true, text, modelId, latencyMs: Date.now() - start };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullText = '';
    let modelId = healthState.modelId;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const jsonPart = line.slice(5).trim();
        if (!jsonPart || jsonPart === '[DONE]') continue;
        try {
          const evt = JSON.parse(jsonPart) as {
            token?: string;
            model?: string;
            error?: string;
            code?: string;
          };
          if (evt.error) {
            const code = classifyHttpError(500, evt.code, evt.error);
            if (code === 'quota') {
              settingsState = {
                ...settingsState,
                lastQuotaError: formatAiErrorMessage('quota', evt.error, uiLang),
                lastQuotaErrorAt: Date.now(),
              };
              safeStorageSet(AI_SETTINGS_STORAGE_KEY, JSON.stringify(settingsState));
            }
            recordAiRequestLog({
              tool: 'assistant',
              mode: 'online',
              status: 'error',
              latencyMs: Date.now() - start,
              validationErrors: null,
              errorCode: code,
            });
            return {
              ok: false,
              shouldFallback: mode === 'auto' && (code === 'quota' || code === 'unavailable' || code === 'invalid_key'),
              code,
              error: formatAiErrorMessage(code, evt.error, uiLang),
            };
          }
          if (typeof evt.model === 'string' && evt.model) {
            modelId = evt.model;
          }
          if (typeof evt.token === 'string' && evt.token.length > 0) {
            fullText += evt.token;
            opts.onToken(evt.token);
          }
        } catch {
          // ignore partial SSE JSON frames
        }
      }
    }

    healthState = { checkedAt: Date.now(), reachable: true, hasApiKey: true, modelId };
    recordAiRequestLog({
      tool: 'assistant',
      mode: 'online',
      status: 'ok',
      latencyMs: Date.now() - start,
      validationErrors: null,
      errorCode: null,
    });
    return { ok: true, text: fullText, modelId, latencyMs: Date.now() - start };
  } catch (err) {
    const abortedByUser = Boolean(opts.signal?.aborted);
    const code: AIErrorCode = abortedByUser ? 'cancelled' : merged.didTimeout() ? 'timeout' : 'offline';
    recordAiRequestLog({
      tool: 'assistant',
      mode: 'online',
      status: abortedByUser ? 'cancelled' : mode === 'auto' && code !== 'cancelled' ? 'fallback' : 'error',
      latencyMs: Date.now() - start,
      validationErrors: null,
      errorCode: code,
    });
    return {
      ok: false,
      shouldFallback: mode === 'auto' && !abortedByUser,
      code,
      error: formatAiErrorMessage(code, err instanceof Error ? err.message : undefined, uiLang),
    };
  } finally {
    merged.cleanup();
    inflightTools.delete('assistant');
  }
}
