import { isProduction, isTest } from '../config/env';

type Level = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const MIN_LEVEL: number = isTest ? LEVEL_ORDER.error : isProduction ? LEVEL_ORDER.info : LEVEL_ORDER.debug;

/** Anything whose key looks credential-shaped never reaches a log sink. */
const SECRET_WORDS = new Set([
  'token',
  'secret',
  'key',
  'pat',
  'authorization',
  'password',
  'cookie',
  'credential',
  'credentials',
]);
const REDACTED = '[redacted]';

/**
 * Matches whole key segments, not substrings — a naive `/pat/` test redacts `path`, and
 * `/key/` redacts `keyboard`. Splits camelCase, snake_case, and kebab-case alike.
 */
function isSecretKey(key: string): boolean {
  return key
    // The camelCase split only fires on a lower→upper boundary, so an all-caps key like
    // GITHUB_PAT stays one segment instead of shattering into single letters.
    .split(/[_\-.\s]+|(?<=[a-z0-9])(?=[A-Z])/)
    .some((segment) => SECRET_WORDS.has(segment.toLowerCase()));
}

function redact(value: unknown, depth = 0): unknown {
  if (depth > 4 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = isSecretKey(k) ? REDACTED : redact(v, depth + 1);
  }
  return out;
}

function emit(level: Level, message: string, context?: Record<string, unknown>): void {
  if (LEVEL_ORDER[level] < MIN_LEVEL) return;

  const record = {
    level,
    time: new Date().toISOString(),
    message,
    ...(context ? (redact(context) as Record<string, unknown>) : {}),
  };

  const line = isProduction ? JSON.stringify(record) : `[${level}] ${message}` +
    (context ? ` ${JSON.stringify(redact(context))}` : '');

  // eslint-disable-next-line no-console -- this module is the sanctioned console boundary.
  (level === 'error' ? console.error : level === 'warn' ? console.warn : console.log)(line);
}

export const logger = {
  debug: (m: string, c?: Record<string, unknown>) => emit('debug', m, c),
  info: (m: string, c?: Record<string, unknown>) => emit('info', m, c),
  warn: (m: string, c?: Record<string, unknown>) => emit('warn', m, c),
  error: (m: string, c?: Record<string, unknown>) => emit('error', m, c),
};
