import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { SailingCard } from '../components/SailingCard'
import { SectionHeading, formatDateRange } from '../components/ui'
import { lines } from '../data'
import { usdK } from '../lib/budget'
import { lineOf, cruiseLabel } from '../lib/derive'
import { useScored } from '../lib/useScored'

type Sort = 'fit' | 'price' | 'date'
const FILTERS = [
  { key: 'amalfi', label: 'Ship stops on the Amalfi Coast' },
  { key: 'croatia', label: 'Visits Croatia' },
  { key: 'budget', label: 'Within the $40k cap' },
  { key: 'childcare', label: 'Some childcare for Noah' },
  { key: 'luxury', label: 'Luxury lines only' },
] as const
type FilterKey = (typeof FILTERS)[number]['key']

export default function Options() {
  const { ranked, awards } = useScored()
  const [sort, setSort] = useState<Sort>('fit')
  const [on, setOn] = useState<Record<FilterKey, boolean>>({ amalfi: false, croatia: false, budget: false, childcare: false, luxury: false })

  const shortlist = useMemo(() => {
    let list = ranked.filter((r) => r.sailing.tier === 'shortlist')
    if (on.amalfi) list = list.filter((r) => r.sailing.hasAmalfiCoast !== 'none')
    if (on.croatia) list = list.filter((r) => r.sailing.croatia.length > 0)
    if (on.budget) list = list.filter((r) => r.hard.find((h) => h.key === 'budget')?.pass !== false)
    if (on.childcare) list = list.filter((r) => lineOf(r.sailing).programs.some((p) => p.dropOff))
    if (on.luxury) list = list.filter((r) => lineOf(r.sailing).tier === 'luxury')
    if (sort === 'price') list = [...list].sort((a, b) => a.scenarios.expected.total - b.scenarios.expected.total)
    if (sort === 'date') list = [...list].sort((a, b) => a.sailing.departDate.localeCompare(b.sailing.departDate))
    return list
  }, [ranked, on, sort])

  const archive = ranked.filter((r) => r.sailing.tier === 'archive')
  const ineligibleLines = lines.filter((l) => !l.toddlerEligible)
  const rankOf = (id: string) => ranked.filter((r) => r.sailing.tier === 'shortlist').findIndex((r) => r.sailing.id === id) + 1

  return (
    <div className="container-page py-12 sm:py-16">
      <SectionHeading
        as="h1"
        eyebrow="The shortlist"
        title="Our cruise options"
        intro={
          <>
            Real 2027 sailings that fit our dates, take a toddler and last no more than seven nights. Ranked by the family’s priorities — you can change those on{' '}
            <Link to="/decide">Decide Together</Link>.
          </>
        }
      />

      <div className="no-print mb-8 flex flex-col gap-4 rounded-2xl border border-line bg-shell p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
        <fieldset className="-mx-1 flex min-w-0 gap-2 overflow-x-auto px-1 pb-1 sm:flex-wrap">
          <legend className="sr-only">Show only</legend>
          {FILTERS.map((f) => (
            <label
              key={f.key}
              className={`relative inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-full border px-4 font-semibold transition-colors ${
                on[f.key] ? 'border-navy bg-navy text-white' : 'border-line bg-white text-navy hover:bg-sand'
              }`}
            >
              <input type="checkbox" className="sr-only" checked={on[f.key]} onChange={() => setOn((o) => ({ ...o, [f.key]: !o[f.key] }))} />
              <span aria-hidden="true">{on[f.key] ? '✓' : '+'}</span>
              {f.label}
            </label>
          ))}
        </fieldset>
        <label className="flex items-center gap-3 font-semibold text-navy">
          Sort by
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="min-h-11 rounded-xl border border-line bg-white px-3">
            <option value="fit">Best fit for us</option>
            <option value="price">Lowest total cost</option>
            <option value="date">Departure date</option>
          </select>
        </label>
      </div>

      <p className="mb-6 text-muted" aria-live="polite">
        Showing {shortlist.length} of {ranked.filter((r) => r.sailing.tier === 'shortlist').length} shortlisted cruises.
      </p>

      {shortlist.length === 0 ? (
        <p className="rounded-2xl bg-shell p-8 text-center text-lg">No cruise matches all of those filters. Try removing one.</p>
      ) : (
        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
          {shortlist.map((r) => (
            <SailingCard key={r.sailing.id} r={r} awards={awards} rank={rankOf(r.sailing.id)} />
          ))}
        </div>
      )}

      <section className="mt-20" aria-labelledby="archive">
        <SectionHeading
          eyebrow="Also considered"
          title="Sailings we looked at and set aside"
          id="archive"
          intro="Real sailings that miss on dates, length, budget, or the Amalfi Coast. Kept here so nothing is silently left out."
        />
        <div className="overflow-hidden rounded-2xl border border-line bg-white">
          <ul className="divide-y divide-line">
            {archive.map((r) => (
              <li key={r.sailing.id} className="grid gap-2 p-5 md:grid-cols-[1.2fr_2fr_auto] md:items-center">
                <div>
                  <p className="font-semibold text-navy">
                    {cruiseLabel(r.sailing)}
                  </p>
                  <p className="text-sm text-muted">
                    {formatDateRange(r.sailing.departDate, r.sailing.returnDate)} · {r.sailing.nights} nights · {r.sailing.embarkLabel} → {r.sailing.disembarkLabel}
                  </p>
                </div>
                <p className="text-[0.98rem]">{r.sailing.archiveReason}</p>
                <div className="flex items-center gap-3 md:justify-end">
                  <span className="text-sm text-muted tabular">≈ {usdK(r.scenarios.expected.total)} trip</span>
                  <Link to={`/cruise/${r.sailing.id}`} className="btn btn-quiet btn-sm">
                    Details
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {ineligibleLines.length > 0 && (
        <section className="mt-16" aria-labelledby="ineligible">
          <h2 id="ineligible" className="mb-4 text-2xl">
            Lines that can’t take Noah
          </h2>
          <div className="grid gap-4 md:grid-cols-2">
            {ineligibleLines.map((l) => (
              <div key={l.id} className="rounded-2xl border border-[#e8c3ae] bg-terracotta-soft p-5">
                <p className="font-semibold text-navy">{l.name}</p>
                <p className="mt-1">{l.minimumAge.text}</p>
                {l.notes && <p className="mt-2 text-sm text-muted">{l.notes}</p>}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
