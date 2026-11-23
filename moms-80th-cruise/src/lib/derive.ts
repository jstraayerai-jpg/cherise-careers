import { lineById, placeById, shipById } from '../data'
import type { Sailing } from '../types'

export function lineOf(s: Sailing) {
  return lineById[s.lineId]
}
export function shipOf(s: Sailing) {
  return shipById[s.shipId]
}
export function heroPhoto(s: Sailing) {
  return shipOf(s)?.photos[0]
}
export function keyPorts(s: Sailing, max = 6) {
  const seen = new Set<string>()
  const out: string[] = []
  for (const d of s.itinerary) {
    if (!d.portId || d.access === 'embark' || d.access === 'disembark') continue
    const p = placeById[d.portId]
    const name = p ? p.name : d.label
    if (seen.has(name)) continue
    seen.add(name)
    out.push(name)
  }
  return out.slice(0, max)
}
export function portDayCount(s: Sailing) {
  return s.itinerary.filter((d) => d.portId && d.access !== 'embark' && d.access !== 'disembark').length
}
export function seaDayCount(s: Sailing) {
  return s.itinerary.filter((d) => !d.portId).length
}

export const AMALFI_LABEL: Record<Sailing['amalfi']['shipCalls'], string> = {
  'amalfi-direct': 'Ship anchors at Amalfi',
  positano: 'Ship anchors at Positano',
  salerno: 'Ship docks at Salerno (35 min ferry to Amalfi)',
  sorrento: 'Ship anchors at Sorrento (≈1 hr to Positano)',
  naples: 'Naples only (1½–2 hr to the coast)',
  none: 'No Amalfi Coast call',
}

export const TIER_LABEL = {
  luxury: 'Luxury',
  'upper-premium': 'Upper premium',
  premium: 'Premium',
  mainstream: 'Mainstream',
} as const

/** “Crystal Symphony”, “Royal Caribbean Explorer of the Seas” — the line name is dropped when the ship name already says it. */
export function cruiseLabel(s: Sailing) {
  const line = lineOf(s).name
  const ship = shipOf(s).name
  const first = line.split(/[\s—-]+/)[0].toLowerCase()
  return ship.toLowerCase().startsWith(first) ? ship : `${line} ${ship}`
}
