-- Common Ground: core schema.
--
-- Design rules that the rest of the system relies on:
--   * Every household-scoped table carries household_id and is readable only by
--     that household's members (row-level security, see the policies migration).
--   * Clients never write agreement data directly. Drafts, approvals and status
--     changes go through the functions in the workflow migration, and the
--     triggers below enforce the invariants even if a function has a bug.
--   * An active agreement is immutable. Amendments are new versions.

create schema if not exists private;

create type public.owner_kind as enum ('member', 'joint', 'outsource', 'discuss');
create type public.decision_type as enum
  ('principle', 'responsibility', 'schedule', 'rule', 'photo_standard', 'open_text');
create type public.version_status as enum
  ('draft', 'deferred', 'declined', 'active', 'superseded');
create type public.document_kind as enum
  ('responsibility_agreement', 'shared_principles', 'workshop', 'transcript', 'product_spec', 'other');
create type public.document_authority as enum ('authoritative', 'draft', 'context');
create type public.action_status as enum ('open', 'done', 'dropped');

-- ---------------------------------------------------------------------------
-- People and households
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 80),
  created_at timestamptz not null default now()
);

create table public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  -- How the source documents refer to the two people (for example "You", "Sam").
  member_labels text[] not null default '{}',
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  deletion_requested_at timestamptz,
  deletion_requested_by uuid references auth.users (id) on delete set null
);

create table public.household_members (
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  source_label text,
  joined_at timestamptz not null default now(),
  primary key (household_id, user_id),
  -- V1: a person belongs to exactly one household.
  unique (user_id)
);

create function private.enforce_two_members() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Serialise joins per household so two concurrent inserts cannot both pass.
  perform 1 from public.households h where h.id = new.household_id for update;
  if (select count(*) from public.household_members m where m.household_id = new.household_id) >= 2 then
    raise exception 'cg:household_full';
  end if;
  return new;
end $$;

create trigger enforce_two_members before insert on public.household_members
  for each row execute function private.enforce_two_members();

create table public.household_invites (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  email text not null check (email = lower(email) and email like '%_@_%'),
  invited_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  accepted_at timestamptz,
  revoked_at timestamptz
);

create unique index one_pending_invite_per_household
  on public.household_invites (household_id)
  where accepted_at is null and revoked_at is null;

create index household_invites_email on public.household_invites (email);

-- Addresses the owner pre-authorises by hand (recovery path, tests). Not
-- exposed through the API: the private schema is not in the API schema list.
create table private.signup_allowlist (
  email text primary key check (email = lower(email)),
  added_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Source content. Imported once, then read-only.
-- ---------------------------------------------------------------------------

create table public.source_documents (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  key text not null,
  kind public.document_kind not null,
  title text not null,
  document_date date,
  authority public.document_authority not null,
  body text not null,
  imported_by uuid references auth.users (id) on delete set null,
  imported_at timestamptz not null default now(),
  unique (household_id, key)
);

create table public.responsibility_areas (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  source_document_id uuid not null references public.source_documents (id) on delete cascade,
  key text not null,
  category text not null,
  position integer not null,
  name text not null,
  description text not null default '',
  -- Exactly as written in the source document.
  owner_label text not null,
  owner_kind public.owner_kind not null,
  unique (household_id, key)
);

create table public.modules (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  key text not null,
  position integer not null,
  title text not null,
  summary text not null default '',
  unique (household_id, key)
);

create table public.topics (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  module_id uuid not null references public.modules (id) on delete cascade,
  key text not null,
  position integer not null,
  group_label text not null default '',
  title text not null,
  purpose text not null default '',
  proposed_wording text not null default '',
  scenario text not null default '',
  decision_type public.decision_type not null,
  questions jsonb not null default '[]'::jsonb check (jsonb_typeof(questions) = 'array'),
  responsibility_area_id uuid references public.responsibility_areas (id) on delete set null,
  source_document_id uuid references public.source_documents (id) on delete set null,
  unique (household_id, key)
);

create index topics_module on public.topics (module_id, position);

-- ---------------------------------------------------------------------------
-- Agreements
-- ---------------------------------------------------------------------------

create table public.agreement_versions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  topic_id uuid not null references public.topics (id) on delete cascade,
  version_no integer not null check (version_no >= 1),
  status public.version_status not null default 'draft',
  wording text not null default '',
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  additional_details text not null default '',
  -- Bumped on every content change. Approvals name the revision they approve.
  revision integer not null default 1 check (revision >= 1),
  based_on_version_id uuid references public.agreement_versions (id) on delete set null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  status_by uuid references auth.users (id) on delete set null,
  status_at timestamptz,
  status_note text not null default '',
  activated_at timestamptz,
  superseded_at timestamptz,
  unique (topic_id, version_no)
);

-- One conversation at a time per topic, and at most one agreement in force.
create unique index one_open_version_per_topic
  on public.agreement_versions (topic_id) where status in ('draft', 'deferred', 'declined');
