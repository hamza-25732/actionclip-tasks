import { resetDevStore } from '../db/devStore';

jest.mock('../db/supabase');
jest.mock('../config/env', () => ({
  env: { DEV_BYPASS_AUTH: true, NODE_ENV: 'test' },
  isProduction: false,
  isTest: true,
  maxUploadBytes: 25 * 1024 * 1024,
}));

import { getSupabase } from '../db/supabase';
import * as itemRepo from '../db/repositories/actionItem.repository';

const mockGetSupabase = getSupabase as jest.MockedFunction<typeof getSupabase>;

const USER = '22222222-2222-4222-8222-222222222222';
/** Deliberately an id the dev store has never seen — this is the case that regressed. */
const UNKNOWN_ITEM = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const KEY = 'session:item:github';

beforeEach(() => {
  resetDevStore();
  const reject = () => Promise.reject(new TypeError('fetch failed'));
  const builder: Record<string, unknown> = {};
  for (const method of ['from', 'select', 'insert', 'update', 'delete', 'eq']) {
    builder[method] = jest.fn(() => builder);
  }
  builder['maybeSingle'] = jest.fn(reject);
  builder['single'] = jest.fn(reject);
  mockGetSupabase.mockReturnValue(builder as never);
});

describe('push idempotency under the dev fallback', () => {
  it('has no receipt before the first push', async () => {
    await expect(itemRepo.findPushByIdempotencyKey(USER, KEY)).resolves.toBeNull();
  });

  it('returns the receipt for an item the dev store has never seen', async () => {
    // Regression: the receipt used to hang off the action item, so an unknown item id
    // recorded nothing and a replayed push created a second GitHub issue.
    await itemRepo.recordPush(USER, UNKNOWN_ITEM, {
      target: 'github',
      externalId: '1',
      externalUrl: 'https://github.com/o/r/issues/1',
      idempotencyKey: KEY,
    });

    await expect(itemRepo.findPushByIdempotencyKey(USER, KEY)).resolves.toEqual({
      externalId: '1',
      externalUrl: 'https://github.com/o/r/issues/1',
    });
  });

  it('scopes receipts per user', async () => {
    await itemRepo.recordPush(USER, UNKNOWN_ITEM, {
      target: 'github',
      externalId: '1',
      externalUrl: 'https://github.com/o/r/issues/1',
      idempotencyKey: KEY,
    });

    await expect(itemRepo.findPushByIdempotencyKey('other-user', KEY)).resolves.toBeNull();
  });

  it('keeps github and notion receipts separate for the same item', async () => {
    await itemRepo.recordPush(USER, UNKNOWN_ITEM, {
      target: 'github',
      externalId: '1',
      externalUrl: 'https://github.com/o/r/issues/1',
      idempotencyKey: 'session:item:github',
    });

    await expect(
      itemRepo.findPushByIdempotencyKey(USER, 'session:item:notion'),
    ).resolves.toBeNull();
  });
});
