import { ArrowLeft, ArrowRight, Check } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { approveVersion, setDisposition, withdrawApproval } from '../data/api'
import { useHousehold } from '../data/household'
import { supabase } from '../data/supabase'
import { formatDate, ownerDisplay } from '../domain/handbook'
import { composeResponsibilityWording } from '../domain/responsibility'
import { composeScheduleWording } from '../domain/schedule'
import { describeStatus, hasApproved, topicStatus, type TopicStatus } from '../domain/status'
import type { AgreementVersion, Details, DraftContent, Module, Topic } from '../domain/types'
import { AgreementView } from '../ui/AgreementView'
import { Button, Card, Disclosure, ErrorText, Notice, SaveIndicator, TextArea, useAction } from '../ui/kit'
import { topicsOf } from './BuildHome'
import { PhotoStandardEditor, QuestionFields, ResponsibilityBuilder, ScheduleEditor } from './editors'
import { SafetyNote } from './ModuleScreen'
import { contentOf, useTopicDraft, type TopicDraft } from './useTopicDraft'

export function TopicScreen() {
  const { moduleKey, topicKey } = useParams()
  const { data, byTopic } = useHousehold()
  const module = data.modules.find((m) => m.key === moduleKey)
  const topics = module ? topicsOf(module, data.topics) : []
  const index = topics.findIndex((t) => t.key === topicKey)
  const topic = topics[index]

  if (!module || !topic) {
    return (
      <main className="mx-auto max-w-2xl px-5 py-10">
        <p>That topic doesn’t exist.</p>
        <Link to="/build" className="font-semibold text-blue-700 underline">Back to Build</Link>
      </main>
    )
  }

  const status = topicStatus(byTopic.get(topic.id) ?? [])
  // Remount when the agreement in force changes or a proposal is set aside or
  // picked up, so the editor always starts from the right text. Creating a
  // draft does not change the key, so typing is never interrupted.
  const key = `${topic.id}:${status.active?.id ?? 'none'}:${status.open && status.open.status !== 'draft' ? status.open.status : 'open'}`
  return (
    <TopicView
      key={key}
      module={module}
      topic={topic}
      status={status}
      position={index + 1}
      total={topics.length}
      previous={topics[index - 1] ?? null}
      next={topics[index + 1] ?? null}
    />
  )
}

function usesGeneratedWording(topic: Topic): boolean {
  return topic.decision_type === 'responsibility' || topic.decision_type === 'schedule'
}

