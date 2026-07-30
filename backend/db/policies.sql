-- Row Level Security. Apply after schema.sql.
--
-- The backend connects with the service role, which bypasses RLS entirely — every
-- repository therefore filters by user_id explicitly. These policies protect the
-- direct-from-client path (anon/authenticated keys), which is the one that would
-- otherwise leak another user's sessions.

alter table public.sessions     enable row level security;
alter table public.action_items enable row level security;

-- sessions ---------------------------------------------------------------

drop policy if exists sessions_select_own on public.sessions;
create policy sessions_select_own on public.sessions
  for select using (auth.uid() = user_id);

drop policy if exists sessions_insert_own on public.sessions;
create policy sessions_insert_own on public.sessions
  for insert with check (auth.uid() = user_id);

drop policy if exists sessions_update_own on public.sessions;
create policy sessions_update_own on public.sessions
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists sessions_delete_own on public.sessions;
create policy sessions_delete_own on public.sessions
  for delete using (auth.uid() = user_id);

-- action_items -----------------------------------------------------------

drop policy if exists items_select_own on public.action_items;
create policy items_select_own on public.action_items
  for select using (auth.uid() = user_id);

drop policy if exists items_insert_own on public.action_items;
create policy items_insert_own on public.action_items
  for insert with check (auth.uid() = user_id);

drop policy if exists items_update_own on public.action_items;
create policy items_update_own on public.action_items
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists items_delete_own on public.action_items;
create policy items_delete_own on public.action_items
  for delete using (auth.uid() = user_id);
