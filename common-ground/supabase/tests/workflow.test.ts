import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  acceptInvite, addAction, addReview, approveVersion, createHousehold, deleteHousehold, deleteMyAccount, downloadPhoto,
  importContent, inviteMember, loadHouseholdData, loadTopicVersions, myInvites, requestHouseholdDeletion,
  cancelHouseholdDeletion, canDeleteHouseholdNow, restoreHousehold, saveDraft, setDisposition, setMySourceLabel,
  uploadPhoto, withdrawApproval,
} from '../../src/data/api'
import { buildBackup, normaliseBackup, parseBackup } from '../../src/domain/backup'
import { handbookMarkdown } from '../../src/domain/handbook'
import { buildSamplePack } from '../../src/domain/sample'
import { topicStatus } from '../../src/domain/status'
import type { DraftContent } from '../../src/domain/types'
import { closeDb, newHousehold, newUser, sql, tinyJpeg, topicId, type TestHousehold } from './helpers'

const content = (wording: string, extra: Partial<DraftContent> = {}): DraftContent => ({ wording, details: {}, additional_details: '', ...extra })

let hh: TestHousehold

beforeAll(async () => {
  hh = await newHousehold()
})

afterAll(closeDb)

describe('importing source content', () => {
  it('brings in every area and topic exactly once', async () => {
    const data = await loadHouseholdData(hh.a.client, hh.id)
    const pack = buildSamplePack()
    expect(data.areas).toHaveLength(pack.responsibilityAreas.length)
    expect(data.topics).toHaveLength(pack.topics.length)
    expect(data.modules).toHaveLength(7)
    expect(data.documents[0]!.body).toBe(pack.documents[0]!.body)
    expect(data.household.member_labels).toEqual(['You', 'Sam'])

    const again = await importContent(hh.b.client, hh.id, pack)
    expect(again).toMatchObject({ documentsAdded: 0, areasAdded: 0, topicsAdded: 0 })
    expect((await loadHouseholdData(hh.a.client, hh.id)).topics).toHaveLength(pack.topics.length)
  })

  it('keeps a topic under discussion when a later import changes it, and refreshes untouched ones', async () => {
    const touched = await topicId(hh.id, 'infra-shared-calendar')
    await saveDraft(hh.a.client, touched, 0, content('We use one shared calendar.'))
    const pack = buildSamplePack()
    pack.topics = pack.topics.map((t) =>
      t.key === 'infra-shared-calendar' || t.key === 'review-first-review' ? { ...t, title: `${t.title} (revised)` } : t,
    )
    const counts = await importContent(hh.a.client, hh.id, pack)
    expect(counts.topicsKept).toBe(1)
    const data = await loadHouseholdData(hh.a.client, hh.id)
    expect(data.topics.find((t) => t.key === 'infra-shared-calendar')!.title).toBe('Shared calendar')
    expect(data.topics.find((t) => t.key === 'review-first-review')!.title).toBe('Our first review (revised)')
  })

  it('maps the names used in the document to the two people', async () => {
    await setMySourceLabel(hh.a.client, 'You')
    const data = await loadHouseholdData(hh.a.client, hh.id)
    expect(data.members.find((m) => m.user_id === hh.a.id)!.source_label).toBe('You')
    expect(data.members.find((m) => m.user_id === hh.b.id)!.source_label).toBe('Sam')
  })
})

