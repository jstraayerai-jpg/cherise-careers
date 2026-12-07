export function newId(prefix = ''): string {
  const rnd =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 18)
  return prefix ? `${prefix}_${rnd}` : rnd
}

export function nowISO(): string {
  return new Date().toISOString()
}

export function todayISODate(d: Date = new Date()): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function formatDate(iso: string | undefined): string {
  if (!iso) return 'Undated'
  const d = new Date(iso.length === 10 ? iso + 'T12:00:00' : iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

export function byDateDesc<T extends { date?: string; createdAt: string }>(a: T, b: T): number {
  const da = a.date ?? a.createdAt.slice(0, 10)
  const db = b.date ?? b.createdAt.slice(0, 10)
  if (da !== db) return db.localeCompare(da)
  return b.createdAt.localeCompare(a.createdAt)
}

export function uniq<T>(xs: T[]): T[] {
  return [...new Set(xs)]
}

export function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim()
  return t.length <= max ? t : t.slice(0, max - 1).trimEnd() + '…'
}
