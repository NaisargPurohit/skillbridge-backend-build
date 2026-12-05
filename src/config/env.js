import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

export const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(5000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  MONGO_URI: z.string().min(1, 'MONGO_URI is required'),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters long'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  CLIENT_ORIGIN: z.string().default('http://localhost:3000'),
  TRUST_PROXY: z.string().default('false'),
  RATE_LIMIT_GLOBAL_MAX: z.coerce.number().int().positive().default(300),
  RATE_LIMIT_GLOBAL_WINDOW_MS: z.coerce.number().int().positive().default(15 * 60 * 1000),
  RATE_LIMIT_AUTH_MAX: z.coerce.number().int().positive().default(10),
  RATE_LIMIT_AUTH_WINDOW_MS: z.coerce.number().int().positive().default(15 * 60 * 1000),
  RATE_LIMIT_AI_MAX: z.coerce.number().int().positive().default(20),
  RATE_LIMIT_AI_WINDOW_MS: z.coerce.number().int().positive().default(60 * 60 * 1000),
  COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).optional(),
  COOKIE_SECURE: z
    .preprocess((val) => {
      if (typeof val === 'string') {
        return val.toLowerCase() === 'true' || val === '1';
      }
      return val;
    }, z.boolean())
    .optional(),
  ENABLE_JOBS: z
    .preprocess((val) => {
      if (typeof val === 'string') {
        return val.toLowerCase() === 'true' || val === '1';
      }
      return Boolean(val);
    }, z.boolean())
    .default(true),
  LLM_PROVIDER: z.string().default('mock'),
  LLM_MODEL: z.string().default('gemini-1.5-flash'),
  LLM_API_KEY: z.string().default(''),
  GEMINI_API_KEY: z.string().default(''),
  GEMINI_MODEL: z.string().default(''),
  GEMINI_TIMEOUT_MS: z.coerce.number().int().positive().default(12000),
  GEMINI_MAX_OUTPUT_TOKENS: z.coerce.number().int().positive().default(400),
  GEMINI_DAILY_CAP: z.coerce.number().int().nonnegative().default(100),
  EMBEDDING_MODEL: z.string().default(''),
  RETRIEVAL_MODE: z.enum(['keyword', 'hybrid']).default('keyword'),
  AI_DAILY_CAP: z.coerce.number().int().nonnegative().default(30),
  AI_BUDGET_INR_MONTHLY: z.coerce.number().nonnegative().default(5000),
  EMAIL_PROVIDER: z.string().default('mock'),
  SMTP_URL: z.string().default(''),
  CAPTCHA_PROVIDER: z.string().default('mock'),
  CAPTCHA_SECRET: z.string().default(''),
  MODERATOR_EMAIL: z
    .string()
    .email('MODERATOR_EMAIL must be a valid email')
    .default('moderator@skillbridge.edu'),
  MODERATOR_PASSWORD: z.string().min(8, 'MODERATOR_PASSWORD must be at least 8 characters long'),
  NOTIFICATION_RETENTION_DAYS: z.coerce.number().int().positive().default(60),
  GOOGLE_CLIENT_ID: z.string().default(''),
});

export const validateEnv = (rawEnv = process.env) => {
  const result = envSchema.safeParse(rawEnv);

  if (!result.success) {
    const errorDetails = result.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Environment validation failed:\n${errorDetails}`);
  }

  return Object.freeze(result.data);
};

export const config = validateEnv(process.env);
export const env = config;
export default config;
