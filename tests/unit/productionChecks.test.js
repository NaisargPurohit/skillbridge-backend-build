import { jest } from '@jest/globals';
import { runProductionSafetyChecks } from '../../src/config/productionChecks.js';
import { gracefulShutdown } from '../../src/server.js';

describe('Production Safety Checks at Startup', () => {
  const baseValidProductionConfig = {
    NODE_ENV: 'production',
    JWT_SECRET: 'this-is-a-very-long-production-jwt-secret-with-over-32-chars',
    CLIENT_ORIGIN: 'https://skillbridge.vercel.app',
    COOKIE_SECURE: true,
    LLM_PROVIDER: 'gemini',
    LLM_MODEL: 'gemini-1.5-flash',
    GEMINI_API_KEY: 'test-gemini-key-placeholder',
    GEMINI_MODEL: 'gemini-3.8-flash',
  };

  test('skips checks when NODE_ENV is development or test', () => {
    const devResult = runProductionSafetyChecks({
      NODE_ENV: 'development',
      JWT_SECRET: 'short',
      CLIENT_ORIGIN: 'http://localhost:3000',
    });
    expect(devResult).toEqual({ passed: true, skipped: true });

    const testResult = runProductionSafetyChecks({
      NODE_ENV: 'test',
      JWT_SECRET: 'short',
    });
    expect(testResult).toEqual({ passed: true, skipped: true });
  });

  test('passes with valid production configuration', () => {
    const mockLogger = { warn: jest.fn() };
    const result = runProductionSafetyChecks(baseValidProductionConfig, mockLogger);
    expect(result).toEqual({ passed: true, skipped: false });
    expect(mockLogger.warn).not.toHaveBeenCalled();
  });

  test('fails fast if JWT_SECRET is shorter than 32 characters in production', () => {
    const badConfig = {
      ...baseValidProductionConfig,
      JWT_SECRET: 'too-short-jwt-secret',
    };

    expect(() => runProductionSafetyChecks(badConfig)).toThrow(
      /JWT_SECRET must be at least 32 characters long in production/
    );
  });

  test('fails fast if JWT_SECRET is completely missing in production', () => {
    const badConfig = {
      ...baseValidProductionConfig,
      JWT_SECRET: '',
    };

    expect(() => runProductionSafetyChecks(badConfig)).toThrow(
      /JWT_SECRET must be at least 32 characters long in production/
    );
  });

  test('fails fast if CLIENT_ORIGIN is not HTTPS in production', () => {
    const badConfig = {
      ...baseValidProductionConfig,
      CLIENT_ORIGIN: 'http://skillbridge.vercel.app',
    };

    expect(() => runProductionSafetyChecks(badConfig)).toThrow(
      /CLIENT_ORIGIN must use HTTPS in production/
    );
  });

  test('fails fast if any origin in comma-separated CLIENT_ORIGIN is not HTTPS', () => {
    const badConfig = {
      ...baseValidProductionConfig,
      CLIENT_ORIGIN: 'https://skillbridge.vercel.app, http://insecure-admin.com',
    };

    expect(() => runProductionSafetyChecks(badConfig)).toThrow(
      /CLIENT_ORIGIN must use HTTPS in production/
    );
  });

  test('fails fast if cookies are explicitly configured as not secure in production', () => {
    const badConfig = {
      ...baseValidProductionConfig,
      COOKIE_SECURE: false,
    };

    expect(() => runProductionSafetyChecks(badConfig)).toThrow(
      /Auth cookies must be configured as secure/
    );
  });

  test('warns only (does not throw) when LLM_PROVIDER is mock in production', () => {
    const mockLogger = { warn: jest.fn() };
    const configWithMockLLM = {
      ...baseValidProductionConfig,
      LLM_PROVIDER: 'mock',
      GEMINI_API_KEY: '',
      GEMINI_MODEL: '',
    };

    expect(() => runProductionSafetyChecks(configWithMockLLM, mockLogger)).not.toThrow();
    expect(mockLogger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'mock' }),
      expect.stringContaining('LLM_PROVIDER is configured as "mock" while in production mode')
    );
  });

  test('fails fast when LLM_PROVIDER is gemini and GEMINI_API_KEY is missing', () => {
    const badConfig = {
      ...baseValidProductionConfig,
      LLM_PROVIDER: 'gemini',
      GEMINI_API_KEY: '',
    };

    expect(() => runProductionSafetyChecks(badConfig)).toThrow(
      /GEMINI_API_KEY must be set when LLM_PROVIDER=gemini/
    );
  });

  test('fails fast when LLM_PROVIDER is gemini and GEMINI_MODEL is missing', () => {
    const badConfig = {
      ...baseValidProductionConfig,
      LLM_PROVIDER: 'gemini',
      GEMINI_MODEL: '',
    };

    expect(() => runProductionSafetyChecks(badConfig)).toThrow(
      /GEMINI_MODEL must be set when LLM_PROVIDER=gemini/
    );
  });
});

describe('Graceful Shutdown Handler', () => {
  test('gracefulShutdown closes HTTP server cleanly and completes', async () => {
    let serverClosed = false;
    const mockServer = {
      close: (cb) => {
        serverClosed = true;
        cb(null);
      },
    };

    await gracefulShutdown(mockServer, 'SIGTERM');

    expect(serverClosed).toBe(true);
  });
});
