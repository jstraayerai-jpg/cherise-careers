import { DEPTS, type Dept, type Ingredient, type Part, type Recipe, type ShopItem } from './types';

/** "Red Onions " and "red onion" are the same thing on a shopping list. */
export function itemKey(name: string): string {
  const words = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ');
  let last = words[words.length - 1] ?? '';
  if (last.length > 3) {
    if (last.endsWith('oes')) last = last.slice(0, -2);
    else if (last.endsWith('ies')) last = `${last.slice(0, -3)}y`;
    else if (last.endsWith('s') && !last.endsWith('ss') && !last.endsWith('us')) last = last.slice(0, -1);
  }
  words[words.length - 1] = last;
  return words.join(' ');
}

/** Translation and department for a name, from the built-in grocery list. */
export type Lookup = (name: string) => { pt?: string; dept?: Dept };

export interface PrepLine {
  key: string;
  ingredient: Ingredient;
  spice: boolean;
}

/** Every line of a recipe that might need buying: ingredients, then spices. */
export function prepLines(recipe: Recipe): PrepLine[] {
  return [
    ...recipe.ingredients.map((ingredient) => ({ key: itemKey(ingredient.name), ingredient, spice: false })),
    ...(recipe.spices ?? []).map((ingredient) => ({ key: itemKey(ingredient.name), ingredient, spice: true })),
  ];
}

/**
 * A pantry staple is something you always have, so it starts unticked.
 * `choices` holds what the user has said; `defaults` is the starter list.
 */
export function isStaple(key: string, choices: Record<string, boolean>, defaults: string[]): boolean {
  if (key in choices) return choices[key];
  return defaults.some((name) => itemKey(name) === key);
}

/** Everything is ticked to begin with, except pantry staples. */
export function defaultSelection(lines: PrepLine[], staple: (key: string) => boolean): boolean[] {
  return lines.map((line) => !staple(line.key));
}

let counter = 0;
function newId(): string {
  counter += 1;
  return `${Date.now().toString(36)}-${counter}-${Math.random().toString(36).slice(2, 6)}`;
}

function toPart(ingredient: Ingredient, from?: string): Part {
  const part: Part = { qty: ingredient.qty ?? '', unit: ingredient.unit ?? '' };
  if (from) part.from = from;
  return part;
}

/**
 * Adds ingredients to the list. An ingredient that is already waiting to be
 * bought gains another amount; amounts are only summed for display when that
 * is safe (see summarizeParts). Bought items are left alone.
 */
export function addIngredients(
  list: ShopItem[],
  ingredients: Ingredient[],
  lookup: Lookup,
  from?: string,
): ShopItem[] {
  const next = list.map((item) => ({ ...item, parts: [...item.parts] }));
  for (const ingredient of ingredients) {
    const name = ingredient.name.trim();
    if (!name) continue;
    const key = itemKey(name);
    const part = toPart(ingredient, from);
    const existing = next.find((item) => item.key === key && !item.bought);
    if (existing) {
      if (part.qty || part.unit) existing.parts.push(part);
      continue;
    }
    const known = lookup(name);
    const item: ShopItem = {
      id: newId(),
      key,
      name,
      dept: ingredient.dept ?? known.dept ?? (from ? 'pantry' : 'other'),
      parts: part.qty || part.unit ? [part] : [],
      bought: false,
    };
    const pt = ingredient.pt ?? known.pt;
    if (pt) item.pt = pt;
    next.push(item);
  }
  return next;
}

/** Turns typed text into an item: "milk", "6 eggs", "500g flour", "2 l water". */
export function parseManual(text: string): Ingredient | null {
  const clean = text.trim().replace(/\s+/g, ' ');
  if (!clean) return null;
  const withUnit = clean.match(/^(\d+(?:[.,]\d+)?)\s*(kg|g|ml|cl|l)\s+(.+)$/i);
  const counted = clean.match(/^(\d+(?:[.,]\d+)?)\s*[x×]?\s+(.+)$/i);
  const [qty, unit, name] = withUnit
    ? [withUnit[1], withUnit[2].toLowerCase(), withUnit[3]]
    : counted
      ? [counted[1], '', counted[2]]
      : ['', '', clean];
  return { name: name.charAt(0).toUpperCase() + name.slice(1), qty, unit };
}

export function addManual(list: ShopItem[], text: string, lookup: Lookup): ShopItem[] {
  const ingredient = parseManual(text);
  return ingredient ? addIngredients(list, [ingredient], lookup) : list;
}

/** Marks an item bought, or puts it back on the list if it already was. */
export function toggleBought(list: ShopItem[], id: string, now: number = Date.now()): ShopItem[] {
  return list.map((item) => {
    if (item.id !== id) return item;
    if (item.bought) {
      const { boughtAt: _boughtAt, ...rest } = item;
      return { ...rest, bought: false };
    }
    return { ...item, bought: true, boughtAt: now };
  });
}

export function remaining(list: ShopItem[]): number {
  return list.filter((item) => !item.bought).length;
}

/** Still-to-buy items, grouped by department in walking order. */
export function byDepartment(list: ShopItem[]): { dept: Dept; items: ShopItem[] }[] {
  return DEPTS.map((dept) => ({
    dept,
    items: list.filter((item) => !item.bought && item.dept === dept),
  })).filter((group) => group.items.length > 0);
}

/** Bought items, most recent first, so a slip of the thumb is at the top. */
export function purchased(list: ShopItem[]): ShopItem[] {
  return list.filter((item) => item.bought).sort((a, b) => (b.boughtAt ?? 0) - (a.boughtAt ?? 0));
}

/** True if this recipe already has ingredients waiting on the list. */
export function isOnList(list: ShopItem[], recipeId: string): boolean {
  return list.some((item) => !item.bought && item.parts.some((part) => part.from === recipeId));
}
