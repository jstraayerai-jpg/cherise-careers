import { Plus, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { removePhoto, updatePhotoCaption, uploadPhoto } from '../data/api'
import { useHousehold } from '../data/household'
import { supabase } from '../data/supabase'
import { COORDINATION_MODELS, fieldsFor, type FieldSpec } from '../domain/responsibility'
import { BLOCK_KINDS, DAY_SHORT, DAY_NAMES, newBlock } from '../domain/schedule'
import type {
  AnswerValue, BlockKind, CoordinationModel, Question, ResponsibilityDetails, ScheduleBlock, Topic,
} from '../domain/types'
import { Button, Choices, cx, Disclosure, ErrorText, Label, TextArea, TextField, useAction } from '../ui/kit'
import { PhotoImage, preparePhoto } from '../ui/photos'

// --- Structured questions ----------------------------------------------------

export function QuestionFields({
  questions, answers, onChange,
}: {
  questions: Question[]
  answers: Record<string, AnswerValue>
  onChange(next: Record<string, AnswerValue>): void
}) {
  if (questions.length === 0) return null
  const set = (key: string, value: AnswerValue) => onChange({ ...answers, [key]: value })
  return (
    <div className="grid gap-5">
      {questions.map((q) => {
        const value = answers[q.key]
        switch (q.kind) {
          case 'long_text':
            return <TextArea key={q.key} label={q.label} hint={q.help} value={typeof value === 'string' ? value : ''} onChange={(e) => set(q.key, e.target.value)} />
          case 'time':
            return <TextField key={q.key} label={q.label} hint={q.help} type="time" value={typeof value === 'string' ? value : ''} onChange={(e) => set(q.key, e.target.value)} className="max-w-48" />
          case 'single_choice':
            return (
              <Choices key={q.key} legend={q.label} hint={q.help} options={(q.options ?? []).map((o) => ({ value: o, label: o }))}
                value={typeof value === 'string' && value ? [value] : []} onChange={(next) => set(q.key, next[0] ?? '')} />
            )
          case 'multi_choice':
            return (
              <Choices key={q.key} multiple legend={q.label} hint={q.help} options={(q.options ?? []).map((o) => ({ value: o, label: o }))}
                value={Array.isArray(value) ? value : []} onChange={(next) => set(q.key, next)} />
            )
          case 'yes_no':
            return (
              <Choices key={q.key} legend={q.label} hint={q.help} options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]}
                value={typeof value === 'boolean' ? [value ? 'yes' : 'no'] : []}
                onChange={(next) => {
                  if (next.length === 0) {
                    const { [q.key]: _removed, ...rest } = answers
                    onChange(rest)
                  } else set(q.key, next[0] === 'yes')
                }} />
            )
          default:
            return <TextField key={q.key} label={q.label} hint={q.help} value={typeof value === 'string' ? value : ''} onChange={(e) => set(q.key, e.target.value)} />
        }
      })}
    </div>
  )
}

// --- Responsibility builder --------------------------------------------------

