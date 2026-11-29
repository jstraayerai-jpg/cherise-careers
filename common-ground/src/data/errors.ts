// The database raises errors as "cg:<code>". This turns them (and the common
// auth errors) into something a person can read.

const MESSAGES: Record<string, string> = {
  not_signed_in: 'Please sign in again.',
  not_a_member: 'You don’t have access to this household.',
  already_in_a_household: 'You already belong to a household.',
  household_full: 'This household already has two members.',
  invalid_email: 'That doesn’t look like an e-mail address.',
  already_a_member: 'That person is already a member.',
  invite_not_valid: 'This invitation is no longer valid. Ask for a new one.',
  invite_required: 'This space is by invitation only. Ask your co-parent to invite this e-mail address.',
  unknown_label: 'That name isn’t one the document uses.',
  not_a_content_pack: 'That file isn’t a Common Ground content pack.',
  not_a_backup: 'That file isn’t a Common Ground backup.',
  household_not_empty: 'A backup can only be restored into a household that has no content yet.',
  empty_wording: 'Write the agreement wording before approving it.',
  both_approvals_required: 'An agreement becomes active only when you have both approved it.',
  agreement_is_immutable: 'An approved agreement can’t be edited. Propose an amendment instead.',
  only_open_drafts_can_be_approved: 'This proposal isn’t open for approval right now.',
  only_open_drafts_can_be_edited: 'Pick this back up before editing it.',
  pick_it_back_up_first: 'Pick this back up before editing it.',
  draft_not_found: 'This draft has changed. Reload to see the latest.',
  too_long: 'That is longer than this space can hold.',
  photo_belongs_to_an_agreement: 'This photograph is part of an approved standard, so it stays with it.',
  deletion_not_yet_available: 'Deletion isn’t available yet. Your co-parent has seven days to keep a copy.',
  no_amendment_in_progress: 'There is no amendment in progress.',
}

export class CgError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
    this.name = 'CgError'
  }
}

export function toCgError(error: unknown): CgError {
  if (error instanceof CgError) return error
  const raw =
    typeof error === 'object' && error !== null && 'message' in error ? String((error as { message: unknown }).message) : String(error)
  const match = /cg:([a-z_]+)/.exec(raw)
  if (match) return new CgError(match[1]!, MESSAGES[match[1]!] ?? 'Something went wrong. Please try again.')
  if (/Database error saving new user/i.test(raw)) return new CgError('invite_required', MESSAGES.invite_required!)
  if (/Invalid login credentials/i.test(raw)) return new CgError('bad_credentials', 'That e-mail and password don’t match.')
  if (/already registered/i.test(raw)) return new CgError('already_registered', 'An account with this e-mail already exists. Try signing in.')
  if (/Email not confirmed/i.test(raw)) return new CgError('unconfirmed', 'Please confirm your e-mail first. Check your inbox for the link.')
  if (/Password should be/i.test(raw)) return new CgError('weak_password', 'Please choose a longer password (at least 10 characters).')
  if (/Failed to fetch|NetworkError|Load failed/i.test(raw)) return new CgError('offline', 'Can’t reach the server. Check your connection.')
  return new CgError('unknown', raw || 'Something went wrong. Please try again.')
}
