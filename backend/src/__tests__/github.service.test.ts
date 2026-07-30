const createIssueMock = jest.fn();

jest.mock('@octokit/rest', () => ({
  Octokit: jest.fn().mockImplementation(() => ({ issues: { create: createIssueMock } })),
}));

jest.mock('../config/env', () => ({
  env: {
    GITHUB_PAT: 'ghp_test',
    GITHUB_OWNER: 'hamza-25732',
    GITHUB_REPO: 'actionclip-tasks',
    DEV_BYPASS_AUTH: true,
    NODE_ENV: 'test',
  },
  isProduction: false,
  isTest: true,
  maxUploadBytes: 25 * 1024 * 1024,
}));

import { env } from '../config/env';
import { createIssue, isConfigured, issueBody, labelsFor, setOctokit } from '../services/github.service';

const INPUT = {
  title: 'Fix token refresh race',
  description: 'Races on resume.',
  priority: 'high' as const,
  category: 'bug' as const,
};

const OK = {
  data: { number: 1042, html_url: 'https://github.com/hamza-25732/actionclip-tasks/issues/1042' },
};

function httpError(status: number): Error & { status: number } {
  return Object.assign(new Error(`HTTP ${status}`), { status });
}

const mutableEnv = env as unknown as Record<string, string | undefined>;

beforeEach(() => setOctokit(null));

describe('createIssue', () => {
  it('targets the repository from the environment', async () => {
    createIssueMock.mockResolvedValueOnce(OK);

    await expect(createIssue(INPUT)).resolves.toEqual({
      externalId: '1042',
      externalUrl: OK.data.html_url,
    });

    expect(createIssueMock.mock.calls[0]?.[0]).toMatchObject({
      owner: 'hamza-25732',
      repo: 'actionclip-tasks',
      title: 'Fix token refresh race',
    });
  });

  it('puts the description and priority in the issue body', async () => {
    createIssueMock.mockResolvedValueOnce(OK);

    await createIssue(INPUT);

    const body = createIssueMock.mock.calls[0]?.[0].body as string;
    expect(body).toContain('Races on resume.');
    expect(body).toContain('high');
  });

  it('still produces a usable body when the description is empty', async () => {
    expect(issueBody({ ...INPUT, description: '   ' })).toContain('No additional detail');
  });

  it('retries without labels when the repo rejects them', async () => {
    // GitHub 422s for labels that do not exist on the repo. The issue matters more.
    createIssueMock.mockRejectedValueOnce(httpError(422)).mockResolvedValueOnce(OK);

    await expect(createIssue(INPUT)).resolves.toMatchObject({ externalId: '1042' });

    expect(createIssueMock).toHaveBeenCalledTimes(2);
    expect(createIssueMock.mock.calls[1]?.[0]).not.toHaveProperty('labels');
  });

  it.each([
    [401, 'INTEGRATION_AUTH'],
    [403, 'INTEGRATION_AUTH'],
    [404, 'NOT_FOUND'],
    [503, 'UPSTREAM_UNAVAILABLE'],
  ])('maps a %i to %s', async (status, code) => {
    createIssueMock.mockRejectedValue(httpError(status));

    await expect(createIssue(INPUT)).rejects.toMatchObject({ code });
  });
});

describe('configuration', () => {
  afterEach(() => {
    mutableEnv['GITHUB_PAT'] = 'ghp_test';
    mutableEnv['GITHUB_REPO'] = 'actionclip-tasks';
  });

  it('reports configured when all three vars are present', () => {
    expect(isConfigured()).toBe(true);
  });

  it('raises a specific error naming the missing variable', async () => {
    delete mutableEnv['GITHUB_REPO'];

    expect(isConfigured()).toBe(false);
    await expect(createIssue(INPUT)).rejects.toMatchObject({
      code: 'INTEGRATION_NOT_CONFIGURED',
      status: 503,
    });
    await expect(createIssue(INPUT)).rejects.toThrow(/GITHUB_REPO/);
    // A config gap must never reach GitHub.
    expect(createIssueMock).not.toHaveBeenCalled();
  });
});

describe('labelsFor', () => {
  it('derives labels from category and priority', () => {
    expect(labelsFor('bug', 'high')).toEqual(['bug', 'priority:high']);
  });
});
