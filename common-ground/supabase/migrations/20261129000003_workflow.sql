-- Common Ground: the functions the app calls to change anything that matters.
--
-- All are SECURITY DEFINER with an empty search_path and begin by checking
-- that the caller belongs to the household concerned. Errors are raised as
-- 'cg:<code>' so the app can show a calm, specific message.

-- ---------------------------------------------------------------------------
-- Household and invitations
-- ---------------------------------------------------------------------------

create function public.create_household(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  hh uuid;
begin
  if uid is null then raise exception 'cg:not_signed_in'; end if;
  if exists (select 1 from public.household_members m where m.user_id = uid) then
    raise exception 'cg:already_in_a_household';
  end if;
  insert into public.households (name, created_by)
  values (btrim(p_name), uid) returning id into hh;
  insert into public.household_members (household_id, user_id) values (hh, uid);
  return hh;
end $$;

create function public.invite_member(p_household uuid, p_email text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_member(p_household);
  addr text := lower(btrim(p_email));
  invite uuid;
begin
  if addr !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'cg:invalid_email';
  end if;
  if (select count(*) from public.household_members m where m.household_id = p_household) >= 2 then
    raise exception 'cg:household_full';
  end if;
  if exists (
    select 1 from public.household_members m
    join auth.users u on u.id = m.user_id
    where m.household_id = p_household and lower(u.email) = addr
  ) then
    raise exception 'cg:already_a_member';
  end if;
  -- Only one seat is open, so only one invitation can be outstanding.
  update public.household_invites i set revoked_at = now()
   where i.household_id = p_household and i.accepted_at is null and i.revoked_at is null;
  insert into public.household_invites (household_id, email, invited_by)
  values (p_household, addr, uid) returning id into invite;
  return invite;
end $$;

create function public.revoke_invite(p_invite uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  hh uuid;
begin
  select i.household_id into hh from public.household_invites i where i.id = p_invite;
  perform private.require_member(hh);
  update public.household_invites i set revoked_at = now()
   where i.id = p_invite and i.accepted_at is null and i.revoked_at is null;
end $$;

-- Invitations addressed to the signed-in person's own (verified) e-mail.
create function public.my_invites()
returns table (invite_id uuid, household_name text, invited_by_name text, expires_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select i.id, h.name, coalesce(p.display_name, 'Your co-parent'), i.expires_at
  from public.household_invites i
  join public.households h on h.id = i.household_id
  left join public.profiles p on p.id = i.invited_by
  join auth.users u on u.id = (select auth.uid())
  where i.email = lower(u.email)
    and u.email_confirmed_at is not null
    and i.accepted_at is null and i.revoked_at is null and i.expires_at > now();
$$;

create function public.accept_invite(p_invite uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  me auth.users;
  inv public.household_invites;
  labels text[];
  taken text;
  mine text;
begin
  if uid is null then raise exception 'cg:not_signed_in'; end if;
  select * into me from auth.users u where u.id = uid;
  select * into inv from public.household_invites i where i.id = p_invite for update;
  if inv.id is null or inv.email <> lower(me.email) or me.email_confirmed_at is null
     or inv.accepted_at is not null or inv.revoked_at is not null or inv.expires_at <= now() then
    raise exception 'cg:invite_not_valid';
  end if;
  if exists (select 1 from public.household_members m where m.user_id = uid) then
    raise exception 'cg:already_in_a_household';
  end if;

  -- If the documents name two people and one is taken, the newcomer is the other.
  select h.member_labels into labels from public.households h where h.id = inv.household_id;
  if coalesce(array_length(labels, 1), 0) = 2 then
    select m.source_label into taken from public.household_members m
     where m.household_id = inv.household_id and m.source_label is not null limit 1;
    if taken is not null then
      select l into mine from unnest(labels) l where l <> taken limit 1;
    end if;
  end if;

  insert into public.household_members (household_id, user_id, source_label)
  values (inv.household_id, uid, mine);
  update public.household_invites i set accepted_at = now() where i.id = p_invite;
  return inv.household_id;
end $$;

-- "The documents call one of us <label>. That is me."
create function public.set_my_source_label(p_label text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  hh uuid;
  labels text[];
  other text;
begin
  select m.household_id into hh from public.household_members m where m.user_id = uid;
  perform private.require_member(hh);
  select h.member_labels into labels from public.households h where h.id = hh;
  if p_label is null or not (p_label = any (labels)) then
    raise exception 'cg:unknown_label';
  end if;
  update public.household_members m set source_label = p_label
   where m.household_id = hh and m.user_id = uid;
  if array_length(labels, 1) = 2 then
    select l into other from unnest(labels) l where l <> p_label limit 1;
    update public.household_members m set source_label = other
     where m.household_id = hh and m.user_id <> uid;
  else
    update public.household_members m set source_label = null
     where m.household_id = hh and m.user_id <> uid and m.source_label = p_label;
  end if;
end $$;

create function public.member_directory(p_household uuid)
returns table (user_id uuid, display_name text, email text, source_label text, joined_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_member(p_household);
  return query
    select m.user_id, p.display_name, u.email::text, m.source_label, m.joined_at
    from public.household_members m
    join public.profiles p on p.id = m.user_id
    join auth.users u on u.id = m.user_id
    where m.household_id = p_household
    order by m.joined_at, m.user_id;
end $$;

-- ---------------------------------------------------------------------------
-- Importing source content
-- ---------------------------------------------------------------------------
-- Source documents and the responsibility allocation are written once and
-- never altered. Workshop topics may be refreshed by a later import only
-- while nobody has started discussing them.

create function public.import_content(p_household uuid, p_pack jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_member(p_household);
  item jsonb;
  doc_id uuid;
  v_module uuid;
  area_id uuid;
  topic public.topics;
  n_docs integer := 0;
  n_areas integer := 0;
  n_modules integer := 0;
  n_topics_added integer := 0;
  n_topics_updated integer := 0;
  n_topics_kept integer := 0;
  labels text[];
begin
  if p_pack ->> 'format' is distinct from 'common-ground-pack' then
    raise exception 'cg:not_a_content_pack';
  end if;

  for item in select * from jsonb_array_elements(coalesce(p_pack -> 'documents', '[]'::jsonb)) loop
    insert into public.source_documents
      (household_id, key, kind, title, document_date, authority, body, imported_by)
    values (
      p_household, item ->> 'key', (item ->> 'kind')::public.document_kind, item ->> 'title',
      nullif(item ->> 'documentDate', '')::date, (item ->> 'authority')::public.document_authority,
      item ->> 'body', uid)
    on conflict (household_id, key) do nothing;
    if found then n_docs := n_docs + 1; end if;
  end loop;

  for item in select * from jsonb_array_elements(coalesce(p_pack -> 'responsibilityAreas', '[]'::jsonb)) loop
    select d.id into doc_id from public.source_documents d
     where d.household_id = p_household and d.key = item ->> 'documentKey';
    if doc_id is null then raise exception 'cg:area_without_document'; end if;
    insert into public.responsibility_areas
      (household_id, source_document_id, key, category, position, name, description, owner_label, owner_kind)
    values (
      p_household, doc_id, item ->> 'key', item ->> 'category', (item ->> 'position')::integer,
      item ->> 'name', coalesce(item ->> 'description', ''), item ->> 'ownerLabel',
      (item ->> 'ownerKind')::public.owner_kind)
    on conflict (household_id, key) do nothing;
    if found then n_areas := n_areas + 1; end if;
  end loop;

  if jsonb_typeof(p_pack -> 'memberLabels') = 'array' then
    select array_agg(l) into labels from jsonb_array_elements_text(p_pack -> 'memberLabels') l;
    update public.households h set member_labels = labels
     where h.id = p_household and h.member_labels = '{}' and labels is not null;
  end if;

  for item in select * from jsonb_array_elements(coalesce(p_pack -> 'modules', '[]'::jsonb)) loop
    insert into public.modules (household_id, key, position, title, summary)
    values (p_household, item ->> 'key', (item ->> 'position')::integer, item ->> 'title',
            coalesce(item ->> 'summary', ''))
    on conflict (household_id, key) do update
      set position = excluded.position, title = excluded.title, summary = excluded.summary;
    n_modules := n_modules + 1;
  end loop;

  for item in select * from jsonb_array_elements(coalesce(p_pack -> 'topics', '[]'::jsonb)) loop
    select m.id into v_module from public.modules m
     where m.household_id = p_household and m.key = item ->> 'moduleKey';
    if v_module is null then raise exception 'cg:topic_without_module'; end if;
    area_id := null;
    if nullif(item ->> 'responsibilityAreaKey', '') is not null then
      select a.id into area_id from public.responsibility_areas a
       where a.household_id = p_household and a.key = item ->> 'responsibilityAreaKey';
    end if;
    doc_id := null;
    if nullif(item ->> 'documentKey', '') is not null then
      select d.id into doc_id from public.source_documents d
       where d.household_id = p_household and d.key = item ->> 'documentKey';
    end if;

    select * into topic from public.topics t
     where t.household_id = p_household and t.key = item ->> 'key';
    if topic.id is null then
      insert into public.topics
        (household_id, module_id, key, position, group_label, title, purpose, proposed_wording,
         scenario, decision_type, questions, responsibility_area_id, source_document_id)
      values (
        p_household, v_module, item ->> 'key', (item ->> 'position')::integer,
        coalesce(item ->> 'groupLabel', ''), item ->> 'title', coalesce(item ->> 'purpose', ''),
        coalesce(item ->> 'proposedWording', ''), coalesce(item ->> 'scenario', ''),
        (item ->> 'decisionType')::public.decision_type,
        coalesce(item -> 'questions', '[]'::jsonb), area_id, doc_id);
      n_topics_added := n_topics_added + 1;
    elsif not exists (select 1 from public.agreement_versions v where v.topic_id = topic.id) then
      update public.topics t set
        module_id = v_module,
        position = (item ->> 'position')::integer,
        group_label = coalesce(item ->> 'groupLabel', ''),
        title = item ->> 'title',
        purpose = coalesce(item ->> 'purpose', ''),
        proposed_wording = coalesce(item ->> 'proposedWording', ''),
        scenario = coalesce(item ->> 'scenario', ''),
        decision_type = (item ->> 'decisionType')::public.decision_type,
        questions = coalesce(item -> 'questions', '[]'::jsonb),
        responsibility_area_id = area_id,
        source_document_id = doc_id
      where t.id = topic.id;
      n_topics_updated := n_topics_updated + 1;
    else
      -- Already under discussion or agreed: the conversation wins.
      n_topics_kept := n_topics_kept + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'documentsAdded', n_docs, 'areasAdded', n_areas, 'modules', n_modules,
    'topicsAdded', n_topics_added, 'topicsUpdated', n_topics_updated, 'topicsKept', n_topics_kept);
end $$;

-- ---------------------------------------------------------------------------
-- Drafting, approving, setting aside
-- ---------------------------------------------------------------------------

create function private.version_json(p_version uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(v) || jsonb_build_object(
    'approvals', coalesce((
      select jsonb_agg(to_jsonb(a) order by a.approved_at)
      from public.approvals a where a.version_id = v.id), '[]'::jsonb))
  from public.agreement_versions v where v.id = p_version;
$$;

-- Saves the shared working draft for a topic.
--   p_expected_revision = 0  : "I believe no draft exists yet" (creates one)
--   p_expected_revision = n  : "I was editing revision n"
-- If someone else got there first, nothing is written and the caller receives
-- status 'conflict' together with the current draft, to decide what to keep.
create function public.save_draft(
  p_topic uuid, p_expected_revision integer, p_wording text, p_details jsonb, p_additional text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  t public.topics;
  uid uuid;
  v public.agreement_versions;
  active public.agreement_versions;
  w text := coalesce(p_wording, '');
  d jsonb := coalesce(p_details, '{}'::jsonb);
  x text := coalesce(p_additional, '');
begin
  select * into t from public.topics where id = p_topic;
  uid := private.require_member(t.household_id);
  if jsonb_typeof(d) <> 'object' then raise exception 'cg:invalid_details'; end if;
  if char_length(w) > 20000 or char_length(x) > 20000 or pg_column_size(d) > 200000 then
    raise exception 'cg:too_long';
  end if;

  -- Serialise writers on the topic row.
  perform 1 from public.topics where id = p_topic for update;

  select * into v from public.agreement_versions
   where topic_id = p_topic and status in ('draft', 'deferred', 'declined');

  if v.id is null then
    if p_expected_revision <> 0 then raise exception 'cg:draft_not_found'; end if;
    select * into active from public.agreement_versions
     where topic_id = p_topic and status = 'active';
    insert into public.agreement_versions
      (household_id, topic_id, version_no, status, wording, details, additional_details,
       based_on_version_id, created_by, updated_by)
    values (
      t.household_id, p_topic,
      coalesce((select max(version_no) from public.agreement_versions where topic_id = p_topic), 0) + 1,
      'draft', w, d, x, active.id, uid, uid)
    returning * into v;
    return jsonb_build_object('status', 'saved', 'version', private.version_json(v.id));
  end if;

  if v.wording = w and v.details = d and v.additional_details = x and v.status = 'draft' then
    return jsonb_build_object('status', 'saved', 'version', private.version_json(v.id));
  end if;
  if v.revision <> p_expected_revision then
    return jsonb_build_object('status', 'conflict', 'version', private.version_json(v.id));
  end if;
  if v.status <> 'draft' then raise exception 'cg:pick_it_back_up_first'; end if;

  update public.agreement_versions set
    wording = w, details = d, additional_details = x,
    revision = revision + 1, updated_by = uid, updated_at = now()
  where id = v.id;
  return jsonb_build_object('status', 'saved', 'version', private.version_json(v.id));
end $$;

-- Records the caller's approval of exactly the revision they were shown. The
-- agreement becomes active only when both members have approved that revision.
create function public.approve_version(p_version uuid, p_expected_revision integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.agreement_versions;
  uid uuid;
  my_name text;
  members integer;
  approved integer;
begin
  select * into v from public.agreement_versions where id = p_version;
  uid := private.require_member(v.household_id);
  perform 1 from public.topics where id = v.topic_id for update;
  select * into v from public.agreement_versions where id = p_version;

  if v.status <> 'draft' then raise exception 'cg:only_open_drafts_can_be_approved'; end if;
  if v.revision <> p_expected_revision then
    return jsonb_build_object('status', 'conflict', 'version', private.version_json(v.id));
  end if;
  if btrim(v.wording) = '' then raise exception 'cg:empty_wording'; end if;

  select p.display_name into my_name from public.profiles p where p.id = uid;
  insert into public.approvals (household_id, version_id, user_id, approver_name, revision)
  values (v.household_id, v.id, uid, coalesce(my_name, 'Parent'), v.revision)
  on conflict (version_id, user_id) do update
    set revision = excluded.revision, approved_at = now(), approver_name = excluded.approver_name;

  select count(*) into members from public.household_members m where m.household_id = v.household_id;
  select count(*) into approved
    from public.approvals a
    join public.household_members m on m.household_id = v.household_id and m.user_id = a.user_id
    where a.version_id = v.id and a.revision = v.revision;

  if members = 2 and approved = 2 then
    update public.agreement_versions set status = 'superseded', superseded_at = now()
     where topic_id = v.topic_id and status = 'active';
    update public.agreement_versions set status = 'active', activated_at = now(),
           status_by = null, status_at = null, status_note = ''
     where id = v.id;
    return jsonb_build_object('status', 'activated', 'version', private.version_json(v.id));
  end if;
  return jsonb_build_object('status', 'approved', 'version', private.version_json(v.id));
end $$;

create function public.withdraw_approval(p_version uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.agreement_versions;
  uid uuid;
begin
  select * into v from public.agreement_versions where id = p_version;
  uid := private.require_member(v.household_id);
  if v.status <> 'draft' then raise exception 'cg:only_open_drafts_can_be_approved'; end if;
  delete from public.approvals a where a.version_id = p_version and a.user_id = uid;
  return jsonb_build_object('status', 'saved', 'version', private.version_json(v.id));
end $$;

-- Sets a proposal aside for later ('deferred'), declines it ('declined') or
-- picks it back up ('draft'). Either person may do any of these on their own:
-- none of them creates an agreement.
create function public.set_disposition(
  p_topic uuid, p_expected_revision integer, p_status text, p_note text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  t public.topics;
  uid uuid;
  v public.agreement_versions;
  target public.version_status;
begin
  if p_status not in ('draft', 'deferred', 'declined') then
    raise exception 'cg:invalid_status';
  end if;
  target := p_status::public.version_status;
  select * into t from public.topics where id = p_topic;
  uid := private.require_member(t.household_id);
  perform 1 from public.topics where id = p_topic for update;

  select * into v from public.agreement_versions
   where topic_id = p_topic and status in ('draft', 'deferred', 'declined');

  if v.id is null then
    if p_expected_revision <> 0 then raise exception 'cg:draft_not_found'; end if;
    if target = 'draft' then raise exception 'cg:nothing_to_pick_up'; end if;
    if exists (select 1 from public.agreement_versions where topic_id = p_topic and status = 'active') then
      raise exception 'cg:no_amendment_in_progress';
    end if;
    -- Deferring or declining the original proposal before anyone edited it.
    insert into public.agreement_versions
      (household_id, topic_id, version_no, status, wording, created_by, updated_by,
       status_by, status_at, status_note)
    values (
      t.household_id, p_topic,
      coalesce((select max(version_no) from public.agreement_versions where topic_id = p_topic), 0) + 1,
      target, t.proposed_wording, uid, uid, uid, now(), left(coalesce(p_note, ''), 2000))
    returning * into v;
    return jsonb_build_object('status', 'saved', 'version', private.version_json(v.id));
  end if;

  if v.revision <> p_expected_revision then
    return jsonb_build_object('status', 'conflict', 'version', private.version_json(v.id));
  end if;

  if v.status is distinct from target then
    update public.agreement_versions set
      status = target,
      status_by = case when target = 'draft' then null else uid end,
      status_at = case when target = 'draft' then null else now() end,
      status_note = case when target = 'draft' then '' else left(coalesce(p_note, ''), 2000) end
    where id = v.id;
  else
    update public.agreement_versions set status_note = left(coalesce(p_note, ''), 2000)
     where id = v.id and target <> 'draft';
  end if;
  return jsonb_build_object('status', 'saved', 'version', private.version_json(v.id));
end $$;

-- ---------------------------------------------------------------------------
-- Leaving and deleting
-- ---------------------------------------------------------------------------
-- Either person may ask for the household's data to be deleted. The other is
-- given seven days to export a copy; they can agree sooner, but cannot block
-- it. Files in storage are removed by the app before the final call.

create function public.request_household_deletion(p_household uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_member(p_household);
begin
  update public.households h
     set deletion_requested_at = now(), deletion_requested_by = uid
   where h.id = p_household and h.deletion_requested_at is null;
end $$;

create function public.cancel_household_deletion(p_household uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_member(p_household);
begin
  update public.households h
     set deletion_requested_at = null, deletion_requested_by = null
   where h.id = p_household and h.deletion_requested_by = uid;
end $$;

create function public.can_delete_household_now(p_household uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := private.require_member(p_household);
  h public.households;
  members integer;
begin
  select * into h from public.households where id = p_household;
  select count(*) into members from public.household_members m where m.household_id = p_household;
  if members = 1 then return true; end if;
  if h.deletion_requested_at is null then return false; end if;
  if h.deletion_requested_by is distinct from uid then return true; end if;
  return h.deletion_requested_at <= now() - interval '7 days';
end $$;

create function public.delete_household(p_household uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_delete_household_now(p_household) then
    raise exception 'cg:deletion_not_yet_available';
  end if;
  delete from public.households h where h.id = p_household;
end $$;

-- Removes the caller's account. Agreements they approved keep the record of
-- that approval by name; a household left with nobody in it is removed.
create function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  hh uuid;
begin
  if uid is null then raise exception 'cg:not_signed_in'; end if;
  select m.household_id into hh from public.household_members m where m.user_id = uid;
  delete from auth.users u where u.id = uid;
  if hh is not null and not exists (
    select 1 from public.household_members m where m.household_id = hh
  ) then
    delete from public.households h where h.id = hh;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Privileges: nothing for the anonymous role, named functions for members.
-- ---------------------------------------------------------------------------

revoke all on all functions in schema public from public, anon, authenticated;
revoke all on all functions in schema private from public, anon;

grant execute on function
  public.create_household(text),
  public.invite_member(uuid, text),
  public.revoke_invite(uuid),
  public.my_invites(),
  public.accept_invite(uuid),
  public.set_my_source_label(text),
  public.member_directory(uuid),
  public.import_content(uuid, jsonb),
  public.save_draft(uuid, integer, text, jsonb, text),
  public.approve_version(uuid, integer),
  public.withdraw_approval(uuid),
  public.set_disposition(uuid, integer, text, text),
  public.request_household_deletion(uuid),
  public.cancel_household_deletion(uuid),
  public.can_delete_household_now(uuid),
  public.delete_household(uuid),
  public.delete_my_account()
to authenticated;

grant execute on function private.is_member(uuid) to authenticated;
grant execute on function private.shares_household(uuid) to authenticated;
grant execute on function private.try_uuid(text) to authenticated;
