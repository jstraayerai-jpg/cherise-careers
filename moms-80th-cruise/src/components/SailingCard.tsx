import { Link } from 'react-router-dom'
import { usdK } from '../lib/budget'
import { AMALFI_LABEL, heroPhoto, keyPorts, lineOf, shipOf } from '../lib/derive'
import { AWARD_LABEL, type AwardKey } from '../lib/scoring'
import { useStore } from '../lib/store'
import type { Scored } from '../lib/useScored'
import { PhotoImg, Pill, ScoreRing, formatDateRange } from './ui'

export function AwardBadges({ id, awards }: { id: string; awards: Partial<Record<AwardKey, string>> }) {
  const mine = (Object.keys(awards) as AwardKey[]).filter((k) => awards[k] === id)
  if (!mine.length) return null
  return (
    <div className="flex flex-wrap gap-2">
      {mine.map((k) => (
        <span key={k} className="chip border border-[#e3cf9f] bg-gold-soft text-[#5c430e]">
          <span aria-hidden="true">★</span> {AWARD_LABEL[k]}
        </span>
      ))}
    </div>
  )
}

export function FavoriteButton({ id, compact = false }: { id: string; compact?: boolean }) {
  const { state, toggleFavorite } = useStore()
  const on = state.favorites.includes(id)
  return (
    <button
      type="button"
      onClick={() => toggleFavorite(id)}
      aria-pressed={on}
      className={`btn btn-sm ${on ? 'bg-terracotta text-white hover:bg-[#8f4426]' : 'btn-quiet'}`}
      title={on ? 'Remove from favourites' : 'Save as a favourite'}
    >
      <span aria-hidden="true">{on ? '♥' : '♡'}</span>
      {!compact && (on ? 'Favourite' : 'Favourite')}
      <span className="sr-only">{on ? ' (saved)' : ''}</span>
    </button>
  )
}

export function CompareButton({ id }: { id: string }) {
  const { state, toggleCompare } = useStore()
  const on = state.compare.includes(id)
  const full = !on && state.compare.length >= 3
  return (
    <button
      type="button"
      onClick={() => {
        if (!toggleCompare(id)) alert('You can compare up to three cruises at once. Remove one first.')
      }}
      aria-pressed={on}
      disabled={full}
      className={`btn btn-sm ${on ? 'bg-sea text-white hover:bg-[#346b60]' : 'btn-quiet'} disabled:cursor-not-allowed disabled:opacity-50`}
      title={full ? 'Compare holds three cruises — remove one first' : on ? 'Remove from comparison' : 'Add to comparison'}
    >
      <span aria-hidden="true">{on ? '✓' : '+'}</span> {on ? 'Comparing' : 'Compare'}
    </button>
  )
}

export function SailingCard({ r, awards, rank }: { r: Scored; awards: Partial<Record<AwardKey, string>>; rank?: number }) {
  const s = r.sailing
  const line = lineOf(s)
  const ship = shipOf(s)
  const low = r.scenarios.low.cruiseTotal
  const high = r.scenarios.high.cruiseTotal
  const trip = r.scenarios.expected.total
  const cap = r.budget.cappedAmount
  const over = r.hard.find((h) => h.key === 'budget')?.pass
  const { state } = useStore()
  const capK = usdK(state.budget.cap)
  const scope = state.budget.capMode === 'cruise-only' ? 'cruise only' : 'whole trip, flights extra'
  return (
    <article className="card group flex h-full flex-col overflow-hidden transition-shadow hover:shadow-[var(--shadow-lift)]" data-testid="sailing-card" aria-labelledby={`card-${s.id}`}>
      <div className="relative">
        <PhotoImg id={heroPhoto(s)} className="aspect-[16/10] w-full" />
        {rank !== undefined && (
          <span className="absolute left-3 top-3 rounded-full bg-white/95 px-3 py-1 text-sm font-bold text-navy shadow">
            #{rank} fit for our family{over === false ? ' · over budget' : ''}
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-4 p-5 sm:p-6">
        <AwardBadges id={s.id} awards={awards} />
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm font-bold uppercase tracking-[0.12em] text-terracotta">{line.name}</p>
            <h3 id={`card-${s.id}`} className="mt-1 text-2xl">
              {ship.name}
            </h3>
            <p className="mt-1 font-semibold text-ink">
              {formatDateRange(s.departDate, s.returnDate)} · {s.nights} nights
            </p>
            <p className="text-muted">
              {s.embarkLabel} → {s.disembarkLabel}
            </p>
          </div>
          <ScoreRing value={r.total} />
        </div>

        <p className="text-[0.98rem] text-ink">
          <span className="font-semibold">Ports: </span>
          {keyPorts(s, 7).join(' · ')}
        </p>

        <div className="flex flex-wrap gap-2">
          <Pill tone="navy">{s.atmosphere}</Pill>
          <Pill tone={s.hasAmalfiCoast === 'direct' ? 'sea' : s.hasAmalfiCoast === 'nearby' ? 'sky' : 'sand'}>{AMALFI_LABEL[s.amalfi.shipCalls]}</Pill>
          {s.croatia.length > 0 ? <Pill tone="sea">Croatia: {s.croatia.join(', ')}</Pill> : <Pill tone="sand">No Croatia</Pill>}
          <Pill tone={line.noahVerdict === 'yes' ? 'sea' : line.noahVerdict === 'yes-limited' ? 'gold' : 'terracotta'}>Noah: {s.noahStatus}</Pill>
        </div>

        <p className="text-[0.98rem] text-muted">
          <span className="font-semibold text-ink">Dining: </span>
          {s.diningSummary}
        </p>

        <dl className="grid grid-cols-2 gap-3 rounded-2xl bg-shell p-4">
          <div>
            <dt className="text-sm text-muted">Cruise, all six</dt>
            <dd className="whitespace-nowrap font-display text-lg font-semibold text-navy tabular sm:text-xl">
              {usdK(low)}–{usdK(high)}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-muted">Whole trip (expected)</dt>
            <dd className={`font-display text-xl font-semibold tabular ${over === false ? 'text-bad' : over === 'warn' ? 'text-warn' : 'text-good'}`}>
              {usdK(trip)}
              <span className="ml-1 align-middle text-xs font-sans font-semibold">{over === false ? 'over cap' : over === 'warn' ? 'stretch' : 'within cap'}</span>
            </dd>
          </div>
          <p className="col-span-2 text-xs text-muted">
            {over === false ? `About ${usdK(cap - state.budget.cap)} over the ${capK} cap` : over === 'warn' ? `Just over the ${capK} cap` : `Under the ${capK} cap`} ({scope}). Cruise range = best to worst-case fares.
          </p>
        </dl>

        <div className="grid gap-3 text-[0.98rem]">
          <p>
            <span className="font-semibold text-good">Key advantage: </span>
            {s.keyAdvantage}
          </p>
          <p>
            <span className="font-semibold text-terracotta">Biggest drawback: </span>
            {s.biggestDrawback}
          </p>
        </div>

        <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
          <Link to={`/cruise/${s.id}`} className="btn btn-primary btn-sm">
            See this cruise <span aria-hidden="true">→</span>
          </Link>
          <CompareButton id={s.id} />
          <FavoriteButton id={s.id} />
        </div>
      </div>
    </article>
  )
}