create unique index one_active_version_per_topic
  on public.agreement_versions (topic_id) where status = 'active';
create index agreement_versions_household on public.agreement_versions (household_id, status);

create table public.approvals (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  version_id uuid not null references public.agreement_versions (id) on delete cascade,
  -- Null once the person has deleted their account; the record of the
  -- approval (and the name at the time) is kept with the agreement.
  user_id uuid references auth.users (id) on delete set null,
  approver_name text not null,
  revision integer not null,
  approved_at timestamptz not null default now(),
  unique (version_id, user_id)
);

-- Read model of the schedule blocks inside active agreements. Rebuilt whenever
-- a schedule agreement becomes active; never edited directly.
create table public.schedule_blocks (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  topic_id uuid not null references public.topics (id) on delete cascade,
  version_id uuid not null references public.agreement_versions (id) on delete cascade,
  day_of_week smallint not null check (day_of_week between 0 and 6), -- 0 = Monday
  start_time time not null,
  end_time time not null,
  kind text not null default 'parenting',
  who_kind text not null check (who_kind in ('member', 'both', 'flexible')),
  who uuid references auth.users (id) on delete set null,
  label text not null default ''
);

create index schedule_blocks_household on public.schedule_blocks (household_id, day_of_week, start_time);

create table public.implementation_actions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  topic_id uuid references public.topics (id) on delete set null,
  title text not null check (char_length(title) between 1 and 300),
  -- Null means "both of us".
  assignee uuid references auth.users (id) on delete set null,
  due_on date,
  status public.action_status not null default 'open',
  notes text not null default '',
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  done_at timestamptz
);

