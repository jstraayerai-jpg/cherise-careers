import { ArrowRight, Film, History, Pin, Plus, Trash2, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { useData, useSafeWrite, useStore } from '../data/AppData'
import type { Store } from '../data/store'
import { outcomeHistory } from '../domain/briefing'
import { computeSuggestions, type Suggestion } from '../domain/evolution'
import { downstreamImpact, stateRank } from '../domain/graph'
import { matchSkills } from '../domain/text'
import type { Cue, Objective, ObjectiveStatus, RecordRef, Skill, SkillState } from '../domain/types'
import { OUTCOME_LABEL, PROGRESSION_STATES, SKILL_STATE_HINT, SKILL_STATE_LABEL } from '../domain/types'
import { clip, formatDate, newId, nowISO } from '../domain/util'
import { Badge, Button, Card, Chip, cx, Empty, Field, IconButton, LinkButton, Page, Section, Segmented, Select, Sheet, TextArea, TextInput } from '../ui/kit'
import { ItemCard, RefChip } from '../ui/records'

export async function changeSkillState(store: Store, skill: Skill, to: SkillState, reason: string, evidence: RecordRef[], by: 'me' | 'accepted-suggestion') {
  await store.update('skills', skill.id, {
    state: to,
    stateHistory: [...skill.stateHistory, { at: nowISO(), from: skill.state, to, reason, evidence, by }],
  })
}

/** Five quiet segments: where on the progression the skill sits. A state, not a score. */
function StateTrack({ state }: { state: SkillState }) {
  const r = stateRank(state)
  return (
    <span className="flex gap-0.5" aria-hidden>
      {PROGRESSION_STATES.map((_, i) => (
        <span key={i} className={cx('h-1.5 w-3 rounded-full', i < r ? 'bg-sea' : 'bg-line')} />
      ))}
    </span>
  )
}

function StatePill({ state }: { state: SkillState }) {
  return <span className={cx('text-[14px]', state === 'unassessed' ? 'text-ink-3' : 'font-medium text-sea-deep')}>{SKILL_STATE_LABEL[state]}</span>
}

const STATUS_LABEL: Record<ObjectiveStatus, string> = { proposed: 'Proposed', active: 'Active', paused: 'Paused', achieved: 'Achieved', retired: 'Retired' }

export function ProgressScreen() {
  const d = useData()
  const store = useStore()
  const write = useSafeWrite()
  const nav = useNavigate()
  const suggestions = useMemo(
    () => computeSuggestions({ objectives: d.objectives, sessions: d.sessions, skills: d.skills, dismissed: d.meta.settings.dismissedSuggestions }),
    [d],
  )
  const [showOther, setShowOther] = useState(false)
  const active = d.objectives.filter((o) => o.status === 'active')
  const proposed = d.objectives.filter((o) => o.status === 'proposed')
  const other = d.objectives.filter((o) => ['paused', 'achieved', 'retired'].includes(o.status))
  const skillName = (id: string) => d.skills.find((s) => s.id === id)?.name ?? id
  const momentCount = d.footage.reduce((n, f) => n + f.moments.length, 0)

  const dismiss = (s: Suggestion) => write(() => store.updateSettings({ dismissedSuggestions: [...d.meta.settings.dismissedSuggestions, s.key] }))
  const accept = async (s: Suggestion) => {
    const skill = s.skillId ? d.skills.find((k) => k.id === s.skillId) : undefined
    if (s.kind === 'advance_objective' && s.objectiveId) {
      await write(async () => {
        await store.update('objectives', s.objectiveId!, { status: 'achieved' })
        if (skill && s.toState) await changeSkillState(store, skill, s.toState, s.title, s.evidence, 'accepted-suggestion')
        await store.updateSettings({ dismissedSuggestions: [...d.meta.settings.dismissedSuggestions, s.key] })
      }, 'Marked achieved.')
    } else if (s.kind === 'raise_skill' && skill && s.toState) {
      await write(async () => {
        await changeSkillState(store, skill, s.toState!, s.title, s.evidence, 'accepted-suggestion')
        await store.updateSettings({ dismissedSuggestions: [...d.meta.settings.dismissedSuggestions, s.key] })
      }, `${skill.name}: ${SKILL_STATE_LABEL[s.toState]}.`)
    } else if (s.kind === 'stale_objective' && s.objectiveId) {
      await write(async () => {
        await store.update('objectives', s.objectiveId!, { status: 'paused' })
        await store.updateSettings({ dismissedSuggestions: [...d.meta.settings.dismissedSuggestions, s.key] })
      }, 'Objective paused.')
    } else if (s.kind === 'rethink_objective' && s.objectiveId) nav(`/progress/objective/${s.objectiveId}`)
    else if (s.kind === 'check_skill' && s.skillId) nav(`/progress/skill/${s.skillId}`)
  }
  const acceptLabel: Record<Suggestion['kind'], string> = {
    advance_objective: 'Mark achieved',
    raise_skill: 'Update map',
    stale_objective: 'Pause it',
    rethink_objective: 'Edit objective',
    check_skill: 'Open skill',
  }

  return (
    <Page title="Progress" kicker="Your skill map">
      {suggestions.length > 0 && (
        <Section title="From your sessions">
          <ul className="space-y-3">
            {suggestions.map((s) => (
              <li key={s.key}>
                <Card className="p-4">
                  <div className="font-medium leading-snug">{s.title}</div>
                  <p className="mt-1 text-[15px] text-ink-2">{s.detail}</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {s.evidence.slice(0, 4).map((r, i) => (
                      <RefChip key={i} r={r} d={d} />
                    ))}
                  </div>
                  <div className="mt-3 flex gap-2">
                    <Button size="sm" variant="primary" onClick={() => void accept(s)}>
                      {acceptLabel[s.kind]}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => void dismiss(s)}>
                      {s.kind === 'stale_objective' ? 'Keep it' : 'Not now'}
                    </Button>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section
        title="Objectives"
        aside={
          <Link to="/progress/objective/new" className="flex items-center gap-1 text-[15px] font-medium text-sea">
            <Plus size={16} /> New
          </Link>
        }
      >
        {active.length === 0 && proposed.length === 0 ? (
          <Empty title="No objectives yet" action={<LinkButton to="/progress/objective/new" variant="primary">Create one</LinkButton>}>
            An objective is one thing to work on, with up to three cues and a simple way to judge it.
          </Empty>
        ) : (
          <ul className="space-y-2">
            {[...active, ...proposed].map((o) => {
              const hist = outcomeHistory(o.id, d.sessions).slice(0, 4)
              return (
                <li key={o.id}>
                  <Link to={`/progress/objective/${o.id}`} className="block rounded-2xl border border-line bg-white px-4 py-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-medium leading-snug">{o.title}</span>
                      <span className="flex shrink-0 items-center gap-1">
                        {o.pinned && <Pin size={14} className="text-sea" />}
                        {o.status !== 'active' && <Badge tone="violet">{STATUS_LABEL[o.status]}</Badge>}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[14px] text-ink-3">
                      {skillName(o.skillId)}
                      {hist.length > 0 && ` · ${hist.map((h) => OUTCOME_LABEL[h.outcome].toLowerCase()).join(', ')}`}
                    </div>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
        {other.length > 0 && (
          <div className="mt-2">
            <Button size="sm" variant="ghost" onClick={() => setShowOther((x) => !x)}>
              {showOther ? 'Hide' : 'Show'} paused, achieved and retired ({other.length})
            </Button>
            {showOther && (
              <ul className="mt-2 space-y-2">
                {other.map((o) => (
                  <li key={o.id}>
                    <Link to={`/progress/objective/${o.id}`} className="flex items-center justify-between rounded-2xl border border-line bg-white px-4 py-3 text-ink-2">
                      <span>{o.title}</span>
                      <Badge>{STATUS_LABEL[o.status]}</Badge>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Section>

      <Section title="Skills" aside={<span className="text-[13px] text-ink-3">Tap to review or correct</span>}>
        <div className="space-y-5">
          {d.categories.map((c) => {
            const skills = d.skills.filter((s) => s.categoryId === c.id)
            if (!skills.length) return null
            return (
              <div key={c.id}>
                <h3 className="mb-1.5 font-serif text-[20px]">{c.name}</h3>
                <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
                  {skills.map((s) => (
                    <li key={s.id}>
                      <Link to={`/progress/skill/${s.id}`} className="flex min-h-14 items-center justify-between gap-3 px-4 py-2.5 active:bg-sand">
                        <span className="min-w-0">
                          <span className="block leading-snug">{s.name}</span>
                          <StatePill state={s.state} />
                        </span>
                        <StateTrack state={s.state} />
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )
          })}
        </div>
      </Section>

      <div className="space-y-2">
        <Link to="/footage" className="flex items-center justify-between rounded-2xl border border-line bg-white px-4 py-3.5">
          <span className="flex items-center gap-3">
            <Film size={20} className="text-sea" />
            <span>
              <span className="font-medium">Review footage</span>
              <span className="block text-[14px] text-ink-3">
                {d.footage.length} clip{d.footage.length === 1 ? '' : 's'} · {momentCount} tagged moment{momentCount === 1 ? '' : 's'}
              </span>
            </span>
          </span>
          <ArrowRight size={18} className="text-ink-3" />
        </Link>
        <Link to="/progress/history" className="flex items-center justify-between rounded-2xl border border-line bg-white px-4 py-3.5">
          <span className="flex items-center gap-3">
            <History size={20} className="text-sea" />
            <span className="font-medium">Progression history</span>
          </span>
          <ArrowRight size={18} className="text-ink-3" />
        </Link>
      </div>
    </Page>
  )
}

// ---------- skill detail ----------

export function SkillDetail() {
  const { id = '' } = useParams()
  const d = useData()
  const store = useStore()
  const write = useSafeWrite()
  const skill = d.skills.find((s) => s.id === id)
  const [changing, setChanging] = useState(false)
  const [to, setTo] = useState<SkillState>('attempting')
  const [reason, setReason] = useState('')
  const [notes, setNotes] = useState<string | null>(null)
  if (!skill) return <Page title="Skill not found" back="/progress">{null}</Page>

  const category = d.categories.find((c) => c.id === skill.categoryId)
  const prereqs = skill.prerequisites.map((p) => d.skills.find((s) => s.id === p)).filter(Boolean) as Skill[]
  const impact = downstreamImpact(skill.id, d.skills)
  const objectives = d.objectives.filter((o) => o.skillId === skill.id)
  const items = d.items.filter((i) => i.skillIds.includes(skill.id) && i.review !== 'rejected').sort((a, b) => (a.evidence === 'coach' ? -1 : 0) - (b.evidence === 'coach' ? -1 : 0))
  const sessions = d.sessions.filter((s) => s.structured?.skillMentions.some((m) => m.skillId === skill.id) || matchSkills(s.originalText, [skill]).length > 0).slice(0, 6)
  const moments = d.footage.flatMap((f) => f.moments.filter((m) => m.skillId === skill.id).map((m) => ({ f, m })))
  const sourceById = new Map(d.sources.map((s) => [s.id, s]))

  return (
    <Page title={skill.name} kicker={category?.name} back="/progress">
      <Card className="mb-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="font-serif text-[26px] leading-tight">{SKILL_STATE_LABEL[skill.state]}</div>
            <div className="text-[15px] text-ink-3">{SKILL_STATE_HINT[skill.state]}</div>
          </div>
          <StateTrack state={skill.state} />
        </div>
        <Button
          className="mt-4"
          onClick={() => {
            setTo(skill.state === 'unassessed' ? 'attempting' : skill.state)
            setReason('')
            setChanging(true)
          }}
        >
          Change state
        </Button>
        {skill.description && <p className="mt-4 text-[15px] text-ink-2">{skill.description}</p>}
      </Card>

      <Section title="How it connects">
        <div className="space-y-2 text-[15px]">
          {prereqs.length > 0 && (
            <div>
              <span className="text-ink-3">Builds on: </span>
              {prereqs.map((p, i) => (
                <span key={p.id}>
                  {i > 0 && ', '}
                  <Link to={`/progress/skill/${p.id}`} className="text-sea">
                    {p.name}
                  </Link>{' '}
                  <span className="text-ink-3">({SKILL_STATE_LABEL[p.state].toLowerCase()})</span>
                </span>
              ))}
            </div>
          )}
          <div>
            <span className="text-ink-3">Feeds: </span>
            {impact.count ? `${impact.count} skill${impact.count === 1 ? '' : 's'} still below Consistent (${impact.names.slice(0, 4).join(', ')}${impact.count > 4 ? '…' : ''})` : 'nothing still open'}
          </div>
        </div>
      </Section>

      <Section
        title="Objectives"
        aside={
          <Link to={`/progress/objective/new?skill=${skill.id}`} className="flex items-center gap-1 text-[15px] font-medium text-sea">
            <Plus size={16} /> New
          </Link>
        }
      >
        {objectives.length === 0 ? (
          <p className="text-[15px] text-ink-3">None yet.</p>
        ) : (
          <ul className="space-y-2">
            {objectives.map((o) => (
              <li key={o.id}>
                <Link to={`/progress/objective/${o.id}`} className="flex items-center justify-between rounded-2xl border border-line bg-white px-4 py-3">
                  <span>{o.title}</span>
                  <Badge tone={o.status === 'active' ? 'sea' : 'neutral'}>{STATUS_LABEL[o.status]}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={`Knowledge (${items.length})`}>
        {items.length === 0 ? (
          <p className="text-[15px] text-ink-3">No coaching or notes tagged with this skill. Tag items in Knowledge to connect them.</p>
        ) : (
          <ul className="space-y-3">
            {items.slice(0, 8).map((i) => (
              <li key={i.id}>
                <ItemCard item={i} source={sourceById.get(i.sourceId)} />
              </li>
            ))}
          </ul>
        )}
      </Section>

      {sessions.length > 0 && (
        <Section title="Recent sessions">
          <ul className="space-y-2">
            {sessions.map((s) => {
              const m = s.structured?.skillMentions.find((x) => x.skillId === skill.id)
              return (
                <li key={s.id}>
                  <Link to={`/sessions/${s.id}`} className="block rounded-2xl border border-line bg-white px-4 py-3">
                    <div className="flex justify-between gap-2">
                      <span className="font-medium">{formatDate(s.date)}</span>
                      {m && <span className={m.signal === 'positive' ? 'text-good' : m.signal === 'negative' ? 'text-danger' : 'text-ink-3'}>{m.signal === 'positive' ? 'went well' : m.signal === 'negative' ? 'struggled' : 'mentioned'}</span>}
                    </div>
                    <p className="line-clamp-2 text-[14px] text-ink-3">{m?.note || clip(s.originalText, 140)}</p>
                  </Link>
                </li>
              )
            })}
          </ul>
        </Section>
      )}

      <Section title="On video">
        {moments.length === 0 ? (
          <p className="text-[15px] text-ink-3">No tagged moments yet.</p>
        ) : (
          <LinkButton to={`/footage/compare?skill=${skill.id}`}>
            Compare {moments.length} moment{moments.length === 1 ? '' : 's'}
          </LinkButton>
        )}
      </Section>

      <Section title="Notes">
        {notes === null ? (
          <button className="w-full rounded-2xl border border-dashed border-line px-4 py-3 text-left text-[15px] text-ink-2" onClick={() => setNotes(skill.notes ?? '')}>
            {skill.notes || 'Add your own notes on this skill'}
          </button>
        ) : (
          <>
            <TextArea minRows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
            <Button
              className="mt-2"
              variant="primary"
              onClick={() => {
                void write(() => store.update('skills', skill.id, { notes: notes.trim() || undefined }), 'Saved.')
                setNotes(null)
              }}
            >
              Save notes
            </Button>
          </>
        )}
      </Section>

      {skill.stateHistory.length > 0 && (
        <Section title="History">
          <ol className="space-y-3 border-l-2 border-line pl-4">
            {[...skill.stateHistory].reverse().map((h, i) => (
              <li key={i}>
                <div className="text-[14px] text-ink-3">
                  {formatDate(h.at)} · {h.by === 'me' ? 'by me' : 'accepted suggestion'}
                </div>
                <div>
                  {SKILL_STATE_LABEL[h.from]} → <span className="font-medium">{SKILL_STATE_LABEL[h.to]}</span>
                </div>
                {h.reason && <div className="text-[15px] text-ink-2">{h.reason}</div>}
              </li>
            ))}
          </ol>
        </Section>
      )}

      <Sheet open={changing} onClose={() => setChanging(false)} title="Where is it now?">
        <div className="space-y-2" role="radiogroup" aria-label="Skill state">
          {(['unassessed', ...PROGRESSION_STATES] as SkillState[]).map((s) => (
            <button
              key={s}
              role="radio"
              aria-checked={to === s}
              onClick={() => setTo(s)}
              className={cx('w-full rounded-2xl border px-4 py-3 text-left', to === s ? 'border-sea-deep bg-sea-50' : 'border-line bg-white')}
            >
              <div className="font-medium">{SKILL_STATE_LABEL[s]}</div>
              <div className="text-[14px] text-ink-3">{SKILL_STATE_HINT[s]}</div>
            </button>
          ))}
        </div>
        <Field label="Why (one line)" hint="Your reason is kept in the skill’s history.">
          <TextInput aria-label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Landed it on most rights at the pool" className="mt-4" />
        </Field>
        <Button
          variant="primary"
          size="lg"
          className="w-full"
          disabled={to === skill.state || !reason.trim()}
          onClick={() => {
            void write(() => changeSkillState(store, skill, to, reason.trim(), [], 'me'), 'Skill map updated.')
            setChanging(false)
          }}
        >
          Save
        </Button>
      </Sheet>
    </Page>
  )
}

// ---------- objective editor ----------

const CUE_ORIGINS: { value: Cue['origin']; label: string }[] = [
  { value: 'coach', label: 'Coach' },
  { value: 'me', label: 'Mine' },
  { value: 'reference', label: 'Ref' },
  { value: 'ai', label: 'AI' },
]

export function ObjectiveEditor() {
  const { id = 'new' } = useParams()
  const [params] = useSearchParams()
  const d = useData()
  const store = useStore()
  const write = useSafeWrite()
  const nav = useNavigate()
  const existing = d.objectives.find((o) => o.id === id)
  const isNew = !existing
  const [o, setO] = useState<Objective>(
    () =>
      existing ?? {
        id: newId('obj'),
        skillId: params.get('skill') ?? '',
        title: '',
        cues: [],
        looksLike: '',
        feelsLike: '',
        howToJudge: '',
        status: 'active',
        rationale: '',
        refs: [],
        createdAt: '',
        updatedAt: '',
      },
  )
  const [picking, setPicking] = useState(false)
  if (id !== 'new' && !existing) return <Page title="Objective not found" back="/progress">{null}</Page>
  const set = (patch: Partial<Objective>) => setO((x) => ({ ...x, ...patch }))
  const setCue = (i: number, patch: Partial<Cue>) => set({ cues: o.cues.map((c, j) => (j === i ? { ...c, ...patch } : c)) })
  const items = d.items.filter((i) => i.review !== 'rejected' && (!o.skillId || i.skillIds.includes(o.skillId)))
  const hist = existing ? outcomeHistory(existing.id, d.sessions) : []
  const valid = o.title.trim() && o.skillId

  return (
    <Page title={isNew ? 'New objective' : 'Objective'} back={true}>
      <Field label="Skill" htmlFor="skill">
        <Select id="skill" value={o.skillId} onChange={(v) => set({ skillId: v })} options={[{ value: '', label: 'Choose a skill' }, ...d.skills.map((s) => ({ value: s.id, label: s.name }))]} />
      </Field>
      <Field label="Objective" htmlFor="title" hint="One thing to work on, in plain words.">
        <TextArea id="title" minRows={1} value={o.title} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. Stay low through the whole bottom turn" />
      </Field>

      <Field label={`Cues (${o.cues.length}/3)`} hint="Words short enough to remember on the wave. Say where each comes from.">
        <div className="space-y-3">
          {o.cues.map((c, i) => (
            <div key={i} className="rounded-2xl border border-line bg-white p-3">
              <div className="flex gap-2">
                <TextInput aria-label={`Cue ${i + 1}`} value={c.text} onChange={(e) => setCue(i, { text: e.target.value })} />
                <IconButton label={`Remove cue ${i + 1}`} onClick={() => set({ cues: o.cues.filter((_, j) => j !== i) })}>
                  <X size={18} />
                </IconButton>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {CUE_ORIGINS.map((x) => (
                  <Chip key={x.value} selected={c.origin === x.value} className="min-h-8 px-3 text-[13px]" onClick={() => setCue(i, { origin: x.value })}>
                    {x.label}
                  </Chip>
                ))}
                {c.ref && <RefChip r={c.ref} d={d} />}
              </div>
            </div>
          ))}
        </div>
        {o.cues.length < 3 && (
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" variant="quiet" onClick={() => set({ cues: [...o.cues, { text: '', origin: 'me' }] })}>
              <Plus size={15} /> Add cue
            </Button>
            {items.length > 0 && (
              <Button size="sm" variant="quiet" onClick={() => setPicking(true)}>
                From my coaching
              </Button>
            )}
          </div>
        )}
      </Field>

      <Field label="What success looks like" htmlFor="looks">
        <TextInput id="looks" value={o.looksLike} onChange={(e) => set({ looksLike: e.target.value })} placeholder="On video or to a watching friend" />
      </Field>
      <Field label="What it feels like" htmlFor="feels">
        <TextInput id="feels" value={o.feelsLike} onChange={(e) => set({ feelsLike: e.target.value })} placeholder="In your body, on the wave" />
      </Field>
      <Field label="How to judge it" htmlFor="judge" hint="One simple check you can answer after the session.">
        <TextInput id="judge" value={o.howToJudge} onChange={(e) => set({ howToJudge: e.target.value })} placeholder="e.g. Did I stay low on most rights?" />
      </Field>
      <Field label="Why this objective" htmlFor="why">
        <TextArea id="why" minRows={2} value={o.rationale} onChange={(e) => set({ rationale: e.target.value })} />
      </Field>
      <Field label="Status">
        <Segmented
          label="Status"
          value={o.status}
          onChange={(v) => set({ status: v })}
          options={(['proposed', 'active', 'paused', 'achieved'] as ObjectiveStatus[]).map((s) => ({ value: s, label: STATUS_LABEL[s] }))}
        />
      </Field>
      <label className="mb-6 flex min-h-12 items-center gap-3 rounded-2xl bg-sand px-4">
        <input type="checkbox" className="h-5 w-5 accent-[#123f52]" checked={!!o.pinned} onChange={(e) => set({ pinned: e.target.checked })} />
        <span>Pin: always brief this first while active</span>
      </label>

      {o.refs.length > 0 && (
        <Section title="Based on">
          <div className="flex flex-wrap gap-1.5">
            {o.refs.map((r, i) => (
              <RefChip key={i} r={r} d={d} />
            ))}
          </div>
        </Section>
      )}

      {hist.length > 0 && (
        <Section title="Outcomes">
          <ul className="space-y-1.5 text-[15px]">
            {hist.map((h) => (
              <li key={h.session.id}>
                <Link to={`/sessions/${h.session.id}`} className="text-sea">
                  {formatDate(h.session.date)}
                </Link>{' '}
                · {OUTCOME_LABEL[h.outcome]}
                {h.evidence && h.evidence !== 'Set by me' && <span className="text-ink-3"> — “{clip(h.evidence, 90)}”</span>}
              </li>
            ))}
          </ul>
        </Section>
      )}

      <div className="flex gap-2">
        <Button
          variant="primary"
          size="lg"
          className="flex-1"
          disabled={!valid}
          onClick={() => {
            const clean = { ...o, title: o.title.trim(), cues: o.cues.filter((c) => c.text.trim()).slice(0, 3) }
            void write(() => store.put('objectives', clean), 'Objective saved.').then((r) => r && nav(-1))
          }}
        >
          Save
        </Button>
        {!isNew && (
          <Button
            variant="danger"
            size="lg"
            onClick={() => {
              if (!confirm('Delete this objective? Retiring it keeps its history.')) return
              void write(() => store.remove('objectives', o.id), 'Deleted.').then(() => nav('/progress'))
            }}
          >
            <Trash2 size={18} />
          </Button>
        )}
      </div>
      {!isNew && o.status !== 'retired' && (
        <Button variant="ghost" className="mt-2" onClick={() => void write(() => store.update('objectives', o.id, { status: 'retired' }), 'Retired.').then(() => nav('/progress'))}>
          Retire instead
        </Button>
      )}

      <Sheet open={picking} onClose={() => setPicking(false)} title="Use your coaching">
        <p className="mb-3 text-[15px] text-ink-3">Pick a line, then shorten it to a cue. It stays linked to its source.</p>
        <ul className="space-y-2">
          {items
            .sort((a, b) => (b.evidence === 'coach' ? 1 : 0) - (a.evidence === 'coach' ? 1 : 0))
            .slice(0, 30)
            .map((i) => (
              <li key={i.id}>
                <button
                  className="w-full text-left"
                  onClick={() => {
                    const origin: Cue['origin'] = i.evidence === 'coach' ? 'coach' : i.evidence === 'ai' ? 'ai' : i.evidence === 'reference' ? 'reference' : 'me'
                    set({ cues: [...o.cues, { text: clip(i.text, 120), origin, ref: { type: 'item', id: i.id } }], refs: o.refs.some((r) => r.id === i.id) ? o.refs : [...o.refs, { type: 'item', id: i.id }] })
                    setPicking(false)
                  }}
                >
                  <ItemCard item={i} source={d.sources.find((s) => s.id === i.sourceId)} showSource />
                </button>
              </li>
            ))}
        </ul>
      </Sheet>
    </Page>
  )
}

// ---------- history ----------

export function HistoryScreen() {
  const d = useData()
  const changes = d.skills
    .flatMap((s) => s.stateHistory.map((h) => ({ s, h })))
    .sort((a, b) => b.h.at.localeCompare(a.h.at))
  const objectives = d.objectives.filter((o) => o.status !== 'proposed')
  return (
    <Page title="Progression" kicker="History" back="/progress">
      <Section title="Skill map changes">
        {changes.length === 0 ? (
          <p className="text-[15px] text-ink-3">No changes yet. Each change you make, or a suggestion you accept, is recorded here with its reason.</p>
        ) : (
          <ol className="space-y-4 border-l-2 border-line pl-4">
            {changes.map(({ s, h }, i) => (
              <li key={i}>
                <div className="text-[14px] text-ink-3">
                  {formatDate(h.at)} · {h.by === 'me' ? 'by me' : 'accepted suggestion'}
                </div>
                <Link to={`/progress/skill/${s.id}`} className="font-medium">
                  {s.name}
                </Link>
                : {SKILL_STATE_LABEL[h.from]} → {SKILL_STATE_LABEL[h.to]}
                {h.reason && <div className="text-[15px] text-ink-2">{h.reason}</div>}
              </li>
            ))}
          </ol>
        )}
      </Section>
      <Section title="Objectives over time">
        {objectives.length === 0 ? (
          <p className="text-[15px] text-ink-3">No objectives yet.</p>
        ) : (
          <ul className="space-y-3">
            {objectives.map((o) => {
              const hist = outcomeHistory(o.id, d.sessions)
              return (
                <li key={o.id}>
                  <Card className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <Link to={`/progress/objective/${o.id}`} className="font-medium">
                        {o.title}
                      </Link>
                      <Badge>{STATUS_LABEL[o.status]}</Badge>
                    </div>
                    <div className="mt-1 text-[14px] text-ink-3">
                      {hist.length ? [...hist].reverse().map((h) => `${formatDate(h.session.date)}: ${OUTCOME_LABEL[h.outcome].toLowerCase()}`).join(' · ') : 'No outcomes logged'}
                    </div>
                  </Card>
                </li>
              )
            })}
          </ul>
        )}
      </Section>
      <Section title="Sessions">
        <p className="text-[15px] text-ink-2">
          {d.sessions.length} logged
          {d.sessions.length > 0 && `, from ${formatDate(d.sessions[d.sessions.length - 1].date)} to ${formatDate(d.sessions[0].date)}`}.
        </p>
      </Section>
    </Page>
  )
}
