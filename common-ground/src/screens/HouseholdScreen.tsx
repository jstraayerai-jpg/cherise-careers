import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import {
  cancelHouseholdDeletion, canDeleteHouseholdNow, deleteHousehold, deleteMyAccount, inviteMember, pendingInvites,
  requestHouseholdDeletion, restoreHousehold, revokeInvite, setMySourceLabel, updateDisplayName,
} from '../data/api'
import { buildFullBackup, fileStem } from '../data/exports'
import { useHousehold } from '../data/household'
import { useSession } from '../data/session'
import { supabase } from '../data/supabase'
import { parseBackup } from '../domain/backup'
import { formatDate, handbookMarkdown } from '../domain/handbook'
import { Button, Card, Choices, Disclosure, downloadFile, ErrorText, Notice, Page, TextField, useAction } from '../ui/kit'
import { ImportDocuments } from './ImportDocuments'
import { SafetyNote } from './ModuleScreen'

const AUTHORITY = { authoritative: 'Authoritative', draft: 'Draft until you both approve', context: 'Background only' } as const

function People() {
  const { data, me, other, refresh } = useHousehold()
  const invites = useQuery({ queryKey: ['invites', data.household.id], queryFn: () => pendingInvites(supabase, data.household.id) })
  const [name, setName] = useState(me.display_name)
  const [email, setEmail] = useState('')
  const [copied, setCopied] = useState(false)
  const labels = data.household.member_labels

  const rename = useAction(async () => {
    await updateDisplayName(supabase, me.user_id, name.trim())
    await refresh()
  })
  const invite = useAction(async () => {
    await inviteMember(supabase, data.household.id, email)
    setEmail('')
    await invites.refetch()
  })
  const revoke = useAction(async (id: string) => {
    await revokeInvite(supabase, id)
    await invites.refetch()
  })
  const chooseLabel = useAction(async (label: string) => {
    await setMySourceLabel(supabase, label)
    await refresh()
  })
  const pending = invites.data?.[0]

  return (
    <Card>
      <h2 className="text-xl">The two of you</h2>
      <ul className="mt-3 grid gap-1">
        {data.members.map((m) => (
          <li key={m.user_id}>
            <span className="font-semibold">{m.display_name}</span>
            {m.user_id === me.user_id ? ' (you)' : ''} <span className="text-ink-soft">· {m.email}</span>
            {m.source_label && m.source_label !== m.display_name ? <span className="text-ink-soft"> · “{m.source_label}” in the documents</span> : null}
          </li>
        ))}
      </ul>

      <div className="mt-5 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <TextField label="Your name, as shown here" value={name} onChange={(e) => setName(e.target.value)} />
        <Button busy={rename.busy} disabled={!name.trim() || name.trim() === me.display_name} onClick={() => void rename.run()}>Save name</Button>
      </div>
      <ErrorText>{rename.error}</ErrorText>

      {labels.length === 2 ? (
        <div className="mt-5">
          <Choices
            legend="In the source documents, you are…"
            hint="This only decides which name is shown next to each responsibility. The documents themselves are never changed."
            options={labels.map((l) => ({ value: l, label: `“${l}”` }))}
            value={me.source_label ? [me.source_label] : []}
            onChange={(next) => next[0] && void chooseLabel.run(next[0])}
          />
          <ErrorText>{chooseLabel.error}</ErrorText>
        </div>
      ) : null}

      {!other ? (
        <div className="mt-6 border-t border-line pt-5">
          <h3 className="text-lg">Invite your co-parent</h3>
          {pending ? (
            <div className="mt-2 grid gap-3">
              <p className="text-ink-soft">
                <strong className="font-semibold text-ink">{pending.email}</strong> is invited until {formatDate(pending.expires_at)}. Ask them to open
                this address and create an account with exactly that e-mail. No message is sent for you.
              </p>
              <p className="break-all rounded-xl bg-surface px-4 py-3 font-mono text-sm">{window.location.origin}</p>
              <div className="flex flex-wrap gap-3">
                <Button
                  onClick={() => {
                    void navigator.clipboard?.writeText(window.location.origin).then(() => setCopied(true))
                  }}
                >
                  {copied ? 'Copied' : 'Copy the address'}
                </Button>
                <Button variant="quiet" busy={revoke.busy} onClick={() => void revoke.run(pending.id)}>Cancel invitation</Button>
              </div>
            </div>
          ) : (
            <form
              className="mt-2 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end"
              onSubmit={(e) => {
                e.preventDefault()
                void invite.run()
              }}
            >
              <TextField label="Their e-mail address" type="email" inputMode="email" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} hint="Only this address will be able to join." />
              <Button type="submit" variant="primary" busy={invite.busy} disabled={!email.trim()}>Invite</Button>
            </form>
          )}
          <ErrorText>{invite.error || revoke.error}</ErrorText>
        </div>
      ) : null}
    </Card>
  )
}

