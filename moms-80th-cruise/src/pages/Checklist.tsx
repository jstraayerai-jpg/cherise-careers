import { Link } from 'react-router-dom'
import { ExternalLink, SectionHeading } from '../components/ui'
import { usd } from '../lib/budget'
import { lineOf, shipOf } from '../lib/derive'
import { pickRecommendations } from '../lib/recommend'
import { useStore } from '../lib/store'
import { useScored } from '../lib/useScored'

const ITEMS: { id: string; title: string; detail: string }[] = [
  { id: 'guests', title: 'Confirm all six travellers', detail: 'Full names exactly as on passports, dates of birth (Noah’s age on sailing day matters), passport expiry at least 6 months after the trip.' },
  { id: 'dates', title: 'Confirm the dates', detail: 'Leah graduates May 15. Check work leave for everyone and the flight days either side of the cruise.' },
  { id: 'cabins', title: 'Confirm three-cabin availability', detail: 'Ask for all three cabins on the same deck and close together — ideally the family cabin and Mom’s side by side or connecting.' },
  { id: 'solo', title: 'Confirm Mom’s actual solo price', detail: 'Ask for the single-occupancy fare in writing, and whether a solo-specific cabin or reduced supplement is available on this sailing.' },
  { id: 'infant', title: 'Confirm Noah’s fare and crib', detail: 'Ask what a 17–18-month-old third guest pays (fare, taxes, gratuities) and request a crib/Pack ’n Play in the cabin at booking. Confirm the cabin’s floor space fits it.' },
  { id: 'childcare', title: 'Confirm childcare for this exact voyage', detail: 'Programmes and babysitting can vary by sailing. Ask: minimum age, hours (including evenings), cost, and whether parents must stay.' },
  { id: 'dining', title: 'Confirm all six can dine together', detail: 'Ask for a table for six (with a high chair) every night, especially if we book different cabin classes.' },
  { id: 'quote', title: 'Request a formal total-price quote', detail: 'One written quote for all three cabins: fares, taxes and port fees, gratuities, any promotion, and what is included. Enter it on the Budget page.' },
  { id: 'terms', title: 'Review deposit, cancellation and final-payment dates', detail: 'Note when the deposit becomes non-refundable and when final payment is due. Consider travel insurance that covers pre-existing conditions for Mom.' },
  { id: 'amalfi', title: 'Plan the Amalfi Coast stay', detail: 'Book a hotel with road-level or lift access, three rooms (or a family suite), and a licensed private van with a toddler car seat requested in writing.' },
  { id: 'flights', title: 'Book flights and transfers', detail: 'Arrive at least one day before embarkation. Check open-jaw flights (into one city, home from another) for the cruise you choose.' },
]

export default function Checklist() {
  const { state, set } = useStore()
  const { ranked } = useScored()
  const picks = pickRecommendations(ranked, state.budget.cap)
  const done = ITEMS.filter((i) => state.checklist[i.id]).length
  const toggle = (id: string) => set((s) => ({ ...s, checklist: { ...s.checklist, [id]: !s.checklist[id] } }))

  return (
    <div className="container-page py-12 sm:py-16">
      <SectionHeading as="h1" eyebrow="Next steps" title="Booking checklist" intro="Everything to confirm before we pay a deposit. Ticks are saved in this browser." />
      <p className="mb-4 font-semibold text-navy" aria-live="polite">
        {done} of {ITEMS.length} done
      </p>
      <div className="mb-8 h-3 w-full max-w-xl rounded-full bg-sand">
        <div className="h-3 rounded-full bg-sea transition-all" style={{ width: `${(done / ITEMS.length) * 100}%` }} />
      </div>
      <ol className="grid max-w-3xl gap-3">
        {ITEMS.map((it, i) => {
          const on = !!state.checklist[it.id]
          return (
            <li key={it.id}>
              <label className={`flex cursor-pointer gap-4 rounded-2xl border p-5 transition-colors ${on ? 'border-[#b9d8cf] bg-sea-soft' : 'border-line bg-white hover:bg-shell'}`}>
                <input type="checkbox" checked={on} onChange={() => toggle(it.id)} className="mt-1 h-6 w-6 shrink-0 accent-[#3f7f72]" />
                <span>
                  <span className={`block text-lg font-semibold ${on ? 'text-sea line-through decoration-2' : 'text-navy'}`}>
                    {i + 1}. {it.title}
                  </span>
                  <span className="block text-[0.98rem] text-ink">{it.detail}</span>
                </span>
              </label>
            </li>
          )
        })}
      </ol>

      <section className="mt-14" aria-labelledby="links">
        <h2 id="links" className="text-3xl">
          Official booking links for our three picks
        </h2>
        <ul className="mt-5 grid gap-4 md:grid-cols-3">
          {picks.map((p) => (
            <li key={p.role} className="card p-5">
              <p className="eyebrow">{p.title}</p>
              <p className="mt-1 font-display text-xl font-semibold text-navy">
                {lineOf(p.r.sailing).name} {shipOf(p.r.sailing).name}
              </p>
              <p className="text-sm text-muted">~{usd(p.r.scenarios.expected.total)} whole trip</p>
              <div className="mt-3 grid gap-2">
                <ExternalLink href={p.r.sailing.officialUrl} className="btn btn-primary btn-sm">
                  Official sailing page
                </ExternalLink>
                <ExternalLink href={p.r.sailing.pricing.quoteUrl} className="btn btn-outline btn-sm">
                  Request a quote
                </ExternalLink>
              </div>
            </li>
          ))}
        </ul>
        <p className="mt-6 text-muted">
          Tip: a cruise-specialist travel agent can hold all three cabins together and often adds onboard credit at no cost. Bring the <Link to="/summary">printable summary</Link> and the
          questions above.
        </p>
      </section>
    </div>
  )
}