describe('mutual approval', () => {
  it('one approval is never an agreement', async () => {
    const topic = await topicId(hh.id, 'principle-communicate-dont-accumulate')
    const draft = await saveDraft(hh.a.client, topic, 0, content('We talk early.'))
    expect(draft.status).toBe('saved')
    const first = await approveVersion(hh.a.client, draft.version.id, draft.version.revision)
    expect(first.status).toBe('approved')
    expect(first.version.status).toBe('draft')
    // Approving twice changes nothing.
    expect((await approveVersion(hh.a.client, draft.version.id, 1)).version.status).toBe('draft')
    expect(topicStatus(await loadTopicVersions(hh.b.client, topic)).state).toBe('in_discussion')
  })

  it('both approvals of the same wording make it active', async () => {
    const topic = await topicId(hh.id, 'principle-communicate-dont-accumulate')
    const [version] = await loadTopicVersions(hh.b.client, topic)
    const second = await approveVersion(hh.b.client, version!.id, version!.revision)
    expect(second.status).toBe('activated')
    expect(second.version.status).toBe('active')
    expect(second.version.activated_at).not.toBeNull()
    expect(second.version.approvals.map((a) => a.approver_name).sort()).toEqual(['Alex', 'Sam'])
  })

  it('changing the wording cancels an approval already given', async () => {
    const topic = await topicId(hh.id, 'principle-assume-good-intent')
    const draft = await saveDraft(hh.a.client, topic, 0, content('First wording.'))
    await approveVersion(hh.a.client, draft.version.id, 1)
    const edited = await saveDraft(hh.b.client, topic, 1, content('Second wording.'))
    expect(edited.version.revision).toBe(2)
    expect(edited.version.approvals).toEqual([])
    // Sam approving the new wording alone must not combine with Alex's old approval.
    const sam = await approveVersion(hh.b.client, draft.version.id, 2)
    expect(sam.status).toBe('approved')
    expect(sam.version.status).toBe('draft')
  })

  it('approving wording that has since changed is refused, not applied', async () => {
    const topic = await topicId(hh.id, 'principle-assume-good-intent')
    const [version] = await loadTopicVersions(hh.a.client, topic)
    const stale = await approveVersion(hh.a.client, version!.id, 1)
    expect(stale.status).toBe('conflict')
    expect(stale.version.approvals.map((a) => a.user_id)).toEqual([hh.b.id])
  })

  it('an approval can be withdrawn while the proposal is open', async () => {
    const topic = await topicId(hh.id, 'principle-assume-good-intent')
    const [version] = await loadTopicVersions(hh.a.client, topic)
    const result = await withdrawApproval(hh.b.client, version!.id)
    expect(result.version.approvals).toEqual([])
  })

  it('empty wording cannot be approved', async () => {
    const topic = await topicId(hh.id, 'protocol-meal-planning')
    const draft = await saveDraft(hh.a.client, topic, 0, content('   '))
    await expect(approveVersion(hh.a.client, draft.version.id, 1)).rejects.toMatchObject({ code: 'empty_wording' })
  })

  it('the database itself refuses activation without two approvals', async () => {
    const topic = await topicId(hh.id, 'protocol-meal-planning')
    await expect(
      sql(`update public.agreement_versions set status = 'active' where topic_id = $1 and status = 'draft'`, [topic]),
    ).rejects.toThrow(/cg:(both_approvals_required|empty_wording)/)
  })

  it('a parent alone in the household cannot create an agreement', async () => {
    const solo = await newUser('Solo')
    const household = await createHousehold(solo.client, 'Just me for now')
    await importContent(solo.client, household, buildSamplePack())
    const topic = await topicId(household, 'rule-shoes-off')
    const draft = await saveDraft(solo.client, topic, 0, content('Shoes off.'))
    const result = await approveVersion(solo.client, draft.version.id, 1)
    expect(result.status).toBe('approved')
    expect(result.version.status).toBe('draft')
    await expect(
      sql(`update public.agreement_versions set status = 'active' where id = $1`, [draft.version.id]),
    ).rejects.toThrow(/cg:both_approvals_required/)
  })
})

describe('simultaneous editing', () => {
  it('a save based on an outdated draft is returned as a conflict and nothing is overwritten', async () => {
    const topic = await topicId(hh.id, 'rule-taking-a-pause')
    const base = await saveDraft(hh.a.client, topic, 0, content('Base wording.'))
    const sam = await saveDraft(hh.b.client, topic, base.version.revision, content('Sam’s wording.'))
    expect(sam.status).toBe('saved')
    const alex = await saveDraft(hh.a.client, topic, base.version.revision, content('Alex’s wording.'))
    expect(alex.status).toBe('conflict')
    expect(alex.version.wording).toBe('Sam’s wording.')
    const [stored] = await loadTopicVersions(hh.a.client, topic)
    expect(stored!.wording).toBe('Sam’s wording.')
    // Alex decides to keep their own, knowingly, on top of the latest revision.
    const resolved = await saveDraft(hh.a.client, topic, alex.version.revision, content('Alex’s wording.'))
    expect(resolved.status).toBe('saved')
  })

  it('two people starting the same topic at once do not create two drafts', async () => {
    const topic = await topicId(hh.id, 'protocol-grocery-shopping')
    const [one, two] = await Promise.all([
      saveDraft(hh.a.client, topic, 0, content('From Alex.')),
      saveDraft(hh.b.client, topic, 0, content('From Sam.')),
    ])
    expect([one.status, two.status].sort()).toEqual(['conflict', 'saved'])
    expect(await loadTopicVersions(hh.a.client, topic)).toHaveLength(1)
  })
})

