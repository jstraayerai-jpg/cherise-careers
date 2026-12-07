import { ArrowRight, Plus, Quote, Sparkles, Trash2, Upload } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { capEvidence, extractItems, type ItemDraft } from '../data/ai'
import { useAi, useData, useSafeWrite, useStore, useToast } from '../data/AppData'
import { describeImport, importFile } from '../data/importFile'
import { SearchIndex, buildCorpus } from '../domain/search'
import { containsVerbatim } from '../domain/text'
import type { AuthorRole, Completeness, EvidenceKind, KnowledgeItem, Source, SourceKind } from '../domain/types'
import { EVIDENCE_KINDS, EVIDENCE_LABEL } from '../domain/types'
import { clip, formatDate, newId, nowISO } from '../domain/util'
import { Badge, Button, Card, Chip, Empty, EngineTag, EvidenceBadge, Field, IconButton, Notice, Page, Section, Segmented, Select, Sheet, TextArea, TextInput } from '../ui/kit'
import { ItemCard, refHref } from '../ui/records'
import { SkillPicker } from '../ui/SkillPicker'

const ROLE_LABEL: Record<AuthorRole, string> = { coach: 'Coaching', self: 'My notes', ai: 'AI analyses', reference: 'Reference', admin: 'Admin and logistics' }
const KIND_OPTIONS: { value: SourceKind; label: string }[] = [
  { value: 'coaching_feedback', label: 'Coaching feedback' },
  { value: 'video_analysis', label: 'Video analysis' },
  { value: 'lesson', label: 'Lesson' },
  { value: 'drill', label: 'Drill' },
  { value: 'conversation', label: 'Conversation' },
  { value: 'personal_note', label: 'Personal note' },
  { value: 'ai_analysis', label: 'AI analysis' },
  { value: 'reference_footage', label: 'Reference footage' },
  { value: 'equipment', label: 'Equipment' },
  { value: 'other', label: 'Other' },
]
const COMPLETENESS_LABEL: Record<Completeness, string> = { complete: 'Complete', excerpt: 'Excerpt', pointer: 'Not in SurfLab' }

type Filter = 'all' | EvidenceKind | 'missing'
const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'coach', label: 'Coach' },
  { value: 'self_report', label: 'Mine' },
  { value: 'ai', label: 'AI' },
  { value: 'hypothesis', label: 'Hypotheses' },
  { value: 'missing', label: 'Missing' },
]

