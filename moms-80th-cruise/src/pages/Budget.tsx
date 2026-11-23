import { useMemo, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Bar as RBar, BarChart, CartesianGrid, LabelList, Legend, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { BudgetBreakdown } from '../components/BudgetBreakdown'
import { SectionHeading, StatusChip, formatDateRange } from '../components/ui'
import { assumptions, sourceById } from '../data'
import { DEFAULT_SETTINGS, recommendedNights, usd, usdK, type BudgetSettings } from '../lib/budget'
import { lineOf, shipOf, cruiseLabel } from '../lib/derive'
import { useStore } from '../lib/store'
import { useScored, type Scored } from '../lib/useScored'

const CRUISE_COLOR = '#2563a6'
const LAND_COLOR = '#b9822f'

export default function Budget() {
  const { ranked } = useScored()
  const { state, set } = useStore()
  const b = state.budget
  const [params, setParams] = useSearchParams()
  const shortlist = ranked.filter((r) => r.sailing.tier === 'shortlist')
  const selectedId = params.get('cruise') ?? shortlist[0]?.sailing.id
  const sel = ranked.find((r) => r.sailing.id === selectedId) ?? shortlist[0]
  const update = (patch: Partial<BudgetSettings>) => set((s) => ({ ...s, budget: { ...s.budget, ...patch } }))

  const chartData = useMemo(
    () =>
      [...shortlist]
        .sort((a, b2) => a.scenarios.expected.total - b2.scenarios.expected.total)
        .map((r) => ({
          name: `${shipOf(r.sailing).name}|${formatDateRange(r.sailing.departDate, r.sailing.returnDate).replace(', 2027', '')}`,
          Cruise: r.scenarios.expected.cruiseTotal,
          'On land': r.scenarios.expected.tripExtras + r.scenarios.expected.contingency,
          total: r.scenarios.expected.total,
          id: r.sailing.id,
        })),
    [shortlist],
  )

  if (!sel) return null
  const rec = recommendedNights(sel.sailing)
  const narrow = typeof window !== 'undefined' && window.innerWidth < 640

  return (
    <div className="container-page py-12 sm:py-16">
      <SectionHeading
        as="h1"
        eyebrow="The money"
        title="What the whole trip would cost"
        intro={
          <>
            Five adults and Noah, three rooms, flights excluded. Change any setting and every page on the site updates. Mom’s cap is{' '}
            <strong>{usd(b.cap)}</strong> — a ceiling, not a target.
          </>
        }
      />

      {/* Controls */}
      <section aria-labelledby="settings" className="no-print card mb-10 p-5 sm:p-7">
        <h2 id="settings" className="text-2xl">
          Our assumptions
        </h2>
        <div className="mt-5 grid gap-6 md:grid-cols-2 xl:grid-cols-3">
          <Field label="The $40k cap covers…">
            <Segmented
              value={b.capMode}
              onChange={(v) => update({ capMode: v as BudgetSettings['capMode'] })}
              options={[
                { v: 'whole-trip', l: 'Whole trip' },
                { v: 'cruise-only', l: 'Cruise only' },
              ]}
            />
          </Field>
          <Field label={`Maximum budget: ${usd(b.cap)}`}>
            <input type="range" min={25000} max={50000} step={500} value={b.cap} onChange={(e) => update({ cap: Number(e.target.value) })} className="w-full accent-[#1b2f4b]" aria-label="Maximum budget" />
          </Field>
          <Field label="Room level for us and for my sister & Curtis">
            <Segmented
              value={b.cabinTier}
              onChange={(v) => update({ cabinTier: v as BudgetSettings['cabinTier'] })}
              options={[
                { v: 'entry', l: 'Lowest that fits' },
                { v: 'default', l: 'Recommended' },
                { v: 'upgrade', l: 'One step up' },
              ]}
            />
          </Field>
          <Field label="Mom’s room">
            <Segmented
              value={b.momTier}
              onChange={(v) => update({ momTier: v as BudgetSettings['momTier'] })}
              options={[
                { v: 'entry', l: 'Lowest' },
                { v: 'default', l: 'Recommended' },
                { v: 'upgrade', l: 'One step up' },
              ]}
            />
          </Field>
          <Field label="Number of cabins">
            <Segmented
              value={b.familyLayout}
              onChange={(v) => update({ familyLayout: v as BudgetSettings['familyLayout'] })}
              options={[
                { v: 'one-cabin', l: '3 cabins' },
                { v: 'two-cabins', l: '4 (we take two)' },
              ]}
            />
          </Field>
          <Field label="Hotel quality on land">
            <Segmented value={b.hotelTier} onChange={(v) => update({ hotelTier: v })} options={assumptions.hotelTiers.map((t) => ({ v: t.id, l: t.label }))} />
          </Field>
          <Field label={`Hotel nights before the cruise: ${b.nightsBefore ?? `${rec.before} (suggested)`}`}>
            <Stepper value={b.nightsBefore ?? rec.before} min={0} max={4} onChange={(v) => update({ nightsBefore: v })} label="nights before" />
          </Field>
          <Field label={`Hotel nights after the cruise: ${b.nightsAfter ?? `${rec.after} (suggested)`}`}>
            <Stepper value={b.nightsAfter ?? rec.after} min={0} max={4} onChange={(v) => update({ nightsAfter: v })} label="nights after" />
          </Field>
          <Field label="Getting around on land">
            <Segmented
              value={b.transportStyle}
              onChange={(v) => update({ transportStyle: v as BudgetSettings['transportStyle'] })}
              options={[
                { v: 'private', l: 'Private van' },
                { v: 'mixed', l: 'Trains & ferries' },
              ]}
            />
          </Field>
          <Field label={`Excursions per adult per port day: ${usd(b.excursionPerAdultPortDay ?? assumptions.excursionPerAdultPortDayUSD.expected)}`}>
            <input
              type="range"
              min={0}
              max={300}
              step={10}
              value={b.excursionPerAdultPortDay ?? assumptions.excursionPerAdultPortDayUSD.expected}
              onChange={(e) => update({ excursionPerAdultPortDay: Number(e.target.value) })}
              className="w-full accent-[#1b2f4b]"
              aria-label="Excursion budget per adult per port day"
            />
          </Field>
          <Field label={`Birthday dinner: ${usd(b.celebrationDinner ?? assumptions.celebrationDinnerUSD.expected)}`}>
            <input
              type="range"
              min={0}
              max={3000}
              step={50}
              value={b.celebrationDinner ?? assumptions.celebrationDinnerUSD.expected}
              onChange={(e) => update({ celebrationDinner: Number(e.target.value) })}
              className="w-full accent-[#1b2f4b]"
              aria-label="Celebration dinner budget"
            />
            <label className="mt-2 flex items-center gap-2">
              <input type="checkbox" checked={b.includeBoatDay} onChange={(e) => update({ includeBoatDay: e.target.checked })} className="h-5 w-5 accent-[#1b2f4b]" />
              Include a private boat day on the coast (~{usd(assumptions.boatDayUSD.expected)})
            </label>
          </Field>
          <Field label={`Meals ashore & spending per adult per day: ${usd(b.miscPerPersonDay ?? assumptions.miscPerPersonDayUSD.expected)}`}>
            <input
              type="range"
              min={0}
              max={200}
              step={5}
              value={b.miscPerPersonDay ?? assumptions.miscPerPersonDayUSD.expected}
              onChange={(e) => update({ miscPerPersonDay: Number(e.target.value) })}
              className="w-full accent-[#1b2f4b]"
              aria-label="Miscellaneous spending per adult per day"
            />
          </Field>
          <Field label={`Contingency buffer: ${b.contingencyPct}%`}>
            <input type="range" min={0} max={15} step={1} value={b.contingencyPct} onChange={(e) => update({ contingencyPct: Number(e.target.value) })} className="w-full accent-[#1b2f4b]" aria-label="Contingency percent" />
          </Field>
        </div>
        <div className="mt-6 flex flex-wrap gap-3">
          <button className="btn btn-quiet btn-sm" onClick={() => update({ ...DEFAULT_SETTINGS, quotes: b.quotes })}>
            Reset to defaults
          </button>
          <span className="self-center text-sm text-muted">Defaults: whole-trip cap, recommended rooms, boutique hotels, private transfers, 5% buffer.</span>
        </div>
      </section>

      {/* Chart */}
      <section aria-labelledby="chart" className="mb-14">
        <h2 id="chart" className="text-3xl">
          Every shortlisted cruise, whole trip
        </h2>
        <p className="mt-2 text-muted">Expected cost, cheapest first. The dashed line is the cap. Click a bar to see its full breakdown below.</p>
        <div className="card mt-5 p-3 sm:p-5" style={{ height: Math.max(320, chartData.length * 64 + 90) }} data-testid="budget-chart">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} layout="vertical" margin={{ top: 28, right: narrow ? 52 : 70, bottom: 8, left: 4 }} barCategoryGap={14}>
              <CartesianGrid horizontal={false} stroke="#ece2d0" />
              <XAxis type="number" tickFormatter={(v) => usdK(v)} stroke="#4a5260" fontSize={13} domain={[0, (dataMax: number) => Math.max(dataMax, b.cap) * 1.05]} />
              <YAxis type="category" dataKey="name" width={narrow ? 112 : 170} tick={<TwoLineTick narrow={narrow} />} interval={0} />
              <Tooltip formatter={(v) => usd(Number(v))} labelFormatter={(l) => String(l).replace('|', ' · ')} cursor={{ fill: 'rgba(27,47,75,.06)' }} contentStyle={{ borderRadius: 12, borderColor: '#ddd2bf' }} />
              <Legend wrapperStyle={{ fontSize: 14 }} />
              <ReferenceLine x={b.cap} stroke="#9b2c2c" strokeDasharray="6 4" strokeWidth={2} label={{ value: `Cap ${usdK(b.cap)}`, position: 'top', fill: '#9b2c2c', fontSize: 13, fontWeight: 700 }} />
              <RBar dataKey="Cruise" stackId="a" fill={CRUISE_COLOR} stroke="#fff" strokeWidth={2} onClick={(d) => setParams({ cruise: (d as unknown as { id: string }).id }, { replace: true })} cursor="pointer" />
              <RBar dataKey="On land" stackId="a" fill={LAND_COLOR} stroke="#fff" strokeWidth={2} radius={[0, 4, 4, 0]} onClick={(d) => setParams({ cruise: (d as unknown as { id: string }).id }, { replace: true })} cursor="pointer">
                <LabelList dataKey="total" position="right" formatter={(v) => usdK(Number(v))} style={{ fill: '#1c2430', fontSize: 13, fontWeight: 600 }} />
              </RBar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Selected breakdown */}
      <section aria-labelledby="breakdown" className="mb-14">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 id="breakdown" className="text-3xl">
              Line by line
            </h2>
            <p className="mt-2 text-muted">Optimistic, expected and conservative versions of the same trip.</p>
          </div>
          <label className="no-print flex w-full flex-col gap-1 font-semibold text-navy sm:w-auto">
            Cruise
            <select value={sel.sailing.id} onChange={(e) => setParams({ cruise: e.target.value }, { replace: true })} className="min-h-12 w-full rounded-xl border border-line bg-white px-3 sm:w-auto">
              {shortlist.map((r) => (
                <option key={r.sailing.id} value={r.sailing.id}>
                  {cruiseLabel(r.sailing)} — {formatDateRange(r.sailing.departDate, r.sailing.returnDate)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="mt-5">
          <BudgetBreakdown scenarios={sel.scenarios} cap={b.cap} capMode={b.capMode} />
        </div>
        <QuoteBox r={sel} />
      </section>

      {/* $5k ladder */}
      <UpgradeLadder shortlist={shortlist} />

      {/* Assumptions table */}
      <section aria-labelledby="assump" className="mt-14">
        <h2 id="assump" className="text-3xl">
          Where the numbers come from
        </h2>
        <p className="mt-2 text-muted">Last updated {assumptions.updated}. Cruise fares are listed on each cruise’s page with their source and date.</p>
        <div className="mt-5 overflow-x-auto rounded-2xl border border-line bg-white">
          <table className="w-full min-w-[640px] text-left text-[0.98rem]">
            <thead className="bg-shell text-sm uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-3">Assumption</th>
                <th className="px-4 py-3 text-right">Low · Expected · High</th>
                <th className="px-4 py-3">Basis</th>
              </tr>
            </thead>
            <tbody>
              {assumptions.hotelTiers.map((t) => (
                <AssRow key={t.id} label={`Hotel room per night — ${t.label}`} r={t.perRoomNightUSD} note={t.note} status={t.status} />
              ))}
              <AssRow label="Excursions per adult per port day" r={assumptions.excursionPerAdultPortDayUSD} note={assumptions.excursionPerAdultPortDayUSD.note} />
              <AssRow label="Birthday dinner for six" r={assumptions.celebrationDinnerUSD} note={assumptions.celebrationDinnerUSD.note} />
              <AssRow label="Private boat day" r={assumptions.boatDayUSD} note={assumptions.boatDayUSD.note} />
              <AssRow label="Meals ashore & misc. per adult per day" r={assumptions.miscPerPersonDayUSD} note={assumptions.miscPerPersonDayUSD.note} />
              <tr className="border-t border-line">
                <th className="px-4 py-3 font-semibold">Exchange rates</th>
                <td className="px-4 py-3 text-right tabular">
                  €1 = ${assumptions.fx.EURtoUSD} · £1 = ${assumptions.fx.GBPtoUSD}
                </td>
                <td className="px-4 py-3 text-sm">{assumptions.fx.note}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <ul className="mt-4 grid gap-1 text-sm text-muted">
          {assumptions.sources.map((sid) => {
            const s = sourceById[sid]
            return s ? (
              <li key={sid}>
                <a href={s.url} target="_blank" rel="noreferrer">
                  {s.title}
                </a>{' '}
                — checked {s.accessed}
              </li>
            ) : null
          })}
        </ul>
      </section>
    </div>
  )
}

function TwoLineTick(props: { x?: number; y?: number; payload?: { value: string }; narrow?: boolean }) {
  const { x = 0, y = 0, payload, narrow } = props
  const [ship, dates] = String(payload?.value ?? '').split('|')
  return (
    <g transform={`translate(${x},${y})`}>
      <text x={-8} y={-3} textAnchor="end" fill="#1c2430" fontSize={narrow ? 11.5 : 13} fontWeight={600}>
        {ship}
      </text>
      <text x={-8} y={13} textAnchor="end" fill="#4a5260" fontSize={narrow ? 11 : 12.5}>
        {dates}
      </text>
    </g>
  )
}

function AssRow({ label, r, note, status }: { label: string; r: { low: number; expected: number; high: number }; note: string; status?: Parameters<typeof StatusChip>[0]['status'] }) {
  return (
    <tr className="border-t border-line align-top">
      <th className="px-4 py-3 font-semibold">{label}</th>
      <td className="px-4 py-3 text-right tabular">
        {usd(r.low)} · <strong>{usd(r.expected)}</strong> · {usd(r.high)}
      </td>
      <td className="px-4 py-3 text-sm">
        {note} {status && <StatusChip status={status} />}
      </td>
    </tr>
  )
}

function QuoteBox({ r }: { r: Scored }) {
  const { state, set } = useStore()
  const existing = state.budget.quotes[r.sailing.id]
  const [val, setVal] = useState(existing ? String(existing) : '')
  return (
    <div className="no-print mt-5 rounded-2xl border border-dashed border-gold bg-gold-soft/50 p-5">
      <p className="font-semibold text-navy">Got a real quote for this cruise?</p>
      <p className="mt-1 text-[0.98rem]">
        Enter the total a travel agent or {lineOf(r.sailing).name} quoted for all three cabins (fares, Noah and taxes, in US dollars). It replaces our estimates here and on every page.
      </p>
      <form
        className="mt-3 flex flex-wrap items-center gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          const n = Number(val.replace(/[^0-9.]/g, ''))
          set((s) => ({ ...s, budget: { ...s.budget, quotes: { ...s.budget.quotes, [r.sailing.id]: n > 0 ? n : 0 } } }))
        }}
      >
        <label className="sr-only" htmlFor="quote">
          Quoted total in US dollars
        </label>
        <span className="text-lg font-semibold">$</span>
        <input id="quote" inputMode="numeric" value={val} onChange={(e) => setVal(e.target.value)} placeholder="e.g. 27,500" className="min-h-12 w-48 rounded-xl border border-line bg-white px-3 text-lg" />
        <button className="btn btn-primary btn-sm" type="submit">
          Use this quote
        </button>
        {existing ? (
          <button
            type="button"
            className="btn btn-quiet btn-sm"
            onClick={() => {
              setVal('')
              set((s) => {
                const q = { ...s.budget.quotes }
                delete q[r.sailing.id]
                return { ...s, budget: { ...s.budget, quotes: q } }
              })
            }}
          >
            Remove quote ({usd(existing)})
          </button>
        ) : null}
      </form>
    </div>
  )
}

function UpgradeLadder({ shortlist }: { shortlist: Scored[] }) {
  const sorted = [...shortlist].sort((a, b) => a.scenarios.expected.total - b.scenarios.expected.total)
  const steps = sorted.slice(1).map((r, i) => ({ from: sorted[i], to: r }))
  return (
    <section aria-labelledby="ladder" className="rounded-[var(--radius-card)] bg-navy-deep p-6 text-white sm:p-10">
      <p className="eyebrow text-gold-bright">What does more money buy?</p>
      <h2 id="ladder" className="mt-2 text-3xl text-white sm:text-4xl">
        What an extra $5,000 actually gets us
      </h2>
      <p className="mt-3 max-w-3xl text-lg text-white/85">
        Each step below moves from one cruise to the next most expensive. The question is whether the step buys a better ship, better ports, easier days with Noah — or just amenities
        we won’t use.
      </p>
      <ol className="mt-8 grid gap-4">
        {steps.map(({ from, to }) => {
          const delta = to.scenarios.expected.total - from.scenarios.expected.total
          const dShip = to.categoryScores.ship - from.categoryScores.ship
          const dItin = to.categoryScores.itinerary - from.categoryScores.itinerary
          const dNoah = to.categoryScores.noah - from.categoryScores.noah
          const verdict =
            dShip + dItin + dNoah >= 2 ? 'Worth considering — a real step up' : dShip + dItin + dNoah > 0 ? 'Some gain — depends what we value' : 'Mostly paying for little we’d use'
          return (
            <li key={to.sailing.id} className="rounded-2xl bg-white/8 p-5 ring-1 ring-white/15">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <p className="text-lg">
                  <span className="text-white/70">{shipOf(from.sailing).name}</span> <span aria-hidden="true">→</span>{' '}
                  <Link to={`/cruise/${to.sailing.id}`} className="font-semibold text-gold-bright">
                    {shipOf(to.sailing).name}
                  </Link>
                </p>
                <p className="font-display text-2xl text-white tabular">+{usd(delta)}</p>
              </div>
              <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-[0.98rem] text-white/90">
                <li>Ship & dining {fmtDelta(dShip)}</li>
                <li>Itinerary {fmtDelta(dItin)}</li>
                <li>Noah {fmtDelta(dNoah)}</li>
              </ul>
              <p className="mt-2 font-semibold text-gold-bright">{verdict}</p>
              <p className="mt-1 text-white/80">{to.sailing.valueNote}</p>
            </li>
          )
        })}
      </ol>
      <p className="mt-6 text-sm text-white/70">Score changes are on a 0–10 scale. Explore the trade-offs in detail on the cruise pages.</p>
    </section>
  )
}
const fmtDelta = (d: number) => (d > 0.05 ? `▲ +${d.toFixed(1)}` : d < -0.05 ? `▼ ${d.toFixed(1)}` : '— same')

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="mb-2 font-semibold text-navy">{label}</p>
      {children}
    </div>
  )
}

