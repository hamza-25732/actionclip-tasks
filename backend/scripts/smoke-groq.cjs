// Opt-in live API smoke test. Run from the repo root after npm run build.
// Only synthetic transcripts are sent to Groq; no database or integrations are used.
const path = require('node:path');
const dotenv = require('dotenv');
dotenv.config({ path: path.join(__dirname, '../.env') });
if (!process.env.GROQ_API_KEY || process.env.GROQ_API_KEY === 'gsk_...') {
  console.error('Set GROQ_API_KEY locally (or in backend/.env) before the live smoke test.');
  process.exit(1);
}
process.env.NODE_ENV = 'development'; // Avoid Jest's fake provider credentials.
process.env.GROQ_MODEL = 'openai/gpt-oss-120b'; // Test only this candidate; no persistent changes.
process.env.SUPABASE_URL = 'http://localhost:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'unused-smoke-test-placeholder';
process.env.DEV_BYPASS_AUTH = 'false';
// Keep the SDK on the documented Groq endpoint and don't allow debug logging of requests.
delete process.env.GROQ_BASE_URL;
delete process.env.GROQ_LOG;
const { parseTranscript } = require('../dist/services/parser.service');

async function main() {
  let failed = false;
  const correction = await parseTranscript('Fix the export crash on Android 14—actually it only happens on Android 15 after rotating the phone. Fix that export crash before release.');
  const item = correction.action_items[0];
  const text = item ? `${item.title} ${item.description}` : '';
  // The existing parser's few-shot permits recording an explicitly superseded detail.
  // It must not appear as the current affected version in the task title.
  const priorVersionIsContext = !/android\s*14/i.test(item?.description ?? '') ||
    /(?:initially|originally|first thought|mistakenly|not|rather than|instead of|corrected from)\b[^.]*android\s*14|android\s*14[^.]*\b(?:corrected|superseded|not affected)\b/i.test(item?.description ?? '');
  const correctionOK = correction.action_items.length === 1 && item.category === 'bug' &&
    item.priority === 'high' && item.suggested_target === 'github' &&
    /android\s*15/i.test(text) && /rotat|orient/i.test(text) &&
    !/android\s*14/i.test(item.title) && priorVersionIsContext;
  console.log(`${correctionOK ? 'PASS' : 'FAIL'}: one corrected Android 15 export-crash task`, JSON.stringify(correction));
  failed ||= !correctionOK;
  const noTask = await parseTranscript('Today was quiet. I have no tasks, bugs, feature requests or notes to add.');
  const noTaskOK = noTask.action_items.length === 0;
  console.log(`${noTaskOK ? 'PASS' : 'FAIL'}: no invented tasks`, JSON.stringify(noTask));
  failed ||= !noTaskOK;
  if (failed) process.exitCode = 1;
}
main().catch((err) => {
  // Do not print SDK request objects, headers or credentials.
  console.error('Groq smoke test failed', typeof err.status === 'number' ? `HTTP ${err.status}` : '(check network/model access and configuration)');
  process.exitCode = 1;
});
