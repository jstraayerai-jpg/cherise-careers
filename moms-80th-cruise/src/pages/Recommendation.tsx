import { Link } from 'react-router-dom'
import { CompareButton, FavoriteButton } from '../components/SailingCard'
import { Callout, ExternalLink, PhotoImg, ScoreRing, SectionHeading, formatDateRange } from '../components/ui'
import insights from '../data/insights.json'
import { usd } from '../lib/budget'
import { heroPhoto, keyPorts, shipOf, cruiseLabel } from '../lib/derive'
import { pickRecommendations, uncertainties } from '../lib/recommend'
import { CATEGORIES, DEFAULT_WEIGHTS } from '../lib/scoring'
import { useStore } from '../lib/store'
import { useScored } from '../lib/useScored'

export default function Recommendation() {
  const { ranked } = useScored()
  const { state } = useStore()
  const picks = pickRecommendations(ranked, state.budget.cap)
  const custom = JSON.stringify(state.weights) !== JSON.stringify(DEFAULT_WEIGHTS)

  return (
    <div className="container-page py-12 sm:py-16">
      <SectionHeading
        as="h1"
        eyebrow="Our recommendation"
        title="Three cruises worth booking — and why"
        intro={
          <>
            Chosen from the verified shortlist using {custom ? 'the priorities you set in Decide Together' : 'the starting priorities (ship 25%, itinerary 25%, value 20%, Noah 15%, dates 10%, group 5%)'}{' '}
            and a {usd(state.budget.cap)} {state.budget.capMode === 'cruise-only' ? 'cruise-only' : 'whole-trip'} ceiling. Change those and this page changes with them.
          </>
        }
      />

      {picks.length === 0 && <p className="rounded-2xl bg-shell p-6 text-lg">No shortlisted cruise fits the current budget. Raise the cap on the Budget page.</p>}
      {(() => {
        const within = ranked.filter((r) => r.sailing.tier === 'shortlist' && r.eligible && r.scenarios.expected.cappedAmount <= state.budget.cap * 1.08)
        if (within.length < 2 || within[0].totalExact - within[1].totalExact > 2) return null
        return (
          <div className="mb-10">
            <Callout tone="sky" title="A close call">
              Within budget, {shipOf(within[0].sailing).name} ({within[0].totalExact.toFixed(1)}) and {shipOf(within[1].sailing).name} ({within[1].totalExact.toFixed(1)}) are
              almost tied — they win on very different things. Small changes in what matters most to us will flip the order, so it’s worth trying{' '}
              <Link to="/decide">Decide Together</Link>.
            </Callout>
          </div>
        )
      })()}

      {picks.length > 0 && !picks.some((p) => p.role === 'luxury') && (
        <div className="mb-10">
          <Callout tone="terracotta" title="No luxury ship fits this budget">
            None of the premium or luxury ships on our shortlist comes within 20% of a {usd(state.budget.cap)} ceiling. Raise the budget on the{' '}
            <Link to="/budget">Budget page</Link> to see them.
          </Callout>
        </div>
      )}

      <div className="grid gap-12">
        {picks.map((p, i) => {
          const s = p.r.sailing
          const top = [...CATEGORIES].sort((a, b) => p.r.categoryScores[b.key] * state.weights[b.key] - p.r.categoryScores[a.key] * state.weights[a.key]).slice(0, 2)
          return (
            <article key={p.role} className="card overflow-hidden" aria-labelledby={`rec-${p.role}`}>
              <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
                <PhotoImg id={heroPhoto(s)} className="aspect-[16/10] w-full lg:aspect-auto lg:h-full" />
                <div className="p-6 sm:p-8">
                  <p className="eyebrow">
                    {i + 1}. {p.title}
                  </p>
                  <div className="mt-2 flex items-start justify-between gap-4">
                    <div>
                      <h2 id={`rec-${p.role}`} className="text-3xl sm:text-4xl">
                        {cruiseLabel(s)}
                      </h2>
                      <p className="mt-2 text-lg font-semibold">
                        {formatDateRange(s.departDate, s.returnDate)} · {s.nights} nights · {s.embarkLabel} → {s.disembarkLabel}
                      </p>
                      <p className="text-muted">{keyPorts(s, 8).join(' · ')}</p>
                    </div>
                    <ScoreRing value={p.r.total} size={70} />
                  </div>
                  {p.alsoBest.length > 0 && <p className="mt-3 font-semibold text-gold">It is also {p.alsoBest.join(' and ')}.</p>}
                  {p.r.scenarios.expected.cappedAmount > state.budget.cap && (
                    <p className="mt-3 rounded-xl border border-[#e8c3ae] bg-terracotta-soft px-4 py-3 text-[0.98rem]">
                      <strong>Over budget:</strong> about {usd(p.r.scenarios.expected.cappedAmount - state.budget.cap)} above the {usd(state.budget.cap)}{' '}
                      {state.budget.capMode === 'cruise-only' ? 'cruise-only' : 'whole-trip'} ceiling.
                      {state.budget.capMode === 'whole-trip' && p.r.scenarios.expected.cruiseTotal <= state.budget.cap && (
                        <> If Mom’s $40k is for the cruise alone, it fits: the cruise for six is about {usd(p.r.scenarios.expected.cruiseTotal)}.</>
                      )}
                    </p>
                  )}

                  <dl className="mt-5 grid gap-4 sm:grid-cols-2">
                    <div className="rounded-2xl bg-shell p-4">
                      <dt className="text-sm text-muted">Whole trip, expected</dt>
                      <dd className="font-display text-3xl font-semibold text-navy tabular">{usd(p.r.scenarios.expected.total)}</dd>
                      <dd className="text-sm text-muted">
                        range {usd(p.r.scenarios.low.total)}–{usd(p.r.scenarios.high.total)} · {usd(p.r.scenarios.expected.perPerson)} per adult
                      </dd>
                    </div>
                    <div className="rounded-2xl bg-shell p-4">
                      <dt className="text-sm text-muted">Why it ranks here</dt>
                      <dd className="mt-1">
                        Strongest on {top.map((t) => t.short.toLowerCase()).join(' and ')} ({top.map((t) => p.r.categoryScores[t.key].toFixed(1)).join(' and ')} out of 10).
                      </dd>
                    </div>
                  </dl>
                </div>
              </div>
              <div className="grid gap-6 border-t border-line p-6 sm:p-8 md:grid-cols-2">
                <div>
                  <h3 className="text-xl text-good">Why it fits our family</h3>
                  <ul className="mt-2 list-disc space-y-1.5 pl-5">
                    {s.whyLove.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h3 className="text-xl text-terracotta">What we give up</h3>
                  <ul className="mt-2 list-disc space-y-1.5 pl-5">
                    {s.whyNot.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h3 className="text-xl">Still uncertain</h3>
                  <ul className="mt-2 list-disc space-y-1.5 pl-5">
                    {uncertainties(p.r).map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h3 className="text-xl">Verify before booking</h3>
                  <ul className="mt-2 list-disc space-y-1.5 pl-5">
                    {s.verifyBeforeBooking.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                </div>
              </div>
              <div className="no-print flex flex-wrap gap-2 border-t border-line bg-shell p-5">
                <Link to={`/cruise/${s.id}`} className="btn btn-primary btn-sm">
                  Full details
                </Link>
                <ExternalLink href={s.officialUrl} className="btn btn-outline btn-sm">
                  Official sailing page
                </ExternalLink>
                <CompareButton id={s.id} />
                <FavoriteButton id={s.id} />
              </div>
            </article>
          )
        })}
      </div>

      <section className="mt-20" aria-labelledby="questions">
        <SectionHeading eyebrow="Your questions, answered" title="The trade-offs in plain English" id="questions" intro="Our honest read of the research. Figures use the expected whole-trip cost at default settings." />
        <div className="grid gap-5 md:grid-cols-2">
          {(insights as { q: string; a: string }[]).map((x) => (
            <div key={x.q} className="card p-6">
              <h3 className="text-xl">{x.q}</h3>
              <p className="mt-2 text-[1.02rem] leading-relaxed">{x.a}</p>
            </div>
          ))}
        </div>
      </section>

      <div className="no-print mt-14 flex flex-wrap gap-3">
        <Link to="/checklist" className="btn btn-primary">
          Next: the booking checklist
        </Link>
        <Link to="/summary" className="btn btn-outline">
          Print the family summary
        </Link>
      </div>
    </div>
  )
}
