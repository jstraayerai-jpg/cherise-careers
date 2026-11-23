import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { PortPanel } from '../components/PortPanel'
import { MapLegend, RouteMap, type MapRoute } from '../components/RouteMap'
import { Pill, SectionHeading, formatDateRange, formatDay } from '../components/ui'
import { placeById, sailingById } from '../data'
import { lineOf, shipOf } from '../lib/derive'
import { useScored } from '../lib/useScored'
import type { Sailing } from '../types'

const COLORS = ['#24507a', '#3f7f72', '#9a7634', '#7b4b8a', '#a9532f', '#2f6b4f', '#555e9b', '#8a5a00']

export function groundLegs(s: Sailing): MapRoute['ground'] {
  if (s.amalfi.extensionAdvice === 'not-needed') return []
  const base = s.amalfi.suggestedBase
  if (!placeById[base]) return []
  if (s.amalfi.extensionTiming === 'after') {
    return [
      { from: s.disembarkPortId, to: base, label: `After the cruise: ${placeById[s.disembarkPortId]?.name} → ${placeById[base].name} by car` },
      { from: base, to: 'naples-airport', label: `${placeById[base].name} → Naples airport to fly home` },
    ]
  }
  return [
    { from: 'naples-airport', to: base, label: `Fly into Naples → ${placeById[base].name} by private van` },
    { from: base, to: s.embarkPortId, label: `${placeById[base].name} → ${placeById[s.embarkPortId]?.name} to board` },
  ]
}

export default function MapPage() {
  const { ranked } = useScored()
  const shortlist = ranked.filter((r) => r.sailing.tier === 'shortlist')
  const [params, setParams] = useSearchParams()
  const selectedId = params.get('cruise') ?? shortlist[0]?.sailing.id
  const [showAll, setShowAll] = useState(false)
  const [showExtension, setShowExtension] = useState(true)
  const [port, setPort] = useState<string | null>(null)
  const s = sailingById[selectedId]

  const routes = useMemo<MapRoute[]>(() => {
    if (showAll) return shortlist.map((r, i) => ({ sailing: r.sailing, color: COLORS[i % COLORS.length] }))
    if (!s) return []
    return [
      {
        sailing: s,
        color: COLORS[0],
        ground: showExtension ? groundLegs(s) : [],
        extensionBase: showExtension && s.amalfi.extensionAdvice !== 'not-needed' ? s.amalfi.suggestedBase : undefined,
      },
    ]
  }, [showAll, shortlist, s, showExtension])

  const calls = port && s ? s.itinerary.filter((d) => d.portId === port) : []

  return (
    <div className="container-page py-12 sm:py-16">
      <SectionHeading
        as="h1"
        eyebrow="Where we’d go"
        title="The itinerary map"
        intro="Pick a cruise to see its ports in order. Tap a port, or a day in the timeline, to see what we’d do there and how it works with Noah."
      />

      <div className="no-print mb-6 grid gap-4">
        <div role="radiogroup" aria-label="Choose a cruise" className="flex gap-2 overflow-x-auto pb-2">
          {shortlist.map((r, i) => {
            const on = !showAll && r.sailing.id === selectedId
            return (
              <button
                key={r.sailing.id}
                role="radio"
                aria-checked={on}
                onClick={() => {
                  setShowAll(false)
                  setPort(null)
                  setParams({ cruise: r.sailing.id }, { replace: true })
                }}
                className={`min-h-14 shrink-0 rounded-2xl border px-4 py-2 text-left transition-colors ${on ? 'border-navy bg-navy text-white' : 'border-line bg-white text-navy hover:bg-sand'}`}
              >
                <span className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-full" style={{ background: COLORS[i % COLORS.length] }} aria-hidden="true" />
                  <span className="font-semibold">{shipOf(r.sailing).name}</span>
                </span>
                <span className={`block text-sm ${on ? 'text-white/80' : 'text-muted'}`}>{formatDateRange(r.sailing.departDate, r.sailing.returnDate)}</span>
              </button>
            )
          })}
        </div>
        <div className="flex flex-wrap gap-3">
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-3 rounded-full border border-line bg-white px-4 font-semibold text-navy">
            <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} className="h-5 w-5 accent-[#1b2f4b]" />
            Show all shortlisted routes together
          </label>
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-3 rounded-full border border-line bg-white px-4 font-semibold text-navy">
            <input type="checkbox" checked={showExtension} disabled={showAll} onChange={(e) => setShowExtension(e.target.checked)} className="h-5 w-5 accent-[#1b2f4b]" />
            Show the optional Amalfi stay
          </label>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="min-w-0">
          <RouteMap routes={routes} selectedPortId={port} onSelectPort={(pid) => setPort(pid)} height="min(70vh, 620px)" ariaLabel="Mediterranean map of cruise routes" />
          <div className="mt-3">
            <MapLegend />
          </div>
          {showAll && (
            <ul className="mt-4 flex flex-wrap gap-3">
              {shortlist.map((r, i) => (
                <li key={r.sailing.id} className="flex items-center gap-2">
                  <span className="h-3 w-6 rounded-full" style={{ background: COLORS[i % COLORS.length] }} aria-hidden="true" />
                  {lineOf(r.sailing).name} {shipOf(r.sailing).name}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="grid content-start gap-4">
          {port && s && !showAll ? (
            <PortPanel placeId={port} calls={calls} onClose={() => setPort(null)} />
          ) : (
            s &&
            !showAll && (
              <div className="card p-5">
                <p className="eyebrow">{lineOf(s).name}</p>
                <h2 className="mt-1 text-2xl">{shipOf(s).name}</h2>
                <p className="text-muted">{s.title}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {s.croatia.length > 0 && <Pill tone="sea">Croatia: {s.croatia.join(', ')}</Pill>}
                  {s.montenegro && <Pill tone="sea">Montenegro</Pill>}
                </div>
                <p className="mt-3">{s.amalfi.summary}</p>
                <Link to={`/cruise/${s.id}`} className="btn btn-primary btn-sm mt-4">
                  Full details
                </Link>
              </div>
            )
          )}

          {s && !showAll && (
            <ol className="card divide-y divide-line overflow-hidden" aria-label="Day-by-day timeline">
              {s.itinerary.map((d) => {
                const p = d.portId ? placeById[d.portId] : null
                const on = port && d.portId === port
                return (
                  <li key={d.day}>
                    <button
                      disabled={!d.portId}
                      onClick={() => d.portId && setPort(d.portId)}
                      className={`flex w-full items-center gap-3 px-4 py-3 text-left ${on ? 'bg-gold-soft' : d.portId ? 'hover:bg-shell' : 'bg-cream'}`}
                    >
                      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold ${d.portId ? 'bg-blue text-white' : 'bg-sand text-muted'}`}>{d.day}</span>
                      <span>
                        <span className="block font-semibold text-navy">{p ? p.name : d.label}</span>
                        <span className="block text-sm text-muted">
                          {formatDay(d.date)}
                          {d.access === 'tender' ? ' · tender' : ''}
                          {d.arrive && d.depart ? ` · ${d.arrive}–${d.depart}` : ''}
                        </span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ol>
          )}
        </div>
      </div>
    </div>
  )
}
