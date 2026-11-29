import type { SupabaseClient } from '@supabase/supabase-js'
import type { Backup } from '../domain/backup'
import type { ContentPack } from '../domain/pack'
import type {
  AgreementVersion,
  DraftContent,
  HouseholdData,
  HousePhoto,
  ImplementationAction,
  Invite,
  ReviewMeeting,
} from '../domain/types'
import { toCgError } from './errors'

// Every read and write the app makes, as plain functions over a Supabase
// client. The same functions are exercised by the database tests.

export const PHOTO_BUCKET = 'house-photos'

async function unwrap<T>(promise: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> {
  const { data, error } = await promise
  if (error) throw toCgError(error)
  return data as T
}

export interface WriteResult {
  status: 'saved' | 'approved' | 'activated' | 'conflict'
  version: AgreementVersion
}

// --- Household ---------------------------------------------------------------

export async function findMyHouseholdId(client: SupabaseClient, userId: string): Promise<string | null> {
  const rows = await unwrap(client.from('household_members').select('household_id').eq('user_id', userId).limit(1))
  return (rows as { household_id: string }[])[0]?.household_id ?? null
}

export async function loadHouseholdData(client: SupabaseClient, householdId: string): Promise<HouseholdData> {
  const byHousehold = (table: string, columns = '*') => client.from(table).select(columns).eq('household_id', householdId)
  const [household, members, documents, areas, modules, topics, versions, actions, photos, reviews] = await Promise.all([
    unwrap(client.from('households').select('*').eq('id', householdId).single()),
    unwrap(client.rpc('member_directory', { p_household: householdId })),
    unwrap(byHousehold('source_documents').order('imported_at')),
    unwrap(byHousehold('responsibility_areas').order('position')),
    unwrap(byHousehold('modules').order('position')),
    unwrap(byHousehold('topics').order('position')),
    unwrap(byHousehold('agreement_versions', '*, approvals(*)').order('version_no')),
    unwrap(byHousehold('implementation_actions').order('created_at')),
    unwrap(byHousehold('house_photos').order('created_at')),
    unwrap(byHousehold('review_meetings').order('created_at')),
  ])
  return { household, members, documents, areas, modules, topics, versions, actions, photos, reviews } as unknown as HouseholdData
}

export function createHousehold(client: SupabaseClient, name: string): Promise<string> {
  return unwrap(client.rpc('create_household', { p_name: name }))
}

export function inviteMember(client: SupabaseClient, householdId: string, email: string): Promise<string> {
  return unwrap(client.rpc('invite_member', { p_household: householdId, p_email: email }))
}

export async function revokeInvite(client: SupabaseClient, inviteId: string): Promise<void> {
  await unwrap(client.rpc('revoke_invite', { p_invite: inviteId }))
}

export async function pendingInvites(client: SupabaseClient, householdId: string): Promise<Invite[]> {
  const rows = await unwrap(
    client.from('household_invites').select('*').eq('household_id', householdId).is('accepted_at', null).is('revoked_at', null),
  )
  return rows as Invite[]
}

export interface MyInvite {
  invite_id: string
  household_name: string
  invited_by_name: string
  expires_at: string
}

export async function myInvites(client: SupabaseClient): Promise<MyInvite[]> {
  return (await unwrap(client.rpc('my_invites'))) as MyInvite[]
}

export function acceptInvite(client: SupabaseClient, inviteId: string): Promise<string> {
  return unwrap(client.rpc('accept_invite', { p_invite: inviteId }))
}

export async function setMySourceLabel(client: SupabaseClient, label: string): Promise<void> {
  await unwrap(client.rpc('set_my_source_label', { p_label: label }))
}

export async function updateDisplayName(client: SupabaseClient, userId: string, displayName: string): Promise<void> {
  await unwrap(client.from('profiles').update({ display_name: displayName }).eq('id', userId))
}

export interface ImportCounts {
  documentsAdded: number
  areasAdded: number
  modules: number
  topicsAdded: number
  topicsUpdated: number
  topicsKept: number
}

export function importContent(client: SupabaseClient, householdId: string, pack: ContentPack): Promise<ImportCounts> {
  return unwrap(client.rpc('import_content', { p_household: householdId, p_pack: pack }))
}

// --- Agreements ---------------------------------------------------------------

export async function loadTopicVersions(client: SupabaseClient, topicId: string): Promise<AgreementVersion[]> {
  const rows = await unwrap(client.from('agreement_versions').select('*, approvals(*)').eq('topic_id', topicId).order('version_no'))
  return rows as unknown as AgreementVersion[]
}

export function saveDraft(client: SupabaseClient, topicId: string, expectedRevision: number, content: DraftContent): Promise<WriteResult> {
  return unwrap(
    client.rpc('save_draft', {
      p_topic: topicId,
      p_expected_revision: expectedRevision,
      p_wording: content.wording,
      p_details: content.details,
      p_additional: content.additional_details,
    }),
  )
}

export function approveVersion(client: SupabaseClient, versionId: string, expectedRevision: number): Promise<WriteResult> {
  return unwrap(client.rpc('approve_version', { p_version: versionId, p_expected_revision: expectedRevision }))
}

export function withdrawApproval(client: SupabaseClient, versionId: string): Promise<WriteResult> {
  return unwrap(client.rpc('withdraw_approval', { p_version: versionId }))
}

export function setDisposition(
  client: SupabaseClient,
  topicId: string,
  expectedRevision: number,
  status: 'draft' | 'deferred' | 'declined',
  note = '',
): Promise<WriteResult> {
  return unwrap(
    client.rpc('set_disposition', { p_topic: topicId, p_expected_revision: expectedRevision, p_status: status, p_note: note }),
  )
}

// --- Implementation actions and reviews --------------------------------------

export async function addAction(
  client: SupabaseClient,
  input: { householdId: string; userId: string; title: string; topicId?: string | null; assignee?: string | null; dueOn?: string | null },
): Promise<ImplementationAction> {
  return unwrap(
    client
      .from('implementation_actions')
      .insert({
        household_id: input.householdId,
        created_by: input.userId,
        title: input.title,
        topic_id: input.topicId ?? null,
        assignee: input.assignee ?? null,
        due_on: input.dueOn ?? null,
      })
      .select()
      .single(),
  )
}

export async function updateAction(
  client: SupabaseClient,
  id: string,
  patch: Partial<Pick<ImplementationAction, 'title' | 'assignee' | 'due_on' | 'status' | 'notes' | 'done_at'>>,
): Promise<void> {
  await unwrap(client.from('implementation_actions').update(patch).eq('id', id))
}

export async function removeAction(client: SupabaseClient, id: string): Promise<void> {
  await unwrap(client.from('implementation_actions').delete().eq('id', id))
}

export async function addReview(
  client: SupabaseClient,
  input: { householdId: string; userId: string; scheduledFor?: string | null; heldOn?: string | null; notes?: string },
): Promise<ReviewMeeting> {
  return unwrap(
    client
      .from('review_meetings')
      .insert({
        household_id: input.householdId,
        created_by: input.userId,
        scheduled_for: input.scheduledFor ?? null,
        held_on: input.heldOn ?? null,
        notes: input.notes ?? '',
      })
      .select()
      .single(),
  )
}

export async function updateReview(
  client: SupabaseClient,
  id: string,
  patch: Partial<Pick<ReviewMeeting, 'scheduled_for' | 'held_on' | 'notes'>>,
): Promise<void> {
  await unwrap(client.from('review_meetings').update(patch).eq('id', id))
}

export async function removeReview(client: SupabaseClient, id: string): Promise<void> {
  await unwrap(client.from('review_meetings').delete().eq('id', id))
}

// --- Photographs (private bucket) ---------------------------------------------

export async function uploadPhoto(
  client: SupabaseClient,
  input: { householdId: string; userId: string; topicId: string | null; file: Blob; caption?: string; id?: string },
): Promise<HousePhoto> {
  const id = input.id ?? crypto.randomUUID()
  const extension = input.file.type === 'image/png' ? 'png' : input.file.type === 'image/webp' ? 'webp' : 'jpg'
  const path = `${input.householdId}/${id}.${extension}`
  const upload = await client.storage.from(PHOTO_BUCKET).upload(path, input.file, { contentType: input.file.type || 'image/jpeg', upsert: false })
  if (upload.error) throw toCgError(upload.error)
  try {
    return await unwrap(
      client
        .from('house_photos')
        .insert({
          id,
          household_id: input.householdId,
          topic_id: input.topicId,
          storage_path: path,
          caption: input.caption ?? '',
          uploaded_by: input.userId,
        })
        .select()
        .single(),
    )
  } catch (error) {
    await client.storage.from(PHOTO_BUCKET).remove([path])
    throw error
  }
}

export async function updatePhotoCaption(client: SupabaseClient, id: string, caption: string): Promise<void> {
  await unwrap(client.from('house_photos').update({ caption }).eq('id', id))
}

export async function removePhoto(client: SupabaseClient, photo: HousePhoto): Promise<void> {
  // Row first: the database refuses if the photo belongs to an approved standard.
  await unwrap(client.from('house_photos').delete().eq('id', photo.id))
  await client.storage.from(PHOTO_BUCKET).remove([photo.storage_path])
}

export async function downloadPhoto(client: SupabaseClient, path: string): Promise<Blob> {
  const { data, error } = await client.storage.from(PHOTO_BUCKET).download(path)
  if (error || !data) throw toCgError(error ?? new Error('Photo not found'))
  return data
}

// --- Leaving, deleting, restoring ---------------------------------------------

export async function requestHouseholdDeletion(client: SupabaseClient, householdId: string): Promise<void> {
  await unwrap(client.rpc('request_household_deletion', { p_household: householdId }))
}

export async function cancelHouseholdDeletion(client: SupabaseClient, householdId: string): Promise<void> {
  await unwrap(client.rpc('cancel_household_deletion', { p_household: householdId }))
}

export function canDeleteHouseholdNow(client: SupabaseClient, householdId: string): Promise<boolean> {
  return unwrap(client.rpc('can_delete_household_now', { p_household: householdId }))
}

/** Removes the photographs from storage, then the household and everything in it. */
export async function deleteHousehold(client: SupabaseClient, householdId: string): Promise<void> {
  const allowed = await canDeleteHouseholdNow(client, householdId)
  if (!allowed) throw toCgError(new Error('cg:deletion_not_yet_available'))
  const photos = (await unwrap(client.from('house_photos').select('storage_path').eq('household_id', householdId))) as {
    storage_path: string
  }[]
  if (photos.length) {
    const removal = await client.storage.from(PHOTO_BUCKET).remove(photos.map((p) => p.storage_path))
    if (removal.error) throw toCgError(removal.error)
  }
  await unwrap(client.rpc('delete_household', { p_household: householdId }))
}

export async function deleteMyAccount(client: SupabaseClient): Promise<void> {
  await unwrap(client.rpc('delete_my_account'))
}

export interface RestoreCounts {
  versions: number
  photos: number
  membersMatched: number
}

/** Restores a backup into an empty household, re-uploading any photographs it carries. */
export async function restoreHousehold(client: SupabaseClient, householdId: string, backup: Backup): Promise<RestoreCounts> {
  const photoMap: { oldId: string; newId: string; path: string }[] = []
  try {
    for (const photo of backup.photos) {
      if (!photo.dataBase64) continue
      const mimeType = photo.mimeType ?? 'image/jpeg'
      const bytes = Uint8Array.from(atob(photo.dataBase64), (c) => c.charCodeAt(0))
      const newId = crypto.randomUUID()
      const extension = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg'
      const path = `${householdId}/${newId}.${extension}`
      const upload = await client.storage.from(PHOTO_BUCKET).upload(path, new Blob([bytes], { type: mimeType }), { contentType: mimeType })
      if (upload.error) throw toCgError(upload.error)
      photoMap.push({ oldId: photo.id, newId, path })
    }
    // The database only needs the records; the image data stays out of the call.
    const slim = { ...backup, photos: backup.photos.map(({ dataBase64: _data, ...rest }) => rest) }
    return await unwrap(client.rpc('restore_household', { p_household: householdId, p_backup: slim, p_photos: photoMap }))
  } catch (error) {
    if (photoMap.length) await client.storage.from(PHOTO_BUCKET).remove(photoMap.map((p) => p.path))
    throw toCgError(error)
  }
}
