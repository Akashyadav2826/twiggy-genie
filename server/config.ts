import crypto from 'node:crypto';
import path from 'node:path';
import { HIGH_VALUE_THRESHOLD_PAISE, POLICY_VERSION } from '../shared/trustshield.js';

const DEV_EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function positiveInt(envVal: string | undefined, fallback: number, name: string): number {
  if (envVal === undefined || envVal.trim() === '') return fallback;
  const parsed = Number(envVal);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid environment variable ${name}="${envVal}". Expected a positive integer.`);
  }
  return parsed;
}

function nonNegativeInt(envVal: string | undefined, fallback: number, name: string): number {
  if (envVal === undefined || envVal.trim() === '') return fallback;
  const parsed = Number(envVal);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error(`Invalid environment variable ${name}="${envVal}". Expected a non-negative integer.`);
  }
  return parsed;
}

export const config = {
  port: positiveInt(process.env.PORT, 3001, 'PORT'),
  nodeEnv: process.env.NODE_ENV || 'development',
  dbPath:
    process.env.DB_PATH ||
    path.resolve(process.cwd(), 'data', 'twiggy_genie.sqlite'),
  dataDir: process.env.DATA_DIR || path.resolve(process.cwd(), 'data'),
  jwtSecret: process.env.JWT_SECRET || DEV_EPHEMERAL_SECRET,
  evalTokenSecret:
    process.env.EVAL_TOKEN_SECRET || process.env.JWT_SECRET || DEV_EPHEMERAL_SECRET,
  tokenTtlSeconds: positiveInt(process.env.TOKEN_TTL_SECONDS, 60 * 60 * 24 * 7, 'TOKEN_TTL_SECONDS'),
  confirmationTtlSeconds: positiveInt(process.env.CONFIRMATION_TTL_SECONDS, 60 * 10, 'CONFIRMATION_TTL_SECONDS'),
  highValueThresholdPaise: HIGH_VALUE_THRESHOLD_PAISE,
  deliveryFeeFlatPaise: nonNegativeInt(process.env.DELIVERY_FEE_FLAT_PAISE, 3500, 'DELIVERY_FEE_FLAT_PAISE'),
  taxRateBps: nonNegativeInt(process.env.TAX_RATE_BPS, 500, 'TAX_RATE_BPS'),
  policyVersion: POLICY_VERSION,
  allowAdminDemoToggle: process.env.ALLOW_ADMIN_DEMO_TOGGLE !== 'false',
  openaiApiKey: process.env.OPENAI_API_KEY || '',
  openaiModel: process.env.OPENAI_MODEL || 'gpt-4o-mini',
  corsOrigin: process.env.CORS_ORIGIN || '*',
  usesEphemeralSecret: !process.env.JWT_SECRET,
};
