import Constants from 'expo-constants';
import { supabase } from './supabase';
import type { ItemCategory, ItemPriority, SessionWithItems } from '../types/domain';

/**
 * Development-only fallback. `10.0.2.2` is the Android emulator's alias for the host
 * machine's loopback — `localhost` inside the emulator is the emulator itself.
 *
 * It is never used in a release build: shipping an app silently pointed at the emulator
 * loopback turns a missing env var into "every request fails with a network error",
 * which is far harder to diagnose than a startup failure.
 */
const DEV_FALLBACK_BASE_URL = 'http://10.0.2.2:4000';

function resolveBaseUrl(): string {
  const configured =
    process.env.EXPO_PUBLIC_API_BASE_URL ??
    (Constants.expoConfig?.extra?.apiBaseUrl as string | undefined);

  if (!configured || configured.trim().length === 0) {
    if (__DEV__) return DEV_FALLBACK_BASE_URL;
    throw new Error(
      'EXPO_PUBLIC_API_BASE_URL is not set. Add it to mobile/.env and rebuild — ' +
        'EXPO_PUBLIC_ values are inlined at build time, so a running bundler must be ' +
        'restarted with `npx expo start -c`.',
    );
  }

  // Trailing slashes would produce "//api/v1/…"; some proxies 404 on the double slash.
  const trimmed = configured.trim().replace(/\/+$/, '');

  // Catches the paste-a-markdown-link and paste-with-quotes cases, which otherwise fail
  // later as an opaque "Network request failed" on every single call.
  if (!/^https?:\/\/[^\s/$.?#][^\s]*$/i.test(trimmed)) {
    throw new Error(
      `EXPO_PUBLIC_API_BASE_URL is not a plain URL: ${JSON.stringify(trimmed)}. ` +
        'It must look like https://your-service.onrender.com — no markdown, quotes, or spaces.',
    );
  }

  return trimmed;
}

export const API_BASE_URL = resolveBaseUrl();

const DEFAULT_TIMEOUT_MS = 90_000;

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  /** False for 4xx: re-sending the same request will fail the same way. */
  readonly retryable: boolean;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.retryable = status === 0 || status === 429 || status >= 500;
  }
}

interface ErrorEnvelope {
  error?: { code?: string; message?: string };
}

async function toApiError(response: Response): Promise<ApiError> {
  let code = 'HTTP_ERROR';
  let message = `Request failed (${response.status}).`;
  try {
    const body = (await response.json()) as ErrorEnvelope;
    if (body.error?.code) code = body.error.code;
    if (body.error?.message) message = body.error.message;
  } catch {
    // Non-JSON error body (proxy page, empty 502). The defaults above are fine.
  }
  return new ApiError(code, message, response.status);
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  timeoutMs?: number;
  signal?: AbortSignal;
}

/**
 * Every `/api/v1` route on the backend requires `Authorization: Bearer <supabase-jwt>`.
 *
 * `getSession()` returns the persisted session and refreshes it when the access token has
 * expired, so this is read per request rather than captured once — a cached token would
 * start 401ing an hour into a session.
 */
async function authorizationHeader(): Promise<Record<string, string>> {
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session) return {};
  return { Authorization: `Bearer ${data.session.access_token}` };
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  options.signal?.addEventListener('abort', () => controller.abort());

  const isFormData = options.body instanceof FormData;
  const auth = await authorizationHeader();

  try {
    const response = await fetch(`${API_BASE_URL}/api/v1${path}`, {
      method: options.method ?? 'GET',
      headers: {
        ...(isFormData || options.body === undefined
          ? {}
          : { 'Content-Type': 'application/json' }),
        ...auth,
        ...options.headers,
      },
      body: isFormData ? (options.body as FormData) : options.body ? JSON.stringify(options.body) : null,
      signal: controller.signal,
    });

    if (!response.ok) throw await toApiError(response);
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    // Status 0 marks "never reached the server" — the queue treats it as retryable.
    const message =
      err instanceof Error && err.name === 'AbortError'
        ? 'The request timed out.'
        : 'Could not reach the server.';
    throw new ApiError('NETWORK_ERROR', message, 0);
  } finally {
    clearTimeout(timeout);
  }
}

/* ------------------------------------------------------------------ audio */

export interface UploadAudioInput {
  clientId: string;
  audioUri: string;
  durationMs: number;
  hint?: string;
}

export async function uploadAudio(input: UploadAudioInput): Promise<SessionWithItems> {
  const form = new FormData();
  // React Native's FormData accepts this file descriptor shape; the DOM typings do not
  // describe it, hence the cast.
  form.append('audio', {
    uri: input.audioUri,
    name: `${input.clientId}.m4a`,
    type: 'audio/m4a',
  } as unknown as Blob);
  form.append('client_id', input.clientId);
  form.append('duration_ms', String(input.durationMs));
  if (input.hint) form.append('hint', input.hint);

  return request<SessionWithItems>('/audio/process', { method: 'POST', body: form });
}

/* ------------------------------------------------------------------ items */

export function setItemCompleted(id: string, completed: boolean): Promise<unknown> {
  return request(`/action-items/${id}`, { method: 'PATCH', body: { completed } });
}

/* ------------------------------------------------------------------ integrations */

export interface PushResult {
  external_id: string;
  external_url: string;
  already_pushed: boolean;
}

/**
 * Push payloads carry no credentials: the GitHub PAT and Notion secret live in the
 * backend's environment, and the destination repo/database are fixed per deployment.
 */
export interface PushInput {
  actionItemId: string;
  title: string;
  description: string;
  category: ItemCategory;
  priority: ItemPriority;
  idempotencyKey: string;
}

const pushBody = (input: PushInput) => ({
  action_item_id: input.actionItemId,
  title: input.title,
  description: input.description,
  category: input.category,
  priority: input.priority,
  idempotency_key: input.idempotencyKey,
});

/** 201 for a new issue, 200 when the idempotency key already recorded one. */
export function pushToGitHub(input: PushInput): Promise<PushResult> {
  return request<PushResult>('/integrations/github/push', {
    method: 'POST',
    timeoutMs: 30_000,
    body: pushBody(input),
  });
}

export function pushToNotion(input: PushInput): Promise<PushResult> {
  return request<PushResult>('/integrations/notion/push', {
    method: 'POST',
    timeoutMs: 30_000,
    body: pushBody(input),
  });
}

export interface IntegrationStatus {
  github: { configured: boolean; repo: string | null };
  notion: { configured: boolean };
}

export function getIntegrationStatus(): Promise<IntegrationStatus> {
  return request<IntegrationStatus>('/integrations/status', { timeoutMs: 15_000 });
}

export async function checkHealth(): Promise<boolean> {
  try {
    const response = await fetch(`${API_BASE_URL}/health`);
    return response.ok;
  } catch {
    return false;
  }
}
