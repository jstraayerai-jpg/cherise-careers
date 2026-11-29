import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  PHOTO_BUCKET, acceptInvite, addAction, createHousehold, downloadPhoto, inviteMember,
  loadHouseholdData, myInvites, saveDraft, uploadPhoto,
} from '../../src/data/api'
import { buildSamplePack } from '../../src/domain/sample'
import {
  ANON_KEY, SUPABASE_URL, anonClient, closeDb, newHousehold, newUser, signUp, sql, tinyJpeg, topicId, uniqueEmail,
  type TestHousehold, type TestUser,
} from './helpers'

const HOUSEHOLD_TABLES = [
  'households', 'household_members', 'household_invites', 'source_documents', 'responsibility_areas',
  'modules', 'topics', 'agreement_versions', 'approvals', 'schedule_blocks', 'implementation_actions',
  'house_photos', 'review_meetings',
]

let ours: TestHousehold
let theirs: TestHousehold
let outsider: TestUser
let photoPath: string
let ourTopic: string

beforeAll(async () => {
  ours = await newHousehold()
  theirs = await newHousehold()
  outsider = await newUser('Outsider')
  ourTopic = await topicId(ours.id, 'rule-shoes-off')
  await saveDraft(ours.a.client, ourTopic, 0, { wording: 'Private wording', details: {}, additional_details: '' })
  await addAction(ours.a.client, { householdId: ours.id, userId: ours.a.id, title: 'Buy a shoe rack' })
  const photo = await uploadPhoto(ours.a.client, {
    householdId: ours.id, userId: ours.a.id, topicId: await topicId(ours.id, 'standard-kitchen-reset'), file: tinyJpeg(),
  })
  photoPath = photo.storage_path
})

afterAll(closeDb)

describe('invite-only sign-up', () => {
  it('refuses an e-mail address that has not been invited', async () => {
    const { data, error } = await anonClient().auth.signUp({ email: uniqueEmail('stranger'), password: 'correct-horse-battery' })
    expect(error).not.toBeNull()
    expect(data.user).toBeNull()
  })

  it('lets an invited address create an account, and only that person accept', async () => {
    const solo = await newUser('Solo')
    const household = await createHousehold(solo.client, 'Solo household')
    const email = uniqueEmail('invited')
    await inviteMember(solo.client, household, email)
    const invited = await signUp('Invited', email)

    const invites = await myInvites(invited.client)
    expect(invites).toHaveLength(1)
    // Someone else cannot see or use the invitation.
    expect(await myInvites(outsider.client)).toHaveLength(0)
    await expect(acceptInvite(outsider.client, invites[0]!.invite_id)).rejects.toMatchObject({ code: 'invite_not_valid' })

    await acceptInvite(invited.client, invites[0]!.invite_id)
    const data = await loadHouseholdData(invited.client, household)
    expect(data.members.map((m) => m.display_name).sort()).toEqual(['Invited', 'Solo'])
  })

  it('never lets a third person into a household', async () => {
    await expect(inviteMember(ours.a.client, ours.id, uniqueEmail('third'))).rejects.toMatchObject({ code: 'household_full' })
    await expect(
      sql('insert into public.household_members (household_id, user_id) values ($1, $2)', [ours.id, outsider.id]),
    ).rejects.toThrow(/cg:household_full/)
  })
})

