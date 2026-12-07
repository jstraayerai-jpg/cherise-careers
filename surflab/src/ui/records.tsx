import { MapPin } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import type { DataSnapshot } from '../data/store'
import type { KnowledgeItem, RecordRef, Source, SurfContext } from '../domain/types'
import { clip, formatDate } from '../domain/util'
import { Button, Chip, cx, EvidenceBadge, Field, Segmented, TextInput, Badge } from './kit'

export function refHref(ref: RecordRef, d: DataSnapshot): string {
  switch (ref.type) {
    case 'item': {
      const it = d.items.find((i) => i.id === ref.id)
      return it ? `/knowledge/source/${it.sourceId}#${it.id}` : '/knowledge'
    }
    case 'source':
      return `/knowledge/source/${ref.id}`
    case 'session':
      return `/sessions/${ref.id}`
    case 'objective':
      return `/progress/objective/${ref.id}`
    case 'skill':
      return `/progress/skill/${ref.id}`
    case 'footage':
      return `/footage/${ref.id}`
  }
}

export function refLabel(ref: RecordRef, d: DataSnapshot): string {
  switch (ref.type) {
    case 'item': {
      const it = d.items.find((i) => i.id === ref.id)
      const src = it && d.sources.find((s) => s.id === it.sourceId)
      return src ? `${src.author}${src.date ? ', ' + formatDate(src.date) : ''}` : 'Knowledge item'
    }
    case 'source': {
      const s = d.sources.find((x) => x.id === ref.id)
      return s ? clip(s.title, 40) : 'Source'
    }
    case 'session': {
      const s = d.sessions.find((x) => x.id === ref.id)
      return s ? `Session ${formatDate(s.date)}` : 'Session'
    }
    case 'objective':
      return clip(d.objectives.find((o) => o.id === ref.id)?.title ?? 'Objective', 40)
    case 'skill':
      return d.skills.find((s) => s.id === ref.id)?.name ?? 'Skill'
    case 'footage':
      return d.footage.find((f) => f.id === ref.id)?.title ?? 'Footage'
  }
}

export function RefChip({ r, d }: { r: RecordRef; d: DataSnapshot }) {
  return (
    <Link to={refHref(r, d)} className="inline-flex min-h-8 items-center rounded-full border border-line bg-white px-3 text-[13px] text-sea-deep active:bg-sea-50">
      {refLabel(r, d)}
    </Link>
  )
}

export function ItemCard({ item, source, showSource = true, actions, highlight }: { item: KnowledgeItem; source?: Source; showSource?: boolean; actions?: React.ReactNode; highlight?: boolean }) {
  return (
    <article id={item.id} className={cx('rounded-3xl border bg-white p-4', highlight ? 'border-sea ring-2 ring-sea-100' : 'border-line', item.review === 'rejected' && 'opacity-55')}>
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        <EvidenceBadge kind={item.evidence} verbatim={item.verbatim} attributedTo={item.attributedTo} />
        {item.review === 'unreviewed' && <Badge tone="warn">Not reviewed</Badge>}
        {item.review === 'rejected' && <Badge tone="danger">Rejected</Badge>}
      </div>
      <p className={cx('text-[17px] leading-[1.5]', item.verbatim && item.evidence === 'coach' ? 'font-serif text-[19px]' : '')}>
        {item.verbatim ? <>&ldquo;{item.text}&rdquo;</> : item.text}
      </p>
      {item.note && <p className="mt-1.5 text-[14px] text-ink-3">Note: {item.note}</p>}
      {showSource && source && (
        <Link to={`/knowledge/source/${source.id}#${item.id}`} className="mt-2 block text-[14px] text-ink-3">
          {source.author}
          {source.date ? ` · ${formatDate(source.date)}` : ''} · {clip(source.title, 48)}
        </Link>
      )}
      {actions && <div className="mt-3 flex flex-wrap gap-2">{actions}</div>}
    </article>
  )
}

