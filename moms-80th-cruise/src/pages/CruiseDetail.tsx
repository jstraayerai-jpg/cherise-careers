import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { BudgetBreakdown } from '../components/BudgetBreakdown'
import { PortPanel, shoreTime } from '../components/PortPanel'
import { MapLegend, RouteMap, type MapRoute } from '../components/RouteMap'
import { AwardBadges, CompareButton, FavoriteButton } from '../components/SailingCard'
import { BackLink, Bar, Callout, ExternalLink, PhotoImg, Pill, ScoreRing, StatusChip, formatDateRange, formatDay } from '../components/ui'
import { placeById, sailingById, sourceById } from '../data'
import { usd } from '../lib/budget'
import { AMALFI_LABEL, TIER_LABEL, lineOf, shipOf } from '../lib/derive'
import { CATEGORIES } from '../lib/scoring'
import { useStore } from '../lib/store'
import { useScored } from '../lib/useScored'
import NotFound from './NotFound'

export default function CruiseDetail() {
  const { id = '' } = useParams()
  const s = sailingById[id]
  const { byId, awards } = useScored()
  const { state, setNote } = useStore()
  const [port, setPort] = useState<string | null>(null)
  const routes = useMemo<MapRoute[]>(() => (s ? [{ sailing: s, color: '#24507a', extensionBase: s.amalfi.extensionAdvice !== 'not-needed' ? s.amalfi.suggestedBase : undefined }] : []), [s])
  if (!s) return <NotFound />
  const r = byId[s.id]
  const line = lineOf(s)
  const ship = shipOf(s)
  const gallery = [...ship.photos, ...(ship.suitePhotos ?? [])]
  const calls = port ? s.itinerary.filter((d) => d.portId === port) : []

  return (
    <article>
      {/* Hero */}
      <header className="relative bg-navy-deep text-white">
        <PhotoImg id={ship.photos[0]} className="absolute inset-0 h-full w-full" imgClassName="opacity-70" eager />
        <div className="absolute inset-0 bg-gradient-to-t from-navy-deep via-navy-deep/60 to-navy-deep/20" aria-hidden="true" />
        <div className="container-page relative pb-12 pt-10 sm:pb-16 sm:pt-14">
          <div className="no-print mb-16 sm:mb-28">
            <Link to="/options" className="btn btn-ghost-light btn-sm">
              ← All options
            </Link>
          </div>
          <p className="eyebrow text-gold-bright">
            {line.name} · {TIER_LABEL[line.tier]} {s.tier === 'archive' && '· Set aside'}
          </p>
          <h1 className="mt-2 max-w-4xl text-4xl text-white sm:text-6xl">{ship.name}</h1>
          <p className="mt-3 text-xl text-white/90 sm:text-2xl">{s.title}</p>
          <p className="mt-2 text-lg text-white/85">
            {formatDateRange(s.departDate, s.returnDate)} · {s.nights} nights · {s.embarkLabel} → {s.disembarkLabel}
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-4">
            <div className="rounded-full bg-white p-1">
              <ScoreRing value={r.total} size={68} />
            </div>
            <AwardBadges id={s.id} awards={awards} />
          </div>
          <div className="no-print mt-6 flex flex-wrap gap-2">
            <ExternalLink href={s.officialUrl} className="btn btn-gold btn-sm">
              Official sailing page
            </ExternalLink>
            <CompareButton id={s.id} />
            <FavoriteButton id={s.id} />
            <Link to={`/present/${s.id}`} className="btn btn-ghost-light btn-sm">
              Present this cruise
            </Link>
          </div>
        </div>
      </header>

      <nav aria-label="On this page" className="no-print sticky top-16 z-40 border-b border-line bg-cream/95 backdrop-blur sm:top-[4.5rem]">
        <div className="container-page flex gap-1 overflow-x-auto py-2">
          {[
            ['exp', 'Experience'],
            ['itin', 'Route'],
            ['amalfi', 'Amalfi'],
            ['dining', 'Dining'],
            ['cabins', 'Rooms'],
            ['noah', 'Noah'],
            ['incl', 'Included'],
            ['pc', 'Pros & cons'],
            ['budget', 'Budget'],
            ['scores', 'Scores'],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              className="min-h-10 shrink-0 rounded-full px-3 text-[0.95rem] font-semibold text-navy hover:bg-sand"
            >
              {label}
            </button>
          ))}
        </div>
      </nav>

      <div className="container-page grid grid-cols-1 gap-14 py-12 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-12">
        <div className="grid min-w-0 gap-14">
          {s.tier === 'archive' && s.archiveReason && (
            <Callout tone="terracotta" title="Why this one is set aside">
              {s.archiveReason}
            </Callout>
          )}

          {/* Experience */}
          <section aria-labelledby="exp">
            <p className="eyebrow mb-2">The experience</p>
            <h2 id="exp" className="text-3xl">
              What it would feel like
            </h2>
            <p className="mt-4 text-xl leading-relaxed">{ship.feel}</p>
            <div className="mt-6 grid gap-6 md:grid-cols-2">
              <div>
                <h3 className="text-xl">What makes it special</h3>
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  {ship.highlights.map((h) => (
                    <li key={h}>{h}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="text-xl">How it feels</h3>
                <dl className="mt-2 grid gap-2">
                  <div>
                    <dt className="inline font-semibold">Style: </dt>
                    <dd className="inline">{s.atmosphere}</dd>
                  </div>
                  <div>
                    <dt className="inline font-semibold">Ship size: </dt>
                    <dd className="inline">
                      {ship.guests ? `${ship.guests.toLocaleString()} guests` : 'Guest count not published'}
                      {ship.grossTonnage ? ` · ${ship.grossTonnage.toLocaleString()} tons` : ''}
                      {ship.built ? ` · built ${ship.built}` : ''}
                      {ship.refurbished ? ` · ${ship.refurbished}` : ''}
                    </dd>
                  </div>
                  <div>
                    <dt className="inline font-semibold">Dress code: </dt>
                    <dd className="inline">{line.dressCode}</dd>
                  </div>
                  <div>
                    <dt className="inline font-semibold">Atmosphere: </dt>
                    <dd className="inline">{line.atmosphere}</dd>
                  </div>
                </dl>
              </div>
            </div>
          </section>

          {/* Gallery */}
          <section aria-labelledby="gallery">
            <h2 id="gallery" className="text-3xl">
              The ship
            </h2>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              {gallery.map((pid, i) => (
                <PhotoImg key={pid} id={pid} className={`${i === 0 ? 'sm:col-span-2 aspect-[16/8]' : 'aspect-[4/3]'} w-full rounded-2xl`} credit="overlay" />
              ))}
            </div>
            {!ship.suitePhotos?.length && (
              <p className="mt-3 text-muted">
                We could not find freely licensed photos of this ship’s suites.{' '}
                {ship.suiteGalleryUrl && <ExternalLink href={ship.suiteGalleryUrl}>See the cruise line’s official suite photos</ExternalLink>}
              </p>
            )}
          </section>

          {/* Itinerary */}
          <section aria-labelledby="itin">
            <p className="eyebrow mb-2">Day by day</p>
            <h2 id="itin" className="text-3xl">
              The route
            </h2>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <StatusChip status={s.itineraryStatus} />
              {s.itineraryNote && <span className="text-sm text-muted">{s.itineraryNote}</span>}
            </div>
            <div className="mt-5">
              <RouteMap routes={routes} selectedPortId={port} onSelectPort={(pid) => setPort(pid)} height="440px" ariaLabel={`Map of the ${ship.name} route`} />
              <div className="mt-3">
                <MapLegend />
              </div>
            </div>
            {port && placeById[port] && (
              <div className="mt-5">
                <PortPanel placeId={port} calls={calls} onClose={() => setPort(null)} />
              </div>
            )}
            <ol className="mt-6 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
              {s.itinerary.map((d) => {
                const p = d.portId ? placeById[d.portId] : undefined
                const st = shoreTime(d)
                return (
                  <li key={d.day}>
                    <button
                      type="button"
                      disabled={!d.portId}
                      onClick={() => d.portId && setPort(d.portId)}
                      className={`grid w-full grid-cols-[4.5rem_1fr] gap-3 px-4 py-4 text-left sm:grid-cols-[6rem_1fr_auto] ${d.portId ? 'hover:bg-shell' : 'cursor-default bg-cream'} ${port && d.portId === port ? 'bg-gold-soft' : ''}`}
                    >
                      <span className="text-sm font-semibold text-muted">
                        Day {d.day}
                        <span className="block font-normal">{formatDay(d.date)}</span>
                      </span>
                      <span>
                        <span className="block text-lg font-semibold text-navy">{p ? p.name : d.label}</span>
                        <span className="block text-[0.95rem] text-muted">
                          {d.access === 'sea'
                            ? 'At sea — a day to relax on board'
                            : d.access === 'embark'
                              ? `Board${d.depart ? ` · sail away ${d.depart}` : ''}`
                              : d.access === 'disembark'
                                ? `Disembark${d.arrive ? ` · arrive ${d.arrive}` : ''}`
                                : `${d.arrive ?? '—'} – ${d.depart ?? '—'}${st ? ` · ~${Math.round(st.usable)} h ashore` : ''}`}
                          {d.note ? ` · ${d.note}` : ''}
                        </span>
                      </span>
                      <span className="col-start-2 flex flex-wrap gap-2 sm:col-start-3 sm:justify-end">
                        {d.access === 'tender' && <Pill tone="gold">Tender</Pill>}
                        {d.access === 'dock' && <Pill tone="sea">Docked</Pill>}
                        {d.access === 'unknown' && <Pill tone="sand">Dock/tender TBC</Pill>}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ol>
          </section>

          {/* Amalfi */}
          <section aria-labelledby="amalfi">
            <h2 id="amalfi" className="text-3xl">
              The Amalfi Coast on this cruise
            </h2>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <div className="card p-5">
                <p className="font-semibold text-navy">{AMALFI_LABEL[s.amalfi.shipCalls]}</p>
                <p className="mt-2">{s.amalfi.summary}</p>
                <p className="mt-2 text-muted">
                  <span className="font-semibold">Time on the coast: </span>
                  {s.amalfi.hoursOnCoast}
                </p>
              </div>
              <div className="card p-5">
                <p className="font-semibold text-navy">
                  Two-night Amalfi stay: {{ 'not-needed': 'not needed', 'nice-to-have': 'nice to have', recommended: 'recommended', essential: 'essential' }[s.amalfi.extensionAdvice]}
                  {s.amalfi.extensionTiming !== 'n/a' && <> · {s.amalfi.extensionTiming === 'either' ? 'before or after' : s.amalfi.extensionTiming} the cruise</>}
                </p>
                <p className="mt-2">{s.amalfi.extensionReason}</p>
                <p className="mt-2 text-muted">
                  <span className="font-semibold">Suggested base: </span>
                  {placeById[s.amalfi.suggestedBase]?.name ?? s.amalfi.suggestedBase}
                </p>
                <Link to="/amalfi" className="mt-3 inline-block font-semibold">
                  Plan the Amalfi stay →
                </Link>
              </div>
            </div>
          </section>

          {/* Dining */}
          <section aria-labelledby="dining">
            <h2 id="dining" className="text-3xl">
              Dining
            </h2>
            <p className="mt-3 text-lg">{line.dining}</p>
            <ul className="mt-4 grid gap-3 sm:grid-cols-2">
              {ship.diningHighlights.map((d) => (
                <li key={d} className="rounded-xl border border-line bg-white p-4">
                  {d}
                </li>
              ))}
            </ul>
            <p className="mt-4">
              <span className="font-semibold">Can all six of us eat together? </span>
              {line.diningTogether.text} <StatusChip status={line.diningTogether.status} />
            </p>
          </section>

          {/* Cabins */}
          <section aria-labelledby="cabins">
            <h2 id="cabins" className="text-3xl">
              Rooms for our party
            </h2>
            <p className="mt-3 text-muted">
              We need three: one for the three of us with space for Noah’s crib, one for Mom on her own, and one for my sister &amp; Curtis. Prices are per person, two sharing,
              before taxes.
            </p>
            <div className="mt-4 overflow-x-auto rounded-2xl border border-line bg-white">
              <table className="w-full min-w-[620px] text-left text-[0.98rem]">
                <thead className="bg-shell text-sm uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-4 py-3">Room type</th>
                    <th className="px-4 py-3">Sleeps</th>
                    <th className="px-4 py-3">Crib fits?</th>
                    <th className="px-4 py-3 text-right">Per person</th>
                    <th className="px-4 py-3">Used for</th>
                  </tr>
                </thead>
                <tbody>
                  {s.pricing.cabins.map((c) => {
                    const uses = (['family', 'mom', 'couple'] as const).filter((g) => s.pricing.defaults[g] === c.id)
                    return (
                      <tr key={c.id} className="border-t border-line align-top">
                        <th scope="row" className="px-4 py-3 font-normal">
                          <span className="font-semibold text-navy">{c.name}</span>
                          {c.sizeSqFt && <span className="text-muted"> · {c.sizeSqFt}</span>}
                          <span className="mt-1 block text-sm text-muted">{c.description}</span>
                        </th>
                        <td className="px-4 py-3">{c.maxGuests ?? '?'}</td>
                        <td className="px-4 py-3">
                          <StatusChip status={c.fitsCrib} />
                        </td>
                        <td className="px-4 py-3 text-right tabular">
                          <span className="font-semibold">{usd(c.perPersonDouble.amount.expected)}</span>
                          {c.perPersonDouble.amount.low !== c.perPersonDouble.amount.high && (
                            <span className="block text-xs text-muted">
                              range {usd(c.perPersonDouble.amount.low)}–{usd(c.perPersonDouble.amount.high)}
                            </span>
                          )}
                          <span className="mt-1 block">
                            <StatusChip status={c.perPersonDouble.status} />
                          </span>
                        </td>
                        <td className="px-4 py-3 text-sm">
                          {uses.map((u) => (u === 'family' ? 'Us + Noah' : u === 'mom' ? 'Mom' : 'Sister & Curtis')).join(', ') || '—'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-sm text-muted">{s.pricing.priceNote}</p>
          </section>

          {/* Noah */}
          <section aria-labelledby="noah" className="rounded-[var(--radius-card)] bg-sea-soft p-6 sm:p-8">
            <p className="eyebrow mb-2 text-sea">For Noah (17–18 months)</p>
            <h2 id="noah" className="text-3xl">
              Toddler facts for this ship
            </h2>
            <dl className="mt-5 grid gap-4 md:grid-cols-2">
              <NoahFact label="Can Noah sail?" text={line.minimumAge.text} status={line.minimumAge.status} />
              <NoahFact label="Childcare summary" text={line.childcareSummary.text} status={line.childcareSummary.status} />
              <NoahFact label="Babysitting" text={line.babysitting.text} status={line.babysitting.status} />
              <NoahFact label="Noah’s fare" text={line.infantFare.text} status={line.infantFare.status} />
              <NoahFact label="Crib" text={line.cribs.text} status={line.cribs.status} />
              <NoahFact label="Pools & swim diapers" text={line.pools.text} status={line.pools.status} />
            </dl>
            {line.programs.length > 0 && (
              <div className="mt-6 overflow-x-auto rounded-2xl bg-white">
                <table className="w-full min-w-[560px] text-left text-[0.95rem]">
                  <caption className="px-4 pt-4 text-left font-semibold text-navy">Children’s programmes on {line.name}</caption>
                  <thead className="text-sm text-muted">
                    <tr>
                      <th className="px-4 py-2">Programme</th>
                      <th className="px-4 py-2">Ages</th>
                      <th className="px-4 py-2">Drop-off?</th>
                      <th className="px-4 py-2">Cost / hours</th>
                    </tr>
                  </thead>
                  <tbody>
                    {line.programs.map((p) => (
                      <tr key={p.name} className="border-t border-line align-top">
                        <th scope="row" className="px-4 py-2 font-semibold">
                          {p.name}
                          <span className="block font-normal text-sm text-muted">{p.availability}</span>
                        </th>
                        <td className="px-4 py-2">{p.ages}</td>
                        <td className="px-4 py-2">{p.dropOff === null ? 'Unclear' : p.dropOff ? 'Yes — staff look after him' : 'No — a parent must stay'}</td>
                        <td className="px-4 py-2">
                          {p.cost}
                          <span className="block text-sm text-muted">{p.hours}</span>
                          <StatusChip status={p.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-4">
              <span className="font-semibold">Tender ports with a stroller: </span>
              {s.itinerary.filter((d) => d.access === 'tender').length === 0
                ? 'None — the ship docks everywhere on this route.'
                : `${s.itinerary.filter((d) => d.access === 'tender').length} tender stop(s): ${s.itinerary
                    .filter((d) => d.access === 'tender')
                    .map((d) => (d.portId ? placeById[d.portId]?.name : d.label))
                    .join(', ')}. Tender boats involve steps; fold the stroller and carry Noah in a carrier.`}
            </p>
          </section>

          {/* Included / extra */}
          <section aria-labelledby="incl">
            <h2 id="incl" className="text-3xl">
              What the fare includes
            </h2>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <div className="card p-5">
                <h3 className="text-xl text-good">Included</h3>
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  {line.included.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              </div>
              <div className="card p-5">
                <h3 className="text-xl text-terracotta">Costs extra</h3>
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  {line.extra.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
                <p className="mt-3 text-sm">
                  <span className="font-semibold">Gratuities: </span>
                  {line.gratuities.text} <StatusChip status={line.gratuities.status} />
                </p>
              </div>
            </div>
          </section>

          {/* Pros & cons */}
          <section aria-labelledby="pc">
            <h2 id="pc" className="text-3xl">
              The honest view
            </h2>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <div className="rounded-2xl border border-[#b9d8cf] bg-sea-soft p-5">
                <h3 className="text-xl">Why we’d love it</h3>
                <ul className="mt-2 list-disc space-y-2 pl-5">
                  {s.whyLove.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-2xl border border-[#e8c3ae] bg-terracotta-soft p-5">
                <h3 className="text-xl">Why it might not work for us</h3>
                <ul className="mt-2 list-disc space-y-2 pl-5">
                  {s.whyNot.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              </div>
            </div>
          </section>

          {/* Budget */}
          <section aria-labelledby="budget">
            <h2 id="budget" className="text-3xl">
              Family budget estimate
            </h2>
            <p className="mt-3 text-muted">
              All six of us, three rooms, using your current settings on the <Link to="/budget">Budget page</Link>.
            </p>
            <div className="mt-4">
              <BudgetBreakdown scenarios={r.scenarios} cap={state.budget.cap} capMode={state.budget.capMode} />
            </div>
          </section>

          {/* Scores */}
          <section aria-labelledby="scores">
            <h2 id="scores" className="text-3xl">
              How we scored it
            </h2>
            <ul className="mt-5 grid gap-4">
              {CATEGORIES.map((c) => {
                const v = r.categoryScores[c.key]
                const det = c.key === 'value' ? { why: r.valueWhy, kind: 'objective' as const } : s.scores[c.key]
                return (
                  <li key={c.key} className="card p-5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="font-semibold text-navy">
                        {c.label} <span className="text-sm font-normal text-muted">· weight {state.weights[c.key]}%</span>
                      </p>
                      <p className="font-display text-2xl font-semibold text-navy tabular">
                        {v.toFixed(1)}
                        <span className="text-base text-muted">/10</span>
                      </p>
                    </div>
                    <div className="mt-2">
                      <Bar value={v} />
                    </div>
                    <p className="mt-3">{det.why}</p>
                    <p className="mt-1 text-xs uppercase tracking-wide text-muted">{det.kind === 'objective' ? 'Calculated from facts' : det.kind === 'editorial' ? 'Our judgement' : 'Facts + judgement'}</p>
                  </li>
                )
              })}
            </ul>
            <div className="mt-5">
              <h3 className="text-xl">Hard requirements</h3>
              <ul className="mt-2 grid gap-2">
                {r.hard.map((h) => (
                  <li key={h.key} className="flex items-start gap-3">
                    <span className={`mt-0.5 font-bold ${h.pass === true ? 'text-good' : h.pass === 'warn' ? 'text-warn' : 'text-bad'}`} aria-hidden="true">
                      {h.pass === true ? '✓' : h.pass === 'warn' ? '!' : '✕'}
                    </span>
                    <span>
                      <span className="font-semibold">{h.label}</span> — {h.note}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        </div>

        {/* Sidebar */}
        <aside className="grid content-start gap-6 lg:sticky lg:top-36">
          <div className="card p-5">
            <p className="eyebrow">At a glance</p>
            <dl className="mt-3 grid gap-3">
              <div>
                <dt className="text-sm text-muted">Whole trip (expected)</dt>
                <dd className="font-display text-3xl font-semibold text-navy tabular">{usd(r.scenarios.expected.total)}</dd>
                <dd className="text-sm text-muted">
                  range {usd(r.scenarios.low.total)} – {usd(r.scenarios.high.total)}
                </dd>
              </div>
              <div>
                <dt className="text-sm text-muted">Cruise only, all six</dt>
                <dd className="text-xl font-semibold tabular">{usd(r.scenarios.expected.cruiseTotal)}</dd>
              </div>
              <div>
                <dt className="text-sm text-muted">Key advantage</dt>
                <dd>{s.keyAdvantage}</dd>
              </div>
              <div>
                <dt className="text-sm text-muted">Biggest drawback</dt>
                <dd>{s.biggestDrawback}</dd>
              </div>
            </dl>
          </div>
          <div className="card p-5">
            <p className="eyebrow">Before booking, verify</p>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-[0.98rem]">
              {s.verifyBeforeBooking.map((v) => (
                <li key={v}>{v}</li>
              ))}
            </ul>
          </div>
          <div className="card no-print p-5">
            <label htmlFor="note" className="eyebrow">
              Our notes
            </label>
            <textarea
              id="note"
              value={state.notes[s.id] ?? ''}
              onChange={(e) => setNote(s.id, e.target.value)}
              rows={5}
              placeholder="What did we think? Questions for the travel agent…"
              className="mt-3 w-full rounded-xl border border-line bg-cream p-3 text-base"
            />
            <p className="mt-1 text-xs text-muted">Saved in this browser.</p>
          </div>
          <div className="card p-5">
            <p className="eyebrow">Links & sources</p>
            <ul className="mt-3 grid gap-2 text-[0.95rem]">
              <li>
                <ExternalLink href={s.officialUrl}>Official sailing page</ExternalLink>
              </li>
              <li>
                <ExternalLink href={s.pricing.quoteUrl}>Get a quote / check availability</ExternalLink>
              </li>
              {(s.otherUrls ?? []).map((u) => (
                <li key={u.url}>
                  <ExternalLink href={u.url}>{u.label}</ExternalLink>
                </li>
              ))}
              {s.sources.map((sid) => {
                const src = sourceById[sid]
                if (!src) return null
                return (
                  <li key={sid} className="text-muted">
                    <ExternalLink href={src.url}>{src.title}</ExternalLink>
                    <span className="block text-xs">
                      {src.publisher ? `${src.publisher} · ` : ''}checked {src.accessed}
                    </span>
                  </li>
                )
              })}
            </ul>
            <p className="mt-3 text-xs text-muted">Prices checked {s.pricing.priceCheckedOn}.</p>
          </div>
        </aside>
      </div>
      <div className="container-page no-print">
        <BackLink to="/options">Back to all options</BackLink>
      </div>
    </article>
  )
}

function NoahFact({ label, text, status }: { label: string; text: string; status: Parameters<typeof StatusChip>[0]['status'] }) {
  return (
    <div className="rounded-xl bg-white p-4">
      <dt className="font-semibold text-navy">{label}</dt>
      <dd className="mt-1">{text}</dd>
      <dd className="mt-2">
        <StatusChip status={status} />
      </dd>
    </div>
  )
}
