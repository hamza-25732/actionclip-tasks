import { logger } from '../lib/logger';

/**
 * The redactor is the only thing standing between a user's GitHub PAT and the log sink,
 * so both directions matter: it must catch credentials, and it must not mangle ordinary
 * diagnostic fields (an over-eager `/pat/` substring test redacts `path`).
 */

let output: string[];

beforeEach(() => {
  output = [];
  jest.spyOn(console, 'error').mockImplementation((line: unknown) => {
    output.push(String(line));
  });
});

afterEach(() => jest.restoreAllMocks());

const logged = (context: Record<string, unknown>): string => {
  logger.error('test', context);
  return output.join('\n');
};

describe('logger redaction', () => {
  it.each([
    ['token', 'ghp_supersecret'],
    ['access_token', 'ghp_supersecret'],
    ['apiKey', 'sk-supersecret'],
    ['GITHUB_PAT', 'ghp_supersecret'],
    ['authorization', 'Bearer supersecret'],
    ['client-secret', 'supersecret'],
    ['notionSecret', 'supersecret'],
  ])('redacts %s', (key, value) => {
    const line = logged({ [key]: value });

    expect(line).not.toContain(value);
    expect(line).toContain('[redacted]');
  });

  it.each([
    ['path', '/api/v1/sessions'],
    ['keyboard', 'qwerty'],
    ['patch_count', '3'],
    ['client_id', 'abc-123'],
    ['status', '400'],
  ])('leaves %s alone', (key, value) => {
    expect(logged({ [key]: value })).toContain(value);
  });

  it('redacts nested credentials', () => {
    const line = logged({ integration: { name: 'github', token: 'ghp_supersecret' } });

    expect(line).not.toContain('ghp_supersecret');
    expect(line).toContain('github');
  });

  it('redacts credentials inside arrays', () => {
    const line = logged({ pushes: [{ repo: 'octocat/hello', token: 'ghp_supersecret' }] });

    expect(line).not.toContain('ghp_supersecret');
    expect(line).toContain('octocat/hello');
  });
});
