import {
  PARSED_SESSION_JSON_SCHEMA,
  ParsedSessionSchema,
} from '../services/parser.service';
import { ITEM_CATEGORIES, ITEM_PRIORITIES, ITEM_TARGETS, SESSION_TYPES } from '../types/domain';

const VALID = {
  session_type: 'coding',
  summary: 'Debugging session on the auth flow with three follow-ups.',
  action_items: [
    {
      title: 'Fix token refresh race',
      description: 'Races when the app resumes from background.',
      category: 'bug',
      priority: 'high',
      suggested_target: 'github',
    },
  ],
};

describe('ParsedSessionSchema', () => {
  it('accepts the canonical payload', () => {
    expect(ParsedSessionSchema.parse(VALID)).toEqual(VALID);
  });

  it('accepts an empty action_items array', () => {
    expect(ParsedSessionSchema.parse({ ...VALID, action_items: [] }).action_items).toEqual([]);
  });

  it.each(['session_type', 'summary', 'action_items'])('rejects a missing %s', (field) => {
    const payload: Record<string, unknown> = { ...VALID };
    delete payload[field];
    expect(ParsedSessionSchema.safeParse(payload).success).toBe(false);
  });

  it('rejects an unknown session_type', () => {
    expect(ParsedSessionSchema.safeParse({ ...VALID, session_type: 'cooking' }).success).toBe(
      false,
    );
  });

  it.each([
    ['category', 'chore'],
    ['priority', 'urgent'],
    ['suggested_target', 'linear'],
  ])('rejects an unknown %s', (field, value) => {
    const payload = {
      ...VALID,
      action_items: [{ ...VALID.action_items[0], [field]: value }],
    };
    expect(ParsedSessionSchema.safeParse(payload).success).toBe(false);
  });

  it('rejects an empty title', () => {
    const payload = { ...VALID, action_items: [{ ...VALID.action_items[0], title: '' }] };
    expect(ParsedSessionSchema.safeParse(payload).success).toBe(false);
  });
});

describe('PARSED_SESSION_JSON_SCHEMA', () => {
  // The API constrains generation with the JSON Schema and we validate with zod. If the
  // two drift, the model can emit something we then reject — an avoidable round trip.
  const itemProps = PARSED_SESSION_JSON_SCHEMA.properties.action_items.items.properties;

  it('carries the same enum values as the domain constants', () => {
    expect(PARSED_SESSION_JSON_SCHEMA.properties.session_type.enum).toEqual([...SESSION_TYPES]);
    expect(itemProps.category.enum).toEqual([...ITEM_CATEGORIES]);
    expect(itemProps.priority.enum).toEqual([...ITEM_PRIORITIES]);
    expect(itemProps.suggested_target.enum).toEqual([...ITEM_TARGETS]);
  });

  it('requires every field the zod schema requires', () => {
    expect([...PARSED_SESSION_JSON_SCHEMA.required].sort()).toEqual(
      ['action_items', 'session_type', 'summary'].sort(),
    );
    expect(
      [...PARSED_SESSION_JSON_SCHEMA.properties.action_items.items.required].sort(),
    ).toEqual(
      ['category', 'description', 'priority', 'suggested_target', 'title'].sort(),
    );
  });

  it('forbids additional properties so the model cannot invent fields', () => {
    expect(PARSED_SESSION_JSON_SCHEMA.additionalProperties).toBe(false);
    expect(PARSED_SESSION_JSON_SCHEMA.properties.action_items.items.additionalProperties).toBe(
      false,
    );
  });
});