export function KnowledgeScreen() {
  const d = useData()
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState(params.get('q') ?? '')
  const filter = (params.get('filter') as Filter) || 'all'
  const setFilter = (f: Filter) => setParams((p) => (f === 'all' ? (p.delete('filter'), p) : (p.set('filter', f), p)), { replace: true })
  const index = useMemo(() => new SearchIndex(buildCorpus(d)), [d])
  const itemById = useMemo(() => new Map(d.items.map((i) => [i.id, i])), [d.items])
  const sourceById = useMemo(() => new Map(d.sources.map((s) => [s.id, s])), [d.sources])

  const hits = useMemo(() => {
    if (!q.trim()) return []
    return index.search(q, {
      limit: 30,
      filter: (doc) => {
        if (filter === 'all') return true
        if (filter === 'missing') return false
        return doc.ref.type === 'item' && itemById.get(doc.ref.id)?.evidence === filter
      },
    })
  }, [q, index, filter, itemById])

  const pointers = d.sources.filter((s) => s.completeness === 'pointer')
  const byRole = (['coach', 'self', 'ai', 'reference', 'admin'] as AuthorRole[]).map((role) => ({
    role,
    sources: d.sources.filter((s) => s.authorRole === role && s.completeness !== 'pointer').sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '')),
  }))

  return (
    <Page
      title="Knowledge"
      kicker={`${d.sources.length} sources · ${d.items.filter((i) => i.review !== 'rejected').length} items`}
      actions={
        <IconButton label="Add source" onClick={() => nav('/knowledge/add')} className="bg-sea-deep text-white active:bg-sea">
          <Plus size={22} />
        </IconButton>
      }
    >
      <TextInput
        type="search"
        aria-label="Search knowledge"
        placeholder="Search coaching, notes, sessions…"
        value={q}
        onChange={(e) => {
          setQ(e.target.value)
          setParams((p) => (e.target.value ? p.set('q', e.target.value) : p.delete('q'), p), { replace: true })
        }}
        className="mb-3"
      />
      <div className="-mx-5 mb-6 flex gap-2 overflow-x-auto px-5 pb-1" role="group" aria-label="Filter">
        {FILTERS.map((f) => (
          <Chip key={f.value} selected={filter === f.value} onClick={() => setFilter(f.value)} className="shrink-0">
            {f.label}
            {f.value === 'missing' && pointers.length > 0 ? ` (${pointers.length})` : ''}
          </Chip>
        ))}
      </div>

      {q.trim() ? (
        hits.length === 0 ? (
          <Empty title="Nothing found">Try other words. Search matches surf terms loosely, e.g. “roundhouse” finds cutbacks.</Empty>
        ) : (
          <ul className="space-y-3">
            {hits.map((h) => {
              const item = h.doc.ref.type === 'item' ? itemById.get(h.doc.ref.id) : undefined
              const src = item ? sourceById.get(item.sourceId) : h.doc.sourceId ? sourceById.get(h.doc.sourceId) : undefined
              return (
                <li key={h.doc.key}>
                  <Link to={refHref(h.doc.ref, d)} className="block rounded-3xl border border-line bg-white p-4 active:bg-sand">
                    <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                      {item ? (
                        <EvidenceBadge kind={item.evidence} verbatim={item.verbatim} attributedTo={item.attributedTo} />
                      ) : (
                        <Badge>{h.doc.ref.type === 'source' ? 'Source text' : h.doc.ref.type === 'session' ? 'Session' : h.doc.ref.type === 'objective' ? 'Objective' : 'Record'}</Badge>
                      )}
                      {item?.review === 'unreviewed' && <Badge tone="warn">Not reviewed</Badge>}
                    </div>
                    <p className="text-[16px] leading-snug">{h.snippet}</p>
                    <div className="mt-1.5 text-[13px] text-ink-3">
                      {src ? `${src.author}${src.date ? ' · ' + formatDate(src.date) : ''} · ${clip(src.title, 40)}` : `${h.doc.title}${h.doc.date ? ' · ' + formatDate(h.doc.date) : ''}`}
                    </div>
                  </Link>
                </li>
              )
            })}
          </ul>
        )
      ) : filter === 'missing' ? (
        <MissingList pointers={pointers} />
      ) : filter !== 'all' ? (
        <ItemsOfKind kind={filter} />
      ) : d.sources.length === 0 ? (
        <Empty
          title="No knowledge yet"
          action={
            <>
              <Button variant="primary" onClick={() => nav('/knowledge/add')}>
                Add a source
              </Button>
              <Button onClick={() => nav('/settings#data')}>Import a pack</Button>
            </>
          }
        >
          Paste coaching feedback, upload notes, or import a pack. Every item keeps a link to its original.
        </Empty>
      ) : (
        <>
          {pointers.length > 0 && (
            <button onClick={() => setFilter('missing')} className="mb-6 flex w-full items-center justify-between rounded-2xl bg-warn-50 px-4 py-3 text-left text-warn">
              <span>
                <span className="font-medium">{pointers.length} known source{pointers.length === 1 ? '' : 's'} not in SurfLab</span>
                <span className="block text-[14px]">Videos, calls and notes you have, but SurfLab cannot read yet.</span>
              </span>
              <ArrowRight size={18} />
            </button>
          )}
          {byRole
            .filter((g) => g.sources.length)
            .map((g) => (
              <Section key={g.role} title={ROLE_LABEL[g.role]}>
                <ul className="space-y-2">
                  {g.sources.map((s) => (
                    <SourceRow key={s.id} s={s} items={d.items.filter((i) => i.sourceId === s.id)} />
                  ))}
                </ul>
              </Section>
            ))}
        </>
      )}
    </Page>
  )
}

function SourceRow({ s, items }: { s: Source; items: KnowledgeItem[] }) {
  const unreviewed = items.filter((i) => i.review === 'unreviewed').length
  return (
    <li>
      <Link to={`/knowledge/source/${s.id}`} className="block rounded-2xl border border-line bg-white px-4 py-3.5 active:bg-sand">
        <div className="font-medium leading-snug">{s.title}</div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[14px] text-ink-3">
          <span>
            {s.author}
            {s.date ? ` · ${formatDate(s.date)}` : ''} · {items.length} item{items.length === 1 ? '' : 's'}
          </span>
          {s.completeness === 'excerpt' && <Badge>Excerpt</Badge>}
          {unreviewed > 0 && <Badge tone="warn">{unreviewed} to review</Badge>}
        </div>
      </Link>
    </li>
  )
}

