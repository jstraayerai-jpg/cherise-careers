import { useEffect, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { PhotoImg, SectionHeading, formatDateRange } from '../components/ui'
import { usd } from '../lib/budget'
import { AMALFI_LABEL, heroPhoto, lineOf, shipOf } from '../lib/derive'
import { useStore } from '../lib/store'
import { useScored, type Scored } from '../lib/useScored'

interface Row {
  label: string
  help?: string
  cell: (r: Scored) => ReactNode
  /** numeric used to highlight the best cell; higher is better unless lowerIsBetter */
  metric?: (r: Scored) => number
  lowerIsBetter?: boolean
}

const ROWS: Row[] = [
  { label: 'Ship atmosphere', cell: (r) => <><strong>{r.sailing.atmosphere}.</strong> {lineOf(r.sailing).atmosphere}</>, metric: (r) => r.categoryScores.ship },
  { label: 'Dining', cell: (r) => r.sailing.diningSummary, metric: (r) => r.categoryScores.ship },
  {
    label: 'Room for the three of us',
    cell: (r) => {
      const c = r.budget.cabins.family
      return (
        <>
          <strong>{c.name}</strong>
          {c.sizeSqFt ? ` · ${c.sizeSqFt}` : ''} — sleeps {c.maxGuests ?? '?'}. {c.description}
        </>
      )
    },
  },
  {
    label: 'Amalfi Coast',
    cell: (r) => (
      <>
        <strong>{AMALFI_LABEL[r.sailing.amalfi.shipCalls]}.</strong> {r.sailing.amalfi.hoursOnCoast}
      </>
    ),
    metric: (r) => ({ 'amalfi-direct': 5, positano: 5, salerno: 4, sorrento: 3, naples: 2, none: 0 })[r.sailing.amalfi.shipCalls],
  },
  {
    label: 'Croatia & Montenegro',
    cell: (r) => (r.sailing.croatia.length ? r.sailing.croatia.join(', ') : 'No Croatia') + (r.sailing.montenegro ? ' · Montenegro (Kotor)' : ''),
    metric: (r) => r.sailing.croatia.length + (r.sailing.montenegro ? 0.5 : 0),
  },
  { label: 'Itinerary overall', cell: (r) => `${r.categoryScores.itinerary.toFixed(1)} / 10 — ${r.sailing.scores.itinerary.why}`, metric: (r) => r.categoryScores.itinerary },
  { label: 'Noah suitability', cell: (r) => `${r.sailing.noahStatus}. ${r.sailing.scores.noah.why}`, metric: (r) => r.categoryScores.noah },
  { label: 'Nursery / babysitting', cell: (r) => `${lineOf(r.sailing).childcareSummary.text} ${lineOf(r.sailing).babysitting.text}` },
  { label: 'All six dining together', cell: (r) => lineOf(r.sailing).diningTogether.text, metric: (r) => r.categoryScores.group },
  {
    label: 'Transfers we’d arrange',
    cell: (r) => {
      const t = r.sailing.transfers
      return (
        <>
          Before: {t.toShip.from} → {t.toShip.to} ({Math.round(t.toShip.minutes.expected / 60 * 10) / 10} h). After: {t.fromShip.from} → {t.fromShip.to} (
          {Math.round(t.fromShip.minutes.expected / 60 * 10) / 10} h).{t.openJaw ? ' Fly into one city, home from another.' : ''}
        </>
      )
    },
    metric: (r) => -(r.sailing.transfers.toShip.minutes.expected + r.sailing.transfers.fromShip.minutes.expected),
  },
  {
    label: 'Cruise cost, all six',
    cell: (r) => (
      <>
        <strong className="font-display text-xl text-navy">{usd(r.scenarios.expected.cruiseTotal)}</strong>
        <span className="block text-sm text-muted">
          range {usd(r.scenarios.low.cruiseTotal)}–{usd(r.scenarios.high.cruiseTotal)}
        </span>
      </>
    ),
    metric: (r) => r.scenarios.expected.cruiseTotal,
    lowerIsBetter: true,
  },
  {
    label: 'Whole vacation (expected)',
    cell: (r) => (
      <>
        <strong className="font-display text-xl text-navy">{usd(r.scenarios.expected.total)}</strong>
        <span className="block text-sm text-muted">
          {r.scenarios.expected.remaining >= 0 ? `${usd(r.scenarios.expected.remaining)} under the cap` : `${usd(-r.scenarios.expected.remaining)} over the cap`}
        </span>
      </>
    ),
    metric: (r) => r.scenarios.expected.total,
    lowerIsBetter: true,
  },
  { label: 'Value for money', cell: (r) => `${r.categoryScores.value.toFixed(1)} / 10`, metric: (r) => r.categoryScores.value },
  {
    label: 'Overall fit for us',
    cell: (r) => <strong className="font-display text-2xl text-navy">{r.total}</strong>,
    metric: (r) => r.total,
  },
]

export default function Compare() {
  const { ranked, byId } = useScored()
  const { state, set, toggleCompare } = useStore()
  const [params] = useSearchParams()
  const shortlist = ranked.filter((r) => r.sailing.tier === 'shortlist' && r.eligible)

  useEffect(() => {
    if (params.get('top') === '3') set((s) => ({ ...s, compare: shortlist.slice(0, 3).map((r) => r.sailing.id) }))
    else if (state.compare.length === 0 && shortlist.length) set((s) => ({ ...s, compare: shortlist.slice(0, 3).map((r) => r.sailing.id) }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.get('top')])

  const chosen = state.compare.map((id) => byId[id]).filter(Boolean)
  const [pickerOpen, setPickerOpen] = useState(false)

  return (
    <div className="container-page py-12 sm:py-16">
      <SectionHeading
        as="h1"
        eyebrow="Side by side"
        title="Compare up to three cruises"
        intro="The best value in each row is marked in green. Rows where the cruises genuinely differ are where our decision really lies."
      />

      <div className="no-print mb-8 rounded-2xl border border-line bg-shell p-4">
        <button type="button" className="btn btn-quiet btn-sm w-full sm:hidden" aria-expanded={pickerOpen} onClick={() => setPickerOpen((o) => !o)}>
          {pickerOpen ? 'Done choosing' : `Change cruises (${chosen.length}/3 chosen)`}
        </button>
        <div className={pickerOpen ? 'mt-4 block' : 'hidden sm:block'}>
        <p className="mb-3 font-semibold text-navy">
          Choose cruises to compare ({chosen.length}/3){chosen.length >= 3 && <span className="font-normal text-muted"> — tap a selected cruise to remove it before adding another</span>}
        </p>
        <div className="flex flex-wrap gap-2">
          {ranked
            .filter((r) => r.sailing.tier === 'shortlist')
            .map((r) => {
              const on = state.compare.includes(r.sailing.id)
              const full = !on && state.compare.length >= 3
              return (
                <button
                  key={r.sailing.id}
                  onClick={() => toggleCompare(r.sailing.id)}
                  aria-pressed={on}
                  disabled={full}
                  className={`btn btn-sm ${on ? 'btn-primary' : 'btn-quiet'} disabled:cursor-not-allowed disabled:opacity-60`}
                >
                  {on ? '✓ ' : '+ '}
                  {shipOf(r.sailing).name} · {formatDateRange(r.sailing.departDate, r.sailing.returnDate)}
                </button>
              )
            })}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link to="/compare?top=3" className="btn btn-outline btn-sm">
            Reset to our top three
          </Link>
        </div>
        </div>
      </div>

      {chosen.length === 0 ? (
        <p className="rounded-2xl bg-shell p-8 text-center text-lg">Pick at least one cruise above.</p>
      ) : (
        <>
        <MobileCompare chosen={chosen} />
        <div className="hidden overflow-x-auto rounded-[var(--radius-card)] border border-line bg-white sm:block" data-testid="compare-table">
          <table className="w-full min-w-[760px] table-fixed border-collapse text-left">
            <caption className="sr-only">Comparison of selected cruises</caption>
            <thead>
              <tr>
                <th scope="col" className="w-40 bg-shell p-4 align-bottom text-sm font-semibold uppercase tracking-wide text-muted sm:w-48">
                  Factor
                </th>
                {chosen.map((r) => (
                  <th key={r.sailing.id} scope="col" className="border-l border-line p-0 align-top">
                    <PhotoImg id={heroPhoto(r.sailing)} className="aspect-[16/9] w-full" credit="none" />
                    <div className="p-4">
                      <p className="text-sm font-bold uppercase tracking-wide text-terracotta">{lineOf(r.sailing).name}</p>
                      <Link to={`/cruise/${r.sailing.id}`} className="font-display text-xl font-semibold text-navy">
                        {shipOf(r.sailing).name}
                      </Link>
                      <p className="text-sm text-muted">
                        {formatDateRange(r.sailing.departDate, r.sailing.returnDate)} · {r.sailing.embarkLabel} → {r.sailing.disembarkLabel}
                      </p>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ROWS.map((row) => {
                let best: number | null = null
                let differ = false
                if (row.metric && chosen.length > 1) {
                  const vals = chosen.map((r) => row.metric!(r))
                  best = row.lowerIsBetter ? Math.min(...vals) : Math.max(...vals)
                  const spread = Math.max(...vals) - Math.min(...vals)
                  differ = row.lowerIsBetter ? spread > 1500 : spread >= 0.75
                }
                return (
                  <tr key={row.label} className="border-t border-line align-top">
                    <th scope="row" className="bg-shell p-4 text-[0.98rem] font-semibold text-navy">
                      {row.label}
                      {differ && <span className="mt-1 block text-xs font-bold uppercase tracking-wide text-terracotta">Real difference</span>}
                    </th>
                    {chosen.map((r) => {
                      const isBest = row.metric && best !== null && differ && row.metric(r) === best
                      return (
                        <td key={r.sailing.id} className={`border-l border-line p-4 text-[0.98rem] ${isBest ? 'bg-sea-soft' : ''}`}>
                          {isBest && <span className="mb-1 inline-block rounded-full bg-sea px-2 py-0.5 text-xs font-bold text-white">Best here</span>}
                          <div>{row.cell(r)}</div>
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
              <tr className="border-t border-line align-top">
                <th scope="row" className="bg-shell p-4 font-semibold text-navy">
                  Why we’d love it
                </th>
                {chosen.map((r) => (
                  <td key={r.sailing.id} className="border-l border-line p-4">
                    <ul className="list-disc space-y-1 pl-5">
                      {r.sailing.whyLove.slice(0, 3).map((x) => (
                        <li key={x}>{x}</li>
                      ))}
                    </ul>
                  </td>
                ))}
              </tr>
              <tr className="border-t border-line align-top">
                <th scope="row" className="bg-shell p-4 font-semibold text-navy">
                  Why it might not work
                </th>
                {chosen.map((r) => (
                  <td key={r.sailing.id} className="border-l border-line p-4">
                    <ul className="list-disc space-y-1 pl-5">
                      {r.sailing.whyNot.slice(0, 3).map((x) => (
                        <li key={x}>{x}</li>
                      ))}
                    </ul>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        </>
      )}
    </div>
  )
}

const DOTS = ['#24507a', '#3f7f72', '#a9532f']

/** Phone layout: one factor at a time, the chosen cruises stacked underneath. */
function MobileCompare({ chosen }: { chosen: Scored[] }) {
  return (
    <div className="grid gap-4 sm:hidden" data-testid="compare-mobile">
      <ul className="grid gap-2">
        {chosen.map((r, i) => (
          <li key={r.sailing.id} className="flex items-center gap-3 rounded-2xl border border-line bg-white p-3">
            <span className="h-4 w-4 shrink-0 rounded-full" style={{ background: DOTS[i] }} aria-hidden="true" />
            <PhotoImg id={heroPhoto(r.sailing)} className="h-12 w-16 shrink-0 rounded-lg" credit="none" />
            <Link to={`/cruise/${r.sailing.id}`} className="font-semibold">
              {shipOf(r.sailing).name}
              <span className="block text-sm font-normal text-muted">{formatDateRange(r.sailing.departDate, r.sailing.returnDate)}</span>
            </Link>
          </li>
        ))}
      </ul>
      {ROWS.map((row) => {
        let best: number | null = null
        let differ = false
        if (row.metric && chosen.length > 1) {
          const vals = chosen.map((r) => row.metric!(r))
          best = row.lowerIsBetter ? Math.min(...vals) : Math.max(...vals)
          const spread = Math.max(...vals) - Math.min(...vals)
          differ = row.lowerIsBetter ? spread > 1500 : spread >= 0.75
        }
        return (
          <section key={row.label} className="rounded-2xl border border-line bg-white p-4">
            <h2 className="font-sans text-lg font-bold text-navy">
              {row.label}
              {differ && <span className="ml-2 align-middle text-xs font-bold uppercase tracking-wide text-terracotta">Real difference</span>}
            </h2>
            <ul className="mt-2 grid gap-3">
              {chosen.map((r, i) => {
                const isBest = row.metric && best !== null && differ && row.metric(r) === best
                return (
                  <li key={r.sailing.id} className={`flex gap-3 rounded-xl p-2 ${isBest ? 'bg-sea-soft' : ''}`}>
                    <span className="mt-1.5 h-3 w-3 shrink-0 rounded-full" style={{ background: DOTS[i] }} aria-hidden="true" />
                    <div className="text-[0.98rem]">
                      <span className="font-semibold">{shipOf(r.sailing).name}: </span>
                      {row.cell(r)}
                      {isBest && <span className="ml-1 rounded-full bg-sea px-2 py-0.5 text-xs font-bold text-white">Best here</span>}
                    </div>
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
    </div>
  )
}
