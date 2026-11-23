import { placeById } from '../data'
import type { PortCall } from '../types'
import { PhotoImg, Pill, formatDay } from './ui'

function hoursBetween(a?: string, b?: string) {
  if (!a || !b) return null
  const [ah, am] = a.split(':').map(Number)
  const [bh, bm] = b.split(':').map(Number)
  let mins = bh * 60 + bm - (ah * 60 + am)
  if (mins <= 0) mins += 24 * 60
  return mins / 60
}

export function shoreTime(call: PortCall) {
  const h = hoursBetween(call.arrive, call.depart)
  if (h === null) return null
  // allow ~1 h for clearance/tenders at either end; tenders take longer
  const usable = Math.max(0, h - (call.access === 'tender' ? 2 : 1))
  return { scheduled: h, usable }
}

export function PortPanel({ placeId, calls, onClose }: { placeId: string; calls: PortCall[]; onClose?: () => void }) {
  const p = placeById[placeId]
  if (!p) return null
  return (
    <div className="card overflow-hidden" data-testid="port-panel" aria-live="polite">
      <PhotoImg id={p.photo} className="aspect-[16/9] w-full" />
      <div className="p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="eyebrow">{p.country}</p>
            <h3 className="mt-1 text-2xl">{p.name}</h3>
          </div>
          {onClose && (
            <button className="btn btn-quiet btn-sm" onClick={onClose} aria-label="Close port details">
              ✕
            </button>
          )}
        </div>
        {calls.length > 0 && (
          <ul className="mt-3 grid gap-2">
            {calls.map((c) => {
              const st = shoreTime(c)
              return (
                <li key={c.day} className="rounded-xl bg-shell p-3">
                  <p className="font-semibold text-navy">
                    Day {c.day} · {formatDay(c.date)}
                  </p>
                  <p className="text-[0.98rem]">
                    {c.access === 'embark' ? `Board ship${c.depart ? ` · sails ${c.depart}` : ''}` : c.access === 'disembark' ? `Leave ship${c.arrive ? ` · arrives ${c.arrive}` : ''}` : `${c.arrive ?? '—'} to ${c.depart ?? '—'}`}
                    {st && c.access !== 'embark' && c.access !== 'disembark' && <> · about {Math.round(st.usable)} usable hours ashore</>}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {c.access === 'tender' && <Pill tone="gold">Tender boat to shore</Pill>}
                    {c.access === 'dock' && <Pill tone="sea">Ship docks — walk off</Pill>}
                    {c.access === 'unknown' && <Pill tone="sand">Dock or tender not published</Pill>}
                    {c.overnight && <Pill tone="sky">Overnight</Pill>}
                  </div>
                  {c.note && <p className="mt-2 text-sm text-muted">{c.note}</p>}
                </li>
              )
            })}
          </ul>
        )}
        <div className="mt-4 grid gap-4 text-[0.98rem]">
          {p.mom && (
            <p>
              <span className="font-semibold text-terracotta">Special for Mom: </span>
              {p.mom}
            </p>
          )}
          {p.enjoy.length > 0 && (
            <div>
              <p className="font-semibold text-navy">What we’d enjoy</p>
              <ul className="mt-1 list-disc pl-5">
                {p.enjoy.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </div>
          )}
          <p>
            <span className="font-semibold text-navy">With Noah: </span>
            {p.toddler}
          </p>
          {p.mobility && (
            <p>
              <span className="font-semibold text-navy">Stairs & walking: </span>
              {p.mobility}
            </p>
          )}
          <p className="text-sm text-muted">
            <span className="font-semibold">Port: </span>
            {p.portNotes}
          </p>
        </div>
      </div>
    </div>
  )
}
