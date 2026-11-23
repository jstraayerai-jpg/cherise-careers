import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { PortPanel } from '../components/PortPanel'
import { RouteMap } from '../components/RouteMap'
import { Callout, ExternalLink, PhotoImg, Pill, SectionHeading, StatusChip, formatDateRange, formatDay } from '../components/ui'
import { extension, placeById } from '../data'
import { usd } from '../lib/budget'
import { AMALFI_LABEL, lineOf, shipOf } from '../lib/derive'
import { useScored } from '../lib/useScored'
import type { Sailing, Status } from '../types'

const AMALFI_PLACES = ['positano', 'amalfi', 'ravello', 'maiori', 'salerno', 'sorrento', 'naples', 'capri', 'naples-airport']

const ADVICE = { 'not-needed': 'Not needed', 'nice-to-have': 'Nice to have', recommended: 'Recommended', essential: 'Essential' } as const

function addDays(iso: string, n: number) {
  const d = new Date(iso + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

function concepts(s: Sailing) {
  const base = placeById[s.amalfi.suggestedBase]?.name ?? 'Amalfi'
  const embark = placeById[s.embarkPortId]?.name ?? s.embarkLabel
  const disembark = placeById[s.disembarkPortId]?.name ?? s.disembarkLabel
  const before = [
    { date: addDays(s.departDate, -3), title: `Fly into Naples → ${base}`, text: `Private van with a toddler seat (about 1½–2 hours). Gentle first evening, early dinner by the water.` },
    { date: addDays(s.departDate, -2), title: 'Mom’s Amalfi Coast day', text: 'Morning boat along the coast to Positano (if the sea is calm), long lunch, Noah naps on the boat or back at the hotel. Birthday dinner on a terrace.' },
    { date: addDays(s.departDate, -1), title: 'Slow morning, then to the ship', text: `Ravello gardens or the beach, then transfer to ${embark}. (Or travel the day before boarding if the port is far.)` },
    { date: s.departDate, title: `Board in ${embark}`, text: `${s.nights} nights at sea and in port.` },
    { date: s.returnDate, title: `Leave the ship in ${disembark}`, text: 'Fly home from the nearest airport.' },
  ]
  const after = [
    { date: addDays(s.departDate, -1), title: `Arrive near ${embark}`, text: 'One night by the port so a late flight can’t make us miss the ship.' },
    { date: s.departDate, title: `Board in ${embark}`, text: `${s.nights} nights at sea and in port.` },
    { date: s.returnDate, title: `Leave the ship in ${disembark} → ${base}`, text: 'Private van straight to the coast. Settle in, walk the piazza, early dinner.' },
    { date: addDays(s.returnDate, 1), title: 'Mom’s Amalfi Coast day', text: 'Private boat to Positano and the grottoes (sea permitting), long lunch, Noah’s nap, birthday dinner overlooking the water.' },
    { date: addDays(s.returnDate, 2), title: 'Home from Naples', text: 'About 1½–2 hours to Naples airport.' },
  ]
  return { before, after }
}

export default function Amalfi() {
  const { ranked } = useScored()
  const shortlist = ranked.filter((r) => r.sailing.tier === 'shortlist')
  const [selected, setSelected] = useState(shortlist[0]?.sailing.id)
  const [place, setPlace] = useState<string | null>('amalfi')
  const sel = shortlist.find((r) => r.sailing.id === selected) ?? shortlist[0]
  const plans = useMemo(() => (sel ? concepts(sel.sailing) : null), [sel])

  return (
    <div>
      <section className="relative overflow-hidden bg-navy-deep text-white">
        <PhotoImg id="place-amalfi" className="absolute inset-0 h-full w-full" imgClassName="opacity-75" eager fallback="plain" />
        <div className="absolute inset-0 bg-gradient-to-t from-navy-deep via-navy-deep/50 to-transparent" aria-hidden="true" />
        <div className="container-page relative pb-14 pt-40 sm:pt-56">
          <p className="eyebrow text-gold-bright">Mom’s number-one wish</p>
          <h1 className="mt-2 max-w-3xl text-4xl text-white sm:text-6xl">The Amalfi Coast, done properly</h1>
          <p className="mt-4 max-w-2xl text-xl text-white/90">{extension.overview}</p>
        </div>
      </section>

      <div className="container-page grid gap-16 py-14">
        {/* Geography */}
        <section aria-labelledby="geo">
          <SectionHeading
            eyebrow="Getting the names straight"
            title="Amalfi, Positano, Salerno, Sorrento and Naples are not the same place"
            id="geo"
            intro="Cruise brochures often say “Amalfi Coast” when the ship actually stops somewhere else. Here is what each name really means."
          />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
            <RouteMap routes={[]} extraPlaces={AMALFI_PLACES} fitTo="amalfi" selectedPortId={place} onSelectPort={(pid) => setPlace(pid)} height="480px" ariaLabel="Map of the Amalfi Coast, Sorrento, Salerno and Naples" />
            <ul className="grid content-start gap-3">
              {extension.geography.map((g) => (
                <li key={g.id}>
                  <button
                    onClick={() => setPlace(g.id)}
                    className={`w-full rounded-2xl border p-4 text-left transition-colors ${place === g.id ? 'border-gold bg-gold-soft' : 'border-line bg-white hover:bg-shell'}`}
                  >
                    <span className="block text-lg font-semibold text-navy">{g.name}</span>
                    <span className="block">{g.what}</span>
                    <span className="mt-1 block text-sm text-muted">{g.reach}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          {place && placeById[place] && (
            <div className="mt-6 max-w-3xl">
              <PortPanel placeId={place} calls={[]} onClose={() => setPlace(null)} />
            </div>
          )}
        </section>

        {/* Per-sailing */}
        <section aria-labelledby="per">
          <SectionHeading eyebrow="Cruise by cruise" title="Do we need a hotel stay on the coast?" id="per" />
          <div className="overflow-x-auto rounded-2xl border border-line bg-white">
            <table className="w-full min-w-[860px] text-left text-[0.98rem]">
              <thead className="bg-shell text-sm uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-4 py-3">Cruise</th>
                  <th className="px-4 py-3">Where the ship stops</th>
                  <th className="px-4 py-3">Time on the coast</th>
                  <th className="px-4 py-3">Two-night stay?</th>
                  <th className="px-4 py-3">Base & airports</th>
                </tr>
              </thead>
              <tbody>
                {shortlist.map((r) => {
                  const s = r.sailing
                  return (
                    <tr key={s.id} className="border-t border-line align-top">
                      <th scope="row" className="px-4 py-3 font-normal">
                        <Link to={`/cruise/${s.id}`} className="font-semibold">
                          {shipOf(s).name}
                        </Link>
                        <span className="block text-sm text-muted">
                          {lineOf(s).name} · {formatDateRange(s.departDate, s.returnDate)}
                        </span>
                      </th>
                      <td className="px-4 py-3">{AMALFI_LABEL[s.amalfi.shipCalls]}</td>
                      <td className="px-4 py-3">{s.amalfi.hoursOnCoast}</td>
                      <td className="px-4 py-3">
                        <Pill tone={s.amalfi.extensionAdvice === 'essential' ? 'terracotta' : s.amalfi.extensionAdvice === 'recommended' ? 'gold' : 'sea'}>
                          {ADVICE[s.amalfi.extensionAdvice]}
                        </Pill>
                        {s.amalfi.extensionTiming !== 'n/a' && <span className="mt-1 block text-sm">{s.amalfi.extensionTiming === 'either' ? 'Before or after' : `Best ${s.amalfi.extensionTiming}`} the cruise</span>}
                        <span className="mt-1 block text-sm text-muted">{s.amalfi.extensionReason}</span>
                      </td>
                      <td className="px-4 py-3 text-sm">
                        <span className="font-semibold">{placeById[s.amalfi.suggestedBase]?.name}</span>
                        <span className="block">Fly into {s.transfers.suggestedArrivalAirport}</span>
                        <span className="block">Home from {s.transfers.suggestedDepartureAirport}</span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Two concepts */}
        {sel && plans && (
          <section aria-labelledby="concepts">
            <SectionHeading eyebrow="Two ways to do it" title="Cruise + Amalfi, or Amalfi + cruise" id="concepts" intro="Pick a cruise to see both versions of the trip with real dates." />
            <label className="no-print mb-6 flex max-w-xl flex-col gap-1 font-semibold text-navy">
              Cruise
              <select value={sel.sailing.id} onChange={(e) => setSelected(e.target.value)} className="min-h-12 rounded-xl border border-line bg-white px-3">
                {shortlist.map((r) => (
                  <option key={r.sailing.id} value={r.sailing.id}>
                    {shipOf(r.sailing).name} — {formatDateRange(r.sailing.departDate, r.sailing.returnDate)}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid gap-6 md:grid-cols-2">
              {(
                [
                  ['Two Nights in Amalfi + Cruise', plans.before, sel.sailing.amalfi.extensionTiming === 'before' || sel.sailing.amalfi.extensionTiming === 'either'],
                  ['Cruise + Two Nights in Amalfi', plans.after, sel.sailing.amalfi.extensionTiming === 'after'],
                ] as const
              ).map(([title, days, suggested]) => (
                <div key={title} className={`card p-6 ${suggested ? 'ring-2 ring-gold' : ''}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-2xl">{title}</h3>
                    {suggested && <Pill tone="gold">Better fit for this cruise</Pill>}
                  </div>
                  <ol className="mt-5 grid gap-4 border-l-2 border-sand pl-5">
                    {days.map((d) => (
                      <li key={d.date + d.title} className="relative">
                        <span className="absolute -left-[1.72rem] top-1.5 h-3 w-3 rounded-full bg-terracotta ring-4 ring-white" aria-hidden="true" />
                        <p className="text-sm font-semibold text-muted">{formatDay(d.date)}</p>
                        <p className="font-semibold text-navy">{d.title}</p>
                        <p className="text-[0.98rem]">{d.text}</p>
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
            </div>
            <p className="mt-4 text-sm text-muted">
              Whole trip with this plan: about {usd(sel.scenarios.expected.total)} expected (see Budget for the detail). Mom’s actual birthday doesn’t need to fall on the celebration day.
            </p>
          </section>
        )}

        {/* Celebration */}
        <section aria-labelledby="celebrate" className="rounded-[var(--radius-card)] bg-terracotta-soft p-6 sm:p-10">
          <p className="eyebrow">The birthday day</p>
          <h2 id="celebrate" className="mt-2 text-3xl sm:text-4xl">
            A relaxed celebration on the coast
          </h2>
          <div className="mt-6 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
            {extension.celebration.map((c) => (
              <div key={c.title} className="rounded-2xl bg-white p-5">
                <p className="font-semibold text-navy">{c.title}</p>
                <p className="mt-1 text-[0.98rem]">{c.detail}</p>
                {c.cost && <p className="mt-2 text-sm font-semibold text-terracotta">{c.cost}</p>}
              </div>
            ))}
          </div>
          <h3 className="mt-10 text-2xl">Restaurants worth the occasion</h3>
          <ul className="mt-4 grid gap-4 md:grid-cols-3">
            {extension.restaurants.map((r) => (
              <li key={r.name} className="rounded-2xl bg-white p-5">
                <p className="font-semibold text-navy">
                  {r.url ? <ExternalLink href={r.url}>{r.name}</ExternalLink> : r.name}
                </p>
                <p className="text-sm text-muted">
                  {r.town} · {r.price}
                </p>
                <p className="mt-2 text-[0.98rem]">{r.why}</p>
                {r.note && <p className="mt-2 text-sm text-muted">{r.note}</p>}
              </li>
            ))}
          </ul>
        </section>

        {/* Bases */}
        <section aria-labelledby="bases">
          <SectionHeading eyebrow="Where to stay" title="Choosing a home base for two nights" id="bases" />
          <div className="grid gap-6 lg:grid-cols-3">
            {extension.bases.map((b) => (
              <article key={b.id} className="card overflow-hidden">
                <PhotoImg id={placeById[b.placeId]?.photo} className="aspect-[16/9] w-full" />
                <div className="p-5">
                  <h3 className="text-2xl">{b.name}</h3>
                  <p className="mt-2">{b.summary}</p>
                  <div className="mt-3 grid gap-2 text-[0.98rem]">
                    <p>
                      <span className="font-semibold text-good">Good: </span>
                      {b.pros.join(' · ')}
                    </p>
                    <p>
                      <span className="font-semibold text-terracotta">Watch out: </span>
                      {b.cons.join(' · ')}
                    </p>
                    <p>
                      <span className="font-semibold">With Noah: </span>
                      {b.toddlerFit}
                    </p>
                    <p>
                      <span className="font-semibold">For Mom: </span>
                      {b.momFit}
                    </p>
                  </div>
                  {b.hotels.length > 0 && (
                    <ul className="mt-4 grid gap-2 border-t border-line pt-3 text-[0.95rem]">
                      {b.hotels.map((h) => (
                        <li key={h.name}>
                          <span className="font-semibold">{h.url ? <ExternalLink href={h.url}>{h.name}</ExternalLink> : h.name}</span> — {h.setup}.{' '}
                          <span className="tabular">
                            ~{usd(h.nightlyUSD.low)}–{usd(h.nightlyUSD.high)}/room/night
                          </span>{' '}
                          <StatusChip status={h.status} />
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* Transfers */}
        <section aria-labelledby="transfers">
          <SectionHeading eyebrow="Travel times" title="How long it really takes" id="transfers" intro="Late May / June, with a toddler and luggage. The coast road is narrow and slow; boats are often quicker." />
          <div className="overflow-x-auto rounded-2xl border border-line bg-white">
            <table className="w-full min-w-[720px] text-left text-[0.98rem]">
              <thead className="bg-shell text-sm uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-4 py-3">From → to</th>
                  <th className="px-4 py-3">How</th>
                  <th className="px-4 py-3">Time</th>
                  <th className="px-4 py-3">Cost</th>
                  <th className="px-4 py-3">Notes</th>
                </tr>
              </thead>
              <tbody>
                {extension.transfers.map((t) => (
                  <tr key={t.from + t.to + t.mode} className="border-t border-line align-top">
                    <th scope="row" className="px-4 py-3 font-semibold">
                      {t.from} → {t.to}
                    </th>
                    <td className="px-4 py-3">{t.mode}</td>
                    <td className="px-4 py-3 tabular">{t.minutes}</td>
                    <td className="px-4 py-3">{t.cost}</td>
                    <td className="px-4 py-3 text-sm">
                      {t.note} <StatusChip status={t.status as Status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {extension.airports.map((a) => (
              <div key={a.code} className="card p-5">
                <p className="font-display text-2xl font-semibold text-navy">{a.code}</p>
                <p className="font-semibold">{a.name}</p>
                <p className="mt-1 text-[0.98rem] text-muted">{a.note}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Climate & toddler tips */}
        <section className="grid gap-6 md:grid-cols-2" aria-label="Weather and toddler tips">
          <div className="card p-6">
            <h2 className="text-2xl">Weather</h2>
            <ul className="mt-3 grid gap-2">
              {extension.climate.map((c) => (
                <li key={c.place + c.month} className="flex justify-between gap-3 border-b border-line pb-2">
                  <span>
                    {c.place}, {c.month}
                  </span>
                  <span className="tabular font-semibold">
                    ~{c.highF}°F / {c.highC}°C{c.seaC ? ` · sea ${c.seaC}°C` : ''}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-sm text-muted">Average daytime highs. Late May is a little milder than mid-June.</p>
          </div>
          <div className="card p-6">
            <h2 className="text-2xl">With Noah on the coast</h2>
            <ul className="mt-3 list-disc space-y-2 pl-5">
              {extension.toddlerTips.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
        </section>
        <Callout tone="sky" title="Keep it simple">
          One base, two nights, one boat morning and one great dinner is enough. Changing hotels or squeezing in Capri and Pompeii as well would make the trip harder for Mom and Noah without
          making it better.
        </Callout>
      </div>
    </div>
  )
}
