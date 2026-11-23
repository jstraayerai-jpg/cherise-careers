import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { Photo, Status } from '../types'
import { photoById } from '../data'

/* ---------- Status chips: the honesty layer ---------- */
export const STATUS_LABEL: Record<Status, string> = {
  confirmed: 'Confirmed',
  secondary: 'Agency source',
  estimated: 'Estimate',
  unknown: 'Unknown',
  'quote-required': 'Needs quote',
}
const STATUS_CLASS: Record<Status, string> = {
  confirmed: 'status-confirmed',
  secondary: 'status-secondary',
  estimated: 'status-estimated',
  unknown: 'status-unknown',
  'quote-required': 'status-quote',
}
const STATUS_HELP: Record<Status, string> = {
  confirmed: 'Confirmed on the cruise line’s own website or terms',
  secondary: 'From a reputable travel agency or review site, not the line itself',
  estimated: 'Our estimate, based on the sources listed',
  unknown: 'We could not find this published anywhere',
  'quote-required': 'Only a travel agent or the line can confirm this with a formal quote',
}

export function StatusChip({ status, className = '' }: { status: Status; className?: string }) {
  return (
    <span className={`chip ${STATUS_CLASS[status]} ${className}`} title={STATUS_HELP[status]}>
      <span aria-hidden="true">{status === 'confirmed' ? '✓' : status === 'unknown' ? '?' : status === 'quote-required' ? '✎' : '≈'}</span>
      {STATUS_LABEL[status]}
    </span>
  )
}

export function StatusLegend() {
  return (
    <div className="flex flex-wrap gap-2 text-sm" aria-label="What the labels mean">
      {(Object.keys(STATUS_LABEL) as Status[]).map((s) => (
        <span key={s} className="inline-flex items-center gap-2">
          <StatusChip status={s} />
          <span className="text-muted hidden md:inline">{STATUS_HELP[s]}</span>
        </span>
      ))}
    </div>
  )
}

/* ---------- Section heading ---------- */
export function SectionHeading({
  eyebrow,
  title,
  intro,
  id,
  as = 'h2',
  align = 'left',
}: {
  eyebrow?: string
  title: string
  intro?: ReactNode
  id?: string
  as?: 'h1' | 'h2'
  align?: 'left' | 'center'
}) {
  const H = as
  return (
    <div className={`mb-8 max-w-3xl ${align === 'center' ? 'mx-auto text-center' : ''}`}>
      {eyebrow && <p className="eyebrow mb-3">{eyebrow}</p>}
      <H id={id} className={as === 'h1' ? 'text-4xl sm:text-5xl' : 'text-3xl sm:text-4xl'}>
        {title}
      </H>
      {intro && <div className="mt-4 text-lg text-muted">{intro}</div>}
    </div>
  )
}

/* ---------- Photos with credits ---------- */
export function PhotoImg({
  id,
  className = '',
  imgClassName = '',
  credit = 'overlay',
  sizes,
  eager,
  fallback = 'ship',
  fallbackId,
}: {
  id?: string
  className?: string
  imgClassName?: string
  credit?: 'overlay' | 'below' | 'none'
  sizes?: string
  eager?: boolean
  fallback?: 'ship' | 'plain'
  /** a second photo to try if the first is missing or fails to load (e.g. a locally saved one) */
  fallbackId?: string
}) {
  const [failed, setFailed] = useState(0)
  const candidates = [id, fallbackId].filter((x): x is string => !!x && !!photoById[x])
  const p: Photo | undefined = candidates[failed] ? photoById[candidates[failed]] : undefined
  const pos = /\babsolute\b|\bfixed\b/.test(className) ? '' : 'relative'
  if (!p) {
    return (
      <div className={`${pos} flex items-center justify-center bg-gradient-to-br from-sky to-sea-soft text-navy ${className}`} role="img" aria-label="Photo not available">
        {fallback === 'ship' && (
          <svg viewBox="0 0 120 60" className="w-28 opacity-50" aria-hidden="true">
            <path d="M10 44 L30 44 L36 34 L84 34 L92 24 L100 24 L96 44 L110 44 L100 54 L20 54 Z" fill="currentColor" />
          </svg>
        )}
      </div>
    )
  }
  return (
    <figure className={`${pos} overflow-hidden ${className}`}>
      <img
        src={p.file}
        alt={p.alt}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        sizes={sizes}
        onError={() => setFailed((n) => n + 1)}
        className={`h-full w-full object-cover ${imgClassName}`}
      />
      {credit === 'overlay' && (
        <figcaption className="absolute bottom-0 right-0 max-w-full truncate rounded-tl-lg bg-black/55 px-2 py-0.5 text-[11px] text-white/90">
          <a href={p.sourceUrl} target="_blank" rel="noreferrer" className="text-white/90 hover:text-white">
            Photo: {p.author} · {p.license}
          </a>
        </figcaption>
      )}
      {credit === 'below' && (
        <figcaption className="mt-1 text-xs text-muted">
          {p.caption ? `${p.caption} — ` : ''}
          <a href={p.sourceUrl} target="_blank" rel="noreferrer">
            {p.author}, {p.license}
          </a>
        </figcaption>
      )}
    </figure>
  )
}

