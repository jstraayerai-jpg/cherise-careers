import type { OwnerKind } from './types'

// Reads the Household Responsibility Agreement as plain text:
//
//   HOUSEHOLD RESPONSIBILITY AGREEMENT
//   14 March 2026
//
//   HOME & GARDEN
//   Garden and lawn: You
//     Mowing, weeds and watering
//
// A line in capitals starts a category, "Name: Owner" assigns an area, and the
// line after it describes the area. Nothing is reworded: names, owners and
// descriptions are kept exactly as written. Indentation is optional because
// pasting from a phone often strips it.

export interface ParsedArea {
  key: string
  category: string
  position: number
  name: string
  description: string
  ownerLabel: string
  ownerKind: OwnerKind
}

export interface ParsedAgreement {
  title: string
  dateText: string
  /** ISO date (yyyy-mm-dd) when the date line could be read, otherwise null. */
  documentDate: string | null
  categories: string[]
  areas: ParsedArea[]
  /** Owner labels that name a person, in order of first appearance. */
  memberLabels: string[]
  counts: Record<OwnerKind, number>
  warnings: string[]
}

const SHARED_OWNERS: Record<string, OwnerKind> = {
  joint: 'joint',
  outsource: 'outsource',
  outsourced: 'outsource',
  discuss: 'discuss',
}

const MONTHS = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
]

export function slugify(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/['’]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export function parseDateLine(line: string): string | null {
  const text = line.trim().replace(/,/g, ' ').replace(/\s+/g, ' ').toLowerCase()
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  if (iso) return text
  const parts = text.split(' ')
  if (parts.length !== 3) return null
  let day: number
  let monthName: string
  const year = Number(parts[2])
  if (/^\d{1,2}(st|nd|rd|th)?$/.test(parts[0]!)) {
    day = parseInt(parts[0]!, 10)
    monthName = parts[1]!
  } else {
    monthName = parts[0]!
    day = parseInt(parts[1]!, 10)
  }
  const month = MONTHS.indexOf(monthName)
  if (month < 0 || !Number.isInteger(day) || day < 1 || day > 31 || !(year > 1900 && year < 3000)) return null
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function isCategoryLine(line: string): boolean {
  // Capitals, with no lower-case letters and no "Name: Owner" colon.
  return /[A-Z]/.test(line) && !/[a-z]/.test(line) && !line.includes(':')
}

export function parseResponsibilityAgreement(text: string): ParsedAgreement {
  const lines = text.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim())
  const warnings: string[] = []
  const areas: ParsedArea[] = []
  const categories: string[] = []
  const memberLabels: string[] = []
  const usedKeys = new Set<string>()

  let title = ''
  let dateText = ''
  let documentDate: string | null = null
  let category = ''
  let current: ParsedArea | null = null

  for (const line of lines) {
    if (!line) continue

    if (!title) {
      title = line
      continue
    }
    if (!dateText && areas.length === 0 && !category) {
      const parsed = parseDateLine(line)
      if (parsed) {
        dateText = line
        documentDate = parsed
        continue
      }
    }

    if (isCategoryLine(line)) {
      category = line
      categories.push(line)
      current = null
      continue
    }

    const assignment = /^(.+?):\s*(\S.*)$/.exec(line)
    // An owner is a name or a word like "Joint"; a long phrase after a colon
    // is part of a description instead.
    const looksLikeOwner = assignment ? assignment[2]!.trim().split(/\s+/).length <= 3 : false
    if (assignment && looksLikeOwner) {
      const name = assignment[1]!.trim()
      const ownerLabel = assignment[2]!.trim()
      if (!category) warnings.push(`"${name}" appears before any category heading.`)
      const ownerKind = SHARED_OWNERS[ownerLabel.toLowerCase()] ?? 'member'
      if (ownerKind === 'member' && !memberLabels.includes(ownerLabel)) memberLabels.push(ownerLabel)

      let key = `area-${slugify(name)}`
      for (let n = 2; usedKeys.has(key); n++) key = `area-${slugify(name)}-${n}`
      usedKeys.add(key)

      current = {
        key,
        category,
        position: areas.length + 1,
        name,
        description: '',
        ownerLabel,
        ownerKind,
      }
      areas.push(current)
      continue
    }

    if (current) {
      current.description = current.description ? `${current.description} ${line}` : line
    } else {
      warnings.push(`Could not place this line: "${line}"`)
    }
  }

  if (areas.length === 0) warnings.push('No responsibility areas were found.')
  if (memberLabels.length > 2) {
    warnings.push(
      `More than two people are named as owners (${memberLabels.join(', ')}). Check for a typing difference.`,
    )
  }

  const counts: Record<OwnerKind, number> = { member: 0, joint: 0, outsource: 0, discuss: 0 }
  for (const area of areas) counts[area.ownerKind]++

  return { title, dateText, documentDate, categories, areas, memberLabels, counts, warnings }
}