function MissingList({ pointers }: { pointers: Source[] }) {
  if (!pointers.length) return <Empty title="Nothing marked missing">When you know material exists (a video, a call) but it is not in SurfLab, add it as “Not in SurfLab” so answers can name the gap.</Empty>
  return (
    <>
      <p className="mb-4 text-[15px] text-ink-2">SurfLab knows these exist but cannot read them. Briefings and coach answers say so when they would matter.</p>
      <ul className="space-y-2">
        {pointers.map((s) => (
          <li key={s.id}>
            <Link to={`/knowledge/source/${s.id}`} className="block rounded-2xl border border-warn/25 bg-white px-4 py-3.5">
              <div className="font-medium">{s.title}</div>
              <div className="text-[14px] text-ink-3">
                {s.author}
                {s.date ? ` · ${formatDate(s.date)}` : ''}
              </div>
              {s.missingNote && <p className="mt-1 text-[14px] text-warn">{s.missingNote}</p>}
            </Link>
          </li>
        ))}
      </ul>
    </>
  )
}

function ItemsOfKind({ kind }: { kind: EvidenceKind }) {
  const d = useData()
  const items = d.items.filter((i) => i.evidence === kind && i.review !== 'rejected')
  const sourceById = new Map(d.sources.map((s) => [s.id, s]))
  if (!items.length) return <Empty title={`No ${EVIDENCE_LABEL[kind].toLowerCase()} items`} />
  return (
    <ul className="space-y-3">
      {items.map((i) => (
        <li key={i.id}>
          <ItemCard item={i} source={sourceById.get(i.sourceId)} />
        </li>
      ))}
    </ul>
  )
}

// ---------- add a source ----------