describe('amendments', () => {
  it('a proposed change never touches the agreement in force', async () => {
    const topic = await topicId(hh.id, 'principle-communicate-dont-accumulate')
    const amendment = await saveDraft(hh.a.client, topic, 0, content('We talk early, and kindly.'))
    expect(amendment.version.version_no).toBe(2)
    expect(amendment.version.status).toBe('draft')

    let status = topicStatus(await loadTopicVersions(hh.b.client, topic))
    expect(status.state).toBe('agreed')
    expect(status.active!.wording).toBe('We talk early.')
    expect(status.amendment).toBe(true)
    expect(amendment.version.based_on_version_id).toBe(status.active!.id)

    await approveVersion(hh.a.client, amendment.version.id, 1)
    status = topicStatus(await loadTopicVersions(hh.b.client, topic))
    expect(status.active!.wording).toBe('We talk early.')

    // The handbook export shows only the wording in force.
    const markdown = handbookMarkdown(await loadHouseholdData(hh.a.client, hh.id))
    expect(markdown).toContain('We talk early.')
    expect(markdown).not.toContain('and kindly')
    expect(markdown).toContain('A change to this agreement is being discussed')
  })

  it('when both approve the change, the earlier version is kept as history', async () => {
    const topic = await topicId(hh.id, 'principle-communicate-dont-accumulate')
    const open = topicStatus(await loadTopicVersions(hh.b.client, topic)).open!
    const result = await approveVersion(hh.b.client, open.id, open.revision)
    expect(result.status).toBe('activated')
    const status = topicStatus(await loadTopicVersions(hh.a.client, topic))
    expect(status.active!.wording).toBe('We talk early, and kindly.')
    expect(status.history).toHaveLength(1)
    expect(status.history[0]!.wording).toBe('We talk early.')
    expect(status.history[0]!.approvals).toHaveLength(2)
  })

  it('approved wording cannot be altered, even with direct database access', async () => {
    const topic = await topicId(hh.id, 'principle-communicate-dont-accumulate')
    await expect(
      sql(`update public.agreement_versions set wording = 'tampered' where topic_id = $1 and status = 'active'`, [topic]),
    ).rejects.toThrow(/cg:agreement_is_immutable/)
    await expect(
      sql(`update public.agreement_versions set wording = 'tampered' where topic_id = $1 and status = 'superseded'`, [topic]),
    ).rejects.toThrow(/cg:agreement_is_immutable/)
    await expect(saveDraft(hh.a.client, topic, 2, content('x'))).rejects.toMatchObject({ code: 'draft_not_found' })
  })
})

