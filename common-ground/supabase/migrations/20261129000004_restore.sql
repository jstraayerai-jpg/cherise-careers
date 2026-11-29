-- Common Ground: restoring a JSON backup into an empty household.
--
-- The backup carries everything (source documents, allocation, topics, every
-- version with its approvals, actions, reviews, photo records). People are
-- matched to current members by e-mail; photographs are uploaded by the app
-- first and passed in as p_photos: [{ "oldId", "newId", "path" }].

create function public.restore_household(p_household uuid, p_backup jsonb, p_photos jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_member(p_household);
  item jsonb;
  appr jsonb;
  id_map jsonb := '{}'::jsonb;      -- old member / photo id -> new id
  member_map jsonb := '{}'::jsonb;  -- old member id -> current member id
  mapped uuid;
  pair record;
  details_text text;
  v_topic uuid;
  v_version uuid;
  v_status public.version_status;
  n_versions integer := 0;
  n_photos integer := 0;
begin
  if p_backup ->> 'format' is distinct from 'common-ground-backup' then
    raise exception 'cg:not_a_backup';
  end if;
  if exists (select 1 from public.topics t where t.household_id = p_household)
     or exists (select 1 from public.source_documents d where d.household_id = p_household)
     or exists (select 1 from public.modules m where m.household_id = p_household) then
    raise exception 'cg:household_not_empty';
  end if;

  perform set_config('cg.restoring', 'on', true);

  -- People.
  for item in select * from jsonb_array_elements(coalesce(p_backup -> 'members', '[]'::jsonb)) loop
    select m.user_id into mapped
      from public.household_members m join auth.users u on u.id = m.user_id
     where m.household_id = p_household and lower(u.email) = lower(item ->> 'email');
    if mapped is not null then
      member_map := member_map || jsonb_build_object(item ->> 'id', mapped);
      update public.household_members m set source_label = item ->> 'sourceLabel'
       where m.household_id = p_household and m.user_id = mapped;
    end if;
  end loop;
  id_map := member_map;

  update public.households h
     set member_labels = coalesce(
           (select array_agg(l) from jsonb_array_elements_text(p_backup -> 'household' -> 'memberLabels') l), '{}')
   where h.id = p_household;

  -- Source content: the backup uses the same field names as a content pack.
  perform public.import_content(p_household, jsonb_build_object(
    'format', 'common-ground-pack',
    'documents', coalesce(p_backup -> 'documents', '[]'::jsonb),
    'responsibilityAreas', coalesce(p_backup -> 'responsibilityAreas', '[]'::jsonb),
    'modules', coalesce(p_backup -> 'modules', '[]'::jsonb),
    'topics', coalesce(p_backup -> 'topics', '[]'::jsonb)));

  update public.source_documents d
     set imported_at = (b.value ->> 'importedAt')::timestamptz
    from jsonb_array_elements(coalesce(p_backup -> 'documents', '[]'::jsonb)) b
   where d.household_id = p_household and d.key = b.value ->> 'key' and b.value ->> 'importedAt' is not null;

  -- Photograph records (the files were uploaded by the caller beforehand).
  for item in select * from jsonb_array_elements(coalesce(p_photos, '[]'::jsonb)) loop
    if (item ->> 'path') not like p_household::text || '/%' then
      raise exception 'cg:photo_outside_household';
    end if;
    insert into public.house_photos (id, household_id, topic_id, storage_path, caption, uploaded_by, created_at)
    select (item ->> 'newId')::uuid, p_household,
           (select t.id from public.topics t where t.household_id = p_household and t.key = b.value ->> 'topicKey'),
           item ->> 'path', coalesce(b.value ->> 'caption', ''),
           private.try_uuid(member_map ->> (b.value ->> 'uploadedBy')),
           (b.value ->> 'createdAt')::timestamptz
      from jsonb_array_elements(coalesce(p_backup -> 'photos', '[]'::jsonb)) b
     where b.value ->> 'id' = item ->> 'oldId';
    if found then
      id_map := id_map || jsonb_build_object(item ->> 'oldId', item ->> 'newId');
      n_photos := n_photos + 1;
    end if;
  end loop;

  -- Agreement versions, oldest first so "based on" links can be resolved.
  for item in
    select b.value from jsonb_array_elements(coalesce(p_backup -> 'versions', '[]'::jsonb)) b
    order by b.value ->> 'topicKey', (b.value ->> 'versionNo')::integer
  loop
    select t.id into v_topic from public.topics t
     where t.household_id = p_household and t.key = item ->> 'topicKey';
    if v_topic is null then raise exception 'cg:version_without_topic'; end if;
    v_status := (item ->> 'status')::public.version_status;

    details_text := coalesce(item -> 'details', '{}'::jsonb)::text;
    for pair in select key, value from jsonb_each_text(id_map) loop
      details_text := replace(details_text, pair.key, pair.value);
    end loop;

    insert into public.agreement_versions
      (household_id, topic_id, version_no, status, wording, details, additional_details, revision,
       based_on_version_id, created_by, created_at, updated_by, updated_at,
       status_by, status_at, status_note, activated_at, superseded_at)
    values (
      p_household, v_topic, (item ->> 'versionNo')::integer, v_status, coalesce(item ->> 'wording', ''),
      details_text::jsonb, coalesce(item ->> 'additionalDetails', ''), (item ->> 'revision')::integer,
      (select v.id from public.agreement_versions v
        where v.topic_id = v_topic and v.version_no = (item ->> 'basedOnVersionNo')::integer),
      private.try_uuid(member_map ->> (item ->> 'createdBy')), (item ->> 'createdAt')::timestamptz,
      private.try_uuid(member_map ->> (item ->> 'updatedBy')), (item ->> 'updatedAt')::timestamptz,
      private.try_uuid(member_map ->> (item ->> 'statusBy')), (item ->> 'statusAt')::timestamptz,
      coalesce(item ->> 'statusNote', ''), (item ->> 'activatedAt')::timestamptz,
      (item ->> 'supersededAt')::timestamptz)
    returning id into v_version;
    n_versions := n_versions + 1;

    for appr in select * from jsonb_array_elements(coalesce(item -> 'approvals', '[]'::jsonb)) loop
      mapped := private.try_uuid(member_map ->> (appr ->> 'userId'));
      -- Past agreements keep the record of who approved them even if that
      -- person is not here. An open draft only keeps approvals from people
      -- who are present to stand by them.
      if v_status in ('active', 'superseded') or (v_status = 'draft' and mapped is not null) then
        insert into public.approvals (household_id, version_id, user_id, approver_name, revision, approved_at)
        values (p_household, v_version, mapped, appr ->> 'approverName',
                (appr ->> 'revision')::integer, (appr ->> 'approvedAt')::timestamptz);
      end if;
    end loop;
  end loop;

  insert into public.implementation_actions
    (household_id, topic_id, title, assignee, due_on, status, notes, created_by, created_at, done_at)
  select p_household,
         (select t.id from public.topics t where t.household_id = p_household and t.key = b.value ->> 'topicKey'),
         b.value ->> 'title', private.try_uuid(member_map ->> (b.value ->> 'assignee')),
         (b.value ->> 'dueOn')::date, (b.value ->> 'status')::public.action_status,
         coalesce(b.value ->> 'notes', ''), private.try_uuid(member_map ->> (b.value ->> 'createdBy')),
         (b.value ->> 'createdAt')::timestamptz, (b.value ->> 'doneAt')::timestamptz
    from jsonb_array_elements(coalesce(p_backup -> 'actions', '[]'::jsonb)) b;

  insert into public.review_meetings (household_id, scheduled_for, held_on, notes, created_by, created_at)
  select p_household, (b.value ->> 'scheduledFor')::date, (b.value ->> 'heldOn')::date,
         coalesce(b.value ->> 'notes', ''), private.try_uuid(member_map ->> (b.value ->> 'createdBy')),
         (b.value ->> 'createdAt')::timestamptz
    from jsonb_array_elements(coalesce(p_backup -> 'reviews', '[]'::jsonb)) b;

  perform set_config('cg.restoring', 'off', true);
  return jsonb_build_object('versions', n_versions, 'photos', n_photos,
                            'membersMatched', (select count(*) from jsonb_object_keys(member_map)));
end $$;

revoke all on function public.restore_household(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.restore_household(uuid, jsonb, jsonb) to authenticated;
