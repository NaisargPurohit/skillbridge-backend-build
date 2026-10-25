import { validateEnv } from '../../src/config/env.js';

describe('Environment Configuration Validation', () => {
  const validEnv = {
    PORT: '5000',
    NODE_ENV: 'test',
    MONGO_URI: 'mongodb://127.0.0.1:27017/skillbridge_test',
    JWT_SECRET: 'supersecretjwtkeythatislongenough12345',
    JWT_EXPIRES_IN: '7d',
    CLIENT_ORIGIN: 'http://localhost:3000',
    ENABLE_JOBS: 'true',
    LLM_PROVIDER: 'mock',
    LLM_MODEL: 'gemini-1.5-flash',
    LLM_API_KEY: 'test-key',
    AI_DAILY_CAP: '100',
    AI_BUDGET_INR_MONTHLY: '5000',
    EMAIL_PROVIDER: 'mock',
    SMTP_URL: 'smtp://localhost:25',
    CAPTCHA_PROVIDER: 'mock',
    CAPTCHA_SECRET: 'test-captcha',
    MODERATOR_EMAIL: 'moderator@skillbridge.edu',
    MODERATOR_PASSWORD: 'StrongPassword123!',
  };

  test('valid configuration succeeds and parses types correctly', () => {
    const config = validateEnv(validEnv);
    expect(config.PORT).toBe(5000);
    expect(config.NODE_ENV).toBe('test');
    expect(config.ENABLE_JOBS).toBe(true);
    expect(config.AI_DAILY_CAP).toBe(100);
    expect(Object.isFrozen(config)).toBe(true);
  });

  test('fails fast with readable message on missing required variable', () => {
    const invalidEnv = { ...validEnv, MONGO_URI: '' };
    expect(() => validateEnv(invalidEnv)).toThrow(/Environment validation failed:/);
  });

  test('fails fast when JWT_SECRET is too short', () => {
    const invalidEnv = { ...validEnv, JWT_SECRET: 'short' };
    expect(() => validateEnv(invalidEnv)).toThrow(/JWT_SECRET must be at least 16 characters/);
  });

  test('fails fast on invalid email format for MODERATOR_EMAIL', () => {
    const invalidEnv = { ...validEnv, MODERATOR_EMAIL: 'notanemail' };
    expect(() => validateEnv(invalidEnv)).toThrow(/MODERATOR_EMAIL must be a valid email/);
  });
});
