import groceries from '../data/groceries.json';
import library from '../data/recipes.json';
import { itemKey, type Lookup } from './shopping';
import type { Dept, Recipe } from './types';

export const recipes = library.recipes as Recipe[];

/** The starter list of things assumed to be in the cupboard. */
export const defaultStaples: string[] = library.pantryStaples;

export function findRecipe(id: string): Recipe | undefined {
  return recipes.find((recipe) => recipe.id === id);
}

const known = new Map<string, { pt: string; dept: Dept }>();
for (const [names, pt, dept] of groceries.items as [string, string, Dept][]) {
  for (const name of names.split('|')) known.set(itemKey(name), { pt, dept });
}

/**
 * Translation and department for a hand-typed item. An exact match gives
 * both. "Oat milk" only matches on its last word, so it gets milk's
 * department but no translation — a wrong translation is worse than none.
 */
export const lookupGrocery: Lookup = (name) => {
  const key = itemKey(name);
  const exact = known.get(key);
  if (exact) return exact;
  const words = key.split(' ');
  for (let start = 1; start < words.length; start += 1) {
    const tail = known.get(words.slice(start).join(' '));
    if (tail) return { dept: tail.dept };
  }
  return {};
};
