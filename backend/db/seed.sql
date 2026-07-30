-- ActionClip — local development fixtures
-- Apply with: psql "$SUPABASE_DB_URL" -f backend/db/seed.sql
-- Idempotent: safe to re-run.
--
-- DEVELOPMENT ONLY. Do not run this against a production project.
--
-- Why this exists: `sessions.user_id` and `action_items.user_id` are foreign keys onto
-- `auth.users`. With `DEV_BYPASS_AUTH=true` the backend skips JWT verification and
-- attributes every request to one fixed synthetic user (`DEV_USER_ID` in
-- `src/middleware/auth.ts`). That id has never signed up, so without this row every
-- insert fails with a 23503 foreign key violation.
--
-- The row is a placeholder identity, not a usable account: it has no password and no
-- confirmed email, so it cannot be signed in to. It exists purely to satisfy the
-- constraint while `DEV_BYPASS_AUTH` is on.

insert into auth.users (id, email, aud, role)
values (
  '00000000-0000-4000-8000-000000000001',
  'dev@actionclip.local',
  'authenticated',
  'authenticated'
)
on conflict (id) do nothing;
