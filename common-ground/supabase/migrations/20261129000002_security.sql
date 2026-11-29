-- Common Ground: privileges, row-level security and private photo storage.
--
-- Supabase grants broad table privileges to the API roles by default and
-- relies on RLS alone. Here both layers are tightened: the anonymous role gets
-- nothing, signed-in users get SELECT on household data plus a small set of
-- direct writes, and every row is filtered by household membership.

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on functions from public, anon, authenticated;

grant usage on schema private to authenticated;
revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon;
grant execute on function private.is_member(uuid) to authenticated;
grant execute on function private.shares_household(uuid) to authenticated;
grant execute on function private.try_uuid(text) to authenticated;

alter table public.profiles enable row level security;
alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.household_invites enable row level security;
alter table public.source_documents enable row level security;
alter table public.responsibility_areas enable row level security;
alter table public.modules enable row level security;
alter table public.topics enable row level security;
alter table public.agreement_versions enable row level security;
alter table public.approvals enable row level security;
alter table public.schedule_blocks enable row level security;
alter table public.implementation_actions enable row level security;
alter table public.house_photos enable row level security;
alter table public.review_meetings enable row level security;
alter table private.signup_allowlist enable row level security;

-- Read access: members of the household, nobody else. ------------------------

grant select on
  public.profiles, public.households, public.household_members, public.household_invites,
  public.source_documents, public.responsibility_areas, public.modules, public.topics,
  public.agreement_versions, public.approvals, public.schedule_blocks,
  public.implementation_actions, public.house_photos, public.review_meetings
to authenticated;

create policy "own profile or co-member" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or private.shares_household(id));

create policy "update own profile" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));
grant update (display_name) on public.profiles to authenticated;

create policy "members read household" on public.households
  for select to authenticated using (private.is_member(id));
create policy "members read membership" on public.household_members
  for select to authenticated using (private.is_member(household_id));
create policy "members read invites" on public.household_invites
  for select to authenticated using (private.is_member(household_id));
create policy "members read source documents" on public.source_documents
  for select to authenticated using (private.is_member(household_id));
create policy "members read responsibility areas" on public.responsibility_areas
  for select to authenticated using (private.is_member(household_id));
create policy "members read modules" on public.modules
  for select to authenticated using (private.is_member(household_id));
create policy "members read topics" on public.topics
  for select to authenticated using (private.is_member(household_id));
create policy "members read agreement versions" on public.agreement_versions
  for select to authenticated using (private.is_member(household_id));
create policy "members read approvals" on public.approvals
  for select to authenticated using (private.is_member(household_id));
create policy "members read schedule blocks" on public.schedule_blocks
  for select to authenticated using (private.is_member(household_id));
create policy "members read actions" on public.implementation_actions
  for select to authenticated using (private.is_member(household_id));
create policy "members read photos" on public.house_photos
  for select to authenticated using (private.is_member(household_id));
create policy "members read reviews" on public.review_meetings
  for select to authenticated using (private.is_member(household_id));

-- Direct writes: only the simple, non-agreement records. ---------------------

grant insert (household_id, topic_id, title, assignee, due_on, status, notes, created_by, done_at),
      update (title, assignee, due_on, status, notes, done_at),
      delete
  on public.implementation_actions to authenticated;

create policy "members add actions" on public.implementation_actions
  for insert to authenticated
  with check (
    private.is_member(household_id)
    and created_by = (select auth.uid())
    and (assignee is null or private.shares_household(assignee))
    and (topic_id is null or exists (
      select 1 from public.topics t where t.id = topic_id and t.household_id = implementation_actions.household_id))
  );
create policy "members change actions" on public.implementation_actions
  for update to authenticated
  using (private.is_member(household_id))
  with check (private.is_member(household_id) and (assignee is null or private.shares_household(assignee)));
create policy "members remove actions" on public.implementation_actions
  for delete to authenticated using (private.is_member(household_id));

grant insert (household_id, scheduled_for, held_on, notes, created_by),
      update (scheduled_for, held_on, notes),
      delete
  on public.review_meetings to authenticated;

create policy "members add reviews" on public.review_meetings
  for insert to authenticated
  with check (private.is_member(household_id) and created_by = (select auth.uid()));
create policy "members change reviews" on public.review_meetings
  for update to authenticated
  using (private.is_member(household_id)) with check (private.is_member(household_id));
create policy "members remove reviews" on public.review_meetings
  for delete to authenticated using (private.is_member(household_id));

grant insert (id, household_id, topic_id, storage_path, caption, uploaded_by),
      update (caption),
      delete
  on public.house_photos to authenticated;

create policy "members add photos" on public.house_photos
  for insert to authenticated
  with check (
    private.is_member(household_id)
    and uploaded_by = (select auth.uid())
    -- The file must live in this household's own folder.
    and storage_path like household_id::text || '/%'
    and (topic_id is null or exists (
      select 1 from public.topics t where t.id = topic_id and t.household_id = house_photos.household_id))
  );
create policy "members caption photos" on public.house_photos
  for update to authenticated
  using (private.is_member(household_id)) with check (private.is_member(household_id));
create policy "members remove photos" on public.house_photos
  for delete to authenticated using (private.is_member(household_id));

-- Private photo storage. ------------------------------------------------------
-- Files are stored as <household_id>/<photo_id>.<ext>; the first folder name
-- decides who may read, add or remove them. The bucket is never public.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('house-photos', 'house-photos', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy "members read house photos" on storage.objects
  for select to authenticated
  using (bucket_id = 'house-photos'
         and private.is_member(private.try_uuid((storage.foldername(name))[1])));

create policy "members add house photos" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'house-photos'
              and private.is_member(private.try_uuid((storage.foldername(name))[1])));

create policy "members remove house photos" on storage.objects
  for delete to authenticated
  using (bucket_id = 'house-photos'
         and private.is_member(private.try_uuid((storage.foldername(name))[1])));
