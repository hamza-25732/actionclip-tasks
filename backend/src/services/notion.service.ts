import { Client } from '@notionhq/client';
import { env } from '../config/env';
import { AppError } from '../lib/AppError';
import { logger } from '../lib/logger';
import { statusOf, withRetry } from '../lib/retry';
import type { ItemCategory, ItemPriority } from '../types/domain';
import type { PushResult } from './github.service';

export interface NotionPushInput {
  title: string;
  description: string;
  category: ItemCategory;
  priority: ItemPriority;
}

interface NotionConfig {
  secret: string;
  databaseId: string;
}

function requireConfig(): NotionConfig {
  const { NOTION_SECRET: secret, NOTION_DATABASE_ID: databaseId } = env;

  const missing = [!secret && 'NOTION_SECRET', !databaseId && 'NOTION_DATABASE_ID'].filter(
    (v): v is string => typeof v === 'string',
  );

  if (missing.length > 0 || !secret || !databaseId) {
    throw new AppError(
      'INTEGRATION_NOT_CONFIGURED',
      `Notion is not configured on the server. Missing: ${missing.join(', ')}.`,
    );
  }

  return { secret, databaseId };
}

export function isConfigured(): boolean {
  return Boolean(env.NOTION_SECRET && env.NOTION_DATABASE_ID);
}

let client: Client | null = null;

function getClient(secret: string): Client {
  client ??= new Client({ auth: secret });
  return client;
}

/** Test seam. */
export function setNotionClient(injected: Client | null): void {
  client = injected;
}

function mapError(err: unknown, action: string): AppError {
  const status = statusOf(err);
  if (status === 401) {
    return new AppError('INTEGRATION_AUTH', 'Notion rejected NOTION_SECRET.');
  }
  if (status === 403 || status === 404) {
    return new AppError(
      'NOT_FOUND',
      'Notion database not found. Share it with your integration from the page’s Connections menu, and check NOTION_DATABASE_ID.',
    );
  }
  if (status !== undefined && status >= 500) {
    return new AppError('UPSTREAM_UNAVAILABLE', 'Notion is temporarily unavailable.');
  }
  logger.warn(`notion ${action} failed`, { status });
  return new AppError('INTEGRATION_FAILED', `Could not ${action}.`);
}

interface PropertyMeta {
  type: string;
}

interface DatabaseShape {
  titleKey: string;
  categoryKey: string | null;
  priorityKey: string | null;
  properties: Record<string, PropertyMeta>;
}

/**
 * Notion databases are user-shaped. The title column is conventionally "Name" — which is
 * what this app targets — but a database whose title column was renamed would otherwise
 * fail with an unhelpful validation error, so fall back to whichever property is actually
 * of type `title`. Category/Priority are set only when a compatible select exists.
 */
async function describeDatabase(client: Client, databaseId: string): Promise<DatabaseShape> {
  const database = await withRetry(() => client.databases.retrieve({ database_id: databaseId }), {
    label: 'notion.databases.retrieve',
    attempts: 2,
  });

  const properties = (database as { properties: Record<string, PropertyMeta> }).properties ?? {};

  const titleKey =
    properties['Name']?.type === 'title'
      ? 'Name'
      : (Object.entries(properties).find(([, meta]) => meta.type === 'title')?.[0] ?? 'Name');

  const selectKey = (candidates: string[]): string | null => {
    for (const [key, meta] of Object.entries(properties)) {
      if (meta.type !== 'select' && meta.type !== 'multi_select') continue;
      if (candidates.includes(key.toLowerCase())) return key;
    }
    return null;
  };

  return {
    titleKey,
    categoryKey: selectKey(['category', 'type', 'tag', 'tags']),
    priorityKey: selectKey(['priority', 'urgency']),
    properties,
  };
}

export async function createPage(input: NotionPushInput): Promise<PushResult> {
  const config = requireConfig();
  const notion = getClient(config.secret);

  try {
    const shape = await describeDatabase(notion, config.databaseId);

    const properties: Record<string, unknown> = {
      [shape.titleKey]: { title: [{ text: { content: input.title } }] },
    };

    const setSelect = (key: string | null, value: string): void => {
      if (!key) return;
      properties[key] =
        shape.properties[key]?.type === 'multi_select'
          ? { multi_select: [{ name: value }] }
          : { select: { name: value } };
    };

    setSelect(shape.categoryKey, input.category);
    setSelect(shape.priorityKey, input.priority);

    const description = input.description.trim();

    const response = await withRetry(
      () =>
        notion.pages.create({
          parent: { database_id: config.databaseId },
          properties: properties as never,
          // The description becomes page content rather than a property, so it is not
          // truncated by Notion's 2000-character property limit.
          children: description
            ? [
                {
                  object: 'block',
                  type: 'paragraph',
                  paragraph: {
                    rich_text: [{ type: 'text', text: { content: description } }],
                  },
                },
              ]
            : [],
        }),
      { label: 'notion.pages.create', attempts: 3 },
    );

    const page = response as { id: string; url?: string };
    logger.info('notion page created', { page_id: page.id });

    return {
      externalId: page.id,
      externalUrl: page.url ?? `https://www.notion.so/${page.id.replace(/-/g, '')}`,
    };
  } catch (err) {
    if (AppError.isAppError(err)) throw err;
    throw mapError(err, 'create the Notion page');
  }
}
