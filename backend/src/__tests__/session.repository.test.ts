import { resetDevStore } from '../db/devStore';
import type { ParsedSession } from '../types/domain';

jest.mock('../db/supabase');
jest.mock('../config/env', () => ({
  env: { DEV_BYPASS_AUTH: true, NODE_ENV: 'test' },
  isProduction: false,
  isTest: true,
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
  action_items: [
    {
      title: 'Fix the race',
      description: 'On resume.',
      category: 'bug',
      priority: 'high',
      suggested_target: 'github',
    },
  ],
};

/** A Supabase query builder whose every terminal call rejects, as an unreachable host does. */
function unreachableSupabase(): void {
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
}

beforeEach(() => {
  resetDevStore();
  unreachableSupabase();
});

describe('dev fallback (DEV_BYPASS_AUTH, database unreachable)', () => {
  it('reports a cache miss rather than a synthetic session', async () => {
    // Load-bearing: processAudio treats any non-null result as "already processed" and
    // returns without calling Groq. A fake session here would disable the pipeline.
    await expect(repo.findByClientId(USER, CLIENT)).resolves.toBeNull();
  });

  it('saves to the in-memory store instead of throwing', async () => {
    const result = await repo.createWithItems({
      userId: USER,
      clientId: CLIENT,
      durationMs: 41200,
      transcript: 'the token refresh is broken',
      plan: PLAN,
    });

    expect(result.session.client_id).toBe(CLIENT);
    expect(result.session.summary).toBe(PLAN.summary);
    expect(result.action_items).toHaveLength(1);
    expect(result.action_items[0]?.title).toBe('Fix the race');
    expect(result.action_items[0]?.session_id).toBe(result.session.id);
  });

  it('serves a replayed client_id from the dev store after a write', async () => {
    const first = await repo.createWithItems({
      userId: USER,
      clientId: CLIENT,
      durationMs: 41200,
      transcript: 'the token refresh is broken',
      plan: PLAN,
    });

    const replay = await repo.findByClientId(USER, CLIENT);

    expect(replay?.session.id).toBe(first.session.id);
    expect(replay?.action_items).toHaveLength(1);
  });

  it('keeps one user’s dev sessions out of another’s', async () => {
    await repo.createWithItems({
      userId: USER,
      clientId: CLIENT,
      durationMs: 1000,
      transcript: 't',
      plan: PLAN,
    });

    await expect(repo.findByClientId('someone-else', CLIENT)).resolves.toBeNull();
  });

  it('lists sessions written to the dev store', async () => {
    await repo.createWithItems({
      userId: USER,
      clientId: CLIENT,
      durationMs: 1000,
      transcript: 't',
      plan: PLAN,
    });

    const page = await repo.list(USER, 20);

    expect(page.items).toHaveLength(1);
    expect(page.items[0]?.client_id).toBe(CLIENT);
    expect(page.next_cursor).toBeNull();
  });

  it('raises NOT_FOUND for an id that is not in the dev store', async () => {
    await expect(repo.findById(USER, 'missing')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('stops re-attempting the database once it is known unreachable', async () => {
    // Each retry against a dead host costs its full connect timeout (~7s in practice),
    // which makes the dev pipeline feel broken. The first failure latches.
    await repo.findByClientId(USER, CLIENT);
    const callsAfterFirst = mockGetSupabase.mock.calls.length;

    await repo.findByClientId(USER, CLIENT);
    await repo.list(USER, 20);

    expect(mockGetSupabase.mock.calls.length).toBe(callsAfterFirst);
  });
});