export function AddSource() {
  const d = useData()
  const store = useStore()
  const toast = useToast()
  const nav = useNavigate()
  const fileRef = useRef<HTMLInputElement>(null)
  const [s, setS] = useState({
    title: '',
    author: '',
    authorRole: 'coach' as AuthorRole,
    kind: 'coaching_feedback' as SourceKind,
    date: '',
    origin: '',
    completeness: 'complete' as Completeness,
    missingNote: '',
    text: '',
  })
  const set = (patch: Partial<typeof s>) => setS((x) => ({ ...x, ...patch }))
  const authors = [...new Set(d.sources.map((x) => x.author))]
  const needsText = s.completeness !== 'pointer'
  const valid = s.title.trim() && s.author.trim() && (!needsText || s.text.trim())

  const onFile = async (f: File) => {
    try {
      const r = await importFile(f, store)
      if (r.kind === 'text') {
        set({ text: r.text, title: s.title || f.name.replace(/\.(txt|md)$/i, ''), origin: s.origin || `File: ${f.name}` })
        return
      }
      toast(describeImport(r), r.kind === 'error' ? 'error' : 'info')
      if (r.kind === 'analyzer') nav(`/knowledge/source/${r.sourceId}`)
      if (r.kind === 'backup') nav('/knowledge')
    } catch (e) {
      toast(`Import failed: ${e instanceof Error ? e.message : String(e)}`, 'error')
    }
  }

  const save = async () => {
    const now = nowISO()
    const src: Source = {
      id: newId('src'),
      kind: s.kind,
      title: s.title.trim(),
      author: s.author.trim(),
      authorRole: s.authorRole,
      date: s.date || undefined,
      origin: s.origin.trim() || 'Added by me',
      originalText: needsText ? s.text : '',
      completeness: s.completeness,
      missingNote: s.missingNote.trim() || undefined,
      tags: [],
      createdAt: now,
      updatedAt: now,
    }
    try {
      await store.put('sources', src)
      nav(`/knowledge/source/${src.id}${needsText ? '?extract=1' : ''}`, { replace: true })
    } catch (e) {
      toast(`Not saved: ${e instanceof Error ? e.message : String(e)}`, 'error')
    }
  }

  return (
    <Page title="Add source" back="/knowledge">
      <Button className="mb-6 w-full" onClick={() => fileRef.current?.click()}>
        <Upload size={18} /> Upload a file (.txt, .md, .json)
      </Button>
      <input ref={fileRef} type="file" accept=".txt,.md,.json,text/plain,text/markdown,application/json" className="hidden" onChange={(e) => e.target.files?.[0] && void onFile(e.target.files[0])} />

      <Field label="Who is it from?" hint="This decides how SurfLab treats it: a coach’s words, your own, or an AI’s (always unverified).">
        <Segmented
          label="Author role"
          value={s.authorRole}
          onChange={(v) => set({ authorRole: v, kind: v === 'ai' ? 'ai_analysis' : v === 'self' ? 'personal_note' : s.kind === 'ai_analysis' || s.kind === 'personal_note' ? 'coaching_feedback' : s.kind })}
          options={[
            { value: 'coach', label: 'Coach' },
            { value: 'self', label: 'Me' },
            { value: 'ai', label: 'AI' },
            { value: 'reference', label: 'Reference' },
          ]}
        />
      </Field>
      <Field label="Author" htmlFor="author">
        <TextInput id="author" list="authors" placeholder={s.authorRole === 'self' ? 'Me' : 'Name'} value={s.author} onChange={(e) => set({ author: e.target.value })} />
        <datalist id="authors">
          {authors.map((a) => (
            <option key={a} value={a} />
          ))}
        </datalist>
      </Field>
      <Field label="Title" htmlFor="title">
        <TextInput id="title" placeholder="e.g. Feedback after the October session" value={s.title} onChange={(e) => set({ title: e.target.value })} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Type" htmlFor="kind">
          <Select id="kind" value={s.kind} onChange={(v) => set({ kind: v as SourceKind })} options={KIND_OPTIONS} />
        </Field>
        <Field label="Date of the original" htmlFor="date">
          <TextInput id="date" type="date" value={s.date} onChange={(e) => set({ date: e.target.value })} />
        </Field>
      </div>
      <Field label="Where it came from" htmlFor="origin">
        <TextInput id="origin" placeholder="e.g. Email, WhatsApp, my notes app" value={s.origin} onChange={(e) => set({ origin: e.target.value })} />
      </Field>
      <Field label="Is the content here?">
        <Segmented
          label="Completeness"
          value={s.completeness}
          onChange={(v) => set({ completeness: v })}
          options={[
            { value: 'complete', label: 'All of it' },
            { value: 'excerpt', label: 'Part' },
            { value: 'pointer', label: 'Not here' },
          ]}
        />
      </Field>
      {s.completeness !== 'complete' && (
        <Field label={s.completeness === 'pointer' ? 'What is it and where is it?' : 'What is missing?'} htmlFor="missing">
          <TextInput id="missing" placeholder="e.g. 20-minute video call, recording on my laptop" value={s.missingNote} onChange={(e) => set({ missingNote: e.target.value })} />
        </Field>
      )}
      {needsText && (
        <Field label="Text, exactly as written" htmlFor="text" hint="Paste the original. It is stored unchanged; items you extract link back to it.">
          <TextArea id="text" minRows={8} value={s.text} onChange={(e) => set({ text: e.target.value })} placeholder="Paste or dictate the original text" />
        </Field>
      )}
      <Button variant="primary" size="lg" className="w-full" disabled={!valid} onClick={() => void save()}>
        Save source
      </Button>
    </Page>
  )
}

// ---------- source detail ----------