export function Segmented({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: { v: string; l: string }[] }) {
  return (
    <div role="radiogroup" className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button
          key={o.v}
          type="button"
          role="radio"
          aria-checked={value === o.v}
          onClick={() => onChange(o.v)}
          className={`min-h-11 rounded-full border px-4 text-[0.95rem] font-semibold transition-colors ${value === o.v ? 'border-navy bg-navy text-white' : 'border-line bg-white text-navy hover:bg-sand'}`}
        >
          {o.l}
        </button>
      ))}
    </div>
  )
}

function Stepper({ value, min, max, onChange, label }: { value: number; min: number; max: number; onChange: (v: number) => void; label: string }) {
  return (
    <div className="flex items-center gap-3">
      <button type="button" className="btn btn-quiet h-12 w-12 !p-0 text-xl" onClick={() => onChange(Math.max(min, value - 1))} aria-label={`Fewer ${label}`}>
        −
      </button>
      <span className="w-10 text-center font-display text-2xl font-semibold text-navy tabular" aria-live="polite">
        {value}
      </span>
      <button type="button" className="btn btn-quiet h-12 w-12 !p-0 text-xl" onClick={() => onChange(Math.min(max, value + 1))} aria-label={`More ${label}`}>
        +
      </button>
    </div>
  )
}