function TopicView({
  module, topic, status, position, total, previous, next,
}: {
  module: Module
  topic: Topic
  status: TopicStatus
  position: number
  total: number
  previous: Topic | null
  next: Topic | null
}) {
  const { data, me, nameOf, applyVersion, refresh } = useHousehold()
  const navigate = useNavigate()
  const [amending, setAmending] = useState(false)

  const open = status.open
  const openDraft = open?.status === 'draft' ? open : null
  const area = topic.responsibility_area_id ? data.areas.find((a) => a.id === topic.responsibility_area_id) : undefined

  const initial = useMemo<DraftContent>(() => {
    if (status.active) return contentOf(status.active)
    const details: Details = usesGeneratedWording(topic) && topic.proposed_wording ? { wordingCustom: true } : {}
    return { wording: topic.proposed_wording, details, additional_details: '' }
  }, [status.active, topic])

  const draft = useTopicDraft(topic, openDraft, initial)
  const recovered = draft.saveState !== 'idle' || draft.conflict !== null
  const editable = open ? open.status === 'draft' : !status.active || amending || recovered
  const isAmendment = Boolean(status.active)

  const leave = async (to: string) => {
    if (editable) await draft.flush()
    void navigate(to)
  }

  const pickUp = useAction(async () => {
    if (!open) return
    const result = await setDisposition(supabase, topic.id, open.revision, 'draft')
    applyVersion(result.version)
    await refresh()
  })

  return (
    <div className="min-h-dvh">
      <header className="no-print sticky top-0 z-20 border-b border-line bg-paper/90 backdrop-blur">
        <div className="mx-auto flex min-h-14 max-w-2xl items-center gap-3 px-3 sm:px-6">
          <button
            type="button"
            onClick={() => void leave(`/build/${module.key}`)}
            className="-ml-1 inline-flex min-h-12 items-center gap-1.5 rounded-xl px-2 font-semibold text-blue-700"
          >
            <ArrowLeft aria-hidden className="size-5" />
            <span>{editable ? 'Save and exit' : 'Back'}</span>
          </button>
          <div className="ml-auto flex items-center gap-4">
            {editable ? <SaveIndicator state={draft.saveState} onRetry={draft.retry} /> : null}
            <span className="text-sm tabular-nums text-ink-faint" aria-label={`Topic ${position} of ${total} in this module`}>
              {position} of {total}
            </span>
          </div>
        </div>
        <div className="h-0.5 bg-line" aria-hidden>
          <div className="h-full bg-sage-500 transition-[width] duration-500" style={{ width: `${(position / total) * 100}%` }} />
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl px-5 pb-36 pt-6 sm:px-8 sm:pt-10">
        <div className="animate-rise grid gap-6">
          <div>
            <p className="eyebrow">{module.title}</p>
            <h1 className="mt-1 text-3xl sm:text-4xl">{topic.title}</h1>
            <p className="mt-2 text-[0.9375rem] font-semibold text-ink-soft" data-testid="topic-status">
              {describeStatus(status, me.user_id, data.members)}
            </p>
          </div>

          {topic.purpose ? <p className="text-lg leading-relaxed text-ink-soft">{topic.purpose}</p> : null}

          {area ? (
            <div className="rounded-xl border border-line bg-surface px-4 py-3">
              <p className="eyebrow">From the responsibility agreement</p>
              <p className="mt-1">
                <span className="font-semibold">{area.name}:</span> {ownerDisplay(area, data.members)}
              </p>
              {area.description ? <p className="text-ink-soft">{area.description}</p> : null}
            </div>
          ) : null}

          {module.key === 'communication' ? <SafetyNote /> : null}

          {topic.proposed_wording ? (
            <Card tone="blue">
              <p className="eyebrow text-blue-700">Proposed agreement</p>
              <p className="agreement-text mt-2">{topic.proposed_wording}</p>
              <p className="mt-3 text-[0.9375rem] text-ink-soft">A starting point. Accept it as it is, change it, set it aside or decline it.</p>
            </Card>
          ) : null}

          {topic.scenario ? (
            <Disclosure summary="A real-life moment">
              <p className="rounded-xl bg-surface px-4 py-3 italic text-ink-soft">{topic.scenario}</p>
            </Disclosure>
          ) : null}

          {status.active ? (
            <Card tone="sage">
              <div className="flex items-center gap-2 text-sage-800">
                <Check aria-hidden className="size-5" strokeWidth={2.5} />
                <p className="eyebrow text-sage-800">Agreed · in force since {formatDate(status.active.activated_at)}</p>
              </div>
              <div className="mt-3"><AgreementView topic={topic} version={status.active} /></div>
              {!open && !editable ? (
                <div className="mt-5 border-t border-sage-100 pt-4">
                  <p className="mb-3 text-[0.9375rem] text-ink-soft">
                    Life changes. You can propose a change at any time; this wording stays in force until you have both approved a new one.
                  </p>
                  <Button onClick={() => setAmending(true)}>Propose an amendment</Button>
                </div>
              ) : null}
            </Card>
          ) : null}

          {status.history.length ? (
            <Disclosure summary={`Earlier versions (${status.history.length})`}>
              <div className="grid gap-4">
                {status.history.map((version) => (
                  <div key={version.id} className="rounded-xl border border-line bg-surface p-4">
                    <p className="eyebrow mb-2">
                      Version {version.version_no} · in force {formatDate(version.activated_at)} to {formatDate(version.superseded_at)}
                    </p>
                    <AgreementView topic={topic} version={version} />
                  </div>
                ))}
              </div>
            </Disclosure>
          ) : null}

          {open && open.status !== 'draft' ? (
            <Card tone={open.status === 'deferred' ? 'sand' : 'clay'}>
              <p className="eyebrow">
                {isAmendment ? 'Amendment ' : ''}
                {open.status === 'deferred' ? 'set aside for later' : 'declined'}
                {open.status_by ? ` by ${open.status_by === me.user_id ? 'you' : nameOf(open.status_by)}` : ''}
                {open.status_at ? ` on ${formatDate(open.status_at)}` : ''}
              </p>
              {open.status_note ? <p className="mt-2 whitespace-pre-wrap">“{open.status_note}”</p> : null}
              <p className="mt-2 text-[0.9375rem] text-ink-soft">
                {isAmendment
                  ? 'The agreement above is unchanged and stays in force.'
                  : 'This is not an agreement. Either of you can pick it back up whenever you’re ready.'}
              </p>
              {open.wording.trim() ? (
                <Disclosure summary="See the proposal as it stood">
                  <div className="rounded-xl bg-raised/70 p-4"><AgreementView topic={topic} version={open} showApprovals={false} /></div>
                </Disclosure>
              ) : null}
              <div className="mt-4 grid gap-3">
                <ErrorText>{pickUp.error}</ErrorText>
                <Button busy={pickUp.busy} onClick={() => void pickUp.run()} className="justify-self-start">Pick this back up</Button>
              </div>
            </Card>
          ) : null}

          {editable ? <Editor topic={topic} draft={draft} isAmendment={isAmendment} /> : null}
        </div>
      </main>

      <nav aria-label="Topics" className="no-print safe-bottom fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-3 pt-2 sm:px-6">
          <Button variant="quiet" disabled={!previous} onClick={() => previous && void leave(`/build/${module.key}/${previous.key}`)}>
            <ArrowLeft aria-hidden className="size-5" /> Previous
          </Button>
          {next ? (
            <Button variant="secondary" onClick={() => void leave(`/build/${module.key}/${next.key}`)}>
              Next <ArrowRight aria-hidden className="size-5" />
            </Button>
          ) : (
            <Button variant="secondary" onClick={() => void leave(`/build/${module.key}`)}>
              Finish module <Check aria-hidden className="size-5" />
            </Button>
          )}
        </div>
      </nav>
    </div>
  )
}