describe('setting aside and declining', () => {
  it('a proposal can be deferred before anyone edits it, and picked back up', async () => {
    const topic = await topicId(hh.id, 'review-first-review')
    const deferred = await setDisposition(hh.b.client, topic, 0, 'deferred', 'After the holidays')
    expect(deferred.version.status).toBe('deferred')
    expect(deferred.version.status_note).toBe('After the holidays')
    expect(deferred.version.wording).toContain('four weeks')
    expect(topicStatus(await loadTopicVersions(hh.a.client, topic)).state).toBe('deferred')

    // It cannot be edited or approved while set aside.
    await expect(saveDraft(hh.a.client, topic, 1, content('Edited while deferred'))).rejects.toMatchObject({ code: 'pick_it_back_up_first' })
    await expect(approveVersion(hh.a.client, deferred.version.id, 1)).rejects.toMatchObject({ code: 'only_open_drafts_can_be_approved' })

    const reopened = await setDisposition(hh.a.client, topic, 1, 'draft')
    expect(reopened.version.status).toBe('draft')
    await approveVersion(hh.a.client, reopened.version.id, 1)
    const done = await approveVersion(hh.b.client, reopened.version.id, 1)
    expect(done.status).toBe('activated')
  })

  it('declining clears approvals and is not an agreement', async () => {
    const topic = await topicId(hh.id, 'rule-shoes-off')
    const draft = await saveDraft(hh.a.client, topic, 0, content('Shoes off at the door.'))
    await approveVersion(hh.a.client, draft.version.id, 1)
    const declined = await setDisposition(hh.b.client, topic, 1, 'declined', 'Not for visitors')
    expect(declined.version.status).toBe('declined')
    expect(declined.version.approvals).toEqual([])

    const data = await loadHouseholdData(hh.a.client, hh.id)
    const markdown = handbookMarkdown(data)
    const notAgreed = markdown.slice(markdown.indexOf('## Not agreed'))
    expect(notAgreed).toContain('Shoes off at the door (Not for visitors)')
    expect(markdown.slice(0, markdown.indexOf('## Not agreed'))).not.toContain('Shoes off at the door.')

    // Picking it up again starts a fresh round: Sam alone cannot complete it.
    const reopened = await setDisposition(hh.b.client, topic, 1, 'draft')
    const sam = await approveVersion(hh.b.client, reopened.version.id, 1)
    expect(sam.version.status).toBe('draft')
  })
})

describe('structured agreements', () => {
  it('schedule blocks of an active agreement are published for the handbook', async () => {
    const topic = await topicId(hh.id, 'schedule-weekday-mornings')
    const details = {
      blocks: [
        { id: 'b1', days: [0, 1, 2], start: '06:30', end: '08:30', who: hh.a.id, kind: 'parenting', label: 'Before nursery' },
        { id: 'b2', days: [5], start: '09:00', end: '12:00', who: 'both', kind: 'family', label: '' },
        { id: 'b3', days: [], start: '', end: '', who: '', kind: 'parenting', label: 'incomplete' },
      ],
    }
    const draft = await saveDraft(hh.a.client, topic, 0, content('Alex does early mornings.', { details: details as DraftContent['details'] }))
    expect(await sql('select 1 from public.schedule_blocks where topic_id = $1', [topic])).toHaveLength(0)
    await approveVersion(hh.a.client, draft.version.id, 1)
    await approveVersion(hh.b.client, draft.version.id, 1)
    const blocks = await sql<{ day_of_week: number; who_kind: string; who: string | null }>(
      'select day_of_week, who_kind, who from public.schedule_blocks where topic_id = $1 order by day_of_week', [topic])
    expect(blocks).toEqual([
      { day_of_week: 0, who_kind: 'member', who: hh.a.id },
      { day_of_week: 1, who_kind: 'member', who: hh.a.id },
      { day_of_week: 2, who_kind: 'member', who: hh.a.id },
      { day_of_week: 5, who_kind: 'both', who: null },
    ])
  })

  it('a photograph in an approved standard cannot be removed', async () => {
    const topic = await topicId(hh.id, 'standard-kitchen-reset')
    const photo = await uploadPhoto(hh.a.client, { householdId: hh.id, userId: hh.a.id, topicId: topic, file: tinyJpeg(), caption: 'Counters clear' })
    const draft = await saveDraft(hh.a.client, topic, 0, content('Like the photo.', { details: { photoIds: [photo.id] } }))
    await approveVersion(hh.a.client, draft.version.id, 1)
    await approveVersion(hh.b.client, draft.version.id, 1)
    const removal = await hh.b.client.from('house_photos').delete().eq('id', photo.id)
    expect(removal.error?.message).toMatch(/cg:photo_belongs_to_an_agreement/)
  })
})

