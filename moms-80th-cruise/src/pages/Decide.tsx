import { useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { FavoriteButton } from '../components/SailingCard'
import { Callout, PhotoImg, ScoreRing, SectionHeading, formatDateRange } from '../components/ui'
import { usd } from '../lib/budget'
import { heroPhoto, lineOf, shipOf, cruiseLabel } from '../lib/derive'
import { CATEGORIES, DEFAULT_WEIGHTS, type Weights } from '../lib/scoring'
import { encodeState, useStore, type DecisionAnswers } from '../lib/store'
import { useScored } from '../lib/useScored'

const EXCITED = [
  { v: 'amalfi', l: 'The Amalfi Coast' },
  { v: 'croatia', l: 'Dubrovnik & Croatia' },
  { v: 'food', l: 'Wonderful food' },
  { v: 'ship', l: 'A beautiful ship' },
  { v: 'relax', l: 'Relaxed time together' },
  { v: 'places', l: 'Seeing lots of places' },
  { v: 'noah', l: 'Noah having fun' },
]

export function weightsFromAnswers(a: DecisionAnswers): { weights: Weights; cap: number | null } {
  const w = { ...DEFAULT_WEIGHTS }
  const ex = new Set(a.excited)
  if (ex.has('amalfi')) w.itinerary += 5
  if (ex.has('croatia')) w.itinerary += 3
  if (ex.has('places')) w.itinerary += 3
  if (ex.has('food')) w.ship += 5
  if (ex.has('ship')) w.ship += 5
  if (ex.has('relax')) {
    w.group += 3
    w.logistics += 2
  }
  if (ex.has('noah')) w.noah += 5
  if (a.luxury === 'relaxed') {
    w.ship -= 7
    w.value += 7
  }
  if (a.luxury === 'luxury') {
    w.ship += 10
    w.value -= 6
  }
  if (a.croatia === 'essential') w.itinerary += 5
  if (a.croatia === 'not-needed') w.itinerary -= 3
  if (a.childcare === 'essential') w.noah += 12
  if (a.childcare === 'helpful') w.noah += 5
  if (a.childcare === 'not-needed') w.noah -= 6
  if (a.spend === 'under-30') w.value += 10
  if (a.spend === '30-35') w.value += 5
  if (a.spend === 'flexible') w.value -= 6
  ;(Object.keys(w) as (keyof Weights)[]).forEach((k) => (w[k] = Math.max(0, w[k])))
  const cap = a.spend === 'under-30' ? 30000 : a.spend === '30-35' ? 35000 : a.spend === 'up-to-40' ? 40000 : a.spend === 'flexible' ? 45000 : null
  return { weights: w, cap }
}

const STEPS = ['Excited about', 'Luxury', 'Croatia', 'Childcare', 'Spending', 'Our favourite'] as const

export default function Decide() {
  const { state, set } = useStore()
  const [step, setStep] = useState(0)
  const a = state.decision
  const setA = (patch: Partial<DecisionAnswers>) => set((s) => ({ ...s, decision: { ...s.decision, ...patch } }))
  const derived = useMemo(() => weightsFromAnswers(a), [a])
  const { ranked } = useScored(derived.weights)
  const capForView = derived.cap ?? state.budget.cap

  const results = ranked
    .filter((r) => r.sailing.tier === 'shortlist' && r.eligible)
    .filter((r) => (a.croatia === 'essential' ? r.sailing.croatia.length > 0 : true))
    .filter((r) => (a.childcare === 'essential' ? lineOf(r.sailing).programs.some((p) => p.dropOff) || lineOf(r.sailing).babysitting.status === 'confirmed' : true))
    .filter((r) => r.scenarios.expected.cappedAmount <= capForView * 1.08)

  const overBudget = ranked
    .filter((r) => r.sailing.tier === 'shortlist' && r.eligible && r.scenarios.expected.cappedAmount > capForView * 1.08)
    .filter((r) => results.length === 0 || r.totalExact > results[Math.min(results.length, 5) - 1].totalExact)
    .slice(0, 2)

  const applyEverywhere = () =>
    set((s) => ({ ...s, weights: derived.weights, budget: derived.cap ? { ...s.budget, cap: derived.cap } : s.budget }))

  return (
    <div className="container-page py-12 sm:py-16">
      <SectionHeading
        as="h1"
        eyebrow="Family decision mode"
        title="Let’s decide together"
        intro="Six questions, best answered together around the screen. Each answer changes the ranking straight away. Nothing is saved anywhere except this browser."
      />

      {/* Stepper */}
      <ol className="no-print mb-8 flex gap-2 overflow-x-auto pb-2" aria-label="Steps">
        {STEPS.map((t, i) => (
          <li key={t}>
            <button
              onClick={() => setStep(i)}
              aria-current={step === i ? 'step' : undefined}
              className={`flex min-h-12 items-center gap-2 whitespace-nowrap rounded-full border px-4 font-semibold ${step === i ? 'border-navy bg-navy text-white' : 'border-line bg-white text-navy hover:bg-sand'}`}
            >
              <span className={`flex h-7 w-7 items-center justify-center rounded-full text-sm ${step === i ? 'bg-gold-bright text-navy-deep' : 'bg-shell'}`}>{i + 1}</span>
              {t}
            </button>
          </li>
        ))}
      </ol>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <section className="card p-6 sm:p-8" aria-live="polite">
          {step === 0 && (
            <Question n={1} title="What are we most excited about?" help="Choose as many as you like.">
              <div className="grid gap-3 sm:grid-cols-2">
                {EXCITED.map((o) => {
                  const on = a.excited.includes(o.v)
                  return (
                    <button
                      key={o.v}
                      aria-pressed={on}
                      onClick={() => setA({ excited: on ? a.excited.filter((x) => x !== o.v) : [...a.excited, o.v] })}
                      className={`min-h-16 rounded-2xl border-2 px-5 text-left text-lg font-semibold transition-colors ${on ? 'border-sea bg-sea-soft text-navy' : 'border-line bg-white text-navy hover:bg-shell'}`}
                    >
                      <span aria-hidden="true">{on ? '✓ ' : ''}</span>
                      {o.l}
                    </button>
                  )
                })}
              </div>
            </Question>
          )}
          {step === 1 && (
            <Question n={2} title="How much luxury do we actually want?">
              <Choices
                value={a.luxury}
                onChange={(v) => setA({ luxury: v as DecisionAnswers['luxury'] })}
                options={[
                  { v: 'relaxed', l: 'Comfortable is plenty', d: 'A nice ship and good food — we’d rather save money.' },
                  { v: 'premium', l: 'Something special', d: 'Suites, great service, a calmer ship-within-a-ship.' },
                  { v: 'luxury', l: 'The real thing', d: 'Small, all-inclusive luxury like Mom remembers from Oceania.' },
                ]}
              />
            </Question>
          )}
          {step === 2 && (
            <Question n={3} title="Is Croatia essential, or just a bonus?">
              <Choices
                value={a.croatia}
                onChange={(v) => setA({ croatia: v as DecisionAnswers['croatia'] })}
                options={[
                  { v: 'essential', l: 'Essential', d: 'Only show cruises that visit Croatia.' },
                  { v: 'bonus', l: 'A lovely bonus', d: 'Prefer it, but Amalfi matters more.' },
                  { v: 'not-needed', l: 'Not important', d: 'Italy and the islands are enough.' },
                ]}
              />
            </Question>
          )}
          {step === 3 && (
            <Question n={4} title="How important is childcare for Noah?">
              <Choices
                value={a.childcare}
                onChange={(v) => setA({ childcare: v as DecisionAnswers['childcare'] })}
                options={[
                  { v: 'essential', l: 'We need some', d: 'Real drop-off care or a sitter so the adults get an evening.' },
                  { v: 'helpful', l: 'Nice to have', d: 'We’ll mostly keep Noah with us, but help would be welcome.' },
                  { v: 'not-needed', l: 'Not needed', d: 'Six adults’ worth of hands is plenty.' },
                ]}
              />
              <p className="mt-4 text-muted">Most ships do not take children under three into supervised kids’ clubs. See each cruise’s “For Noah” section for the exact rules.</p>
            </Question>
          )}
          {step === 4 && (
            <Question n={5} title="How much should we spend, all in?">
              <Choices
                value={a.spend}
                onChange={(v) => setA({ spend: v as DecisionAnswers['spend'] })}
                options={[
                  { v: 'under-30', l: 'Under $30,000', d: 'Leave plenty under Mom’s ceiling.' },
                  { v: '30-35', l: '$30,000 – $35,000', d: 'The sweet spot we discussed.' },
                  { v: 'up-to-40', l: 'Up to $40,000', d: 'Use the ceiling if it’s worth it.' },
                  { v: 'flexible', l: 'Flexible if it’s exceptional', d: 'Show options a little over, too.' },
                ]}
              />
            </Question>
          )}
          {step === 5 && (
            <Question n={6} title="Which cruise is our favourite?" help="Here’s the ranking for our answers. Tap one to make it the family favourite.">
              <ul className="grid gap-3">
                {results.slice(0, 6).map((r, i) => {
                  const on = a.favorite === r.sailing.id
                  return (
                    <li key={r.sailing.id}>
                      <button
                        onClick={() => setA({ favorite: on ? null : r.sailing.id })}
                        aria-pressed={on}
                        className={`flex w-full items-center gap-4 rounded-2xl border-2 p-3 text-left ${on ? 'border-gold bg-gold-soft' : 'border-line bg-white hover:bg-shell'}`}
                      >
                        <span className="w-6 text-center font-display text-xl font-semibold text-muted">{i + 1}</span>
                        <PhotoImg id={heroPhoto(r.sailing)} className="h-16 w-24 shrink-0 rounded-xl" credit="none" />
                        <span className="min-w-0 flex-1">
                          <span className="block font-semibold text-navy">
                            {cruiseLabel(r.sailing)}
                          </span>
                          <span className="block text-sm text-muted">
                            {formatDateRange(r.sailing.departDate, r.sailing.returnDate)} · about {usd(r.scenarios.expected.total)}
                          </span>
                        </span>
                        <ScoreRing value={r.total} size={52} />
                      </button>
                    </li>
                  )
                })}
              </ul>
              {results.length === 0 && <p className="rounded-xl bg-shell p-4">No cruise meets every answer. Try relaxing the Croatia, childcare or budget answer.</p>}
            </Question>
          )}
          <div className="mt-8 flex flex-wrap justify-between gap-3">
            <button className="btn btn-quiet" disabled={step === 0} onClick={() => setStep((s) => Math.max(0, s - 1))}>
              ← Back
            </button>
            {step < STEPS.length - 1 ? (
              <button className="btn btn-primary" onClick={() => setStep((s) => s + 1)}>
                Next question →
              </button>
            ) : (
              <Link to="/recommendation" className="btn btn-primary" onClick={applyEverywhere}>
                Use these priorities & see the recommendation →
              </Link>
            )}
          </div>
        </section>

        {/* Live ranking */}
        <aside className="grid content-start gap-6">
          <div className="card p-6">
            <p className="eyebrow">Live ranking for our answers</p>
            <ol className="mt-4 grid gap-3">
              {results.slice(0, 5).map((r, i) => (
                <li key={r.sailing.id} className="flex items-center gap-3">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-shell font-semibold">{i + 1}</span>
                  <Link to={`/cruise/${r.sailing.id}`} className="flex-1 font-semibold">
                    {shipOf(r.sailing).name}
                    <span className="block text-sm font-normal text-muted">
                      {lineOf(r.sailing).name} · {formatDateRange(r.sailing.departDate, r.sailing.returnDate)}
                    </span>
                  </Link>
                  <span className="font-display text-xl font-semibold text-navy tabular" title="Fit score out of 100">
                    {r.totalExact.toFixed(1)}
                  </span>
                </li>
              ))}
            </ol>
            {overBudget.length > 0 && (
              <p className="mt-4 rounded-xl bg-shell p-3 text-sm">
                <span className="font-semibold">Over this budget but scoring well: </span>
                {overBudget.map((r) => `${shipOf(r.sailing).name} (${r.totalExact.toFixed(1)}, ~${usd(r.scenarios.expected.total)})`).join(', ')}
              </p>
            )}
            <button className="btn btn-outline btn-sm mt-5" onClick={applyEverywhere}>
              Use these priorities across the site
            </button>
          </div>
          <WeightTuner />
        </aside>
      </div>

      <Finalists />
      <ShareTools />
    </div>
  )
}

function Question({ n, title, help, children }: { n: number; title: string; help?: string; children: ReactNode }) {
  return (
    <div>
      <p className="eyebrow">Question {n} of 6</p>
      <h2 className="mt-2 text-3xl">{title}</h2>
      {help && <p className="mt-2 text-lg text-muted">{help}</p>}
      <div className="mt-6">{children}</div>
    </div>
  )
}

function Choices({ value, onChange, options }: { value: string | null; onChange: (v: string) => void; options: { v: string; l: string; d: string }[] }) {
  return (
    <div role="radiogroup" className="grid gap-3">
      {options.map((o) => (
        <button
          key={o.v}
          role="radio"
          aria-checked={value === o.v}
          onClick={() => onChange(o.v)}
          className={`min-h-16 rounded-2xl border-2 p-4 text-left transition-colors ${value === o.v ? 'border-sea bg-sea-soft' : 'border-line bg-white hover:bg-shell'}`}
        >
          <span className="block text-lg font-semibold text-navy">
            {value === o.v ? '● ' : '○ '}
            {o.l}
          </span>
          <span className="block text-muted">{o.d}</span>
        </button>
      ))}
    </div>
  )
}

function WeightTuner() {
  const { state, set } = useStore()
  const total = Object.values(state.weights).reduce((a, b) => a + b, 0) || 1
  return (
    <div className="card p-6">
      <p className="eyebrow">Fine-tune the weights (used site-wide)</p>
      <div className="mt-4 grid gap-4">
        {CATEGORIES.map((c) => (
          <label key={c.key} className="block">
            <span className="flex justify-between gap-2 font-semibold text-navy">
              {c.short}
              <span className="tabular text-muted">{Math.round((state.weights[c.key] / total) * 100)}%</span>
            </span>
            <input
              type="range"
              min={0}
              max={50}
              step={1}
              value={state.weights[c.key]}
              onChange={(e) => set((s) => ({ ...s, weights: { ...s.weights, [c.key]: Number(e.target.value) } }))}
              className="mt-1 w-full accent-[#3f7f72]"
              aria-describedby={`help-${c.key}`}
            />
            <span id={`help-${c.key}`} className="block text-sm text-muted">
              {c.help}
            </span>
          </label>
        ))}
      </div>
      <button className="btn btn-quiet btn-sm mt-4" onClick={() => set((s) => ({ ...s, weights: DEFAULT_WEIGHTS }))}>
        Reset to 25 / 25 / 20 / 15 / 10 / 5
      </button>
    </div>
  )
}

function Finalists() {
  const { state, setNote } = useStore()
  const { byId } = useScored()
  const favs = state.favorites.map((id) => byId[id]).filter(Boolean)
  return (
    <section className="mt-16" aria-labelledby="finalists">
      <SectionHeading eyebrow="Our finalists" title="Favourites and notes" id="finalists" intro="Tap ♡ on any cruise to add it here. Notes are saved in this browser." />
      {favs.length === 0 ? (
        <p className="rounded-2xl bg-shell p-6 text-lg">
          No favourites yet. Browse the <Link to="/options">cruise options</Link> and tap ♡ Favourite.
        </p>
      ) : (
        <>
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {favs.map((r) => (
              <div key={r.sailing.id} className={`card overflow-hidden ${state.decision.favorite === r.sailing.id ? 'ring-2 ring-gold' : ''}`}>
                <PhotoImg id={heroPhoto(r.sailing)} className="aspect-[16/9] w-full" credit="none" />
                <div className="p-5">
                  {state.decision.favorite === r.sailing.id && <p className="mb-1 font-semibold text-gold">★ Family favourite</p>}
                  <Link to={`/cruise/${r.sailing.id}`} className="font-display text-xl font-semibold">
                    {shipOf(r.sailing).name}
                  </Link>
                  <p className="text-sm text-muted">
                    {lineOf(r.sailing).name} · {formatDateRange(r.sailing.departDate, r.sailing.returnDate)} · ~{usd(r.scenarios.expected.total)}
                  </p>
                  <label className="mt-3 block text-sm font-semibold text-navy" htmlFor={`fn-${r.sailing.id}`}>
                    Notes
                  </label>
                  <textarea
                    id={`fn-${r.sailing.id}`}
                    rows={3}
                    value={state.notes[r.sailing.id] ?? ''}
                    onChange={(e) => setNote(r.sailing.id, e.target.value)}
                    className="mt-1 w-full rounded-xl border border-line bg-cream p-3"
                    placeholder="Mom loves… / Leah is worried about…"
                  />
                  <div className="mt-2">
                    <FavoriteButton id={r.sailing.id} />
                  </div>
                </div>
              </div>
            ))}
          </div>
          {favs.length >= 2 && (
            <Link to="/compare" className="btn btn-primary mt-6" onClick={() => undefined}>
              Compare our finalists
            </Link>
          )}
        </>
      )}
    </section>
  )
}

function ShareTools() {
  const { state, importState, reset } = useStore()
  const [copied, setCopied] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const link = `${location.origin}${location.pathname}#/decide?s=${encodeState(state)}`
  const isLocal = /^(localhost|127\.|192\.168\.|10\.)/.test(location.hostname)
  return (
    <section className="no-print mt-16" aria-labelledby="share">
      <SectionHeading eyebrow="Sharing" title="Share our choices with the family" id="share" />
      <Callout tone="sky">
        A share link carries a <strong>snapshot</strong> of everything on this device — favourites, notes, answers, weights and budget settings. Whoever opens it gets a copy in their own
        browser. Changes are <strong>not</strong> synced back automatically; send a new link after you change things.
        {isLocal && <> This site is running on this computer, so the link only works on this device or your home network. Publish it (see README) to share widely.</>}
      </Callout>
      <div className="mt-5 flex flex-wrap gap-3">
        <button
          className="btn btn-primary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link)
              setCopied('Link copied — paste it into a text or email.')
            } catch {
              setCopied(link)
            }
          }}
        >
          Copy share link
        </button>
        <button
          className="btn btn-outline"
          onClick={() => {
            const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' })
            const a = document.createElement('a')
            a.href = URL.createObjectURL(blob)
            a.download = 'moms-80th-cruise-choices.json'
            a.click()
            URL.revokeObjectURL(a.href)
          }}
        >
          Download our choices (file)
        </button>
        <button className="btn btn-outline" onClick={() => fileRef.current?.click()}>
          Open a choices file
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0]
            if (!f) return
            try {
              importState(JSON.parse(await f.text()))
              setCopied('Choices loaded.')
            } catch {
              setCopied('That file could not be read.')
            }
          }}
        />
        <button
          className="btn btn-quiet"
          onClick={() => {
            if (confirm('Clear all favourites, notes and answers in this browser?')) {
              reset()
              setCopied('Everything cleared.')
            }
          }}
        >
          Start over
        </button>
      </div>
      {copied && (
        <p className="mt-3 break-all rounded-xl bg-shell p-3 text-[0.95rem]" role="status">
          {copied}
        </p>
      )}
    </section>
  )
}
