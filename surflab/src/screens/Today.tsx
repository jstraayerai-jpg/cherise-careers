import { ArrowRight, Check, Pencil, Settings as Gear } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { briefingNote } from '../data/ai'
import { useAi, useCoachData, useData, useSafeWrite, useStore } from '../data/AppData'
import { loadSample } from '../data/sampleData'
import { buildBriefing, rankObjectives, suggestStartingSkills, type BriefingDraft } from '../domain/briefing'
import { computeSuggestions } from '../domain/evolution'
import type { Briefing, Cue, SurfContext } from '../domain/types'
import { clip, formatDate, newId, todayISODate } from '../domain/util'
import { Badge, Button, Card, Empty, IconButton, LinkButton, Notice, Page, Section, Sheet } from '../ui/kit'
import { ContextEditor, contextSummary, RefChip, useLocalState } from '../ui/records'

const CUE_ORIGIN: Record<Cue['origin'], string> = { coach: 'Coach', me: 'Mine', ai: 'AI', reference: 'Reference' }

export function todaysBriefing(briefings: Briefing[]): Briefing | undefined {
  const today = todayISODate()
  return briefings.find((b) => b.createdAt.slice(0, 10) === today || todayISODate(new Date(b.createdAt)) === today)
}

function defaultContext(d: ReturnType<typeof useData>): SurfContext {
  const last = d.sessions[0]
  if (!last) return {}
  return { location: last.location, locationType: last.locationType, board: last.board }
}