describe('export, deletion and restore', () => {
  it('a backup restores into a new household without losing anything', async () => {
    await addAction(hh.a.client, { householdId: hh.id, userId: hh.a.id, title: 'Put a shoe rack by the door', assignee: hh.b.id, dueOn: '2026-12-20' })
    await addReview(hh.b.client, { householdId: hh.id, userId: hh.b.id, scheduledFor: '2027-01-10', notes: 'First look back' })

    const before = await loadHouseholdData(hh.a.client, hh.id)
    const files = new Map<string, { mimeType: string; dataBase64: string }>()
    for (const photo of before.photos) {
      const blob = await downloadPhoto(hh.a.client, photo.storage_path)
      files.set(photo.id, { mimeType: blob.type || 'image/jpeg', dataBase64: Buffer.from(await blob.arrayBuffer()).toString('base64') })
    }
    const backup = parseBackup(JSON.parse(JSON.stringify(buildBackup(before, files))))
    expect(backup.versions.length).toBeGreaterThan(8)
    expect(backup.versions.some((v) => v.status === 'superseded')).toBe(true)
    const markdownBefore = handbookMarkdown(before, new Date('2027-01-01'))

    // Deleting: the person who asks cannot delete at once; the other can agree.
    await requestHouseholdDeletion(hh.a.client, hh.id)
    expect(await canDeleteHouseholdNow(hh.a.client, hh.id)).toBe(false)
    await expect(deleteHousehold(hh.a.client, hh.id)).rejects.toMatchObject({ code: 'deletion_not_yet_available' })
    await cancelHouseholdDeletion(hh.a.client, hh.id)
    expect(await canDeleteHouseholdNow(hh.b.client, hh.id)).toBe(false)
    await requestHouseholdDeletion(hh.a.client, hh.id)
    await deleteHousehold(hh.b.client, hh.id)
    expect(await sql('select 1 from public.agreement_versions where household_id = $1', [hh.id])).toHaveLength(0)
    expect(await sql('select 1 from storage.objects where name like $1', [`${hh.id}/%`])).toHaveLength(0)

    // The same two people start again and restore.
    const restoredId = await createHousehold(hh.a.client, backup.household.name)
    await inviteMember(hh.a.client, restoredId, hh.b.email)
    await acceptInvite(hh.b.client, (await myInvites(hh.b.client))[0]!.invite_id)
    const counts = await restoreHousehold(hh.a.client, restoredId, backup)
    expect(counts).toMatchObject({ versions: backup.versions.length, photos: backup.photos.length, membersMatched: 2 })

    const after = await loadHouseholdData(hh.b.client, restoredId)
    const afterFiles = new Map<string, { mimeType: string; dataBase64: string }>()
    for (const photo of after.photos) {
      const blob = await downloadPhoto(hh.b.client, photo.storage_path)
      afterFiles.set(photo.id, { mimeType: blob.type || 'image/jpeg', dataBase64: Buffer.from(await blob.arrayBuffer()).toString('base64') })
    }
    const second = buildBackup(after, afterFiles)
    const strip = (b: typeof backup) => {
      const n = normaliseBackup(b) as { household: { createdAt: string }; members: { joinedAt: string }[] }
      n.household.createdAt = ''
      n.members.forEach((m) => (m.joinedAt = ''))
      return n
    }
    expect(strip(second)).toEqual(strip(backup))
    expect(handbookMarkdown(after, new Date('2027-01-01'))).toBe(markdownBefore)

    // And the restored household is live: the schedule read model is rebuilt.
    expect(await sql('select 1 from public.schedule_blocks where household_id = $1', [restoredId])).toHaveLength(4)
    hh = { ...hh, id: restoredId }
  })

  it('a backup cannot be restored over existing content', async () => {
    const data = await loadHouseholdData(hh.a.client, hh.id)
    await expect(restoreHousehold(hh.a.client, hh.id, buildBackup(data))).rejects.toMatchObject({ code: 'household_not_empty' })
  })

  it('deleting an account keeps the record of agreements that person approved', async () => {
    await deleteMyAccount(hh.b.client)
    expect(await sql('select 1 from auth.users where id = $1', [hh.b.id])).toHaveLength(0)
    const data = await loadHouseholdData(hh.a.client, hh.id)
    expect(data.members).toHaveLength(1)
    const active = data.versions.find((v) => v.status === 'active')!
    expect(active.approvals.map((a) => a.approver_name).sort()).toEqual(['Alex', 'Sam'])
    expect(active.approvals.find((a) => a.approver_name === 'Sam')!.user_id).toBeNull()
  })
})