export function ResponsibilityBuilder({ value, onChange }: { value: ResponsibilityDetails; onChange(next: ResponsibilityDetails): void }) {
  const { data } = useHousehold()
  const { core, more } = fieldsFor(value.model)
  const moreFilled = more.some((f) => Boolean(value[f.key]))

  const setModel = (model: CoordinationModel | undefined) => onChange({ ...value, model })
  const setLead = (lead: string | undefined) => {
    const support = lead ? data.members.find((m) => m.user_id !== lead)?.user_id : undefined
    onChange({ ...value, lead, support })
  }

  const field = (spec: FieldSpec) => {
    if (spec.kind === 'member') {
      return (
        <Choices
          key={spec.key}
          legend={spec.label}
          hint={data.members.length < 2 ? 'Your co-parent will appear here once they have joined.' : undefined}
          options={data.members.map((m) => ({ value: m.user_id, label: m.display_name }))}
          value={value.lead ? [value.lead] : []}
          onChange={(next) => setLead(next[0])}
        />
      )
    }
    const common = {
      label: spec.label, hint: spec.help, placeholder: spec.placeholder, value: value[spec.key] ?? '',
    }
    return spec.kind === 'long'
      ? <TextArea key={spec.key} {...common} onChange={(e) => onChange({ ...value, [spec.key]: e.target.value })} />
      : <TextField key={spec.key} {...common} onChange={(e) => onChange({ ...value, [spec.key]: e.target.value })} />
  }

  return (
    <div className="grid gap-5">
      <Choices
        legend="How will you share this?"
        layout="stack"
        options={COORDINATION_MODELS.map((m) => ({ value: m.key, label: m.label, description: m.blurb }))}
        value={value.model ? [value.model] : []}
        onChange={(next) => setModel(next[0])}
      />
      {value.model ? (
        <div className="animate-fade grid gap-5">
          {core.map(field)}
          {more.length ? (
            <Disclosure summary="Add more detail" defaultOpen={moreFilled}>
              <div className="grid gap-5 pt-1">{more.map(field)}</div>
            </Disclosure>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

// --- Schedule blocks ----------------------------------------------------------

export function ScheduleEditor({ blocks, onChange }: { blocks: ScheduleBlock[]; onChange(next: ScheduleBlock[]): void }) {
  const { data } = useHousehold()
  const update = (id: string, patch: Partial<ScheduleBlock>) => onChange(blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)))
  const whoOptions = [
    ...data.members.map((m) => ({ value: m.user_id, label: m.display_name })),
    { value: 'both', label: 'Both of us' },
    { value: 'flexible', label: 'Decided week by week' },
  ]

  return (
    <div className="grid gap-4">
      {blocks.map((block, index) => (
        <fieldset key={block.id} className="grid gap-4 rounded-2xl border border-line bg-surface p-4">
          <legend className="sr-only">Time block {index + 1}</legend>
          <div className="flex items-center justify-between">
            <p className="font-semibold">Time block {index + 1}</p>
            <button
              type="button"
              aria-label={`Remove time block ${index + 1}`}
              onClick={() => onChange(blocks.filter((b) => b.id !== block.id))}
              className="grid size-12 place-items-center rounded-xl text-ink-faint hover:bg-clay-50 hover:text-clay-700"
            >
              <Trash2 aria-hidden className="size-5" />
            </button>
          </div>
          <div>
            <Label>Days</Label>
            <div className="grid grid-cols-7 gap-1">
              {DAY_SHORT.map((day, d) => {
                const on = block.days.includes(d)
                return (
                  <button
                    key={day}
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    aria-label={DAY_NAMES[d]}
                    onClick={() => update(block.id, { days: on ? block.days.filter((x) => x !== d) : [...block.days, d].sort() })}
                    className={cx(
                      'min-h-12 rounded-lg border text-sm font-semibold transition-colors',
                      on ? 'border-sage-600 bg-sage-600 text-white' : 'border-line-strong bg-raised text-ink-soft',
                    )}
                  >
                    {day.slice(0, 2)}
                  </button>
                )
              })}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <TextField label="From" type="time" value={block.start} onChange={(e) => update(block.id, { start: e.target.value })} />
            <TextField label="Until" type="time" value={block.end} onChange={(e) => update(block.id, { end: e.target.value })} />
          </div>
          <Choices legend="Who" options={whoOptions} value={block.who ? [block.who] : []} onChange={(next) => update(block.id, { who: next[0] ?? '' })} />
          <Choices
            legend="What kind of time"
            options={BLOCK_KINDS.map((k) => ({ value: k.key, label: k.label }))}
            value={[block.kind]}
            onChange={(next) => update(block.id, { kind: (next[0] as BlockKind | undefined) ?? block.kind })}
          />
          <TextField label="Note (optional)" value={block.label} onChange={(e) => update(block.id, { label: e.target.value })} placeholder="Before nursery, gym, date night…" />
        </fieldset>
      ))}
      <Button onClick={() => onChange([...blocks, newBlock()])} className="justify-self-start">
        <Plus aria-hidden className="size-5" /> Add a time block
      </Button>
    </div>
  )
}

// --- Photographic standard ----------------------------------------------------

export function PhotoStandardEditor({ topic, photoIds, onChange }: { topic: Topic; photoIds: string[]; onChange(next: string[]): void }) {
  const { data, me, refresh } = useHousehold()
  const input = useRef<HTMLInputElement>(null)
  const [captions, setCaptions] = useState<Record<string, string>>({})
  const photos = photoIds.map((id) => data.photos.find((p) => p.id === id)).filter((p) => p !== undefined)

  const add = useAction(async (file: File) => {
    const prepared = await preparePhoto(file)
    const photo = await uploadPhoto(supabase, { householdId: data.household.id, userId: me.user_id, topicId: topic.id, file: prepared })
    await refresh()
    onChange([...photoIds, photo.id])
  })

  const remove = useAction(async (photoId: string) => {
    onChange(photoIds.filter((id) => id !== photoId))
    const photo = data.photos.find((p) => p.id === photoId)
    if (!photo) return
    try {
      await removePhoto(supabase, photo)
      await refresh()
    } catch {
      // The photo is part of an approved standard and stays with it; it only leaves this draft.
    }
  })

  return (
    <div className="grid gap-4">
      <div>
        <Label hint="Photographs show the standard more clearly than words. Location and device details are removed before upload, and only the two of you can ever open them.">
          Reference photographs
        </Label>
      </div>
      {photos.length ? (
        <ul className="grid gap-4 sm:grid-cols-2">
          {photos.map((photo) => (
            <li key={photo.id} className="overflow-hidden rounded-2xl border border-line bg-raised">
              <PhotoImage photo={photo} className="aspect-[4/3] w-full" />
              <div className="grid gap-2 p-3">
                <TextField
                  label="Caption"
                  value={captions[photo.id] ?? photo.caption}
                  onChange={(e) => setCaptions((c) => ({ ...c, [photo.id]: e.target.value }))}
                  onBlur={() => {
                    const caption = captions[photo.id]
                    if (caption !== undefined && caption !== photo.caption) void updatePhotoCaption(supabase, photo.id, caption).then(refresh)
                  }}
                  placeholder="What this shows"
                />
                <Button variant="quiet" className="justify-self-start" onClick={() => void remove.run(photo.id)}>Remove from this standard</Button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="sr-only"
        aria-label="Add a photograph"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) void add.run(file)
          e.target.value = ''
        }}
      />
      <ErrorText>{add.error || remove.error}</ErrorText>
      <Button busy={add.busy} onClick={() => input.current?.click()} className="justify-self-start">
        <Plus aria-hidden className="size-5" /> Add a photograph
      </Button>
    </div>
  )
}