export function TodayScreen() {
  const d = useData()
  const store = useStore()
  const write = useSafeWrite()
  const nav = useNavigate()
  const coachData = useCoachData()
  const { ctx: ai } = useAi()
  const today = todayISODate()
  const [ctx, setCtx] = useLocalState<SurfContext | null>(`surflab.context.${today}`, null)
  const context = ctx ?? defaultContext(d)
  const [editingCtx, setEditingCtx] = useState(false)
  const [override, setOverride] = useState<string | null>(null)
  const [showAlt, setShowAlt] = useState(false)

  const input = useMemo(
    () => ({
      skills: d.skills,
      objectives: override ? d.objectives.map((o) => ({ ...o, pinned: o.id === override })) : d.objectives,
      sessions: d.sessions,
      items: d.items,
      sources: d.sources,
      profile: d.meta.profile,
      context,
    }),
    [d, override, context],
  )
  const draft = useMemo(() => buildBriefing(input), [input])
  const ranked = useMemo(() => rankObjectives({ ...input, objectives: d.objectives }), [input, d.objectives])
  const suggestions = useMemo(
    () => computeSuggestions({ objectives: d.objectives, sessions: d.sessions, skills: d.skills, dismissed: d.meta.settings.dismissedSuggestions }),
    [d],
  )
  const saved = todaysBriefing(d.briefings)
  const inFocus = saved && draft && saved.objectiveId === draft.objectiveId

  // Optional AI note for today's conditions (cached per objective + context for this session).
  const [note, setNote] = useState<string | undefined>()
  const noteKey = draft ? `surflab.note.${today}.${draft.objectiveId}.${JSON.stringify(context)}` : ''
  useEffect(() => {
    setNote(undefined)
    if (!draft || !ai.status?.configured) return
    const cached = sessionStorage.getItem(noteKey)
    if (cached !== null) return setNote(cached || undefined)
    let live = true
    void briefingNote(draft, coachData, ai).then((n) => {
      if (!live) return
      sessionStorage.setItem(noteKey, n ?? '')
      setNote(n)
    })
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteKey, ai.status?.configured])

  const startSession = async (b: BriefingDraft) => {
    const now = new Date().toISOString()
    await write(() => store.put('briefings', { ...b, todayNote: note, id: newId('brf'), createdAt: now, updatedAt: now }), 'Focus set for today. Log it when you’re out.')
  }

  const pointers = d.sources.filter((s) => s.completeness === 'pointer')
  const lastSession = d.sessions[0]
  const proposed = d.objectives.filter((o) => o.status === 'proposed')
  const starting = suggestStartingSkills({ skills: d.skills, items: d.items }).slice(0, 3)
  const showOnboarding = !d.meta.settings.onboarded && d.sources.length === 0

  return (
    <Page
      kicker={new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}
      title="Before I surf"
      actions={
        <IconButton label="Settings" onClick={() => nav('/settings')}>
          <Gear size={22} />
        </IconButton>
      }
    >
      {showOnboarding && (
        <Card className="mb-6 border-sea-100 bg-sea-50">
          <h2 className="font-serif text-[24px] leading-tight">SurfLab starts empty, on purpose.</h2>
          <p className="mt-2 text-[15px] text-ink-2">
            It only knows the coaching you give it. Nothing here is invented: every cue and answer points back to a source you can open.
          </p>
          <ol className="mt-3 list-decimal space-y-1 pl-5 text-[15px] text-ink-2">
            <li>Import your baseline pack, or add coaching notes.</li>
            <li>Set your stance and boards.</li>
            <li>Activate one objective, then log each session.</li>
          </ol>
          <div className="mt-4 flex flex-wrap gap-2">
            <LinkButton to="/settings#data" variant="primary">
              Import a pack
            </LinkButton>
            <LinkButton to="/knowledge/add">Add coaching</LinkButton>
            <Button variant="ghost" onClick={() => void write(() => loadSample(store), 'Loaded the fictional sample. Remove it in Settings.')}>
              Try with fictional sample
            </Button>
          </div>
        </Card>
      )}

      <button onClick={() => setEditingCtx(true)} className="mb-5 flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl bg-sand px-4 py-2 text-left">
        <span className={ctx || context.location ? 'text-ink' : 'text-ink-3'}>{contextSummary(context)}</span>
        <Pencil size={17} className="shrink-0 text-ink-3" />
      </button>

      {draft ? (
        <BriefingCard draft={draft} note={note} d={d} inFocus={!!inFocus} onStart={() => void startSession(draft)} />
      ) : (
        <NoObjective proposed={proposed} starting={starting} hasItems={d.items.length > 0} />
      )}

      {ranked.length > 1 && (
        <div className="mt-3">
          <Button variant="ghost" size="sm" onClick={() => setShowAlt((x) => !x)}>
            {showAlt ? 'Hide other options' : `Other options (${ranked.length - 1})`}
          </Button>
          {showAlt && (
            <ul className="mt-2 space-y-2">
              {ranked
                .filter((r) => r.objective.id !== draft?.objectiveId)
                .slice(0, 4)
                .map((r) => (
                  <li key={r.objective.id}>
                    <button
                      onClick={() => {
                        setOverride(r.objective.id)
                        setShowAlt(false)
                      }}
                      className="w-full rounded-2xl border border-line bg-white px-4 py-3 text-left active:bg-sand"
                    >
                      <div className="font-medium">{r.objective.title}</div>
                      <div className="text-[14px] text-ink-3">{clip(r.reasons[0] ?? '', 110)}</div>
                    </button>
                  </li>
                ))}
            </ul>
          )}
        </div>
      )}

      <div className="mt-8 space-y-3">
        {suggestions.length > 0 && (
          <Link to="/progress" className="flex items-center justify-between rounded-2xl border border-line bg-white px-4 py-3.5">
            <span>
              <span className="font-medium">{suggestions.length} suggestion{suggestions.length === 1 ? '' : 's'} from your sessions</span>
              <span className="block text-[14px] text-ink-3">{clip(suggestions[0].title, 70)}</span>
            </span>
            <ArrowRight size={18} className="text-ink-3" />
          </Link>
        )}
        {lastSession && (
          <Link to={`/sessions/${lastSession.id}`} className="flex items-center justify-between rounded-2xl border border-line bg-white px-4 py-3.5">
            <span className="min-w-0">
              <span className="font-medium">Last session · {formatDate(lastSession.date)}</span>
              <span className="block truncate text-[14px] text-ink-3">{lastSession.structured?.summary || clip(lastSession.originalText, 90)}</span>
            </span>
            <ArrowRight size={18} className="shrink-0 text-ink-3" />
          </Link>
        )}
        {pointers.length > 0 && (
          <Link to="/knowledge?filter=missing" className="flex items-center justify-between rounded-2xl bg-warn-50 px-4 py-3.5 text-warn">
            <span>
              <span className="font-medium">{pointers.length} coaching source{pointers.length === 1 ? '' : 's'} not in SurfLab yet</span>
              <span className="block text-[14px]">Briefings and answers are incomplete until you add them.</span>
            </span>
            <ArrowRight size={18} />
          </Link>
        )}
      </div>

      <Sheet open={editingCtx} onClose={() => setEditingCtx(false)} title="Today’s surf">
        <ContextEditor value={context} d={d} onChange={(c) => setCtx(c)} onDone={() => setEditingCtx(false)} />
      </Sheet>
    </Page>
  )
}

