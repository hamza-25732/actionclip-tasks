import { logger } from './logger';

export interface RetryOptions {
  /** Total attempts including the first. */
  attempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  label?: string;
  /** Return true only for transient failures. 4xx other than 429 must return false. */
  isRetryable?: (err: unknown) => boolean;
}

interface StatusBearing {
  status?: unknown;
  statusCode?: unknown;
  code?: unknown;
}

export function statusOf(err: unknown): number | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const e = err as StatusBearing;
  const raw = e.status ?? e.statusCode;
  return typeof raw === 'number' ? raw : undefined;
}

/**
 * Retry 5xx, 429 and network-level failures only. Retrying a 4xx just burns quota and
 * turns a fast, correct error into a slow one.
 */
export function defaultIsRetryable(err: unknown): boolean {
  const status = statusOf(err);
  if (status !== undefined) return status === 429 || status >= 500;

  const code = (err as StatusBearing | null)?.code;
  return (
    typeof code === 'string' &&
    ['ECONNRESET', 'ETIMEDOUT', 'ECONNREFUSED', 'EAI_AGAIN', 'EPIPE'].includes(code)
  );
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export async function withRetry<T>(fn: () => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const {
    attempts = 3,
    baseDelayMs = 400,
    maxDelayMs = 8_000,
    label = 'operation',
    isRetryable = defaultIsRetryable,
  } = options;

  let lastError: unknown;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt === attempts || !isRetryable(err)) break;

      // Full jitter: avoids a thundering herd when several devices drain their queues at
      // the same connectivity event.
      const ceiling = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
      const delay = Math.random() * ceiling;
      logger.warn(`${label} failed, retrying`, {
        attempt,
        of: attempts,
        delay_ms: Math.round(delay),
        status: statusOf(err),
      });
      await sleep(delay);
    }
  }

  throw lastError;
}