function Editor({ topic, draft, isAmendment }: { topic: Topic; draft: TopicDraft; isAmendment: boolean }) {
  const { me, other, nameOf, applyVersion, refresh } = useHousehold()
  const [disposing, setDisposing] = useState<'deferred' | 'declined' | null>(null)
  const [note, setNote] = useState('')
  const { content } = draft
  const details = content.details
  const generated = usesGeneratedWording(topic)

  const generate = (d: Details): string =>
    topic.decision_type === 'responsibility'
      ? composeResponsibilityWording(d.responsibility, nameOf)
      : composeScheduleWording(d.blocks, nameOf)

  const setDetails = (patch: Partial<Details>) =>
    draft.change((current) => {
      const nextDetails: Details = { ...current.details, ...patch }
      const wording = generated && !nextDetails.wordingCustom ? generate(nextDetails) : current.wording
      return { ...current, details: nextDetails, wording }
    })

  const setWording = (wording: string) =>
    draft.change((current) => ({
      ...current,
      wording,
      details: generated ? { ...current.details, wordingCustom: true } : current.details,
    }))

  const useGeneratedWording = () =>
    draft.change((current) => {
      const { wordingCustom: _custom, ...rest } = current.details
      return { ...current, details: rest, wording: generate(rest) }
    })

  const saved = draft.saveState === 'idle' || draft.saveState === 'saved'
  const mineApproved = saved && hasApproved(draft.base, me.user_id)
  const theirApproval = other && draft.base ? draft.base.approvals.find((a) => a.user_id === other.user_id && a.revision === draft.base!.revision) : undefined
  const myApproval = draft.base?.approvals.find((a) => a.user_id === me.user_id)

  const finish = (version: AgreementVersion, status: string) => {
    if (status === 'conflict') draft.reportConflict(version)
    else applyVersion(version)
  }

  const approve = useAction(async () => {
    const version = await draft.flush(true)
    if (!version) return
    const result = await approveVersion(supabase, version.id, version.revision)
    finish(result.version, result.status)
    if (result.status === 'activated') await refresh()
  })

  const withdraw = useAction(async () => {
    if (!draft.base) return
    const result = await withdrawApproval(supabase, draft.base.id)
    applyVersion(result.version)
  })

  const dispose = useAction(async () => {
    if (!disposing) return
    await draft.flush()
    if (draft.blocked()) return
    const result = await setDisposition(supabase, topic.id, draft.base?.revision ?? 0, disposing, note.trim())
    finish(result.version, result.status)
    await refresh()
  })

  return (
    <section aria-label={isAmendment ? 'Proposed amendment' : 'Your agreement'} className="grid gap-6">
      {isAmendment ? (
        <Notice tone="blue" title="Proposed amendment">
          You’re drafting a change. The agreement above stays exactly as it is until you have both approved the new wording.
        </Notice>
      ) : null}

      {draft.conflict ? (
        <Card tone="sand" className="animate-fade">
          <h2 className="text-xl">You both edited this at the same time</h2>
          <p className="mt-2 text-ink-soft">
            Nothing has been lost or overwritten. {nameOf(draft.conflict.updated_by) || 'Your co-parent'}’s version is shown here; yours is still in the
            boxes below. Choose which to continue with, or copy across anything you want to keep.
          </p>
          <div className="mt-4 rounded-xl border border-sand-100 bg-raised p-4" data-testid="their-version">
            <p className="eyebrow mb-2">{nameOf(draft.conflict.updated_by) || 'Their'} version</p>
            <AgreementView topic={topic} version={draft.conflict} showApprovals={false} />
          </div>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button onClick={draft.keepTheirs}>Use their version</Button>
            <Button onClick={() => void draft.keepMine()}>Keep mine</Button>
          </div>
        </Card>
      ) : null}

      {draft.remoteNote ? <Notice tone="blue">{draft.remoteNote}</Notice> : null}

      {topic.questions.length ? (
        <div className="grid gap-4">
          <h2 className="text-xl">Talk it through</h2>
          <QuestionFields questions={topic.questions} answers={details.answers ?? {}} onChange={(answers) => setDetails({ answers })} />
        </div>
      ) : null}

      {topic.decision_type === 'responsibility' ? (
        <div className="grid gap-4">
          <h2 className="text-xl">The arrangement</h2>
          <ResponsibilityBuilder value={details.responsibility ?? {}} onChange={(responsibility) => setDetails({ responsibility })} />
        </div>
      ) : null}

      {topic.decision_type === 'schedule' ? (
        <div className="grid gap-4">
          <h2 className="text-xl">Time blocks</h2>
          <ScheduleEditor blocks={details.blocks ?? []} onChange={(blocks) => setDetails({ blocks })} />
        </div>
      ) : null}

      {topic.decision_type === 'photo_standard' ? (
        <PhotoStandardEditor topic={topic} photoIds={details.photoIds ?? []} onChange={(photoIds) => setDetails({ photoIds })} />
      ) : null}

      <div className="grid gap-4">
        <h2 className="text-xl">{isAmendment ? 'New wording' : 'Our agreement'}</h2>
        <TextArea
          label="Agreement wording"
          hint={
            generated && !details.wordingCustom
              ? 'Written from your choices above. Edit it freely; your own words take over.'
              : 'The words you will both approve. Plain language is best.'
          }
          serif
          minRows={3}
          value={content.wording}
          onChange={(e) => setWording(e.target.value)}
        />
        {generated && details.wordingCustom && generate(details) ? (
          <Button variant="quiet" className="-mt-2 justify-self-start" onClick={useGeneratedWording}>Use wording written from the details instead</Button>
        ) : null}
        <TextArea
          label="Anything else you agreed"
          hint="Optional. Exceptions, examples, things to remember."
          value={content.additional_details}
          onChange={(e) => draft.change((current) => ({ ...current, additional_details: e.target.value }))}
        />
      </div>

      <Card>
        <h2 className="text-xl">Approval</h2>
        <p className="mt-1 text-[0.9375rem] text-ink-soft">
          Each of you approves separately. This becomes an active agreement only when you have both approved exactly this wording; any edit
          asks for approval again.
        </p>
        <ul className="mt-4 grid gap-3">
          <li className="grid gap-3 rounded-xl border border-line bg-surface p-4">
            <p className="font-semibold">You</p>
            {mineApproved ? (
              <>
                <p className="flex items-center gap-2 text-sage-800" data-testid="my-approval">
                  <Check aria-hidden className="size-5" strokeWidth={2.5} /> You approved this wording{myApproval ? ` on ${formatDate(myApproval.approved_at)}` : ''}.
                </p>
                <Button variant="quiet" busy={withdraw.busy} className="justify-self-start" onClick={() => void withdraw.run()}>Withdraw my approval</Button>
              </>
            ) : (
              <Button variant="primary" busy={approve.busy} disabled={!content.wording.trim() || Boolean(draft.conflict)} onClick={() => void approve.run()}>
                Approve this wording
              </Button>
            )}
            {!content.wording.trim() ? <p className="text-[0.9375rem] text-ink-faint">Write the agreement wording first.</p> : null}
          </li>
          <li className="rounded-xl border border-line bg-surface p-4" data-testid="their-approval">
            <p className="font-semibold">{other ? other.display_name : 'Your co-parent'}</p>
            {!other ? (
              <p className="text-ink-soft">Hasn’t joined yet. Nothing becomes an agreement until they have joined and approved it themselves.</p>
            ) : theirApproval && saved ? (
              <p className="flex items-center gap-2 text-sage-800">
                <Check aria-hidden className="size-5" strokeWidth={2.5} /> Approved this wording on {formatDate(theirApproval.approved_at)}.
              </p>
            ) : (
              <p className="text-ink-soft">Hasn’t approved this wording yet.</p>
            )}
          </li>
        </ul>
        <ErrorText>{approve.error || withdraw.error}</ErrorText>
      </Card>

      <div className="grid gap-3">
        {disposing ? (
          <Card tone={disposing === 'deferred' ? 'sand' : 'clay'} className="animate-fade">
            <h2 className="text-xl">
              {disposing === 'deferred' ? 'Set this aside for later' : isAmendment ? 'Decline this amendment' : 'Decline this proposal'}
            </h2>
            <p className="mt-1 text-[0.9375rem] text-ink-soft">
              {disposing === 'deferred'
                ? 'It will wait under “Set aside” until either of you picks it back up. Your draft is kept.'
                : 'It will be recorded as declined, clearly apart from your agreements. Either of you can reopen it later.'}
            </p>
            <div className="mt-4 grid gap-3">
              <TextArea
                label="A note (optional)"
                hint={disposing === 'deferred' ? 'When might you come back to it?' : 'Why it doesn’t work, in a sentence.'}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              <ErrorText>{dispose.error}</ErrorText>
              <div className="flex flex-wrap gap-3">
                <Button variant="primary" busy={dispose.busy} onClick={() => void dispose.run()}>
                  {disposing === 'deferred' ? 'Set aside' : 'Decline'}
                </Button>
                <Button variant="quiet" onClick={() => setDisposing(null)}>Cancel</Button>
              </div>
            </div>
          </Card>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button variant="quiet" onClick={() => setDisposing('deferred')}>Set aside for later</Button>
            <Button variant="quiet" onClick={() => setDisposing('declined')}>{isAmendment ? 'Decline this amendment' : 'Decline this proposal'}</Button>
          </div>
        )}
      </div>
    </section>
  )
}
