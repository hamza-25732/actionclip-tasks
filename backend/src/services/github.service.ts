import { Octokit } from '@octokit/rest';
import { env } from '../config/env';
import { AppError } from '../lib/AppError';
import { logger } from '../lib/logger';
import { statusOf, withRetry } from '../lib/retry';
import type { ItemCategory, ItemPriority } from '../types/domain';

export interface GitHubPushInput {
  title: string;
  description: string;
  priority: ItemPriority;
  category: ItemCategory;
}

export interface PushResult {
  externalId: string;
  externalUrl: string;
}

interface GitHubConfig {
  pat: string;
  owner: string;
  repo: string;
}

/**
 * Credentials come from the server environment, so the destination repository is fixed
 * for the deployment rather than chosen per request.
 */
function requireConfig(): GitHubConfig {
  const { GITHUB_PAT: pat, GITHUB_OWNER: owner, GITHUB_REPO: repo } = env;

  const missing = [
    !pat && 'GITHUB_PAT',
    !owner && 'GITHUB_OWNER',
    !repo && 'GITHUB_REPO',
  ].filter((v): v is string => typeof v === 'string');

  if (missing.length > 0 || !pat || !owner || !repo) {
    throw new AppError(
      'INTEGRATION_NOT_CONFIGURED',
      `GitHub is not configured on the server. Missing: ${missing.join(', ')}.`,
    );
  }

  return { pat, owner, repo };
}

/** True when the server can push, used to advertise capability to the client. */
export function isConfigured(): boolean {
  return Boolean(env.GITHUB_PAT && env.GITHUB_OWNER && env.GITHUB_REPO);
}

export function targetRepo(): string | null {
  return isConfigured() ? `${env.GITHUB_OWNER}/${env.GITHUB_REPO}` : null;
}

let client: Octokit | null = null;

function getClient(pat: string): Octokit {
  client ??= new Octokit({ auth: pat, userAgent: 'actionclip/1.0.0' });
  return client;
}

/** Test seam. */
export function setOctokit(injected: Octokit | null): void {
  client = injected;
}

function mapError(err: unknown, action: string): AppError {
  const status = statusOf(err);
  if (status === 401 || status === 403) {
    return new AppError(
      'INTEGRATION_AUTH',
      'GitHub rejected the token. Check that GITHUB_PAT is valid and has the "repo" scope.',
    );
  }
  if (status === 404) {
    return new AppError(
      'NOT_FOUND',
      'Repository not found, or GITHUB_PAT cannot see it. Check GITHUB_OWNER and GITHUB_REPO.',
    );
  }
  if (status !== undefined && status >= 500) {
    return new AppError('UPSTREAM_UNAVAILABLE', 'GitHub is temporarily unavailable.');
  }
  logger.warn(`github ${action} failed`, { status });
  return new AppError('INTEGRATION_FAILED', `Could not ${action}.`);
}

/** Labels are derived here so the convention lives in exactly one place. */
export function labelsFor(category: ItemCategory, priority: ItemPriority): string[] {
  return [category, `priority:${priority}`];
}

/**
 * The issue body. The description carries what was actually said; the metadata line makes
 * priority visible in the issue itself, not only in the labels, since labels may be
 * stripped if the repo does not define them.
 */
export function issueBody(input: GitHubPushInput): string {
  const description = input.description.trim();
  return [
    description.length > 0 ? description : '_No additional detail was captured._',
    '',
    '---',
    `**Priority:** ${input.priority} · **Category:** ${input.category}`,
    '',
    '<sub>Captured with ActionClip from a post-session voice note.</sub>',
  ].join('\n');
}

export async function createIssue(input: GitHubPushInput): Promise<PushResult> {
  const config = requireConfig();
  const octokit = getClient(config.pat);
  const labels = labelsFor(input.category, input.priority);

  const create = (withLabels: string[]) =>
    withRetry(
      () =>
        octokit.issues.create({
          owner: config.owner,
          repo: config.repo,
          title: input.title,
          body: issueBody(input),
          ...(withLabels.length > 0 ? { labels: withLabels } : {}),
        }),
      { label: 'github.issues.create', attempts: 3 },
    );

  try {
    let response;
    try {
      response = await create(labels);
    } catch (err) {
      // GitHub 422s when a label does not exist on the repo. The issue matters more than
      // the labels, so drop them and try once more rather than failing the push.
      if (statusOf(err) === 422 && labels.length > 0) {
        logger.info('retrying github issue without labels', { repo: config.repo });
        response = await create([]);
      } else {
        throw err;
      }
    }

    logger.info('github issue created', {
      repo: `${config.owner}/${config.repo}`,
      number: response.data.number,
    });

    return {
      externalId: String(response.data.number),
      externalUrl: response.data.html_url,
    };
  } catch (err) {
    if (AppError.isAppError(err)) throw err;
    throw mapError(err, 'create the GitHub issue');
  }
}
