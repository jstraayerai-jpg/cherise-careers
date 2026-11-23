import { useCallback, useEffect } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { PhotoImg, formatDateRange } from '../components/ui'
import { usd } from '../lib/budget'
import { AMALFI_LABEL, keyPorts, lineOf, shipOf } from '../lib/derive'
import { useScored } from '../lib/useScored'

/** Presentation mode: one cruise at a time, minimal interface, big type. Arrow keys move. */
export default function Present() {
  const { ranked, awards } = useScored()
  const list = ranked.filter((r) => r.sailing.tier === 'shortlist' && r.eligible)
  const { id } = useParams()
  const nav = useNavigate()
  const idx = Math.max(0, list.findIndex((r) => r.sailing.id === id))
  const r = list[idx]
  const go = useCallback((d: number) => nav(`/present/${list[(idx + d + list.length) % list.length].sailing.id}`, { replace: true }), [idx, list, nav])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') go(1)
      if (e.key === 'ArrowLeft') go(-1)
      if (e.key === 'Escape') nav('/options')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [go, nav])

  if (!r) return null
  const s = r.sailing
  const awardNames = Object.entries(awards)
    .filter(([, v]) => v === s.id)
    .map(([k]) => ({ overall: 'Best Overall Fit', luxury: 'Best Luxury Experience', value: 'Best Value', itinerary: 'Best Amalfi & Croatia Itinerary', noah: 'Best With Noah' })[k])

  return (
    <div className="fixed inset-0 flex flex-col bg-navy-deep text-white" data-testid="present">
      <div className="relative min-h-0 flex-1">
        <PhotoImg id={shipOf(s).photos[0]} className="absolute inset-0 h-full w-full" imgClassName="opacity-80" eager />
        <div className="absolute inset-0 bg-gradient-to-t from-navy-deep via-navy-deep/55 to-navy-deep/10" aria-hidden="true" />
        <div className="absolute left-4 top-4 flex gap-2 sm:left-8 sm:top-6">
          <Link to="/options" className="btn btn-ghost-light btn-sm">
            ✕ Exit presentation
          </Link>
        </div>
        <p className="absolute right-4 top-5 rounded-full bg-black/40 px-3 py-1 text-sm sm:right-8">
          {idx + 1} / {list.length}
        </p>
        <div className="absolute inset-x-0 bottom-0 px-5 pb-8 sm:px-12 sm:pb-12">
          {awardNames.length > 0 && <p className="mb-3 font-semibold text-gold-bright">★ {awardNames.join(' · ')}</p>}
          <p className="eyebrow text-gold-bright">{lineOf(s).name}</p>
          <h1 className="mt-1 text-5xl text-white sm:text-7xl">{shipOf(s).name}</h1>
          <p className="mt-3 text-2xl text-white/90 sm:text-3xl">
            {formatDateRange(s.departDate, s.returnDate)} · {s.nights} nights
          </p>
          <p className="mt-2 max-w-4xl text-xl text-white/85">{keyPorts(s, 8).join(' · ')}</p>
          <div className="mt-6 grid max-w-5xl gap-4 sm:grid-cols-3">
            <div className="rounded-2xl bg-white/10 p-4 ring-1 ring-white/20">
              <p className="text-sm uppercase tracking-widest text-gold-bright">Whole trip</p>
              <p className="font-display text-3xl">{usd(r.scenarios.expected.total)}</p>
            </div>
            <div className="rounded-2xl bg-white/10 p-4 ring-1 ring-white/20">
              <p className="text-sm uppercase tracking-widest text-gold-bright">Amalfi Coast</p>
              <p className="text-lg">{AMALFI_LABEL[s.amalfi.shipCalls]}</p>
            </div>
            <div className="rounded-2xl bg-white/10 p-4 ring-1 ring-white/20">
              <p className="text-sm uppercase tracking-widest text-gold-bright">Fit for us</p>
              <p className="font-display text-3xl">{r.total}/100</p>
            </div>
          </div>
          <div className="mt-5 grid max-w-5xl gap-3 text-lg sm:grid-cols-2">
            <p>
              <span className="font-semibold text-gold-bright">We’d love: </span>
              {s.keyAdvantage}
            </p>
            <p>
              <span className="font-semibold text-gold-bright">But: </span>
              {s.biggestDrawback}
            </p>
          </div>
        </div>
      </div>
      <nav className="flex items-center justify-between gap-3 bg-navy-deep px-4 py-3 sm:px-8" aria-label="Presentation">
        <button className="btn btn-ghost-light" onClick={() => go(-1)}>
          ← Previous
        </button>
        <Link to={`/cruise/${s.id}`} className="btn btn-gold">
          Open full details
        </Link>
        <button className="btn btn-ghost-light" onClick={() => go(1)}>
          Next →
        </button>
      </nav>
    </div>
  )
}