function BriefingCard({ draft, note, d, inFocus, onStart }: { draft: BriefingDraft; note?: string; d: ReturnType<typeof useData>; inFocus: boolean; onStart: () => void }) {
  const [more, setMore] = useState(false)
  return (
    <Card className="p-6" aria-label="Today's briefing">
      <div className="text-[13px] font-semibold tracking-wide text-sea uppercase">Today’s focus</div>
      <h2 className="mt-1 font-serif text-[30px] leading-[1.15] font-medium">{draft.objectiveTitle}</h2>

      {draft.cues.length > 0 && (
        <ol className="mt-5 space-y-3">
          {draft.cues.map((c, i) => (
            <li key={i} className="flex items-baseline gap-3">
              <span className="w-5 shrink-0 font-serif text-[20px] text-sea">{i + 1}</span>
              <span className="flex-1">
                <span className="text-[21px] leading-snug font-medium">{c.text}</span>
                <span className="ml-2 align-middle text-[12px] font-semibold tracking-wide text-ink-3 uppercase">{CUE_ORIGIN[c.origin]}</span>
              </span>
            </li>
          ))}
        </ol>
      )}

      <dl className="mt-5 space-y-3 border-t border-line pt-4 text-[16px]">
        {draft.looksLike && (
          <div>
            <dt className="text-[13px] font-semibold text-ink-3">Looks like</dt>
            <dd>{draft.looksLike}</dd>
          </div>
        )}
        {draft.feelsLike && (
          <div>
            <dt className="text-[13px] font-semibold text-ink-3">Feels like</dt>
            <dd>{draft.feelsLike}</dd>
          </div>
        )}
        {draft.howToJudge && (
          <div>
            <dt className="text-[13px] font-semibold text-ink-3">How to judge it</dt>
            <dd>{draft.howToJudge}</dd>
          </div>
        )}
      </dl>

      <p className="mt-4 text-[15px] text-ink-2">
        <span className="font-semibold">Why this: </span>
        {draft.why}
      </p>

      {note && (
        <div className="mt-3 rounded-2xl bg-warn-50 px-4 py-2.5 text-[15px] text-ink">
          <Badge tone="warn">AI note</Badge> <span className="ml-1">{note}</span>
        </div>
      )}

      {(draft.carryOver.length > 0 || draft.gaps.length > 0 || draft.refs.length > 1) && (
        <button onClick={() => setMore((x) => !x)} className="mt-3 text-[15px] font-medium text-sea">
          {more ? 'Less' : 'Carry-over, sources and gaps'}
        </button>
      )}
      {more && (
        <div className="mt-3 space-y-3 text-[15px]">
          {draft.carryOver.length > 0 && (
            <ul className="space-y-1.5 text-ink-2">
              {draft.carryOver.map((c, i) => (
                <li key={i}>{c}</li>
              ))}
            </ul>
          )}
          {draft.gaps.length > 0 && (
            <Notice tone="warn" title="What’s missing">
              <ul className="list-disc pl-4">
                {draft.gaps.map((g, i) => (
                  <li key={i}>{g}</li>
                ))}
              </ul>
            </Notice>
          )}
          <div className="flex flex-wrap gap-1.5">
            {draft.refs.map((r, i) => (
              <RefChip key={i} r={r} d={d} />
            ))}
          </div>
        </div>
      )}

      <div className="mt-6 flex gap-2">
        {inFocus ? (
          <>
            <span className="inline-flex h-14 items-center gap-2 px-2 font-medium text-good">
              <Check size={20} /> In focus today
            </span>
            <LinkButton to="/log" variant="primary" className="ml-auto h-14">
              Log session
            </LinkButton>
          </>
        ) : (
          <Button variant="primary" size="lg" className="w-full" onClick={onStart}>
            Go surf with this
          </Button>
        )}
      </div>
    </Card>
  )
}

function NoObjective({ proposed, starting, hasItems }: { proposed: ReturnType<typeof useData>['objectives']; starting: ReturnType<typeof suggestStartingSkills>; hasItems: boolean }) {
  const store = useStore()
  const write = useSafeWrite()
  if (proposed.length) {
    return (
      <Section title="No active objective">
        <p className="mb-3 text-[15px] text-ink-2">These were proposed from your coaching material. Read one and activate it if it is right for now.</p>
        <ul className="space-y-2">
          {proposed.slice(0, 4).map((o) => (
            <li key={o.id}>
              <Card className="p-4">
                <div className="font-serif text-[20px] leading-snug">{o.title}</div>
                {o.rationale && <p className="mt-1 text-[14px] text-ink-3">{clip(o.rationale, 160)}</p>}
                <div className="mt-3 flex gap-2">
                  <Button variant="primary" size="sm" onClick={() => void write(() => store.update('objectives', o.id, { status: 'active' }), 'Objective activated.')}>
                    Activate
                  </Button>
                  <LinkButton to={`/progress/objective/${o.id}`} className="h-9 px-3.5 text-[14px]">
                    Read & edit
                  </LinkButton>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      </Section>
    )
  }
  if (starting.length) {
    return (
      <Section title="No active objective">
        <p className="mb-3 text-[15px] text-ink-2">Your coaching material points most often to these. Choose one to turn into an objective.</p>
        <ul className="space-y-2">
          {starting.map(({ skill, coach, self, impact }) => (
            <li key={skill.id}>
              <Link to={`/progress/objective/new?skill=${skill.id}`} className="flex items-center justify-between rounded-2xl border border-line bg-white px-4 py-3">
                <span>
                  <span className="font-medium">{skill.name}</span>
                  <span className="block text-[14px] text-ink-3">
                    {coach} coach note{coach === 1 ? '' : 's'}, {self} of yours · feeds {impact} skill{impact === 1 ? '' : 's'}
                  </span>
                </span>
                <ArrowRight size={18} className="text-ink-3" />
              </Link>
            </li>
          ))}
        </ul>
      </Section>
    )
  }
  return (
    <Empty
      title={hasItems ? 'No objective yet' : 'No coaching in SurfLab yet'}
      action={
        <>
          <LinkButton to="/progress/objective/new" variant="primary">
            New objective
          </LinkButton>
          {!hasItems && <LinkButton to="/knowledge/add">Add coaching</LinkButton>}
        </>
      }
    >
      A briefing needs one active objective. It is strongest when it rests on your coach’s own words.
    </Empty>
  )
}
