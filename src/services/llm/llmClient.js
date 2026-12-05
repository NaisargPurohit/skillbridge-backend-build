import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';
import { AppError } from '../../utils/errors.js';
import { now as getNow, istDayBoundaries } from '../../utils/time.js';
import { hashPrompt } from '../../utils/promptSafety.js';
import { llmCache } from './llmCache.js';
import { LlmUsage } from '../../models/LlmUsage.js';
import { estimateCostINR } from '../../config/llmPricing.js';
import mockAdapter from './providers/mock.js';
import geminiAdapter from './providers/gemini.js';
import openaiAdapter from './providers/openai.js';
import claudeAdapter from './providers/claude.js';

// Circuit breaker state
let consecutiveFailures = 0;
let circuitOpenedAt = null;
const CIRCUIT_THRESHOLD = 5;
const CIRCUIT_COOLDOWN_MS = 60 * 1000; // 60 seconds

export const getCircuitBreakerState = () => ({
  isOpen: Boolean(circuitOpenedAt && Date.now() - circuitOpenedAt < CIRCUIT_COOLDOWN_MS),
  consecutiveFailures,
  circuitOpenedAt,
});

export const resetCircuitBreaker = () => {
  consecutiveFailures = 0;
  circuitOpenedAt = null;
};

const resolveProvider = (overrideProvider) => {
  if (overrideProvider && typeof overrideProvider === 'object') {
    if (overrideProvider.adapter) return overrideProvider;
    if (typeof overrideProvider.generate === 'function') {
      return { name: overrideProvider.name || 'mock', adapter: overrideProvider };
    }
    return overrideProvider;
  }
  if (typeof overrideProvider === 'string') {
    if (overrideProvider === 'mock') return { name: 'mock', adapter: mockAdapter };
    if (overrideProvider === 'gemini') return { name: 'gemini', adapter: geminiAdapter };
    if (overrideProvider === 'openai') return { name: 'openai', adapter: openaiAdapter };
    if (overrideProvider === 'claude') return { name: 'claude', adapter: claudeAdapter };
  }

  const providerName = env.LLM_PROVIDER?.toLowerCase() || 'mock';
  if (providerName === 'mock') {
    return { name: 'mock', adapter: mockAdapter };
  }

  if (providerName === 'gemini') {
    const hasGeminiKey = Boolean(
      (env.GEMINI_API_KEY && env.GEMINI_API_KEY.trim()) ||
      (env.LLM_API_KEY && env.LLM_API_KEY.trim())
    );
    const hasGeminiModel = Boolean(env.GEMINI_MODEL && env.GEMINI_MODEL.trim());
    if (!hasGeminiKey || !hasGeminiModel) {
      return { name: 'mock', adapter: mockAdapter };
    }
    return { name: 'gemini', adapter: geminiAdapter };
  }

  const hasKey = Boolean(env.LLM_API_KEY && env.LLM_API_KEY.trim());
  if (!hasKey) {
    return { name: 'mock', adapter: mockAdapter };
  }

  switch (providerName) {
    case 'openai':
      return { name: 'openai', adapter: openaiAdapter };
    case 'claude':
      return { name: 'claude', adapter: claudeAdapter };
    default:
      return { name: 'mock', adapter: mockAdapter };
  }
};

const resolveApiKey = (providerName) => {
  if (providerName === 'gemini') {
    return env.GEMINI_API_KEY || env.LLM_API_KEY || '';
  }
  return env.LLM_API_KEY || '';
};

const resolveModelName = (providerName) => {
  if (providerName === 'gemini') {
    return env.GEMINI_MODEL || '';
  }
  if (providerName === 'mock') {
    return 'mock-model';
  }
  return env.LLM_MODEL || 'mock-model';
};

/**
 * Single gateway for all LLM calls on SkillBridge.
 * Enforces per-user daily cap, monthly budget, LRU caching, retries with exponential backoff,
 * 15s timeout, circuit breaking, and audit usage logging.
 *
 * @param {Object} options
 * @param {string} options.task
 * @param {string} [options.system='']
 * @param {Array<{ role: string, content: string }>} [options.messages=[]]
 * @param {number} [options.maxTokens=1000]
 * @param {boolean} [options.json=false]
 * @param {string} [options.userId=null]
 * @param {boolean} [options.cacheable=false]
 * @param {string} [options.promptVersion='1.0.0']
 * @param {Object} [options.providerOverride=null]
 * @returns {Promise<{ text: string, usage: { promptTokens: number, completionTokens: number }, provider: string, model: string, cached: boolean }>}
 */
