import type { BlockKind, ScheduleBlock } from './types'

export const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
export const DAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export const BLOCK_KINDS: { key: BlockKind; label: string }[] = [
  { key: 'parenting', label: 'Parenting time' },
  { key: 'personal', label: 'Personal time' },
  { key: 'family', label: 'Family time' },
]

export function newBlock(): ScheduleBlock {
  return { id: crypto.randomUUID(), days: [], start: '', end: '', who: '', kind: 'parenting', label: '' }
}

/** "Mon–Fri", "Sat, Sun", "Every day". */
export function describeDays(days: number[]): string {
  const sorted = [...new Set(days)].filter((d) => d >= 0 && d <= 6).sort((a, b) => a - b)
  if (sorted.length === 0) return ''
  if (sorted.length === 7) return 'Every day'
  const runs: number[][] = []
  for (const day of sorted) {
    const last = runs[runs.length - 1]
    if (last && last[last.length - 1] === day - 1) last.push(day)
    else runs.push([day])
  }
  return runs
    .map((run) => (run.length >= 3 ? `${DAY_SHORT[run[0]!]}–${DAY_SHORT[run[run.length - 1]!]}` : run.map((d) => DAY_SHORT[d]).join(', ')))
    .join(', ')
}

export function isCompleteBlock(block: ScheduleBlock): boolean {
  return block.days.length > 0 && /^\d{2}:\d{2}$/.test(block.start) && /^\d{2}:\d{2}$/.test(block.end) && block.who !== ''
}

export function describeWho(who: string, nameOf: (userId: string) => string): string {
  if (who === 'both') return 'Both of us'
  if (who === 'flexible') return 'Decided week by week'
  return who ? nameOf(who) : ''
}

export function describeBlock(block: ScheduleBlock, nameOf: (userId: string) => string): string {
  const kind = BLOCK_KINDS.find((k) => k.key === block.kind)?.label ?? 'Time'
  const label = block.label.trim() ? ` (${block.label.trim()})` : ''
  return `${describeDays(block.days)} ${block.start}–${block.end}: ${describeWho(block.who, nameOf)} · ${kind}${label}`
}

/** Wording generated from schedule blocks, one block per line. */
export function composeScheduleWording(blocks: ScheduleBlock[] | undefined, nameOf: (userId: string) => string): string {
  return (blocks ?? [])
    .filter(isCompleteBlock)
    .map((b) => describeBlock(b, nameOf))
    .join('\n')
}
