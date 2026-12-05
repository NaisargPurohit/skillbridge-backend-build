import { env } from '../../../config/env.js';
import { logger } from '../../../utils/logger.js';
import mockAdapter from './mock.js';

const GEMINI_ENDPOINT_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const CIRCUIT_THRESHOLD = 3;
const CIRCUIT_COOLDOWN_MS = 60 * 1000; // 60 seconds

const GEMINI_SAFETY_SETTINGS = [
  { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
  { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
  { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
  { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
];

// In-memory circuit breaker state for Gemini
let consecutiveFailures = 0;
let circuitOpenedAt = null;

// In-memory UTC daily call counter for GEMINI_DAILY_CAP
let dailyUtcDate = new Date().toISOString().slice(0, 10);
let dailyCallCount = 0;

const syncUtcDay = () => {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== dailyUtcDate) {
    dailyUtcDate = today;
    dailyCallCount = 0;
  }
};

export const getGeminiCircuitBreakerState = () => {
  const isOpen = Boolean(circuitOpenedAt && Date.now() - circuitOpenedAt < CIRCUIT_COOLDOWN_MS);
  return {
    isOpen,
    consecutiveFailures,
    circuitOpenedAt,
  };
};

export const resetGeminiCircuitBreaker = () => {
  consecutiveFailures = 0;
  circuitOpenedAt = null;
};

export const getGeminiDailyUsage = () => {
  syncUtcDay();
  return {
    utcDate: dailyUtcDate,
    count: dailyCallCount,
    cap: env.GEMINI_DAILY_CAP ?? 100,
  };
};

export const resetGeminiDailyUsage = () => {
  dailyUtcDate = new Date().toISOString().slice(0, 10);
  dailyCallCount = 0;
};

const recordFailure = () => {
  consecutiveFailures += 1;
  if (consecutiveFailures >= CIRCUIT_THRESHOLD && !circuitOpenedAt) {
    circuitOpenedAt = Date.now();
    logger.warn(
      { consecutiveFailures, cooldownMs: CIRCUIT_COOLDOWN_MS },
      'Gemini circuit breaker opened; falling back to mock'
    );
  }
};

const resetFailureOnSuccess = () => {
  consecutiveFailures = 0;
  circuitOpenedAt = null;
};

const fallbackToMock = async ({ task, system, messages, maxTokens, json, reason, status }) => {
  logger.warn(
    { task, status: status || null, reason },
    'Gemini unavailable; using mock fallback'
  );
  const mockRes = await mockAdapter.generate({ task, system, messages, maxTokens, json });
  return {
    ...mockRes,
    fallback: true,
    fallbackReason: reason,
  };
};

/**
 * Builds a Gemini generateContent request body from normalized gateway inputs.
 * Exported for unit testing and inspection.
 */
export const buildGeminiPayload = ({ system = '', messages = [], maxTokens = 400, json = false } = {}) => {
  const contents = messages.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content || '' }],
  }));

  const generationConfig = {
    maxOutputTokens: maxTokens,
  };
  if (json) {
    generationConfig.responseMimeType = 'application/json';
  }

  const payload = {
    contents,
    generationConfig,
    safetySettings: GEMINI_SAFETY_SETTINGS,
  };

  if (system) {
    payload.systemInstruction = {
      parts: [{ text: system }],
    };
  }

  return payload;
};

/**
 * Google Gemini Provider Adapter
 * Uses official Gemini v1beta REST generateContent endpoint with native fetch.
 * Sends API key exclusively in the x-goog-api-key header.
 * Soft-fails to mock provider on any error, timeout, cap, or open circuit.
 */
