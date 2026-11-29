import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { defaultStaples, lookupGrocery, recipes } from './recipes';
import { DEPTS, type Ingredient } from './types';

/**
 * Guards recipes.json. Run `npm test` after adding or editing a recipe: a
 * slip in the file shows up here instead of as a broken screen on the phone.
 */
describe('recipes.json', () => {
  it('has at least one recipe, each with a unique id', () => {
    expect(recipes.length).toBeGreaterThan(0);
    const ids = recipes.map((recipe) => recipe.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9-]+$/);
  });

  it.each(recipes.map((recipe) => [recipe.name, recipe] as const))('%s is well-formed', (_name, recipe) => {
    expect(recipe.name.trim()).not.toBe('');
    expect(recipe.ingredients.length).toBeGreaterThan(0);
    expect(recipe.steps.length).toBeGreaterThan(0);
    for (const step of recipe.steps) expect(step.trim()).not.toBe('');

    const allowed = ['name', 'qty', 'unit', 'note', 'pt', 'dept'];
    const lines: Ingredient[] = [...recipe.ingredients, ...(recipe.spices ?? [])];
    for (const line of lines) {
      expect(line.name.trim(), 'ingredient name').not.toBe('');
      expect(Object.keys(line).filter((key) => !allowed.includes(key)), `unknown fields on ${line.name}`).toEqual([]);
      for (const key of ['qty', 'unit', 'note', 'pt'] as const) {
        if (key in line) expect(typeof line[key], `${line.name}.${key}`).toBe('string');
      }
      if (line.dept) expect(DEPTS, `department of ${line.name}`).toContain(line.dept);
    }

    if (recipe.photo) {
      expect(existsSync(resolve(import.meta.dirname, '../../public', recipe.photo)), `photo ${recipe.photo}`).toBe(true);
    }
  });

  it('has a list of default pantry staples', () => {
    expect(Array.isArray(defaultStaples)).toBe(true);
  });
});

describe('grocery lookup for hand-typed items', () => {
  it('translates and places exact matches, in either spelling', () => {
    expect(lookupGrocery('Milk')).toEqual({ pt: 'leite', dept: 'dairy' });
    expect(lookupGrocery('eggs')).toEqual({ pt: 'ovos', dept: 'dairy' });
    expect(lookupGrocery('Zucchini')).toEqual(lookupGrocery('courgettes'));
    expect(lookupGrocery('toilet paper').dept).toBe('household');
  });

  it('places a near match without inventing a translation', () => {
    expect(lookupGrocery('Oat milk')).toEqual({ dept: 'dairy' });
  });

  it('leaves unknown things alone', () => {
    expect(lookupGrocery('Birthday candles')).toEqual({});
  });
});
