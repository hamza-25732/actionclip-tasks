import type { Request, Response } from 'express';

/**
 * Regression: the provider was called before the action item was validated, so pushing an
 * id that did not exist created a real GitHub issue and *then* returned 404 — leaving an
 * orphan issue with no receipt, which a client retry would duplicate.
 */

jest.mock('../db/repositories/actionItem.repository');
// Explicit factories rather than automock: automocking still loads the real module, and
// `@octokit/rest` v21 is ESM-only, which the CommonJS test runtime cannot parse.
jest.mock('../services/github.service', () => ({
  createIssue: jest.fn(),
  isConfigured: jest.fn(() => true),
  targetRepo: jest.fn(() => 'owner/repo'),
  labelsFor: jest.fn(() => []),
}));
jest.mock('../services/notion.service', () => ({
  createPage: jest.fn(),
  isConfigured: jest.fn(() => true),
}));

import * as itemRepo from '../db/repositories/actionItem.repository';
import * as github from '../services/github.service';
import * as notion from '../services/notion.service';
import { push as githubPush } from '../controllers/github.controller';
import { push as notionPush } from '../controllers/notion.controller';

const mockFindReceipt = itemRepo.findPushByIdempotencyKey as jest.MockedFunction<
  typeof itemRepo.findPushByIdempotencyKey
>;
const mockFindById = itemRepo.findById as jest.MockedFunction<typeof itemRepo.findById>;
const mockRecordPush = itemRepo.recordPush as jest.MockedFunction<typeof itemRepo.recordPush>;
const mockCreateIssue = github.createIssue as jest.MockedFunction<typeof github.createIssue>;
const mockCreatePage = notion.createPage as jest.MockedFunction<typeof notion.createPage>;

const body = {
  action_item_id: 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa',
  title: 'Fix the race',
  description: 'On resume.',
  category: 'bug' as const,
  priority: 'high' as const,
  idempotency_key: 'sess:item:target',
};

const req = () => ({ userId: 'user-1', body }) as unknown as Request;

function res() {
  const r = { status: jest.fn(), json: jest.fn() } as unknown as Response & {
    status: jest.Mock;
    json: jest.Mock;
  };
  r.status.mockReturnValue(r);
  return r;
}

const notFound = Object.assign(new Error('Action item not found.'), { code: 'NOT_FOUND' });

beforeEach(() => {
  mockFindReceipt.mockResolvedValue(null);
  mockRecordPush.mockResolvedValue(undefined);
  mockCreateIssue.mockResolvedValue({ externalId: '1', externalUrl: 'https://gh/1' });
  mockCreatePage.mockResolvedValue({ externalId: 'p1', externalUrl: 'https://notion/p1' });
});

describe.each([
  ['github', githubPush, () => mockCreateIssue],
  ['notion', notionPush, () => mockCreatePage],
])('%s push', (_name, handler, provider) => {
  it('does not call the provider when the action item does not exist', async () => {
    mockFindById.mockRejectedValue(notFound);

    await expect(handler(req(), res())).rejects.toMatchObject({ code: 'NOT_FOUND' });

    expect(provider()).not.toHaveBeenCalled();
    expect(mockRecordPush).not.toHaveBeenCalled();
  });

  it('validates the item before dispatching', async () => {
    const order: string[] = [];
    mockFindById.mockImplementation(async () => {
      order.push('lookup');
      return {} as never;
    });
    provider().mockImplementation(async () => {
      order.push('provider');
      return { externalId: '1', externalUrl: 'https://x/1' };
    });

    await handler(req(), res());

    expect(order).toEqual(['lookup', 'provider']);
  });

  it('skips both when an idempotency receipt already exists', async () => {
    mockFindReceipt.mockResolvedValue({ externalId: '9', externalUrl: 'https://x/9' });

    const r = res();
    await handler(req(), r);

    expect(r.status).toHaveBeenCalledWith(200);
    expect(mockFindById).not.toHaveBeenCalled();
    expect(provider()).not.toHaveBeenCalled();
  });
});