export function contextSummary(c: SurfContext, fallback = 'Where and what are you surfing?'): string {
  const parts = [
    c.location,
    c.locationType === 'pool' ? 'Pool' : c.locationType === 'ocean' ? 'Ocean' : undefined,
    c.direction === 'left' ? 'Lefts' : c.direction === 'right' ? 'Rights' : c.direction === 'both' ? 'Lefts & rights' : undefined,
    c.waveMode,
    c.board,
  ].filter(Boolean)
  return parts.length ? parts.join(' · ') : fallback
}

export function ContextEditor({ value, onChange, d, onDone }: { value: SurfContext; onChange: (c: SurfContext) => void; d: DataSnapshot; onDone?: () => void }) {
  const [c, setC] = useState(value)
  useEffect(() => setC(value), [value])
  const set = (patch: Partial<SurfContext>) => setC((x) => ({ ...x, ...patch }))
  const breaks = d.meta.profile.homeBreaks
  const boards = d.meta.profile.boards
  return (
    <div>
      <Field label="Where">
        {breaks.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-2">
            {breaks.map((b) => (
              <Chip key={b} selected={c.location === b} onClick={() => set({ location: b })}>
                <MapPin size={15} /> {b}
              </Chip>
            ))}
          </div>
        )}
        <TextInput aria-label="Location" placeholder="Spot or pool" value={c.location ?? ''} onChange={(e) => set({ location: e.target.value || undefined })} />
      </Field>
      <Field label="Type">
        <Segmented
          label="Location type"
          value={c.locationType}
          onChange={(v) => set({ locationType: v })}
          options={[
            { value: 'ocean', label: 'Ocean' },
            { value: 'pool', label: 'Wave pool' },
          ]}
        />
      </Field>
      <Field label="Waves" hint="Sets forehand or backhand for the briefing (with your stance).">
        <Segmented
          label="Wave direction"
          value={c.direction}
          onChange={(v) => set({ direction: v })}
          options={[
            { value: 'left', label: 'Lefts' },
            { value: 'right', label: 'Rights' },
            { value: 'both', label: 'Both' },
          ]}
        />
      </Field>
      {c.locationType === 'pool' && (
        <Field label="Wave setting" hint="As the pool names it, e.g. the session type or wave.">
          <TextInput aria-label="Wave setting" placeholder="e.g. Advanced turns" value={c.waveMode ?? ''} onChange={(e) => set({ waveMode: e.target.value || undefined })} />
        </Field>
      )}
      <Field label="Board">
        {boards.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {boards.map((b) => (
              <Chip key={b.id} selected={c.board === b.name} onClick={() => set({ board: c.board === b.name ? undefined : b.name })}>
                {b.name}
              </Chip>
            ))}
          </div>
        ) : (
          <TextInput aria-label="Board" placeholder="Board (add boards in Settings)" value={c.board ?? ''} onChange={(e) => set({ board: e.target.value || undefined })} />
        )}
      </Field>
      <Field label="Conditions (optional)">
        <TextInput aria-label="Conditions" placeholder="Size, wind, tide…" value={c.conditions ?? ''} onChange={(e) => set({ conditions: e.target.value || undefined })} />
      </Field>
      <Button
        variant="primary"
        size="lg"
        className="w-full"
        onClick={() => {
          onChange(c)
          onDone?.()
        }}
      >
        Done
      </Button>
    </div>
  )
}

/** localStorage-backed state for device-ephemeral UI (drafts, today's context). */
export function useLocalState<T>(key: string, initial: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key)
      return raw ? (JSON.parse(raw) as T) : initial
    } catch {
      return initial
    }
  })
  const set = (next: T) => {
    setV(next)
    try {
      if (next === undefined || next === null || next === '') localStorage.removeItem(key)
      else localStorage.setItem(key, JSON.stringify(next))
    } catch {
      /* storage full or blocked: keep in memory */
    }
  }
  return [v, set]
}
