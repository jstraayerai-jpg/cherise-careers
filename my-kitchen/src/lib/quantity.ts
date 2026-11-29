import type { Part } from './types';

const FRACTIONS: Record<string, number> = {
  '¼': 1 / 4,
  '½': 1 / 2,
  '¾': 3 / 4,
  '⅓': 1 / 3,
  '⅔': 2 / 3,
  '⅛': 1 / 8,
  '⅜': 3 / 8,
  '⅝': 5 / 8,
  '⅞': 7 / 8,
};

/** Reads "2", "1.5", "1,5", "1/2", "1 1/2", "½", "1½". Anything else is null. */
export function parseQty(text: string): number | null {
  const s = text.trim();
  if (!s) return null;
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^(\d+)(?:[.,](\d+))?$/))) return Number(m[2] ? `${m[1]}.${m[2]}` : m[1]);
  if ((m = s.match(/^(\d+)\s*\/\s*(\d+)$/))) return Number(m[2]) ? Number(m[1]) / Number(m[2]) : null;
  if ((m = s.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)$/)))
    return Number(m[3]) ? Number(m[1]) + Number(m[2]) / Number(m[3]) : null;
  if ((m = s.match(/^(\d+)?\s*([¼½¾⅓⅔⅛⅜⅝⅞])$/))) return Number(m[1] ?? 0) + FRACTIONS[m[2]];
  return null;
}

/** Units that are safely the same thing. Anything not listed only matches itself. */
const UNITS: Record<string, { base: string; factor: number }> = {
  g: { base: 'g', factor: 1 },
  gr: { base: 'g', factor: 1 },
  gram: { base: 'g', factor: 1 },
  kg: { base: 'g', factor: 1000 },
  kilo: { base: 'g', factor: 1000 },
  ml: { base: 'ml', factor: 1 },
  cl: { base: 'ml', factor: 10 },
  dl: { base: 'ml', factor: 100 },
  l: { base: 'ml', factor: 1000 },
  litre: { base: 'ml', factor: 1000 },
  liter: { base: 'ml', factor: 1000 },
  tsp: { base: 'tsp', factor: 1 },
  teaspoon: { base: 'tsp', factor: 1 },
  tbsp: { base: 'tbsp', factor: 1 },
  tablespoon: { base: 'tbsp', factor: 1 },
};

function unitInfo(unit: string): { base: string; factor: number } {
  let u = unit.trim().toLowerCase().replace(/\.$/, '');
  if (UNITS[u]) return UNITS[u];
  if (u.length > 2 && u.endsWith('s') && !u.endsWith('ss')) u = u.slice(0, -1);
  return UNITS[u] ?? { base: u, factor: 1 };
}

const NICE: [number, string][] = [
  [1 / 8, '⅛'],
  [1 / 4, '¼'],
  [1 / 3, '⅓'],
  [1 / 2, '½'],
  [2 / 3, '⅔'],
  [3 / 4, '¾'],
];

export function formatNumber(n: number): string {
  const whole = Math.floor(n + 1e-9);
  const rest = n - whole;
  if (Math.abs(rest) < 0.005) return String(whole);
  const nice = NICE.find(([value]) => Math.abs(rest - value) < 0.005);
  if (nice) return `${whole || ''}${nice[1]}`;
  return String(Math.round(n * 100) / 100);
}

function asWritten(part: Part): string {
  return `${part.qty.trim()} ${part.unit.trim()}`.trim();
}

/**
 * The amount to show for a shopping item.
 *
 * Amounts are added together only when that is certain: both are plain numbers
 * in the same unit (or g/kg, ml/l). Everything else is listed side by side
 * with "+", never converted or guessed. A single amount is shown exactly as
 * the recipe wrote it.
 */
export function summarizeParts(parts: Part[]): string {
  const sums = new Map<string, { total: number; count: number; first: Part; unit: string }>();
  const texts = new Map<string, number>();
  const order: string[] = [];

  for (const part of parts) {
    const value = parseQty(part.qty);
    if (value === null) {
      const text = asWritten(part);
      if (!text) continue;
      if (!texts.has(text)) order.push(`text:${text}`);
      texts.set(text, (texts.get(text) ?? 0) + 1);
      continue;
    }
    const { base, factor } = unitInfo(part.unit);
    const sum = sums.get(base);
    if (sum) {
      sum.total += value * factor;
      sum.count += 1;
      const unit = part.unit.trim();
      if (unit.toLowerCase() === `${sum.unit.toLowerCase()}s`) sum.unit = unit; // "can" + "cans" reads "cans"
    } else {
      sums.set(base, { total: value * factor, count: 1, first: part, unit: part.unit.trim() });
      order.push(`sum:${base}`);
    }
  }

  return order
    .map((entry) => {
      if (entry.startsWith('text:')) {
        const text = entry.slice(5);
        const count = texts.get(text)!;
        return count > 1 ? `${text} ×${count}` : text;
      }
      const base = entry.slice(4);
      const sum = sums.get(base)!;
      if (sum.count === 1) return asWritten(sum.first);
      if (base === 'g' || base === 'ml') {
        const big = base === 'g' ? 'kg' : 'l';
        // Metric reads better as decimals: "1.25 kg", not "1¼ kg".
        const decimal = (n: number) => String(Math.round(n * 100) / 100);
        return sum.total >= 1000 ? `${decimal(sum.total / 1000)} ${big}` : `${decimal(sum.total)} ${base}`;
      }
      return `${formatNumber(sum.total)} ${sum.unit}`.trim();
    })
    .join(' + ');
}
