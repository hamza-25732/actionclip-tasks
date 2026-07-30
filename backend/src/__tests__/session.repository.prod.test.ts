import { resetDevStore } from '../db/devStore';
import type { ParsedSession } from '../types/domain';

/**
 * The safety half of the dev-fallback feature: outside development, a database failure
 * must still be a loud 500. Serving invented data from a production API would be a far
 * worse bug than the one the fallback fixes, so it gets its own suite with its own env.
 */

jest.mock('../db/supabase');
jest.mock('../config/env', () => ({
  // Both conditions deliberately hostile: the flag is on, but NODE_ENV is production.
  env: { DEV_BYPASS_AUTH: true, NODE_ENV: 'production' },
  isProduction: true,
  isTest: false,
  maxUploadBytes: 25 * 1024 * 1024,
}));

import { getSupabase } from '../db/supabase';
import * as repo from '../db/repositories/session.repository';

const mockGetSupabase = getSupabase as jest.MockedFunction<typeof getSupabase>;

const USER = '22222222-2222-4222-8222-222222222222';
const CLIENT = '11111111-1111-4111-8111-111111111111';

const PLAN: ParsedSession = {
  session_type: 'coding',
  summary: 'A debugging session.',
  action_items: [],
};

beforeEach(() => {
  resetDevStore();
  const reject = () => Promise.reject(new TypeError('fetch failed'));
  const builder: Record<string, unknown> = {};
  for (const method of ['from', 'select', 'insert', 'delete', 'eq', 'order', 'limit', 'lt']) {
    builder[method] = jest.fn(() => builder);
  }
  builder['maybeSingle'] = jest.fn(reject);
  builder['single'] = jest.fn(reject);
  builder['then'] = (resolve: (v: unknown) => unknown, reject2: (e: unknown) => unknown) =>
    Promise.reject(new TypeError('fetch failed')).then(resolve, reject2);
  mockGetSupabase.mockReturnValue(builder as never);
});

describe('production never falls back', () => {
  it('throws on a failed lookup even with DEV_BYPASS_AUTH set', async () => {
    await expect(repo.findByClientId(USER, CLIENT)).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
      status: 500,
    });
  });

  it('throws on a failed write rather than inventing a session', async () => {
    await expect(
      repo.createWithItems({
        userId: USER,
        clientId: CLIENT,
        durationMs: 1000,
        transcript: 't',
        plan: PLAN,
      }),
    ).rejects.toMatchObject({ code: 'INTERNAL_ERROR', status: 500 });
  });

  it('throws on a failed list', async () => {
    await expect(repo.list(USER, 20)).rejects.toMatchObject({ code: 'INTERNAL_ERROR' });
  });
});
