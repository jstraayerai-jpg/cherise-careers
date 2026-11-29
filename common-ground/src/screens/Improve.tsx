import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { addAction, addReview, removeAction, removeReview, updateAction, updateReview } from '../data/api'
import { useHousehold } from '../data/household'
import { supabase } from '../data/supabase'
import { buildHandbook, formatDate } from '../domain/handbook'
import { topicStatus } from '../domain/status'
import type { Module, ReviewMeeting, Topic } from '../domain/types'
import { Button, Card, Choices, cx, ErrorText, Page, TextArea, TextField, useAction } from '../ui/kit'

function TopicLinks({ items, empty }: { items: { topic: Topic; module: Module; note?: string }[]; empty: string }) {
  if (items.length === 0) return <p className="text-ink-faint">{empty}</p>
  return (
    <ul className="overflow-hidden rounded-2xl border border-line bg-raised shadow-soft">
      {items.map(({ topic, module, note }) => (
        <li key={topic.id} className="border-b border-line last:border-0">
          <Link to={`/build/${module.key}/${topic.key}`} className="block min-h-14 px-5 py-3 hover:bg-surface">
            <span className="block font-semibold">{topic.title}</span>
            <span className="block text-[0.9375rem] text-ink-soft">{note || module.title}</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}

function Review({ review }: { review: ReviewMeeting }) {
  const { refresh } = useHousehold()
  const [notes, setNotes] = useState(review.notes)
  const save = useAction(async (patch: Partial<Pick<ReviewMeeting, 'held_on' | 'notes'>>) => {
    await updateReview(supabase, review.id, patch)
    await refresh()
  })
  const remove = useAction(async () => {
    await removeReview(supabase, review.id)
    await refresh()
  })
  const today = new Date().toISOString().slice(0, 10)
  return (
    <li className="rounded-2xl border border-line bg-raised p-5 shadow-soft">
      <div className="flex items-start justify-between gap-3">
        <p className="font-semibold">
          {review.held_on ? `Review held on ${formatDate(review.held_on)}` : review.scheduled_for ? `Review planned for ${formatDate(review.scheduled_for)}` : 'Review'}
        </p>
        <button type="button" aria-label="Remove this review" onClick={() => void remove.run()} className="-mr-2 -mt-2 grid size-12 place-items-center rounded-xl text-ink-faint hover:bg-clay-50 hover:text-clay-700">
          <Trash2 aria-hidden className="size-5" />
        </button>
      </div>
      <div className="mt-3 grid gap-3">
        <TextArea
          label="What you noticed and decided"
          hint="Shared notes. Changes to an agreement still go through an amendment you both approve."
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          onBlur={() => notes !== review.notes && void save.run({ notes })}
        />
        {!review.held_on ? <Button className="justify-self-start" busy={save.busy} onClick={() => void save.run({ held_on: today, notes })}>Mark as held today</Button> : null}
        <ErrorText>{save.error || remove.error}</ErrorText>
      </div>
    </li>
  )
}

export function Improve() {
  const { data, byTopic, me, refresh } = useHousehold()
  const handbook = buildHandbook(data)
  const moduleOf = (topic: Topic) => data.modules.find((m) => m.id === topic.module_id)!

  const amendments = data.topics
    .map((topic) => ({ topic, status: topicStatus(byTopic.get(topic.id) ?? []) }))
    .filter(({ status }) => status.amendment)
    .map(({ topic, status }) => ({
      topic,
      module: moduleOf(topic),
      note: status.open!.status === 'draft' ? 'Amendment in discussion' : status.open!.status === 'deferred' ? 'Amendment set aside' : 'Amendment declined',
    }))

  const [reviewDate, setReviewDate] = useState('')
  const planReview = useAction(async () => {
    await addReview(supabase, { householdId: data.household.id, userId: me.user_id, scheduledFor: reviewDate || null })
    setReviewDate('')
    await refresh()
  })

  const [title, setTitle] = useState('')
  const [assignee, setAssignee] = useState<string[]>(['both'])
  const [due, setDue] = useState('')
  const createAction = useAction(async () => {
    await addAction(supabase, {
      householdId: data.household.id, userId: me.user_id, title: title.trim(),
      assignee: assignee[0] && assignee[0] !== 'both' ? assignee[0] : null, dueOn: due || null,
    })
    setTitle('')
    setDue('')
    await refresh()
  })
  const toggle = useAction(async (id: string, done: boolean) => {
    await updateAction(supabase, id, { status: done ? 'done' : 'open', done_at: done ? new Date().toISOString() : null })
    await refresh()
  })
  const dropAction = useAction(async (id: string) => {
    await removeAction(supabase, id)
    await refresh()
  })

  const reviews = [...data.reviews].sort((a, b) => (b.held_on ?? b.scheduled_for ?? '').localeCompare(a.held_on ?? a.scheduled_for ?? ''))
  const actions = [...data.actions].sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || a.created_at.localeCompare(b.created_at))
  const nameOf = (id: string | null) => (id ? (data.members.find((m) => m.user_id === id)?.display_name ?? 'A former member') : 'Both of us')

  return (
    <Page>
      <div className="animate-rise">
        <p className="eyebrow">Improve</p>
        <h1 className="mt-1 text-3xl sm:text-4xl">Keep it working</h1>
        <p className="mt-3 text-lg text-ink-soft">Agreements are a first draft of real life. Come back to them, adjust them together, and say things early.</p>
      </div>

      <section className="mt-8 grid gap-3">
        <h2 className="text-2xl">Proposed amendments</h2>
        <TopicLinks items={amendments} empty="No changes are being discussed. To propose one, open an agreement in the handbook." />
      </section>

      <section className="mt-8 grid gap-3">
        <h2 className="text-2xl">Set aside to revisit</h2>
        <TopicLinks
          items={handbook.unresolved.deferred.map((i) => ({ topic: i.topic, module: i.module, note: i.version?.status_note || undefined }))}
          empty="Nothing is waiting."
        />
      </section>

      {handbook.unresolved.declined.length ? (
        <section className="mt-8 grid gap-3">
          <h2 className="text-2xl">Declined</h2>
          <TopicLinks items={handbook.unresolved.declined.map((i) => ({ topic: i.topic, module: i.module, note: i.version?.status_note || undefined }))} empty="" />
        </section>
      ) : null}

      <section className="mt-10 grid gap-4">
        <h2 className="text-2xl">Reviews</h2>
        <p className="-mt-2 text-ink-soft">A regular, unhurried look at how things are going.</p>
        <Card>
          <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
            <TextField label="Plan your next review" type="date" value={reviewDate} onChange={(e) => setReviewDate(e.target.value)} />
            <Button busy={planReview.busy} disabled={!reviewDate} onClick={() => void planReview.run()}>Add review</Button>
          </div>
          <ErrorText>{planReview.error}</ErrorText>
        </Card>
        {reviews.length ? <ul className="grid gap-3">{reviews.map((r) => <Review key={r.id} review={r} />)}</ul> : null}
      </section>

      <section className="mt-10 grid gap-4">
        <h2 className="text-2xl">Putting it into practice</h2>
        <p className="-mt-2 text-ink-soft">One-off things to set up so an agreement can work. Not a chore list, and nobody is keeping score.</p>
        {actions.length ? (
          <ul className="overflow-hidden rounded-2xl border border-line bg-raised shadow-soft">
            {actions.map((action) => (
              <li key={action.id} className="flex items-center gap-2 border-b border-line px-3 last:border-0">
                <label className="flex min-h-14 flex-1 cursor-pointer items-center gap-3 px-2 py-2">
                  <input
                    type="checkbox"
                    checked={action.status === 'done'}
                    onChange={(e) => void toggle.run(action.id, e.target.checked)}
                    className="size-6 shrink-0 rounded border-line-strong accent-sage-700"
                  />
                  <span className="min-w-0">
                    <span className={cx('block font-semibold leading-snug', action.status === 'done' && 'text-ink-faint line-through')}>{action.title}</span>
                    <span className="block text-[0.9375rem] text-ink-soft">
                      {nameOf(action.assignee)}{action.due_on ? ` · by ${formatDate(action.due_on)}` : ''}
                    </span>
                  </span>
                </label>
                <button type="button" aria-label={`Remove “${action.title}”`} onClick={() => void dropAction.run(action.id)} className="grid size-12 shrink-0 place-items-center rounded-xl text-ink-faint hover:bg-clay-50 hover:text-clay-700">
                  <Trash2 aria-hidden className="size-5" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <Card>
          <div className="grid gap-4">
            <TextField label="Something to set up" placeholder="Put a second laundry basket upstairs" value={title} onChange={(e) => setTitle(e.target.value)} />
            <Choices
              legend="Who"
              options={[{ value: 'both', label: 'Both of us' }, ...data.members.map((m) => ({ value: m.user_id, label: m.display_name }))]}
              value={assignee}
              onChange={(next) => setAssignee(next.length ? next : ['both'])}
            />
            <TextField label="By when (optional)" type="date" value={due} onChange={(e) => setDue(e.target.value)} className="max-w-56" />
            <ErrorText>{createAction.error || toggle.error || dropAction.error}</ErrorText>
            <Button className="justify-self-start" busy={createAction.busy} disabled={!title.trim()} onClick={() => void createAction.run()}>Add</Button>
          </div>
        </Card>
      </section>
    </Page>
  )
}
