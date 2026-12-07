import { ArrowRight, Pencil, Trash2, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { structureSession } from '../data/ai'
import { useAi, useData, useSafeWrite, useStore, useToast } from '../data/AppData'
import { emptyStructured, structuredCount } from '../domain/structurer'
import type { Outcome, Session, StructuredSession, SurfContext } from '../domain/types'
import { OUTCOME_LABEL } from '../domain/types'
import { clip, formatDate, newId, nowISO, todayISODate } from '../domain/util'
import { Badge, Button, Card, Chip, Empty, EngineTag, Field, IconButton, LinkButton, Notice, Page, Section, Segmented, Sheet, TextArea, TextInput } from '../ui/kit'
import { ContextEditor, contextSummary, useLocalState } from '../ui/records'
import { todaysBriefing } from './Today'

type ListKey = Exclude<keyof StructuredSession, 'summary' | 'skillMentions' | 'objectiveOutcomes'>
export const STRUCT_LABEL: Record<ListKey, string> = {
  workedOn: 'Worked on',
  happened: 'What happened',
  feltDifferent: 'Felt different',
  worked: 'Worked',
  didntWork: 'Didn’t work',
  discoveries: 'Discoveries',
  questions: 'Open questions',
  hypotheses: 'Hypotheses (unverified)',
  improvements: 'To try next',
  equipment: 'Equipment',
  conditions: 'Conditions',
  reviewMoments: 'Worth reviewing on video',
}
const LIST_KEYS = Object.keys(STRUCT_LABEL) as ListKey[]

export function LogScreen() {
  const d = useData()
  const store = useStore()
  const nav = useNavigate()
  const toast = useToast()
  const { ctx: ai } = useAi()
  const today = todayISODate()
  const briefing = todaysBriefing(d.briefings)
  const [todayCtx] = useLocalState<SurfContext | null>(`surflab.context.${today}`, null)
  const [draft, setDraft] = useLocalState<string>('surflab.draft', '')
  const [date, setDate] = useState(today)
  const [context, setContext] = useState<SurfContext>(briefing?.context ?? todayCtx ?? {})
  const [focus, setFocus] = useState<string[]>(briefing?.objectiveId ? [briefing.objectiveId] : [])
  const [editingCtx, setEditingCtx] = useState(false)
  const [busy, setBusy] = useState<false | 'saving' | 'structuring'>(false)
  const active = d.objectives.filter((o) => o.status === 'active')

  const save = async () => {
    const text = draft
    if (!text.trim()) return
    setBusy('saving')
    const now = nowISO()
    const session: Session = {
      id: newId('ses'),
      date,
      ...context,
      originalText: text,
      addenda: [],
      focusObjectiveIds: focus,
      briefingId: briefing?.id,
      structureReviewed: false,
      createdAt: now,
      updatedAt: now,
    }
    try {
      await store.put('sessions', session)
    } catch (e) {
      setBusy(false)
      toast(`Not saved: ${e instanceof Error ? e.message : String(e)}. Your text is still here.`, 'error')
      return
    }
    setDraft('')
    setBusy('structuring')
    const r = await structureSession({ text, date, context, skills: d.skills, objectives: d.objectives, focusObjectiveIds: focus }, ai)
    try {
      await store.update('sessions', session.id, { structured: r.value, structuredBy: r.engine === 'ai' ? `ai:${ai.status?.model ?? ''}` : 'rules', structuredAt: nowISO() })
    } catch {
      toast('Saved your entry, but could not save its structure. Open it to try again.', 'error')
    }
    if (r.notice) toast(r.notice)
    setBusy(false)
    nav(`/sessions/${session.id}`)
  }

  return (
    <Page title="Log session" kicker={formatDate(date)}>
      <button onClick={() => setEditingCtx(true)} className="mb-4 flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl bg-sand px-4 py-2 text-left">
        <span className={context.location || context.direction ? 'text-ink' : 'text-ink-3'}>{contextSummary(context)}</span>
        <Pencil size={17} className="shrink-0 text-ink-3" />
      </button>

      {active.length > 0 && (
        <div className="mb-4">
          <div className="mb-2 text-[14px] font-semibold text-ink-2">Focus today</div>
          <div className="flex flex-wrap gap-2">
            {active.map((o) => (
              <Chip key={o.id} selected={focus.includes(o.id)} onClick={() => setFocus((f) => (f.includes(o.id) ? f.filter((x) => x !== o.id) : [...f, o.id]))}>
                {clip(o.title, 42)}
              </Chip>
            ))}
          </div>
        </div>
      )}

      <label htmlFor="entry" className="sr-only">
        Session entry
      </label>
      <TextArea
        id="entry"
        minRows={9}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder="Dictate or type anything, in any order: what you worked on, what happened, how it felt, what worked, what didn’t, questions, ideas to test…"
        className="min-h-[300px] text-[18px]"
        autoCapitalize="sentences"
      />
      <div className="mt-2 flex items-center justify-between text-[13px] text-ink-3">
        <span>{draft ? 'Draft kept on this device' : 'Your words are saved exactly as written.'}</span>
        <span>{draft.trim() ? `${draft.trim().split(/\s+/).length} words` : ''}</span>
      </div>

      <Button variant="primary" size="lg" className="mt-5 w-full" disabled={!draft.trim() || !!busy} onClick={() => void save()}>
        {busy === 'saving' ? 'Saving…' : busy === 'structuring' ? 'Structuring…' : 'Save session'}
      </Button>
      <details className="mt-3 text-[14px] text-ink-3">
        <summary className="cursor-pointer">Date: {formatDate(date)}</summary>
        <TextInput type="date" aria-label="Session date" className="mt-2" value={date} max={today} onChange={(e) => setDate(e.target.value || today)} />
      </details>

      <Link to="/sessions" className="mt-8 flex items-center justify-between rounded-2xl border border-line bg-white px-4 py-3.5">
        <span className="font-medium">All sessions ({d.sessions.length})</span>
        <ArrowRight size={18} className="text-ink-3" />
      </Link>

      <Sheet open={editingCtx} onClose={() => setEditingCtx(false)} title="Session details">
        <ContextEditor value={context} d={d} onChange={setContext} onDone={() => setEditingCtx(false)} />
      </Sheet>
    </Page>
  )
}

export function SessionList() {
  const d = useData()
  const [q, setQ] = useState('')
  const list = useMemo(() => {
    const t = q.trim().toLowerCase()
    return t ? d.sessions.filter((s) => (s.originalText + ' ' + (s.location ?? '') + ' ' + (s.structured?.summary ?? '')).toLowerCase().includes(t)) : d.sessions
  }, [d.sessions, q])
  return (
    <Page title="Sessions" back="/log">
      <TextInput type="search" aria-label="Search sessions" placeholder="Search your sessions" value={q} onChange={(e) => setQ(e.target.value)} className="mb-5" />
      {list.length === 0 ? (
        <Empty title={d.sessions.length ? 'No matches' : 'No sessions yet'} action={!d.sessions.length && <LinkButton to="/log" variant="primary">Log one</LinkButton>}>
          {d.sessions.length ? undefined : 'Each session you log is kept exactly as you wrote it.'}
        </Empty>
      ) : (
        <ul className="space-y-2">
          {list.map((s) => (
            <li key={s.id}>
              <Link to={`/sessions/${s.id}`} className="block rounded-2xl border border-line bg-white px-4 py-3.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-medium">{formatDate(s.date)}</span>
                  <span className="truncate text-[13px] text-ink-3">{[s.location, s.board].filter(Boolean).join(' · ')}</span>
                </div>
                <p className="mt-0.5 line-clamp-2 text-[15px] text-ink-2">{s.structured?.summary || s.originalText}</p>
                {!s.structureReviewed && s.structured && <span className="mt-1 inline-block text-[12px] font-semibold text-warn">Interpretation not reviewed</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Page>
  )
}

export function SessionDetail() {
  const { id = '' } = useParams()
  const d = useData()
  const store = useStore()
  const write = useSafeWrite()
  const toast = useToast()
  const nav = useNavigate()
  const { ctx: ai } = useAi()
  const s = d.sessions.find((x) => x.id === id)
  const [editing, setEditing] = useState(false)
  const [addendum, setAddendum] = useState('')
  const [busy, setBusy] = useState(false)
  const [addFocus, setAddFocus] = useState(false)
  if (!s) return <Page title="Session not found" back="/sessions">{null}</Page>

  const st = s.structured ?? emptyStructured()
  const setStructured = (patch: Partial<StructuredSession>) => write(() => store.update('sessions', s.id, { structured: { ...st, ...patch } }))
  const focusObjectives = s.focusObjectiveIds.map((oid) => d.objectives.find((o) => o.id === oid)).filter(Boolean) as typeof d.objectives
  const skillName = (sid: string) => d.skills.find((k) => k.id === sid)?.name ?? sid

  const setOutcome = (objectiveId: string, outcome: Outcome) => {
    const rest = st.objectiveOutcomes.filter((o) => o.objectiveId !== objectiveId)
    const prev = st.objectiveOutcomes.find((o) => o.objectiveId === objectiveId)
    void setStructured({ objectiveOutcomes: [...rest, { objectiveId, outcome, evidence: prev?.evidence && prev.outcome === outcome ? prev.evidence : 'Set by me' }] })
  }

  const restructure = async () => {
    setBusy(true)
    const text = [s.originalText, ...s.addenda.map((a) => a.text)].join('\n\n')
    const r = await structureSession({ text, date: s.date, context: s, skills: d.skills, objectives: d.objectives, focusObjectiveIds: s.focusObjectiveIds }, ai)
    await write(() => store.update('sessions', s.id, { structured: r.value, structuredBy: r.engine === 'ai' ? `ai:${ai.status?.model ?? ''}` : 'rules', structuredAt: nowISO(), structureReviewed: false }))
    if (r.notice) toast(r.notice)
    setBusy(false)
  }

  return (
    <Page title={formatDate(s.date)} kicker={contextSummary(s, 'Session')} back="/sessions">
      <Section title="Original entry" aside={<span className="text-[13px] text-ink-3">Kept exactly as written</span>}>
        <Card className="bg-white">
          <p className="text-[17px] leading-[1.6] whitespace-pre-wrap" data-testid="original-text">
            {s.originalText}
          </p>
          {s.addenda.map((a, i) => (
            <div key={i} className="mt-4 border-t border-line pt-3">
              <div className="text-[12px] font-semibold text-ink-3 uppercase">Added {formatDate(a.at)}</div>
              <p className="whitespace-pre-wrap">{a.text}</p>
            </div>
          ))}
        </Card>
        <div className="mt-3 flex gap-2">
          <TextInput aria-label="Add to this entry" placeholder="Add something you remembered…" value={addendum} onChange={(e) => setAddendum(e.target.value)} />
          <Button
            disabled={!addendum.trim()}
            onClick={() => {
              void write(() => store.update('sessions', s.id, { addenda: [...s.addenda, { at: nowISO(), text: addendum.trim() }] }), 'Added.')
              setAddendum('')
            }}
          >
            Add
          </Button>
        </div>
      </Section>

      <Section
        title="Objectives"
        aside={
          <button className="text-[14px] font-medium text-sea" onClick={() => setAddFocus(true)}>
            Change
          </button>
        }
      >
        {focusObjectives.length === 0 ? (
          <p className="text-[15px] text-ink-3">No objective was in focus. Add one to record how it went.</p>
        ) : (
          <div className="space-y-3">
            {focusObjectives.map((o) => {
              const out = st.objectiveOutcomes.find((x) => x.objectiveId === o.id)
              return (
                <Card key={o.id} className="p-4">
                  <Link to={`/progress/objective/${o.id}`} className="font-medium">
                    {o.title}
                  </Link>
                  <div className="mt-3">
                    <Segmented
                      label={`Outcome for ${o.title}`}
                      value={out?.outcome}
                      onChange={(v) => setOutcome(o.id, v)}
                      options={(['worked', 'partly', 'didnt', 'not_tried'] as Outcome[]).map((v) => ({ value: v, label: OUTCOME_LABEL[v] }))}
                    />
                  </div>
                  {out?.evidence && out.evidence !== 'Set by me' && (
                    <p className="mt-2 text-[14px] text-ink-3">
                      From your entry: &ldquo;{clip(out.evidence, 160)}&rdquo;
                    </p>
                  )}
                  {!out && <p className="mt-2 text-[14px] text-ink-3">Not recorded. Your entry did not say clearly.</p>}
                </Card>
              )
            })}
          </div>
        )}
      </Section>

      <Section
        title="Interpretation"
        aside={
          <div className="flex items-center gap-1.5">
            <EngineTag engine={s.structuredBy} />
            {s.structureReviewed ? <Badge tone="good">Reviewed</Badge> : s.structured ? <Badge tone="warn">Check it</Badge> : null}
          </div>
        }
      >
        {!s.structured ? (
          <Notice tone="warn" title="Not structured yet" action={<Button size="sm" onClick={() => void restructure()} disabled={busy}>Structure now</Button>} />
        ) : editing ? (
          <StructureEditor st={st} onCancel={() => setEditing(false)} onSave={(next) => void setStructured(next).then(() => setEditing(false))} />
        ) : (
          <>
            {st.summary && <p className="mb-4 font-serif text-[19px] leading-snug">{st.summary}</p>}
            {structuredCount(st) === 0 && <p className="text-[15px] text-ink-3">Nothing could be pulled out of this entry. The original is all there is, and that’s fine.</p>}
            <div className="space-y-4">
              {LIST_KEYS.filter((k) => st[k].length).map((k) => (
                <div key={k}>
                  <h3 className="mb-1 text-[14px] font-semibold text-ink-2">{STRUCT_LABEL[k]}</h3>
                  <ul className="space-y-1">
                    {st[k].map((line, i) => (
                      <li key={i} className="group flex items-start gap-2">
                        <span className="mt-[11px] h-1.5 w-1.5 shrink-0 rounded-full bg-line" />
                        <span className="flex-1 py-0.5">{line}</span>
                        <IconButton label={`Remove "${clip(line, 30)}"`} className="h-8 w-8 text-ink-3" onClick={() => void setStructured({ [k]: st[k].filter((_, j) => j !== i) } as Partial<StructuredSession>)}>
                          <X size={16} />
                        </IconButton>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            {st.skillMentions.length > 0 && (
              <div className="mt-5">
                <h3 className="mb-2 text-[14px] font-semibold text-ink-2">Skills mentioned</h3>
                <div className="flex flex-wrap gap-1.5">
                  {st.skillMentions.map((m) => (
                    <span key={m.skillId} className="inline-flex items-center gap-1 rounded-full border border-line bg-white py-1 pr-1 pl-3 text-[14px]">
                      <Link to={`/progress/skill/${m.skillId}`}>{skillName(m.skillId)}</Link>
                      {m.signal === 'positive' && <span className="text-good" title="Went well" aria-label="went well">↑</span>}
                      {m.signal === 'negative' && <span className="text-danger" title="Struggled" aria-label="struggled">↓</span>}
                      <IconButton label={`Remove ${skillName(m.skillId)}`} className="h-7 w-7" onClick={() => void setStructured({ skillMentions: st.skillMentions.filter((x) => x.skillId !== m.skillId) })}>
                        <X size={14} />
                      </IconButton>
                    </span>
                  ))}
                </div>
              </div>
            )}
            <div className="mt-6 flex flex-wrap gap-2">
              {!s.structureReviewed && (
                <Button variant="primary" onClick={() => void write(() => store.update('sessions', s.id, { structureReviewed: true }), 'Marked as reviewed.')}>
                  Looks right
                </Button>
              )}
              <Button onClick={() => setEditing(true)}>Edit</Button>
              <Button variant="ghost" disabled={busy} onClick={() => void restructure()}>
                {busy ? 'Structuring…' : 'Structure again'}
              </Button>
            </div>
          </>
        )}
      </Section>

      <Button
        variant="danger"
        className="mt-4"
        onClick={() => {
          if (!confirm('Delete this session? This cannot be undone from the app.')) return
          void write(() => store.remove('sessions', s.id), 'Session deleted.').then(() => nav('/sessions'))
        }}
      >
        <Trash2 size={17} /> Delete session
      </Button>

      <Sheet open={addFocus} onClose={() => setAddFocus(false)} title="Objectives in focus">
        <div className="flex flex-wrap gap-2">
          {d.objectives
            .filter((o) => o.status === 'active' || s.focusObjectiveIds.includes(o.id))
            .map((o) => (
              <Chip
                key={o.id}
                selected={s.focusObjectiveIds.includes(o.id)}
                onClick={() =>
                  void write(() =>
                    store.update('sessions', s.id, {
                      focusObjectiveIds: s.focusObjectiveIds.includes(o.id) ? s.focusObjectiveIds.filter((x) => x !== o.id) : [...s.focusObjectiveIds, o.id],
                    }),
                  )
                }
              >
                {clip(o.title, 44)}
              </Chip>
            ))}
        </div>
        <Button variant="primary" size="lg" className="mt-6 w-full" onClick={() => setAddFocus(false)}>
          Done
        </Button>
      </Sheet>
    </Page>
  )
}

function StructureEditor({ st, onSave, onCancel }: { st: StructuredSession; onSave: (s: StructuredSession) => void; onCancel: () => void }) {
  const [summary, setSummary] = useState(st.summary)
  const [lists, setLists] = useState<Record<ListKey, string>>(() => Object.fromEntries(LIST_KEYS.map((k) => [k, st[k].join('\n')])) as Record<ListKey, string>)
  return (
    <div>
      <Field label="Summary">
        <TextArea minRows={2} value={summary} onChange={(e) => setSummary(e.target.value)} />
      </Field>
      {LIST_KEYS.map((k) => (
        <Field key={k} label={STRUCT_LABEL[k]} hint={k === 'workedOn' ? 'One item per line.' : undefined}>
          <TextArea minRows={1} value={lists[k]} onChange={(e) => setLists((l) => ({ ...l, [k]: e.target.value }))} />
        </Field>
      ))}
      <div className="flex gap-2">
        <Button
          variant="primary"
          onClick={() =>
            onSave({
              ...st,
              summary: summary.trim(),
              ...(Object.fromEntries(LIST_KEYS.map((k) => [k, lists[k].split('\n').map((x) => x.trim()).filter(Boolean)])) as Record<ListKey, string[]>),
            })
          }
        >
          Save changes
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  )
}