create table public.house_photos (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  topic_id uuid references public.topics (id) on delete set null,
  storage_path text not null unique,
  caption text not null default '' check (char_length(caption) <= 300),
  uploaded_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.review_meetings (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  scheduled_for date,
  held_on date,
  notes text not null default '',
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create function private.try_uuid(t text) returns uuid
language plpgsql immutable set search_path = '' as $$
begin
  return t::uuid;
exception when others then
  return null;
end $$;

create function private.is_member(hh uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.household_members m
    where m.household_id = hh and m.user_id = (select auth.uid())
  );
$$;

create function private.shares_household(other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.household_members mine
    join public.household_members theirs using (household_id)
    where mine.user_id = (select auth.uid()) and theirs.user_id = other
  );
$$;

create function private.require_member(hh uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'cg:not_signed_in';
  end if;
  if hh is null or not exists (
    select 1 from public.household_members m where m.household_id = hh and m.user_id = uid
  ) then
    raise exception 'cg:not_a_member';
  end if;
  return uid;
end $$;

-- ---------------------------------------------------------------------------
-- Agreement invariants
-- ---------------------------------------------------------------------------

create function private.guard_agreement_version() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  content_changed boolean :=
    new.wording is distinct from old.wording
    or new.details is distinct from old.details
    or new.additional_details is distinct from old.additional_details;
  member_count integer;
  approval_count integer;
begin
  if new.topic_id <> old.topic_id or new.household_id <> old.household_id
     or new.version_no <> old.version_no then
    raise exception 'cg:version_identity_is_fixed';
  end if;

  -- Approved wording never changes. The only thing that can happen to an
  -- active agreement is that a later one supersedes it.
  if old.status = 'superseded' then
    raise exception 'cg:agreement_is_immutable';
  end if;
  if old.status = 'active' then
    if content_changed or new.revision <> old.revision
       or new.status not in ('active', 'superseded') then
      raise exception 'cg:agreement_is_immutable';
    end if;
    return new;
  end if;

  if new.status = 'superseded' then
    raise exception 'cg:only_active_can_be_superseded';
  end if;

  if content_changed then
    if old.status <> 'draft' or new.status <> 'draft' then
      raise exception 'cg:only_open_drafts_can_be_edited';
    end if;
    if new.revision <> old.revision + 1 then
      raise exception 'cg:revision_must_advance';
    end if;
    -- New wording is a new proposal: earlier approvals do not carry over.
    delete from public.approvals a where a.version_id = old.id;
  elsif new.revision <> old.revision then
    raise exception 'cg:revision_without_change';
  end if;

  if new.status <> old.status and new.status in ('draft', 'deferred', 'declined') then
    -- Setting a proposal aside, declining it or picking it back up starts a
    -- fresh round: approvals only count while the proposal stays open.
    delete from public.approvals a where a.version_id = old.id;
  end if;

  if new.status = 'active' then
    if old.status <> 'draft' or content_changed then
      raise exception 'cg:only_an_unchanged_draft_can_become_active';
    end if;
    if btrim(new.wording) = '' then
      raise exception 'cg:empty_wording';
    end if;
    select count(*) into member_count
      from public.household_members m where m.household_id = new.household_id;
    select count(*) into approval_count
      from public.approvals a
      join public.household_members m
        on m.household_id = new.household_id and m.user_id = a.user_id
      where a.version_id = new.id and a.revision = new.revision;
    -- Mutual means two people. One person can never activate an agreement,
    -- including while the second parent has not joined yet.
    if member_count <> 2 or approval_count <> 2 then
      raise exception 'cg:both_approvals_required';
    end if;
  end if;

  return new;
end $$;

create trigger guard_agreement_version before update on public.agreement_versions
  for each row execute function private.guard_agreement_version();

-- Restores insert historical approvals for already-active versions; they set
-- a transaction-local flag that is only reachable from security definer code.
create function private.guard_approval_row() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v public.agreement_versions;
begin
  if coalesce(current_setting('cg.restoring', true), '') = 'on' then
    return new;
  end if;
  select * into v from public.agreement_versions where id = new.version_id;
  if v.status <> 'draft' then
    raise exception 'cg:only_open_drafts_can_be_approved';
  end if;
  if new.revision <> v.revision or new.household_id <> v.household_id then
    raise exception 'cg:approval_must_match_current_wording';
  end if;
  return new;
end $$;

-- Fires when an approval is given or re-given. It deliberately does not fire
-- when a departing person's user_id is set to null: the record stays.
create trigger guard_approval_row before insert or update of version_id, revision, household_id on public.approvals
  for each row execute function private.guard_approval_row();

create function private.refresh_schedule_blocks(p_topic uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.schedule_blocks s where s.topic_id = p_topic;
  insert into public.schedule_blocks
    (household_id, topic_id, version_id, day_of_week, start_time, end_time, kind, who_kind, who, label)
  select
    v.household_id, v.topic_id, v.id, d.value::smallint,
    (b.value ->> 'start')::time, (b.value ->> 'end')::time,
    coalesce(nullif(b.value ->> 'kind', ''), 'parenting'),
    case when b.value ->> 'who' in ('both', 'flexible') then b.value ->> 'who' else 'member' end,
    case when b.value ->> 'who' in ('both', 'flexible') then null
         else (select m.user_id from public.household_members m
               where m.household_id = v.household_id
                 and m.user_id = private.try_uuid(b.value ->> 'who')) end,
    coalesce(b.value ->> 'label', '')
  from public.agreement_versions v
  cross join lateral jsonb_array_elements(
    case when jsonb_typeof(v.details -> 'blocks') = 'array' then v.details -> 'blocks' else '[]'::jsonb end
  ) as b(value)
  cross join lateral jsonb_array_elements_text(
    case when jsonb_typeof(b.value -> 'days') = 'array' then b.value -> 'days' else '[]'::jsonb end
  ) as d(value)
  where v.topic_id = p_topic
    and v.status = 'active'
    and (b.value ->> 'start') ~ '^([01]\d|2[0-3]):[0-5]\d$'
    and (b.value ->> 'end') ~ '^([01]\d|2[0-3]):[0-5]\d$'
    and d.value ~ '^[0-6]$';
end $$;

create function private.after_agreement_version_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'active' and (tg_op = 'INSERT' or old.status <> 'active') then
    perform private.refresh_schedule_blocks(new.topic_id);
  end if;
  return null;
end $$;

create trigger after_agreement_version_change after insert or update on public.agreement_versions
  for each row execute function private.after_agreement_version_change();

-- A photograph that is part of an approved standard stays with it.
create function private.guard_photo_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- When the whole household is being removed, the parent row is already gone.
  if not exists (select 1 from public.households h where h.id = old.household_id) then
    return old;
  end if;
  if exists (
    select 1 from public.agreement_versions v
    where v.household_id = old.household_id
      and v.status in ('active', 'superseded')
      and jsonb_typeof(v.details -> 'photoIds') = 'array'
      and v.details -> 'photoIds' ? old.id::text
  ) then
    raise exception 'cg:photo_belongs_to_an_agreement';
  end if;
  return old;
end $$;

create trigger guard_photo_delete before delete on public.house_photos
  for each row execute function private.guard_photo_delete();

-- ---------------------------------------------------------------------------
-- Invite-only sign-up, enforced where accounts are created.
-- ---------------------------------------------------------------------------

create function private.gate_signup() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- The very first account claims the instance; everyone after needs an invite.
  if not exists (select 1 from auth.users) then
    return new;
  end if;
  if new.email is not null and (
    exists (
      select 1 from public.household_invites i
      where i.email = lower(new.email)
        and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
    )
    or exists (select 1 from private.signup_allowlist a where a.email = lower(new.email))
  ) then
    return new;
  end if;
  raise exception 'cg:invite_required';
end $$;

create trigger gate_signup before insert on auth.users
  for each row execute function private.gate_signup();

create function private.create_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  chosen text := btrim(coalesce(new.raw_user_meta_data ->> 'display_name', ''));
begin
  if chosen = '' then
    chosen := split_part(coalesce(new.email, 'Parent'), '@', 1);
  end if;
  insert into public.profiles (id, display_name)
  values (new.id, left(chosen, 80))
  on conflict (id) do nothing;
  return new;
end $$;

create trigger create_profile after insert on auth.users
  for each row execute function private.create_profile();