/* ---------- Small primitives ---------- */
export function Pill({ children, tone = 'sand' }: { children: ReactNode; tone?: 'sand' | 'sea' | 'gold' | 'terracotta' | 'navy' | 'sky' }) {
  const tones: Record<string, string> = {
    sand: 'bg-shell text-navy border-line',
    sea: 'bg-sea-soft text-[#1f5446] border-[#b9d8cf]',
    gold: 'bg-gold-soft text-[#6b4f12] border-[#e3cf9f]',
    terracotta: 'bg-terracotta-soft text-[#7a3517] border-[#e8c3ae]',
    navy: 'bg-navy text-white border-navy',
    sky: 'bg-sky text-[#1d3f63] border-[#bdd1e3]',
  }
  return <span className={`chip border ${tones[tone]}`}>{children}</span>
}

export function ScoreRing({ value, size = 64, label = 'Fit score' }: { value: number; size?: number; label?: string }) {
  const r = size / 2 - 5
  const c = 2 * Math.PI * r
  const pct = Math.max(0, Math.min(100, value)) / 100
  return (
    <div className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }} aria-label={`${label}: ${value} out of 100`} role="img">
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-sand)" strokeWidth="6" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-sea)" strokeWidth="6" strokeLinecap="round" strokeDasharray={`${c * pct} ${c}`} />
      </svg>
      <span className="absolute font-display text-lg font-semibold text-navy tabular">{value}</span>
    </div>
  )
}

export function Bar({ value, max = 10, tone = 'sea' }: { value: number; max?: number; tone?: 'sea' | 'gold' | 'terracotta' | 'navy' }) {
  const colors = { sea: 'bg-sea', gold: 'bg-gold', terracotta: 'bg-terracotta', navy: 'bg-navy' }
  return (
    <div className="h-2.5 w-full rounded-full bg-sand" role="presentation">
      <div className={`h-2.5 rounded-full ${colors[tone]}`} style={{ width: `${Math.max(2, (value / max) * 100)}%` }} />
    </div>
  )
}

export function ExternalLink({ href, children, className = '' }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className={className}>
      {children}
      <span aria-hidden="true"> ↗</span>
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  )
}

export function Callout({ tone = 'gold', title, children }: { tone?: 'gold' | 'sea' | 'terracotta' | 'sky'; title?: string; children: ReactNode }) {
  const tones = {
    gold: 'bg-gold-soft border-[#e3cf9f]',
    sea: 'bg-sea-soft border-[#b9d8cf]',
    terracotta: 'bg-terracotta-soft border-[#e8c3ae]',
    sky: 'bg-sky border-[#bdd1e3]',
  }
  return (
    <div className={`rounded-2xl border p-5 ${tones[tone]}`}>
      {title && <p className="mb-1 font-semibold text-navy">{title}</p>}
      <div className="text-ink">{children}</div>
    </div>
  )
}

export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="no-print inline-flex min-h-11 items-center gap-2 font-semibold text-blue no-underline hover:underline">
      <span aria-hidden="true">←</span> {children}
    </Link>
  )
}

export function formatDateRange(a: string, b: string) {
  const da = new Date(a + 'T12:00:00Z')
  const db = new Date(b + 'T12:00:00Z')
  const m = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })
  const day = (d: Date) => d.getUTCDate()
  if (da.getUTCMonth() === db.getUTCMonth()) return `${m(da)} ${day(da)}–${day(db)}, ${db.getUTCFullYear()}`
  return `${m(da)} ${day(da)} – ${m(db)} ${day(db)}, ${db.getUTCFullYear()}`
}
export function formatDay(a: string) {
  return new Date(a + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
}
