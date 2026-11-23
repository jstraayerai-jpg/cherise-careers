import { assumptions, sourceById } from '../data'
import { usd } from '../lib/budget'
import { AMALFI_LABEL, keyPorts, shipOf, cruiseLabel } from '../lib/derive'
import { pickRecommendations, uncertainties } from '../lib/recommend'
import { useStore } from '../lib/store'
import { useScored } from '../lib/useScored'
import { PhotoImg, formatDateRange } from '../components/ui'

const QUESTIONS = [
  'Can you hold three cabins together on the same deck for all six of us?',
  'What is Mom’s exact single-occupancy fare, and is there a reduced solo supplement?',
  'What does Noah (17–18 months) pay — fare, taxes and gratuities — and can we have a crib?',
  'Does the crib fit in the family cabin with room to move?',
  'Which children’s programmes and babysitting run on this exact sailing, at what hours and cost?',
  'Can all six of us have a table together every evening, with a high chair?',
  'Which promotion applies today, and when does it expire?',
  'What is the deposit, when is it non-refundable, and when is final payment due?',
  'Is the Amalfi call a tender, and what happens if the sea is too rough?',
]

export default function Summary() {
  const { ranked } = useScored()
  const { state } = useStore()
  const picks = pickRecommendations(ranked, state.budget.cap)
  const today = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
  return (
    <div className="container-page max-w-5xl py-10 print:max-w-none print:p-0">
      <div className="no-print mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-shell p-4">
        <p>This page is laid out to print on a few sheets, or to save as a PDF.</p>
        <button className="btn btn-primary" onClick={() => window.print()}>
          Print or save as PDF
        </button>
      </div>

      <header className="border-b-2 border-navy pb-5">
        <p className="eyebrow">Family summary · prepared {today}</p>
        <h1 className="mt-2 text-4xl">Mom’s 80th — A Mediterranean Celebration</h1>
        <p className="mt-2 text-lg">
          Six travellers (five adults and Noah, 17–18 months) · late May / early June 2027 · cruise of up to 7 nights · Amalfi Coast first, Croatia hoped for · {usd(state.budget.cap)}{' '}
          ceiling ({state.budget.capMode === 'cruise-only' ? 'cruise only' : 'whole trip'}), flights extra.
        </p>
      </header>

      <section className="mt-8">
        <h2 className="text-2xl">Our top three</h2>
        <div className="mt-4 grid gap-6">
          {picks.map((p, i) => {
            const s = p.r.sailing
            return (
              <article key={p.role} className="break-inside-avoid rounded-2xl border border-line p-5">
                <div className="flex gap-5">
                  <PhotoImg id={shipOf(s).photos[0]} className="hidden h-28 w-44 shrink-0 rounded-xl sm:block print:block" credit="none" />
                  <div className="min-w-0">
                    <p className="eyebrow">
                      {i + 1}. {p.title}
                    </p>
                    <h3 className="mt-1 text-2xl">
                      {cruiseLabel(s)}
                    </h3>
                    <p className="font-semibold">
                      {formatDateRange(s.departDate, s.returnDate)} · {s.nights} nights · {s.embarkLabel} → {s.disembarkLabel}
                    </p>
                    <p className="text-[0.98rem]">{keyPorts(s, 9).join(' · ')}</p>
                    <p className="text-[0.98rem] text-muted">
                      {AMALFI_LABEL[s.amalfi.shipCalls]} · Croatia: {s.croatia.length ? s.croatia.join(', ') : 'none'} · Fit score {p.r.total}/100
                    </p>
                  </div>
                </div>
                <div className="mt-4 grid gap-4 sm:grid-cols-3">
                  <div>
                    <p className="font-semibold text-good">For</p>
                    <ul className="list-disc pl-5 text-[0.95rem]">
                      {s.whyLove.slice(0, 3).map((x) => (
                        <li key={x}>{x}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <p className="font-semibold text-terracotta">Against</p>
                    <ul className="list-disc pl-5 text-[0.95rem]">
                      {s.whyNot.slice(0, 3).map((x) => (
                        <li key={x}>{x}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <p className="font-semibold">Money</p>
                    <p className="text-[0.95rem]">
                      Cruise for six ≈ <strong>{usd(p.r.scenarios.expected.cruiseTotal)}</strong>
                      <br />
                      Whole trip ≈ <strong>{usd(p.r.scenarios.expected.total)}</strong> (range {usd(p.r.scenarios.low.total)}–{usd(p.r.scenarios.high.total)})
                    </p>
                    <p className="mt-1 text-sm text-muted">Fares checked {s.pricing.priceCheckedOn}. {uncertainties(p.r)[0] ?? ''}</p>
                  </div>
                </div>
                <p className="mt-3 text-sm">
                  Official page:{' '}
                  <a href={s.officialUrl} className="print-url break-all">
                    {s.officialUrl}
                  </a>
                </p>
              </article>
            )
          })}
        </div>
      </section>

      <section className="mt-8 break-inside-avoid">
        <h2 className="text-2xl">Price assumptions</h2>
        <ul className="mt-3 list-disc pl-5 text-[0.98rem]">
          <li>Three cabins: us + Noah together, Mom solo, my sister & Curtis together. Recommended cabin categories as shown on each cruise page.</li>
          <li>
            Hotels: {state.budget.hotelTier} tier, 3 rooms; nights before/after per cruise plan
            {state.budget.nightsBefore !== null || state.budget.nightsAfter !== null ? ' (set manually)' : ' (two Amalfi nights + an arrival night)'}.
          </li>
          <li>Private van transfers for six; excursions, a birthday dinner{state.budget.includeBoatDay ? ' and a private boat day' : ''}, meals ashore and a {state.budget.contingencyPct}% buffer.</li>
          <li>
            Exchange rates: €1 = ${assumptions.fx.EURtoUSD}, £1 = ${assumptions.fx.GBPtoUSD}. Assumptions updated {assumptions.updated}.
          </li>
          <li>No figure here is a booking quote. Fares change daily; promotions expire.</li>
        </ul>
      </section>

      <section className="mt-8 break-inside-avoid">
        <h2 className="text-2xl">Questions to ask before booking</h2>
        <ol className="mt-3 list-decimal pl-5 text-[0.98rem]">
          {QUESTIONS.map((q) => (
            <li key={q}>{q}</li>
          ))}
        </ol>
      </section>

      <section className="mt-8 break-inside-avoid">
        <h2 className="text-2xl">Sources</h2>
        <ul className="mt-3 grid gap-1 text-sm">
          {Array.from(new Set(picks.flatMap((p) => p.r.sailing.sources)))
            .map((id) => sourceById[id])
            .filter(Boolean)
            .map((s) => (
              <li key={s.id}>
                {s.title} —{' '}
                <a href={s.url} className="print-url break-all">
                  {s.url}
                </a>{' '}
                (checked {s.accessed})
              </li>
            ))}
        </ul>
      </section>
    </div>
  )
}
