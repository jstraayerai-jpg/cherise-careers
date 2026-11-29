import type { AgreementVersion, Member, Topic } from './types'

export type TopicState = 'not_started' | 'in_discussion' | 'deferred' | 'declined' | 'agreed'

export interface TopicStatus {
  state: TopicState
  /** The agreement in force, if there is one. */
  active: AgreementVersion | null
  /** The proposal on the table (draft, set aside or declined), if any. */
  open: AgreementVersion | null
  /** True when an agreement is in force and a change to it is being discussed. */
  amendment: boolean
  history: AgreementVersion[]
}

/**
 * Where a topic stands. An agreement in force always wins: a draft, deferred
 * or declined amendment never changes the fact that the topic is agreed.
 */
export function topicStatus(versions: AgreementVersion[]): TopicStatus {
  const active = versions.find((v) => v.status === 'active') ?? null
  const open = versions.find((v) => v.status === 'draft' || v.status === 'deferred' || v.status === 'declined') ?? null
  const history = versions.filter((v) => v.status === 'superseded').sort((a, b) => b.version_no - a.version_no)

  let state: TopicState = 'not_started'
  if (active) state = 'agreed'
  else if (open?.status === 'draft') state = 'in_discussion'
  else if (open?.status === 'deferred') state = 'deferred'
  else if (open?.status === 'declined') state = 'declined'

  return { state, active, open, amendment: Boolean(active && open), history }
}

export function versionsByTopic(versions: AgreementVersion[]): Map<string, AgreementVersion[]> {
  const map = new Map<string, AgreementVersion[]>()
  for (const v of versions) {
    const list = map.get(v.topic_id)
    if (list) list.push(v)
    else map.set(v.topic_id, [v])
  }
  return map
}

export function hasApproved(version: AgreementVersion | null, userId: string): boolean {
  return Boolean(version?.approvals.some((a) => a.user_id === userId && a.revision === version.revision))
}

export function otherMember(members: Member[], me: string): Member | null {
  return members.find((m) => m.user_id !== me) ?? null
}

/** A short, plain-words description of where a topic stands for the person reading. */
export function describeStatus(status: TopicStatus, me: string, members: Member[]): string {
  const other = otherMember(members, me)
  const otherName = other?.display_name ?? 'your co-parent'
  const openLine = (): string => {
    const open = status.open
    if (!open) return ''
    if (open.status === 'deferred') return 'set aside for later'
    if (open.status === 'declined') return 'declined'
    const mine = hasApproved(open, me)
    const theirs = other ? hasApproved(open, other.user_id) : false
    if (mine && !theirs) return `you’ve approved · waiting for ${otherName}`
    if (theirs && !mine) return `${otherName} has approved · waiting for you`
    return 'in discussion'
  }

  switch (status.state) {
    case 'not_started':
      return 'Not yet discussed'
    case 'agreed':
      return status.open ? `Agreed · amendment ${openLine()}` : 'Agreed'
    case 'deferred':
      return 'Set aside for later'
    case 'declined':
      return 'Declined'
    case 'in_discussion': {
      const line = openLine()
      return line.charAt(0).toUpperCase() + line.slice(1)
    }
  }
}

export interface ModuleProgress {
  total: number
  agreed: number
  inDiscussion: number
  deferred: number
  declined: number
  notStarted: number
}

export function moduleProgress(topics: Topic[], byTopic: Map<string, AgreementVersion[]>): ModuleProgress {
  const progress: ModuleProgress = { total: topics.length, agreed: 0, inDiscussion: 0, deferred: 0, declined: 0, notStarted: 0 }
  for (const topic of topics) {
    const { state } = topicStatus(byTopic.get(topic.id) ?? [])
    if (state === 'agreed') progress.agreed++
    else if (state === 'in_discussion') progress.inDiscussion++
    else if (state === 'deferred') progress.deferred++
    else if (state === 'declined') progress.declined++
    else progress.notStarted++
  }
  return progress
}

/** "3 of 26 agreed · 2 in discussion · 1 set aside" — words, never a score. */
export function progressSentence(p: ModuleProgress): string {
  if (p.total === 0) return 'No topics yet'
  const parts = [`${p.agreed} of ${p.total} agreed`]
  if (p.inDiscussion) parts.push(`${p.inDiscussion} in discussion`)
  if (p.deferred) parts.push(`${p.deferred} set aside`)
  if (p.declined) parts.push(`${p.declined} declined`)
  return parts.join(' · ')
}
