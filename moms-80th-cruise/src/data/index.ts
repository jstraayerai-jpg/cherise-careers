import type { BudgetAssumptions, CruiseLine, ExtensionBase, Photo, Place, Sailing, Ship, Source } from '../types'
import linesJson from './lines.json'
import shipsJson from './ships.json'
import sailingsJson from './sailings.json'
import placesJson from './places.json'
import photosJson from './photos.json'
import sourcesJson from './sources.json'
import assumptionsJson from './assumptions.json'
import extensionJson from './extension.json'

export const lines = linesJson as unknown as CruiseLine[]
export const ships = shipsJson as unknown as Ship[]
export const sailings = sailingsJson as unknown as Sailing[]
export const places = placesJson as unknown as Place[]
export const photos = (photosJson as unknown as Photo[]).map((p) => ({
  ...p,
  // photos live in /public/photos; keep paths relative so the build works from any folder
  file: p.file.startsWith('http') ? p.file : `${import.meta.env.BASE_URL}${p.file.replace(/^\//, '')}`,
}))
export const sources = sourcesJson as unknown as Source[]
export const assumptions = assumptionsJson as unknown as BudgetAssumptions
export const extension = extensionJson as unknown as {
  overview: string
  geography: { id: string; name: string; what: string; reach: string }[]
  bases: ExtensionBase[]
  transfers: { from: string; to: string; mode: string; minutes: string; cost: string; note: string; status: string }[]
  airports: { code: string; name: string; note: string }[]
  celebration: { title: string; detail: string; cost?: string }[]
  restaurants: { name: string; town: string; why: string; price: string; url?: string; note?: string }[]
  climate: { place: string; month: string; highF: number; highC: number; seaC?: number }[]
  toddlerTips: string[]
  sources: string[]
}

const index = <T extends { id: string }>(xs: T[]) => Object.fromEntries(xs.map((x) => [x.id, x])) as Record<string, T>
export const lineById = index(lines)
export const shipById = index(ships)
export const sailingById = index(sailings)
export const placeById = index(places)
export const photoById = index(photos)
export const sourceById = index(sources)

export const shortlist = sailings.filter((s) => s.tier === 'shortlist')
export const archive = sailings.filter((s) => s.tier === 'archive')
