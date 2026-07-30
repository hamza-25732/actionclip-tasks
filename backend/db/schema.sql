-- ActionClip — Supabase / PostgreSQL schema
-- Apply with: psql "$SUPABASE_DB_URL" -f backend/db/schema.sql
-- Then apply policies.sql. Idempotent: safe to re-run.

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------- enums

do $$ begin
  create type session_type_t as enum ('coding','gaming','design','general');
exception when duplicate_object then null; end $$;

do $$ begin
  create type item_category_t as enum ('bug','feature','task','note');
exception when duplicate_object then null; end $$;

do $$ begin
  create type item_priority_t as enum ('high','medium','low');
exception when duplicate_object then null; end $$;

do $$ begin
  create type item_target_t as enum ('github','notion','local');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------- tables

create table if not exists public.sessions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  -- Device-generated id. The unique constraint below is what makes a replayed
  -- upload return the stored result instead of creating a duplicate session.
  client_id    text not null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  duration_ms  integer not null default 0 check (duration_ms between 0 and 120000),
  transcript   text,
  summary      text,
  session_type session_type_t not null default 'general',
  audio_path   text,
  constraint sessions_user_client_unique unique (user_id, client_id)
);

create table if not exists public.action_items (
  id               uuid primary key default gen_random_uuid(),
  session_id       uuid not null references public.sessions(id) on delete cascade,
  user_id          uuid not null references auth.users(id) on delete cascade,
  title            text not null check (char_length(title) between 1 and 200),
  description      text not null default '',
  category         item_category_t not null,
  priority         item_priority_t not null,
  suggested_target item_target_t   not null,
  completed        boolean not null default false,
  pushed_target    text check (pushed_target in ('github','notion')),
  external_id      text,
  external_url     text,
  pushed_at        timestamptz,
  -- Guards against a retried tap opening a second GitHub issue / Notion page.
  idempotency_key  text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint action_items_idempotency_unique unique (user_id, idempotency_key)
);

-- ---------------------------------------------------------------- indexes

create index if not exists idx_sessions_user_created
  on public.sessions (user_id, created_at desc);

create index if not exists idx_items_user_open
  on public.action_items (user_id, completed, priority);

create index if not exists idx_items_session
  on public.action_items (session_id);

-- ---------------------------------------------------------------- triggers

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists sessions_touch_updated_at on public.sessions;
create trigger sessions_touch_updated_at
  before update on public.sessions
  for each row execute function public.touch_updated_at();

drop trigger if exists action_items_touch_updated_at on public.action_items;
create trigger action_items_touch_updated_at
  before update on public.action_items
  for each row execute function public.touch_updated_at();