export const generate = async ({
  task = 'general',
  system = '',
  messages = [],
  maxTokens,
  json = false,
  apiKey,
  model,
  signal,
  timeoutMs,
  dailyCap,
} = {}) => {
  const resolvedKey = (apiKey ?? env.GEMINI_API_KEY ?? '').trim();
  const resolvedModel = (model ?? env.GEMINI_MODEL ?? '').trim();
  const resolvedTimeoutMs = timeoutMs ?? env.GEMINI_TIMEOUT_MS ?? 12000;
  const maxOutputCap = env.GEMINI_MAX_OUTPUT_TOKENS ?? 400;
  const resolvedMaxTokens = maxTokens ? Math.min(maxTokens, maxOutputCap) : maxOutputCap;
  const resolvedDailyCap = dailyCap ?? env.GEMINI_DAILY_CAP ?? 100;

  if (!resolvedKey || !resolvedModel) {
    return fallbackToMock({
      task,
      system,
      messages,
      maxTokens: resolvedMaxTokens,
      json,
      reason: !resolvedKey ? 'missing_api_key' : 'missing_model',
    });
  }

  // 1. Circuit breaker check (3 consecutive failures -> 60s cooldown)
  if (circuitOpenedAt) {
    if (Date.now() - circuitOpenedAt < CIRCUIT_COOLDOWN_MS) {
      return fallbackToMock({
        task,
        system,
        messages,
        maxTokens: resolvedMaxTokens,
        json,
        reason: 'circuit_breaker_open',
      });
    }
    // Cooldown elapsed: allow half-open trial
  }

  // 2. Global daily call cap (per UTC day in memory)
  syncUtcDay();
  if (dailyCallCount >= resolvedDailyCap) {
    return fallbackToMock({
      task,
      system,
      messages,
      maxTokens: resolvedMaxTokens,
      json,
      reason: 'daily_cap_reached',
    });
  }

  const endpoint = `${GEMINI_ENDPOINT_BASE}/${encodeURIComponent(resolvedModel)}:generateContent`;
  const payload = buildGeminiPayload({
    system,
    messages,
    maxTokens: resolvedMaxTokens,
    json,
  });

  // 3. Execute request with timeout and at most 1 retry on 5xx
  const maxAttempts = 2; // initial + 1 retry on 5xx
  let lastStatus = null;
  let lastReason = 'gemini_error';

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    dailyCallCount += 1;

    const timeoutController = new globalThis.AbortController();
    const timer = setTimeout(() => timeoutController.abort(), resolvedTimeoutMs);
    const onExternalAbort = () => timeoutController.abort();
    if (signal) {
      if (signal.aborted) {
        timeoutController.abort();
      } else {
        signal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': resolvedKey,
        },
        body: JSON.stringify(payload),
        signal: timeoutController.signal,
      });

      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onExternalAbort);

      if (!response.ok) {
        lastStatus = response.status;
        lastReason = `http_${response.status}`;

        // Retry once ONLY on 5xx
        if (response.status >= 500 && response.status < 600 && attempt < maxAttempts) {
          continue;
        }

        recordFailure();
        return fallbackToMock({
          task,
          system,
          messages,
          maxTokens: resolvedMaxTokens,
          json,
          reason: lastReason,
          status: lastStatus,
        });
      }

      let data;
      try {
        data = await response.json();
      } catch {
        lastReason = 'invalid_response_json';
        recordFailure();
        return fallbackToMock({
          task,
          system,
          messages,
          maxTokens: resolvedMaxTokens,
          json,
          reason: lastReason,
          status: response.status,
        });
      }

      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      if (!text.trim()) {
        lastReason = 'empty_candidate';
        recordFailure();
        return fallbackToMock({
          task,
          system,
          messages,
          maxTokens: resolvedMaxTokens,
          json,
          reason: lastReason,
          status: response.status,
        });
      }

      if (json) {
        try {
          JSON.parse(text);
        } catch {
          lastReason = 'invalid_structured_json';
          recordFailure();
          return fallbackToMock({
            task,
            system,
            messages,
            maxTokens: resolvedMaxTokens,
            json,
            reason: lastReason,
            status: response.status,
          });
        }
      }

      resetFailureOnSuccess();

      const promptTokens = data?.usageMetadata?.promptTokenCount || 0;
      const completionTokens = data?.usageMetadata?.candidatesTokenCount || 0;

      return {
        text,
        usage: {
          promptTokens,
          completionTokens,
        },
        provider: 'gemini',
        model: resolvedModel,
        fallback: false,
      };
    } catch (err) {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onExternalAbort);

      const isTimeout = err?.name === 'AbortError' || err?.message?.includes('aborted');
      lastStatus = isTimeout ? 504 : null;
      lastReason = isTimeout ? 'timeout' : 'network_error';

      recordFailure();
      return fallbackToMock({
        task,
        system,
        messages,
        maxTokens: resolvedMaxTokens,
        json,
        reason: lastReason,
        status: lastStatus,
      });
    }
  }

  recordFailure();
  return fallbackToMock({
    task,
    system,
    messages,
    maxTokens: resolvedMaxTokens,
    json,
    reason: lastReason,
    status: lastStatus,
  });
};

export default {
  generate,
  buildGeminiPayload,
  getGeminiCircuitBreakerState,
  resetGeminiCircuitBreaker,
  getGeminiDailyUsage,
  resetGeminiDailyUsage,
};