export function SourceDetail() {
  const { id = '' } = useParams()
  const d = useData()
  const store = useStore()
  const write = useSafeWrite()
  const toast = useToast()
  const nav = useNavigate()
  const loc = useLocation()
  const [params, setParams] = useSearchParams()
  const { ctx: ai } = useAi()
  const s = d.sources.find((x) => x.id === id)
  const items = d.items.filter((i) => i.sourceId === id)
  const [drafts, setDrafts] = useState<(ItemDraft & { keep: boolean })[] | null>(null)
  const [draftEngine, setDraftEngine] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState<KnowledgeItem | null>(null)
  const [manual, setManual] = useState<string | null>(null)
  const [filling, setFilling] = useState<string | null>(null)
  const [selection, setSelection] = useState('')
  const [showAll, setShowAll] = useState(false)
  const textRef = useRef<HTMLDivElement>(null)
  const highlight = loc.hash.slice(1)

  useEffect(() => {
    if (highlight) document.getElementById(highlight)?.scrollIntoView({ block: 'center' })
  }, [highlight])

  useEffect(() => {
    const onSel = () => {
      const sel = document.getSelection()
      if (!sel || sel.isCollapsed || !textRef.current) return setSelection('')
      const node = sel.anchorNode
      setSelection(node && textRef.current.contains(node) ? sel.toString().trim() : '')
    }
    document.addEventListener('selectionchange', onSel)
    return () => document.removeEventListener('selectionchange', onSel)
  }, [])

  const extract = async () => {
    if (!s) return
    setBusy(true)
    const r = await extractItems(s, d.skills, ai)
    const existing = new Set(items.map((i) => i.text.toLowerCase()))
    setDrafts(r.value.filter((x) => !existing.has(x.text.toLowerCase())).map((x) => ({ ...x, keep: true })))
    setDraftEngine(r.engine)
    if (r.notice) toast(r.notice)
    setBusy(false)
  }

  useEffect(() => {
    if (params.get('extract') && s && s.originalText.trim()) {
      setParams({}, { replace: true })
      void extract()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, s?.id])

  if (!s) return <Page title="Source not found" back="/knowledge">{null}</Page>

  const saveDrafts = async () => {
    const now = nowISO()
    const keep = (drafts ?? []).filter((x) => x.keep).map(({ keep: _k, ...x }) => ({ ...x, id: newId('itm'), createdAt: now, updatedAt: now }))
    // On a failed write keep the sheet open, so the reviewed drafts are not lost.
    if (keep.length && !(await write(() => store.put('items', keep), `${keep.length} item${keep.length === 1 ? '' : 's'} added. Review them below.`))) return
    setDrafts(null)
  }

  const addItem = async (text: string, extractedBy: KnowledgeItem['extractedBy']) => {
    const now = nowISO()
    const it: KnowledgeItem = {
      id: newId('itm'),
      sourceId: s.id,
      text: text.trim(),
      evidence: capEvidence(s.authorRole, s.authorRole === 'coach' ? 'coach' : s.authorRole === 'self' ? 'self_report' : s.authorRole === 'ai' ? 'ai' : 'reference'),
      verbatim: containsVerbatim(s.originalText, text),
      skillIds: [],
      review: 'confirmed',
      extractedBy,
      createdAt: now,
      updatedAt: now,
    }
    await write(() => store.put('items', it), 'Item added. Tag its skills so briefings can use it.')
    setEditing(it)
  }

  const long = s.originalText.length > 1600

  return (
    <Page title={s.title} kicker={`${ROLE_LABEL[s.authorRole]} · ${s.author}${s.date ? ' · ' + formatDate(s.date) : ''}`} back="/knowledge">
      <div className="mb-5 flex flex-wrap items-center gap-2 text-[14px] text-ink-3">
        <Badge tone={s.completeness === 'pointer' ? 'warn' : 'neutral'}>{COMPLETENESS_LABEL[s.completeness]}</Badge>
        <span>{s.origin}</span>
      </div>
      {s.missingNote && (
        <div className="mb-5">
          <Notice tone="warn">{s.missingNote}</Notice>
        </div>
      )}
      {s.authorRole === 'ai' && (
        <div className="mb-5">
          <Notice tone="warn" title="AI interpretation">
            Treat everything here as a hypothesis until a coach, your own experience or a tagged video moment supports it.
          </Notice>
        </div>
      )}

      {s.completeness === 'pointer' && !s.originalText ? (
        <Section title="Content">
          <Empty title="Not in SurfLab yet" action={<Button variant="primary" onClick={() => setFilling('')}>Add the content</Button>}>
            Watch, listen or find it, then paste the text or your notes here.
          </Empty>
        </Section>
      ) : (
        <Section title="Original" aside={<span className="text-[13px] text-ink-3">Select text to quote it</span>}>
          <Card>
            <div ref={textRef} className={`text-[17px] leading-[1.6] whitespace-pre-wrap ${long && !showAll ? 'max-h-[420px] overflow-hidden [mask-image:linear-gradient(to_bottom,black_80%,transparent)]' : ''}`}>
              {s.originalText}
            </div>
            {long && (
              <button className="mt-2 text-[15px] font-medium text-sea" onClick={() => setShowAll((x) => !x)}>
                {showAll ? 'Show less' : 'Show all'}
              </button>
            )}
          </Card>
          {selection && (
            <div className="fixed inset-x-0 bottom-[calc(70px+env(safe-area-inset-bottom))] z-30 flex justify-center px-4">
              <Button variant="primary" className="shadow-lg" onMouseDown={(e) => e.preventDefault()} onClick={() => void addItem(selection, 'manual').then(() => setSelection(''))}>
                <Quote size={17} /> Save selection as item
              </Button>
            </div>
          )}
        </Section>
      )}

      <Section
        title={`Items (${items.length})`}
        aside={
          s.originalText.trim() ? (
            <div className="flex gap-1">
              <Button size="sm" variant="ghost" onClick={() => setManual('')}>
                <Plus size={16} /> Add
              </Button>
              <Button size="sm" variant="quiet" disabled={busy} onClick={() => void extract()}>
                <Sparkles size={16} /> {busy ? 'Reading…' : 'Extract'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {items.length === 0 ? (
          <p className="text-[15px] text-ink-3">No items yet. Extract them, select a passage above, or add one by hand.</p>
        ) : (
          <ul className="space-y-3">
            {items.map((i) => (
              <li key={i.id}>
                <ItemCard
                  item={i}
                  showSource={false}
                  highlight={i.id === highlight}
                  actions={
                    <>
                      {i.skillIds.length > 0 ? (
                        <div className="flex w-full flex-wrap gap-1.5">
                          {i.skillIds.map((sid) => (
                            <Link key={sid} to={`/progress/skill/${sid}`} className="inline-flex h-8 items-center rounded-full bg-sand px-3 text-[13px] text-ink-2">
                              {d.skills.find((k) => k.id === sid)?.name ?? sid}
                            </Link>
                          ))}
                        </div>
                      ) : (
                        <div className="w-full text-[13px] text-warn">No skill tagged: briefings can’t use it yet.</div>
                      )}
                      <div className="-mb-1 flex w-full justify-end gap-1">
                      {i.review !== 'confirmed' && (
                        <Button size="sm" variant="quiet" onClick={() => void write(() => store.update('items', i.id, { review: 'confirmed' }))}>
                          Confirm
                        </Button>
                      )}
                      {i.review !== 'rejected' && (
                        <Button size="sm" variant="ghost" onClick={() => void write(() => store.update('items', i.id, { review: 'rejected' }))}>
                          Reject
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" onClick={() => setEditing(i)}>
                        Edit
                      </Button>
                      </div>
                    </>
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Button
        variant="danger"
        onClick={() => {
          if (!confirm(`Delete “${s.title}” and its ${items.length} items?`)) return
          void write(async () => {
            for (const i of items) await store.remove('items', i.id)
            await store.remove('sources', s.id)
          }, 'Source deleted.').then(() => nav('/knowledge'))
        }}
      >
        <Trash2 size={17} /> Delete source
      </Button>

      <Sheet open={drafts !== null} onClose={() => setDrafts(null)} title="Review extracted items">
        <div className="mb-4 flex items-center gap-2 text-[14px] text-ink-3">
          <EngineTag engine={draftEngine} />
          <span>Untick anything wrong. Nothing is saved until you do.</span>
        </div>
        {drafts?.length === 0 && <p className="text-ink-3">Nothing new found. Select a passage instead, or add an item by hand.</p>}
        <ul className="space-y-3">
          {drafts?.map((x, i) => (
            <li key={i}>
              <label className={`flex gap-3 rounded-2xl border p-3 ${x.keep ? 'border-sea bg-white' : 'border-line bg-sand opacity-70'}`}>
                <input type="checkbox" className="mt-1 h-5 w-5 accent-[#123f52]" checked={x.keep} onChange={(e) => setDrafts((all) => all!.map((y, j) => (j === i ? { ...y, keep: e.target.checked } : y)))} />
                <span className="flex-1">
                  <span className="mb-1 flex flex-wrap gap-1.5">
                    <EvidenceBadge kind={x.evidence} verbatim={x.verbatim} attributedTo={x.attributedTo} />
                    {!x.verbatim && <Badge>Paraphrase</Badge>}
                  </span>
                  <span className="block text-[16px]">{x.text}</span>
                  {x.skillIds.length > 0 && <span className="mt-1 block text-[13px] text-ink-3">{x.skillIds.map((sid) => d.skills.find((k) => k.id === sid)?.name).join(', ')}</span>}
                </span>
              </label>
            </li>
          ))}
        </ul>
        {!!drafts?.length && (
          <Button variant="primary" size="lg" className="mt-5 w-full" onClick={() => void saveDrafts()}>
            Save {drafts.filter((x) => x.keep).length} items
          </Button>
        )}
      </Sheet>

      <Sheet open={manual !== null} onClose={() => setManual(null)} title="Add an item">
        <Field label="Text" hint="If it matches the original word for word, it is marked as a quote.">
          <TextArea minRows={3} value={manual ?? ''} onChange={(e) => setManual(e.target.value)} />
        </Field>
        <Button
          variant="primary"
          size="lg"
          className="w-full"
          disabled={!manual?.trim()}
          onClick={() => {
            void addItem(manual!, 'manual')
            setManual(null)
          }}
        >
          Add item
        </Button>
      </Sheet>

      <Sheet open={filling !== null} onClose={() => setFilling(null)} title="Add the content">
        <Field label="Text or your notes" hint="If these are your notes on a coach’s video, they are your report, not the coach’s words.">
          <TextArea minRows={8} value={filling ?? ''} onChange={(e) => setFilling(e.target.value)} />
        </Field>
        <Button
          variant="primary"
          size="lg"
          className="w-full"
          disabled={!filling?.trim()}
          onClick={() => {
            void write(() => store.update('sources', s.id, { originalText: filling!, completeness: 'excerpt' }), 'Content added.')
            setFilling(null)
          }}
        >
          Save
        </Button>
      </Sheet>

      {editing && <ItemEditor item={editing} source={s} onClose={() => setEditing(null)} />}
    </Page>
  )
}

function ItemEditor({ item, source, onClose }: { item: KnowledgeItem; source: Source; onClose: () => void }) {
  const d = useData()
  const store = useStore()
  const write = useSafeWrite()
  const [x, setX] = useState(item)
  const allowed = EVIDENCE_KINDS.filter((k) => k !== 'visual' && capEvidence(source.authorRole, k) === k)
  return (
    <Sheet open onClose={onClose} title="Edit item">
      <Field label="Text" hint={x.verbatim ? 'Currently a word-for-word quote.' : 'Not word for word: shown as a paraphrase.'}>
        <TextArea minRows={3} value={x.text} onChange={(e) => setX({ ...x, text: e.target.value, verbatim: containsVerbatim(source.originalText, e.target.value) })} />
      </Field>
      <Field label="Kind of evidence" hint={source.authorRole === 'ai' ? 'Items from an AI source stay AI.' : 'Visual evidence comes from tagging a video moment, not from text.'}>
        <div className="flex flex-wrap gap-2">
          {allowed.map((k) => (
            <Chip key={k} selected={x.evidence === k} onClick={() => setX({ ...x, evidence: k })}>
              {EVIDENCE_LABEL[k]}
            </Chip>
          ))}
        </div>
      </Field>
      {x.evidence === 'self_report' && (
        <Field label="Recollection of (optional)" hint="If this is your memory of what someone said. It stays your report, never their quote.">
          <TextInput value={x.attributedTo ?? ''} onChange={(e) => setX({ ...x, attributedTo: e.target.value || undefined })} />
        </Field>
      )}
      <Field label="Skills">
        <SkillPicker d={d} value={x.skillIds} onChange={(skillIds) => setX({ ...x, skillIds })} />
      </Field>
      <Field label="Note (optional)">
        <TextInput value={x.note ?? ''} onChange={(e) => setX({ ...x, note: e.target.value || undefined })} />
      </Field>
      <div className="flex gap-2">
        <Button
          variant="primary"
          size="lg"
          className="flex-1"
          disabled={!x.text.trim()}
          onClick={() => {
            void write(() => store.put('items', { ...x, text: x.text.trim(), review: x.review === 'unreviewed' ? 'confirmed' : x.review }), 'Saved.')
            onClose()
          }}
        >
          Save
        </Button>
        <Button
          variant="danger"
          size="lg"
          onClick={() => {
            if (!confirm('Delete this item?')) return
            void write(() => store.remove('items', x.id))
            onClose()
          }}
        >
          Delete
        </Button>
      </div>
    </Sheet>
  )
}