describe('people outside the household see nothing', () => {
  const strangers = (): [string, TestUser['client']][] => [
    ['anonymous visitor', anonClient()],
    ['signed-in person with no household', outsider.client],
    ['member of a different household', theirs.a.client],
  ]

  it('members can read their own household (control)', async () => {
    const data = await loadHouseholdData(ours.b.client, ours.id)
    expect(data.topics.length).toBeGreaterThan(5)
    expect(data.versions).toHaveLength(1)
    expect(data.photos).toHaveLength(1)
  })

  it.each(HOUSEHOLD_TABLES)('%s returns no rows of our household', async (table) => {
    for (const [who, client] of strangers()) {
      const column = table === 'households' ? 'id' : 'household_id'
      const { data, error } = await client.from(table).select('*').eq(column, ours.id)
      // Either the role has no privilege at all (anonymous) or RLS filters every row.
      expect(error ? [] : data, `${who} reading ${table}`).toEqual([])
    }
  })

  it('profiles of our members are hidden', async () => {
    for (const [who, client] of strangers()) {
      const { data, error } = await client.from('profiles').select('*').in('id', [ours.a.id, ours.b.id])
      expect(error ? [] : data, who).toEqual([])
    }
  })

  it('every household function refuses them', async () => {
    const version = (await sql<{ id: string }>('select id from public.agreement_versions where topic_id = $1', [ourTopic]))[0]!.id
    const calls: [string, Record<string, unknown>][] = [
      ['member_directory', { p_household: ours.id }],
      ['invite_member', { p_household: ours.id, p_email: 'x@example.test' }],
      ['import_content', { p_household: ours.id, p_pack: buildSamplePack() }],
      ['save_draft', { p_topic: ourTopic, p_expected_revision: 1, p_wording: 'hijacked', p_details: {}, p_additional: '' }],
      ['approve_version', { p_version: version, p_expected_revision: 1 }],
      ['withdraw_approval', { p_version: version }],
      ['set_disposition', { p_topic: ourTopic, p_expected_revision: 1, p_status: 'declined', p_note: '' }],
      ['request_household_deletion', { p_household: ours.id }],
      ['can_delete_household_now', { p_household: ours.id }],
      ['delete_household', { p_household: ours.id }],
      ['restore_household', { p_household: ours.id, p_backup: { format: 'common-ground-backup' }, p_photos: [] }],
    ]
    for (const [who, client] of strangers()) {
      for (const [fn, args] of calls) {
        const { error } = await client.rpc(fn, args)
        expect(error, `${who} calling ${fn}`).not.toBeNull()
      }
    }
    const rows = await sql<{ wording: string; status: string }>('select wording, status from public.agreement_versions where topic_id = $1', [ourTopic])
    expect(rows).toEqual([{ wording: 'Private wording', status: 'draft' }])
  })

  it('they cannot write records into our household', async () => {
    for (const [who, client] of strangers()) {
      const uid = who.startsWith('member') ? theirs.a.id : outsider.id
      const action = await client.from('implementation_actions').insert({ household_id: ours.id, created_by: uid, title: 'x' })
      expect(action.error, `${who} adding an action`).not.toBeNull()
      const review = await client.from('review_meetings').insert({ household_id: ours.id, created_by: uid })
      expect(review.error, `${who} adding a review`).not.toBeNull()
      const photo = await client.from('house_photos').insert({ household_id: ours.id, uploaded_by: uid, storage_path: `${ours.id}/x.jpg` })
      expect(photo.error, `${who} adding a photo record`).not.toBeNull()
      const version = await client.from('agreement_versions').insert({ household_id: ours.id, topic_id: ourTopic, version_no: 9, wording: 'x' })
      expect(version.error, `${who} inserting a version`).not.toBeNull()
    }
  })

  it('members themselves cannot bypass the workflow with direct writes', async () => {
    const insert = await ours.a.client.from('approvals').insert({ household_id: ours.id, version_id: ourTopic, user_id: ours.b.id, approver_name: 'Sam', revision: 1 })
    expect(insert.error).not.toBeNull()
    const update = await ours.a.client.from('agreement_versions').update({ status: 'active' }).eq('topic_id', ourTopic).select()
    expect(update.error ?? update.data).not.toEqual([expect.anything()])
    const rows = await sql<{ status: string }>('select status from public.agreement_versions where topic_id = $1', [ourTopic])
    expect(rows[0]!.status).toBe('draft')
    const membership = await ours.a.client.from('household_members').insert({ household_id: theirs.id, user_id: ours.a.id })
    expect(membership.error).not.toBeNull()
  })
})

describe('photographs stay private', () => {
  it('both members can open the photograph (control)', async () => {
    expect((await downloadPhoto(ours.b.client, photoPath)).size).toBeGreaterThan(0)
  })

  it('nobody else can download, list, sign or overwrite it', async () => {
    const strangers: [string, TestUser['client']][] = [
      ['anonymous visitor', anonClient()],
      ['signed-in person with no household', outsider.client],
      ['member of a different household', theirs.a.client],
    ]
    for (const [who, client] of strangers) {
      const bucket = client.storage.from(PHOTO_BUCKET)
      const download = await bucket.download(photoPath)
      expect(download.data, `${who} downloading`).toBeNull()
      const listing = await bucket.list(ours.id)
      expect(listing.data ?? [], `${who} listing`).toEqual([])
      const signed = await bucket.createSignedUrl(photoPath, 60)
      expect(signed.data?.signedUrl, `${who} signing`).toBeUndefined()
      const upload = await bucket.upload(`${ours.id}/intruder.jpg`, tinyJpeg(), { contentType: 'image/jpeg' })
      expect(upload.error, `${who} uploading`).not.toBeNull()
      const removal = await bucket.remove([photoPath])
      expect(removal.data ?? [], `${who} removing`).toEqual([])
    }
    expect((await downloadPhoto(ours.a.client, photoPath)).size).toBeGreaterThan(0)
  })

  it('there is no public address for the file', async () => {
    const publicUrl = `${SUPABASE_URL}/storage/v1/object/public/${PHOTO_BUCKET}/${photoPath}`
    expect((await fetch(publicUrl)).ok).toBe(false)
    const direct = await fetch(`${SUPABASE_URL}/storage/v1/object/${PHOTO_BUCKET}/${photoPath}`, { headers: { apikey: ANON_KEY } })
    expect(direct.ok).toBe(false)
  })

  it('a member cannot file a photo record under another household’s folder', async () => {
    const result = await ours.a.client
      .from('house_photos')
      .insert({ household_id: ours.id, uploaded_by: ours.a.id, storage_path: `${theirs.id}/sneaky.jpg` })
    expect(result.error).not.toBeNull()
  })
})