export const generate = async ({
  task,
  system = '',
  messages = [],
  maxTokens = 1000,
  json = false,
  userId = null,
  cacheable = false,
  promptVersion = '1.0.0',
  providerOverride = null,
} = {}) => {
  if (!task || typeof task !== 'string') {
    throw new AppError(400, 'INVALID_TASK', 'Task is required for LLM generate');
  }

  const { name: activeProviderName, adapter } = resolveProvider(providerOverride);
  const activeModelName = resolveModelName(activeProviderName);
  const activeApiKey = resolveApiKey(activeProviderName);
  const effectiveMaxTokens =
    activeProviderName === 'gemini'
      ? Math.min(maxTokens || env.GEMINI_MAX_OUTPUT_TOKENS || 400, env.GEMINI_MAX_OUTPUT_TOKENS || 400)
      : maxTokens;
  const effectiveTimeoutMs =
    activeProviderName === 'gemini' ? env.GEMINI_TIMEOUT_MS || 12000 : 15000;

  // 1. Circuit Breaker Check
  if (circuitOpenedAt) {
    if (Date.now() - circuitOpenedAt < CIRCUIT_COOLDOWN_MS) {
      throw new AppError(503, 'AI_UNAVAILABLE', 'AI gateway circuit breaker is OPEN');
    }
    // Half-open: after cooldown, allow one trial attempt
  }

  // 2. Per-User Daily Cap Check
  const dailyCap = env.AI_DAILY_CAP || 30;
  if (userId) {
    const { start: istStart, end: istEnd } = istDayBoundaries(getNow());
    const todayCalls = await LlmUsage.countDocuments({
      userId,
      createdAt: { $gte: istStart, $lte: istEnd },
      status: { $ne: 'refused' },
    });

    if (todayCalls >= dailyCap) {
      throw new AppError(429, 'AI_QUOTA', `Daily AI quota of ${dailyCap} requests exceeded`);
    }
  }

  // 3. Monthly Budget Check
  const currentNow = getNow();
  const monthStart = new Date(Date.UTC(currentNow.getUTCFullYear(), currentNow.getUTCMonth(), 1));
  const budgetMonthlyINR = env.AI_BUDGET_INR_MONTHLY || 5000;

  const monthUsageAggregate = await LlmUsage.aggregate([
    { $match: { createdAt: { $gte: monthStart } } },
    { $group: { _id: null, totalSpent: { $sum: '$estimatedCostINR' } } },
  ]);
  const monthSpentINR = monthUsageAggregate[0]?.totalSpent || 0;

  if (monthSpentINR >= budgetMonthlyINR * 0.8 && monthSpentINR < budgetMonthlyINR) {
    logger.warn({ monthSpentINR, budgetMonthlyINR }, 'AI monthly budget reached 80% threshold');
  }

  if (monthSpentINR >= budgetMonthlyINR) {
    const isFaqFallback =
      task === 'faq' || task === 'chatbot_faq' || task === 'faq_fallback';
    if (!isFaqFallback) {
      await LlmUsage.create({
        userId: userId || null,
        task,
        provider: activeProviderName,
        model: activeModelName,
        promptTokens: 0,
        completionTokens: 0,
        latencyMs: 0,
        status: 'refused',
        cached: false,
        promptVersion,
        estimatedCostINR: 0,
        errorMessage: 'Monthly budget exhausted',
        createdAt: getNow(),
      });
      throw new AppError(503, 'AI_UNAVAILABLE', 'AI monthly budget exhausted; task refused');
    }
  }

  // 4. In-Memory LRU Cache Check (for cacheable tasks)
  const promptHash = hashPrompt({ task, system, messages, json });
  const promptLength = (system || '').length + messages.reduce((acc, m) => acc + (m.content || '').length, 0);

  if (cacheable) {
    const cachedResponse = llmCache.get(promptHash);
    if (cachedResponse) {
      await LlmUsage.create({
        userId: userId || null,
        task,
        provider: cachedResponse.provider,
        model: cachedResponse.model,
        promptTokens: cachedResponse.usage?.promptTokens || 0,
        completionTokens: cachedResponse.usage?.completionTokens || 0,
        latencyMs: 0,
        status: 'cached',
        cached: true,
        promptVersion,
        promptHash,
        promptLength,
        estimatedCostINR: 0,
        createdAt: getNow(),
      });

      return {
        text: cachedResponse.text,
        usage: cachedResponse.usage,
        provider: cachedResponse.provider,
        model: cachedResponse.model,
        cached: true,
      };
    }
  }

  // 5. Reliability: Timeout, up to 2 Retries with Exponential Backoff (Gemini manages its own 1-retry + soft fallback)
  const maxRetries = activeProviderName === 'gemini' ? 0 : 2;
  let attempt = 0;
  let lastError = null;
  const startTime = Date.now();

  while (attempt <= maxRetries) {
    attempt++;
    const controller = new globalThis.AbortController();
    const timeoutId = setTimeout(() => controller.abort(), effectiveTimeoutMs);

    try {
      const response = await adapter.generate({
        task,
        system,
        messages,
        maxTokens: effectiveMaxTokens,
        json,
        apiKey: activeApiKey,
        model: activeModelName,
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      // Successful response resets consecutive failure counter
      consecutiveFailures = 0;
      circuitOpenedAt = null;

      const isFallback = Boolean(response.fallback);
      const latencyMs = Date.now() - startTime;
      const estimatedCost = isFallback
        ? 0
        : estimateCostINR({
            model: response.model || activeModelName,
            promptTokens: response.usage?.promptTokens || 0,
            completionTokens: response.usage?.completionTokens || 0,
          });

      // Record in LlmUsage
      await LlmUsage.create({
        userId: userId || null,
        task,
        provider: response.provider || activeProviderName,
        model: response.model || activeModelName,
        promptTokens: response.usage?.promptTokens || 0,
        completionTokens: response.usage?.completionTokens || 0,
        latencyMs,
        status: isFallback ? 'failure' : 'success',
        cached: false,
        promptVersion,
        promptHash,
        promptLength,
        estimatedCostINR: estimatedCost,
        errorMessage: isFallback ? response.fallbackReason || 'Fallback to mock' : null,
        createdAt: getNow(),
      });

      if (cacheable && !isFallback) {
        llmCache.set(promptHash, {
          text: response.text,
          usage: response.usage,
          provider: response.provider || activeProviderName,
          model: response.model || activeModelName,
        });
      }

      return {
        text: response.text,
        usage: response.usage,
        provider: response.provider || activeProviderName,
        model: response.model || activeModelName,
        cached: false,
        fallback: isFallback,
      };
    } catch (err) {
      clearTimeout(timeoutId);
      lastError = err;

      const isTimeout = err.name === 'AbortError' || err.message?.includes('aborted');
      const status = err.status || (isTimeout ? 504 : 500);
      const isRetryable = status === 429 || (status >= 500 && status < 600) || isTimeout;

      if (attempt <= maxRetries && isRetryable) {
        const baseDelay = process.env.NODE_ENV === 'test' ? 25 : 500;
        const delay = baseDelay * Math.pow(2, attempt - 1);
        await new Promise((resolve) => setTimeout(resolve, delay));
        continue;
      }

      break;
    }
  }

  // All attempts exhausted: trip circuit breaker on 5 consecutive failures
  consecutiveFailures++;
  if (consecutiveFailures >= CIRCUIT_THRESHOLD) {
    circuitOpenedAt = Date.now();
    logger.error({ consecutiveFailures }, 'AI circuit breaker opened due to 5 consecutive failures');
  }

  const latencyMs = Date.now() - startTime;
  try {
    await LlmUsage.create({
      userId: userId || null,
      task,
      provider: activeProviderName,
      model: activeModelName,
      promptTokens: 0,
      completionTokens: 0,
      latencyMs,
      status: 'failure',
      cached: false,
      promptVersion,
      promptHash,
      promptLength,
      estimatedCostINR: 0,
      errorMessage: lastError?.message || 'AI request failed',
      createdAt: getNow(),
    });
  } catch (logErr) {
    logger.error({ err: logErr }, 'Failed to write failure log to LlmUsage');
  }

  throw new AppError(503, 'AI_UNAVAILABLE', `AI service unavailable: ${lastError?.message || 'Service failure'}`);
};

export default {
  generate,
  getCircuitBreakerState,
  resetCircuitBreaker,
};
