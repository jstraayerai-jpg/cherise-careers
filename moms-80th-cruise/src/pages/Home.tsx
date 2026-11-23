import { Link } from 'react-router-dom'
import { PhotoImg, formatDateRange } from '../components/ui'
import { SailingCard } from '../components/SailingCard'
import { lineById, sailings } from '../data'
import { useScored } from '../lib/useScored'
import { useStore } from '../lib/store'
import { pickRecommendations } from '../lib/recommend'
import { cruiseLabel } from '../lib/derive'
import { usd } from '../lib/budget'

const ESSENTIALS = [
  { k: 'When', v: 'Late May / early June 2027' },
  { k: 'Who', v: 'Six of us — five adults and Noah' },
  { k: 'Cruise', v: 'Seven nights at most' },
  { k: 'Must-have', v: 'The Amalfi Coast' },
  { k: 'Hoped-for', v: 'Croatia — Dubrovnik or Split' },
  { k: 'Budget', v: '$40,000 maximum, flights extra' },
]

export default function Home() {
  const { ranked, awards } = useScored()
  const top3 = ranked.filter((r) => r.sailing.tier === 'shortlist' && r.eligible).slice(0, 3)
  const shortlistCount = sailings.filter((s) => s.tier === 'shortlist').length
  const linesChecked = Object.keys(lineById).length
  const best = top3[0]
  const { state } = useStore()
  const picks = pickRecommendations(ranked, state.budget.cap)
  const overallPick = picks.find((p) => p.role === 'overall')
  const luxuryPick = picks.find((p) => p.role === 'luxury')

  return (
    <>
      {/* Hero */}
      <section className="relative -mt-16 overflow-hidden bg-navy-deep text-white sm:-mt-[4.5rem]" aria-labelledby="hero-title">
        <PhotoImg id="place-positano" fallbackId="place-dubrovnik-gruz" className="absolute inset-0 h-full w-full" imgClassName="opacity-80" credit="overlay" eager fallback="plain" />
        <div className="absolute inset-0 bg-gradient-to-b from-navy-deep/70 via-navy-deep/35 to-navy-deep/85" aria-hidden="true" />
        <div className="container-page relative flex min-h-[88vh] flex-col justify-end pb-14 pt-32 sm:pb-20">
          <p className="eyebrow mb-4 text-gold-bright">A family celebration · 2027</p>
          <h1 id="hero-title" className="max-w-4xl text-5xl text-white sm:text-6xl lg:text-7xl">
            Mom’s 80th — <span className="italic text-gold-bright">A Mediterranean Celebration</span>
          </h1>
          <p className="mt-6 max-w-2xl text-xl text-white/90 sm:text-2xl">Six travelers. One unforgettable trip. Finding the perfect cruise together.</p>
          <div className="mt-9 flex flex-wrap gap-3">
            <Link to="/options" className="btn btn-gold text-lg">
              Explore Our Cruise Options <span aria-hidden="true">→</span>
            </Link>
            <Link to="/compare?top=3" className="btn btn-ghost-light text-lg">
              Compare the Best Three
            </Link>
          </div>
          <dl className="mt-12 grid grid-cols-2 gap-x-6 gap-y-5 border-t border-white/25 pt-8 sm:grid-cols-3 lg:grid-cols-6">
            {ESSENTIALS.map((e) => (
              <div key={e.k}>
                <dt className="text-xs font-bold uppercase tracking-[0.16em] text-gold-bright">{e.k}</dt>
                <dd className="mt-1 text-lg leading-snug text-white">{e.v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* The short answer */}
      {best && (
        <section className="container-page py-16 sm:py-20" aria-labelledby="short-answer">
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-[1.1fr_1fr] lg:items-center">
            <div>
              <p className="eyebrow mb-3">The short answer</p>
              <h2 id="short-answer" className="text-3xl sm:text-4xl">
                If we had to choose today
              </h2>
              <p className="mt-5 text-xl leading-relaxed text-ink">
                We researched <strong>{linesChecked} cruise lines</strong> and every real sailing that fits our dates. {shortlistCount} made the shortlist.
                {overallPick && (
                  <>
                    {' '}
                    Within the {usd(state.budget.cap)} ceiling, the strongest fit for our priorities is{' '}
                    <Link to={`/cruise/${overallPick.r.sailing.id}`} className="font-semibold">
                      {cruiseLabel(overallPick.r.sailing)}, {formatDateRange(overallPick.r.sailing.departDate, overallPick.r.sailing.returnDate)}
                    </Link>{' '}
                    — about <strong>{usd(overallPick.r.scenarios.expected.total)}</strong> for the whole trip, including two nights on the Amalfi Coast.
                  </>
                )}
              </p>
              {luxuryPick && (
                <p className="mt-4 text-xl leading-relaxed text-ink">
                  If we can stretch, the most beautiful option is{' '}
                  <Link to={`/cruise/${luxuryPick.r.sailing.id}`} className="font-semibold">
                    {cruiseLabel(luxuryPick.r.sailing)}, {formatDateRange(luxuryPick.r.sailing.departDate, luxuryPick.r.sailing.returnDate)}
                  </Link>{' '}
                  at about <strong>{usd(luxuryPick.r.scenarios.expected.total)}</strong>
                  {luxuryPick.r.scenarios.expected.cappedAmount > state.budget.cap ? ` — roughly ${usd(luxuryPick.r.scenarios.expected.cappedAmount - state.budget.cap)} over the ceiling` : ''}.
                </p>
              )}
              <p className="mt-4 text-lg text-muted">
                That answer changes if your priorities change. Try <Link to="/decide">Decide Together</Link> to see how.
              </p>
              <div className="mt-7 flex flex-wrap gap-3">
                <Link to="/recommendation" className="btn btn-primary">
                  Read our recommendation
                </Link>
                <Link to="/summary" className="btn btn-outline">
                  One-page family summary
                </Link>
              </div>
            </div>
            <ol className="grid gap-4">
              {[
                ['Look at the options', 'Photos, ports and honest pros and cons for each cruise.', '/options'],
                ['Compare the finalists', 'Up to three side by side — the differences are highlighted.', '/compare'],
                ['Check the money', 'What the whole trip costs for six, with every assumption visible.', '/budget'],
                ['Decide together', 'Six quick questions that re-rank the cruises for us.', '/decide'],
              ].map(([t, d, to], i) => (
                <li key={t}>
                  <Link to={to} className="card flex min-h-20 items-center gap-5 p-5 no-underline transition-shadow hover:shadow-[var(--shadow-lift)]">
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-sea-soft font-display text-xl font-semibold text-sea">{i + 1}</span>
                    <span>
                      <span className="block text-lg font-semibold text-navy">{t}</span>
                      <span className="block text-muted">{d}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          </div>
        </section>
      )}

      {/* Top three */}
      <section className="bg-shell py-16 sm:py-20" aria-labelledby="top3">
        <div className="container-page">
          <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-2xl">
              <p className="eyebrow mb-3">Our three strongest options</p>
              <h2 id="top3" className="text-3xl sm:text-4xl">
                Ranked for our family, not for the brochure
              </h2>
            </div>
            <Link to="/options" className="btn btn-outline">
              See all options
            </Link>
          </div>
          <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
            {top3.map((r, i) => (
              <SailingCard key={r.sailing.id} r={r} awards={awards} rank={i + 1} />
            ))}
          </div>
        </div>
      </section>

      {/* Honesty note */}
      <section className="container-page py-16" aria-labelledby="how-we-know">
        <div className="grid gap-8 md:grid-cols-3">
          <div className="md:col-span-1">
            <p className="eyebrow mb-3">How to read this site</p>
            <h2 id="how-we-know" className="text-3xl">
              Real sailings, honest numbers
            </h2>
          </div>
          <div className="grid gap-6 text-lg md:col-span-2 md:grid-cols-2">
            <p>
              Every cruise here is a <strong>real, published 2027 sailing</strong>. Prices come from the cruise lines’ own websites where we could read them, and from
              reputable agencies where we couldn’t.
            </p>
            <p>
              Each number is labelled <strong>Confirmed</strong>, <strong>Agency source</strong>, <strong>Estimate</strong> or <strong>Needs quote</strong>. Nothing is a
              booking quote: fares change daily and cabin availability must be checked with the line.
            </p>
          </div>
        </div>
      </section>
    </>
  )
}