function Documents() {
  const { data } = useHousehold()
  return (
    <Card>
      <h2 className="text-xl">Source documents</h2>
      <p className="mt-1 text-[0.9375rem] text-ink-soft">Kept exactly as supplied. They can be read here but never edited.</p>
      {data.documents.length ? (
        <ul className="mt-3 grid gap-1">
          {data.documents.map((doc) => (
            <li key={doc.id}>
              <Link to={`/household/documents/${doc.key}`} className="inline-flex min-h-11 items-center font-semibold text-blue-700 underline-offset-2 hover:underline">
                {doc.title}
              </Link>
              <span className="text-ink-soft"> · {AUTHORITY[doc.authority]}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="mt-4">
        <Disclosure summary="Import a document" defaultOpen={data.documents.length === 0}>
          <ImportDocuments />
        </Disclosure>
      </div>
    </Card>
  )
}

function Copies() {
  const { data, refresh } = useHousehold()
  const input = useRef<HTMLInputElement>(null)
  const [restored, setRestored] = useState('')
  const empty = data.topics.length === 0 && data.documents.length === 0

  const backup = useAction(async () => {
    downloadFile(`${fileStem(data)}-backup.json`, JSON.stringify(await buildFullBackup(data), null, 2), 'application/json')
  })
  const restore = useAction(async (file: File) => {
    let json: unknown
    try {
      json = JSON.parse(await file.text())
    } catch {
      throw new Error('That file isn’t valid JSON.')
    }
    const counts = await restoreHousehold(supabase, data.household.id, parseBackup(json))
    await refresh()
    setRestored(`Restored ${counts.versions} agreement versions and ${counts.photos} photographs.`)
  })

  return (
    <Card>
      <h2 className="text-xl">Your data</h2>
      <p className="mt-1 text-[0.9375rem] text-ink-soft">
        Everything here belongs to the two of you. Either of you can take a complete copy at any time, without asking.
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Button busy={backup.busy} onClick={() => void backup.run()}>Download full backup</Button>
        <Button onClick={() => downloadFile(`${fileStem(data)}-family-agreement.md`, handbookMarkdown(data), 'text/markdown;charset=utf-8')}>Download agreement</Button>
      </div>
      <ErrorText>{backup.error}</ErrorText>
      {empty ? (
        <div className="mt-5 border-t border-line pt-4">
          <h3 className="text-lg">Restore from a backup</h3>
          <p className="mt-1 text-[0.9375rem] text-ink-soft">Available because this household is still empty.</p>
          <input ref={input} type="file" accept=".json,application/json" className="sr-only" aria-label="Backup file"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void restore.run(file)
              e.target.value = ''
            }} />
          <div className="mt-3 grid gap-3">
            <ErrorText>{restore.error}</ErrorText>
            <Button className="justify-self-start" busy={restore.busy} onClick={() => input.current?.click()}>Choose a backup file</Button>
          </div>
        </div>
      ) : null}
      {restored ? <div className="mt-4"><Notice tone="sage">{restored}</Notice></div> : null}
    </Card>
  )
}

function Deletion() {
  const { data, me, other, nameOf, refresh } = useHousehold()
  const { signOut } = useSession()
  const queryClient = useQueryClient()
  const household = data.household
  const [confirmText, setConfirmText] = useState('')
  const canDelete = useQuery({
    queryKey: ['can-delete', household.id, household.deletion_requested_at],
    queryFn: () => canDeleteHouseholdNow(supabase, household.id),
  })
  const requested = Boolean(household.deletion_requested_at)
  const mine = household.deletion_requested_by === me.user_id
  const availableOn = household.deletion_requested_at
    ? formatDate(new Date(new Date(household.deletion_requested_at).getTime() + 7 * 86_400_000).toISOString())
    : ''

  const request = useAction(async () => {
    await requestHouseholdDeletion(supabase, household.id)
    await refresh()
  })
  const cancel = useAction(async () => {
    await cancelHouseholdDeletion(supabase, household.id)
    await refresh()
  })
  const remove = useAction(async () => {
    await deleteHousehold(supabase, household.id)
    await queryClient.invalidateQueries({ queryKey: ['my-household'] })
  })
  const leave = useAction(async () => {
    await deleteMyAccount(supabase)
    await signOut()
  })
  const typed = confirmText.trim().toLowerCase() === household.name.trim().toLowerCase()

  return (
    <Card>
      <h2 className="text-xl">Deleting</h2>
      <p className="mt-1 text-[0.9375rem] text-ink-soft">
        Either of you can have this household’s data deleted. So that nobody loses the record without warning, the other person gets seven
        days to keep a copy. They can agree sooner, but they cannot prevent it.
      </p>

      {requested ? (
        <div className="mt-4">
          <Notice tone="clay" title={`${mine ? 'You' : nameOf(household.deletion_requested_by)} asked for the household’s data to be deleted on ${formatDate(household.deletion_requested_at)}`}>
            {mine
              ? other
                ? `${other.display_name} can agree at any time. Otherwise you can complete the deletion from ${availableOn}.`
                : 'You can complete the deletion now.'
              : `Download a backup first if you want to keep a copy. It can be completed without you from ${availableOn}.`}
          </Notice>
        </div>
      ) : null}

      <div className="mt-4 grid gap-3">
        {!requested && other ? <Button variant="danger" className="justify-self-start" busy={request.busy} onClick={() => void request.run()}>Ask to delete this household’s data</Button> : null}
        {requested && mine ? <Button className="justify-self-start" busy={cancel.busy} onClick={() => void cancel.run()}>Withdraw the request</Button> : null}
        {canDelete.data ? (
          <div className="grid gap-3 rounded-xl border border-clay-100 bg-clay-50 p-4">
            <TextField label={`Type “${household.name}” to delete everything, permanently`} value={confirmText} onChange={(e) => setConfirmText(e.target.value)} />
            <Button variant="danger" className="justify-self-start" busy={remove.busy} disabled={!typed} onClick={() => void remove.run()}>Delete the household and all its data</Button>
          </div>
        ) : null}
        <ErrorText>{request.error || cancel.error || remove.error}</ErrorText>
      </div>

      <div className="mt-6 border-t border-line pt-4">
        <Disclosure summary="Delete my account">
          <p className="text-[0.9375rem] text-ink-soft">
            Removes your sign-in and your membership. Agreements you approved keep the record of that approval by name, so your co-parent’s
            copy of what you agreed stays whole.
          </p>
          <div className="mt-3 grid gap-3">
            <ErrorText>{leave.error}</ErrorText>
            <Button
              variant="danger"
              className="justify-self-start"
              busy={leave.busy}
              onClick={() => {
                if (window.confirm('Delete your account? This cannot be undone.')) void leave.run()
              }}
            >
              Delete my account
            </Button>
          </div>
        </Disclosure>
      </div>
    </Card>
  )
}

export function HouseholdScreen() {
  const { data } = useHousehold()
  const { signOut, session } = useSession()
  return (
    <Page>
      <div className="animate-rise">
        <p className="eyebrow">Household</p>
        <h1 className="mt-1 text-3xl sm:text-4xl">{data.household.name}</h1>
      </div>
      <div className="mt-6 grid gap-5">
        <People />
        <Documents />
        <Card>
          <h2 className="text-xl">About this space</h2>
          <div className="mt-3 grid gap-3 text-ink-soft">
            <p>
              <strong className="font-semibold text-ink">Communicate, don’t accumulate.</strong> This is a place to say things early, solve
              problems together and write down what you decide. It is not for keeping score: there are no ratings, no activity logs and no way
              to see when the other person was last here.
            </p>
            <p>
              It is private to the two of you. There is no advertising, no analytics and no sharing, and nothing you write is sent to any
              outside service for analysis.
            </p>
            <SafetyNote />
          </div>
        </Card>
        <Copies />
        <Deletion />
        <div className="grid gap-1">
          <p className="text-[0.9375rem] text-ink-faint">Signed in as {session?.user.email}</p>
          <Button variant="quiet" className="justify-self-start" onClick={() => void signOut()}>Sign out</Button>
        </div>
      </div>
    </Page>
  )
}

export function DocumentScreen() {
  const { key } = useParams()
  const { data } = useHousehold()
  const navigate = useNavigate()
  const doc = data.documents.find((d) => d.key === key)
  if (!doc) return <Page><p>That document doesn’t exist.</p></Page>
  return (
    <Page>
      <Button variant="quiet" className="-ml-3" onClick={() => void navigate('/household')}>← Household</Button>
      <p className="eyebrow mt-4">{AUTHORITY[doc.authority]}{doc.document_date ? ` · ${formatDate(doc.document_date)}` : ''}</p>
      <h1 className="mt-1 text-3xl">{doc.title}</h1>
      <p className="mt-2 text-[0.9375rem] text-ink-faint">Imported on {formatDate(doc.imported_at)}. Shown exactly as supplied.</p>
      <pre className="mt-6 overflow-x-auto whitespace-pre-wrap rounded-2xl border border-line bg-raised p-5 font-sans text-base leading-relaxed">{doc.body}</pre>
    </Page>
  )
}
