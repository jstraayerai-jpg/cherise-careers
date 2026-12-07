// Text utilities: normalisation, surf synonyms, skill matching, sentence splitting.
import type { Skill } from './types'

/** Groups of terms that mean the same thing in surf talk. The first term is canonical. */
export const SYNONYMS: string[][] = [
  ['cutback', 'cut back', 'cut-back', 'cutty', 'roundhouse', 'carve back'],
  ['reentry', 're-entry', 'reo', "reo's", 'reos', 'off the lip', 'snap', 'hit the lip'],
  ['bottomturn', 'bottom turn', 'bottom-turn'],
  ['topturn', 'top turn', 'top-turn', 'off the top'],
  ['compress', 'compressed', 'compression', 'low', 'crouch'],
  ['whitewash', 'whitewater', 'foam', 'white water'],
  ['rail', 'rails', 'carve', 'carving'],
  ['arm', 'arms', 'leading arm'],
  ['pump', 'pumping', 'pumps'],
  ['forehand', 'frontside', 'front side'],
  ['backhand', 'backside', 'back side'],
]

const STOP = new Set(
  'a an and are as at be but by do for from had has have he her his i if in into is it its me my of on or our so than that the their them then there these they this to too up was we were what when where which while who why will with you your just like really very also about been get got im ive dont didnt cant couldnt'.split(
    ' ',
  ),
)

export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Collapse multi-word synonyms to their canonical single token. */
export function canonicalize(text: string): string {
  let t = ' ' + normalize(text).replace(/[^a-z0-9' -]/g, ' ') + ' '
  for (const group of SYNONYMS) {
    const canon = group[0].replace(/[^a-z0-9]/g, '')
    for (const term of [...group].sort((a, b) => b.length - a.length)) {
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      t = t.replace(new RegExp(`(?<=[ ])${escaped}s?(?=[ ])`, 'g'), canon)
    }
  }
  return t.replace(/\s+/g, ' ').trim()
}

function stem(w: string): string {
  if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3)
  if (w.length > 4 && w.endsWith('ed')) return w.slice(0, -2)
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1)
  return w
}

export function tokenize(text: string): string[] {
  return canonicalize(text)
    .replace(/'/g, '')
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map(stem)
}

/** Split prose into sentences, keeping line-based lists intact. */
export function splitSentences(text: string): string[] {
  return text
    .replace(/\r/g, '')
    .split(/\n+/)
    .flatMap((line) => line.split(/(?<=[.!?])\s+(?=[A-Z0-9"“'(])/))
    .map((s) => s.replace(/^[\s•*\-–\d.)]+(?=\S)/, '').trim())
    .filter((s) => s.length > 2)
}

/** Skills whose keywords appear in the text, best match first. */
export function matchSkills(text: string, skills: Skill[]): Skill[] {
  const hay = ' ' + normalize(text).replace(/[^a-z0-9' -]/g, ' ').replace(/\s+/g, ' ') + ' '
  const scored: { s: Skill; score: number }[] = []
  for (const s of skills) {
    if (s.deleted) continue
    let score = 0
    for (const kw of s.keywords) {
      const k = normalize(kw)
      if (hay.includes(' ' + k + ' ') || hay.includes(' ' + k + 's ')) score += k.includes(' ') ? 2 : 1
    }
    if (score > 0) scored.push({ s, score })
  }
  // Side-specific skills only win if the side is named; otherwise prefer forehand/both.
  const mentionsBackhand = /\b(backhand|backside)\b/.test(hay)
  return scored
    .filter(({ s }) => s.side !== 'backhand' || mentionsBackhand)
    .sort((a, b) => b.score - a.score)
    .map(({ s }) => s)
}

/** Whether `needle` occurs in `hay` ignoring case, whitespace and quote style. */
export function containsVerbatim(hay: string, needle: string): boolean {
  const n = normalize(needle).replace(/^["']|["']$/g, '')
  if (n.length < 4) return false
  return normalize(hay).includes(n)
}
