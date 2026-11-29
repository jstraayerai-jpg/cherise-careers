import { describe, expect, it } from 'vitest';
import { formatNumber, parseQty, summarizeParts } from './quantity';
import {
  addIngredients,
  addManual,
  byDepartment,
  defaultSelection,
  isOnList,
  isStaple,
  itemKey,
  parseManual,
  prepLines,
  purchased,
  remaining,
  toggleBought,
  type Lookup,
} from './shopping';
import {
  createStore,
  exportBackup,
  finishShopping,
  importBackup,
  STORAGE_KEY,
  undoFinish,
} from './store';
import type { Recipe } from './types';

const noLookup: Lookup = () => ({});

const chicken: Recipe = {
  id: 'chicken',
  name: 'Chicken',
  ingredients: [
    { name: 'Chicken thighs', qty: '8', dept: 'meat' },
    { name: 'Lemons', qty: '2', dept: 'produce' },
    { name: 'Garlic', qty: '6', unit: 'cloves', dept: 'produce' },
    { name: 'Olive oil', qty: '3', unit: 'tbsp', dept: 'pantry' },
    { name: 'Butter', qty: '250', unit: 'g', dept: 'dairy' },
  ],
  spices: [{ name: 'Salt', qty: '1', unit: 'tsp', dept: 'spices' }],
  steps: ['Cook.'],
};

const pasta: Recipe = {
  id: 'pasta',
  name: 'Pasta',
  ingredients: [
    { name: 'Lemon', qty: '½', dept: 'produce' },
    { name: 'Garlic', qty: '1', unit: 'head', dept: 'produce' },
    { name: 'Butter', qty: '1', unit: 'kg', dept: 'dairy' },
    { name: 'Parsley', qty: 'a handful', dept: 'produce' },
  ],
  steps: ['Cook.'],
};

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    writes: 0,
    getItem: (key: string) => data.get(key) ?? null,
    setItem(key: string, value: string) {
      this.writes += 1;
      data.set(key, value);
    },
  };
}

describe('ingredient selection', () => {
  const defaults = ['Salt', 'Olive oil'];

  it('ticks everything except pantry staples', () => {
    const lines = prepLines(chicken);
    const picked = defaultSelection(lines, (key) => isStaple(key, {}, defaults));
    expect(lines.map((line) => line.ingredient.name)).toEqual([
      'Chicken thighs',
      'Lemons',
      'Garlic',
      'Olive oil',
      'Butter',
      'Salt',
    ]);
    expect(picked).toEqual([true, true, true, false, true, false]);
  });

  it('remembers staple choices across recipes, in both directions', () => {
    const choices = { [itemKey('Lemons')]: true, [itemKey('Olive oil')]: false };
    const staple = (key: string) => isStaple(key, choices, defaults);
    // "Lemons" was marked a staple from one recipe; "Lemon" in another follows.
    expect(defaultSelection(prepLines(pasta), staple)).toEqual([false, true, true, true]);
    expect(staple(itemKey('olive oil'))).toBe(false);
    expect(staple(itemKey('salt'))).toBe(true);
  });

  it('treats spelling variants as the same ingredient', () => {
    expect(itemKey('Red Onions ')).toBe(itemKey('red onion'));
    expect(itemKey('Tomatoes')).toBe(itemKey('tomato'));
    expect(itemKey('Berries')).toBe(itemKey('berry'));
    expect(itemKey('Hummus')).toBe('hummus');
    expect(itemKey('Açúcar')).toBe('acucar');
  });
});

describe('quantities', () => {
  it('reads plain numbers and fractions, and nothing else', () => {
    expect(parseQty('2')).toBe(2);
    expect(parseQty('1,5')).toBe(1.5);
    expect(parseQty('1/2')).toBe(0.5);
    expect(parseQty('1 1/2')).toBe(1.5);
    expect(parseQty('1½')).toBe(1.5);
    expect(parseQty('¾')).toBe(0.75);
    expect(parseQty('2-3')).toBeNull();
    expect(parseQty('a pinch')).toBeNull();
    expect(parseQty('')).toBeNull();
  });

  it('writes sums the way a recipe would', () => {
    expect(formatNumber(3.5)).toBe('3½');
    expect(formatNumber(0.25)).toBe('¼');
    expect(formatNumber(11)).toBe('11');
    expect(formatNumber(1.2)).toBe('1.2');
  });

  it('shows a single amount exactly as written', () => {
    expect(summarizeParts([{ qty: '1 1/2', unit: 'Cups' }])).toBe('1 1/2 Cups');
    expect(summarizeParts([{ qty: 'a pinch', unit: '' }])).toBe('a pinch');
    expect(summarizeParts([])).toBe('');
  });

  it('adds amounts in the same unit', () => {
    expect(summarizeParts([{ qty: '6', unit: 'cloves' }, { qty: '3', unit: 'clove' }])).toBe('9 cloves');
    expect(summarizeParts([{ qty: '1', unit: 'can' }, { qty: '2', unit: 'cans' }])).toBe('3 cans');
    expect(summarizeParts([{ qty: '2', unit: '' }, { qty: '½', unit: '' }])).toBe('2½');
    expect(summarizeParts([{ qty: '2', unit: 'tbsp' }, { qty: '1', unit: 'Tablespoon' }])).toBe('3 tbsp');
  });

  it('adds grams to kilos and millilitres to litres', () => {
    expect(summarizeParts([{ qty: '250', unit: 'g' }, { qty: '1', unit: 'kg' }])).toBe('1.25 kg');
    expect(summarizeParts([{ qty: '200', unit: 'ml' }, { qty: '300', unit: 'ml' }])).toBe('500 ml');
    expect(summarizeParts([{ qty: '750', unit: 'ml' }, { qty: '1', unit: 'l' }])).toBe('1.75 l');
  });

  it('keeps amounts apart when it cannot be sure, rather than guessing', () => {
    expect(summarizeParts([{ qty: '6', unit: 'cloves' }, { qty: '1', unit: 'head' }])).toBe('6 cloves + 1 head');
    expect(summarizeParts([{ qty: '2', unit: 'tsp' }, { qty: '1', unit: 'tbsp' }])).toBe('2 tsp + 1 tbsp');
    expect(summarizeParts([{ qty: '200', unit: 'g' }, { qty: '1', unit: 'cup' }])).toBe('200 g + 1 cup');
    expect(summarizeParts([{ qty: '2-3', unit: '' }, { qty: '1', unit: '' }])).toBe('2-3 + 1');
    expect(summarizeParts([{ qty: 'a pinch', unit: '' }, { qty: 'a pinch', unit: '' }])).toBe('a pinch ×2');
  });
});

describe('shopping list', () => {
  it('combines the same ingredient from several recipes into one row', () => {
    let list = addIngredients([], chicken.ingredients, noLookup, chicken.id);
    list = addIngredients(list, pasta.ingredients, noLookup, pasta.id);
    const amounts = Object.fromEntries(list.map((item) => [item.name, summarizeParts(item.parts)]));
    expect(list).toHaveLength(6);
    expect(amounts).toEqual({
      'Chicken thighs': '8',
      Lemons: '2½',
      Garlic: '6 cloves + 1 head',
      'Olive oil': '3 tbsp',
      Butter: '1.25 kg',
      Parsley: 'a handful',
    });
    expect(isOnList(list, 'pasta')).toBe(true);
    expect(isOnList(list, 'soup')).toBe(false);
  });

  it('does not change the list it was given', () => {
    const before = addIngredients([], chicken.ingredients, noLookup);
    const snapshot = JSON.stringify(before);
    addIngredients(before, pasta.ingredients, noLookup);
    expect(JSON.stringify(before)).toBe(snapshot);
  });

  it('starts a new row if the earlier one is already in the basket', () => {
    let list = addIngredients([], [{ name: 'Milk', qty: '1', unit: 'l' }], noLookup);
    list = toggleBought(list, list[0].id);
    list = addIngredients(list, [{ name: 'Milk', qty: '1', unit: 'l' }], noLookup);
    expect(list).toHaveLength(2);
    expect(remaining(list)).toBe(1);
  });

  it('groups by department in walking order', () => {
    const list = addIngredients([], chicken.ingredients, noLookup);
    expect(byDepartment(list).map((group) => group.dept)).toEqual(['produce', 'meat', 'dairy', 'pantry']);
  });

  it('moves bought items out, newest first, and puts them back on a second tap', () => {
    let list = addIngredients([], chicken.ingredients, noLookup);
    const [thighs, lemons] = list;
    list = toggleBought(list, thighs.id, 100);
    list = toggleBought(list, lemons.id, 200);
    expect(remaining(list)).toBe(3);
    expect(purchased(list).map((item) => item.name)).toEqual(['Lemons', 'Chicken thighs']);
    expect(byDepartment(list).flatMap((group) => group.items)).toHaveLength(3);

    list = toggleBought(list, lemons.id);
    expect(remaining(list)).toBe(4);
    expect(list.find((item) => item.id === lemons.id)).not.toHaveProperty('boughtAt');
  });

  it('adds hand-typed items, reading a leading amount', () => {
    expect(parseManual('  toilet   paper ')).toEqual({ name: 'Toilet paper', qty: '', unit: '' });
    expect(parseManual('6 eggs')).toEqual({ name: 'Eggs', qty: '6', unit: '' });
    expect(parseManual('500g flour')).toEqual({ name: 'Flour', qty: '500', unit: 'g' });
    expect(parseManual('7up')).toEqual({ name: '7up', qty: '', unit: '' });
    expect(parseManual('   ')).toBeNull();

    const lookup: Lookup = (name) => (itemKey(name) === 'egg' ? { pt: 'ovos', dept: 'dairy' } : {});
    let list = addManual([], '6 eggs', lookup);
    list = addManual(list, 'batteries', lookup);
    list = addManual(list, 'eggs', lookup); // already there: no second row
    expect(list.map((item) => [item.name, item.dept, item.pt])).toEqual([
      ['Eggs', 'dairy', 'ovos'],
      ['Batteries', 'other', undefined],
    ]);
    expect(summarizeParts(list[0].parts)).toBe('6');
  });
});

describe('shopping persistence', () => {
  it('saves after every single change, with no delay', () => {
    const storage = memoryStorage();
    const store = createStore(storage);
    store.update((state) => ({ ...state, list: addIngredients(state.list, chicken.ingredients, noLookup) }));
    expect(storage.writes).toBe(1);
    store.update((state) => ({ ...state, list: toggleBought(state.list, state.list[0].id) }));
    expect(storage.writes).toBe(2);
    const saved = JSON.parse(storage.getItem(STORAGE_KEY)!);
    expect(saved.list[0].bought).toBe(true);
  });

  it('resumes an unfinished shop exactly where it was left', () => {
    const storage = memoryStorage();
    const first = createStore(storage);
    first.update((state) => ({ ...state, list: addIngredients(state.list, chicken.ingredients, noLookup, 'chicken') }));
    first.update((state) => ({ ...state, list: toggleBought(state.list, state.list[1].id, 5) }));
    first.update((state) => ({ ...state, staples: { lemon: true }, lastView: '#/shopping' }));

    const reopened = createStore(storage); // the app was closed and opened again
    expect(reopened.get()).toEqual(first.get());
    expect(remaining(reopened.get().list)).toBe(4);
    expect(purchased(reopened.get().list)[0].name).toBe('Lemons');
    expect(reopened.get().lastView).toBe('#/shopping');
  });

  it('finishing clears the list, and can be undone', () => {
    const store = createStore(memoryStorage());
    store.update((state) => ({ ...state, list: addIngredients(state.list, chicken.ingredients, noLookup) }));
    const before = store.get().list;
    store.update((state) => finishShopping(state, 9));
    expect(store.get().list).toEqual([]);
    store.update(undoFinish);
    expect(store.get().list).toEqual(before);
    expect(store.get().lastFinished).toBeNull();
  });

  it('opens cleanly when saved data is damaged', () => {
    expect(createStore(memoryStorage({ [STORAGE_KEY]: '{not json' })).get().list).toEqual([]);
    const odd = JSON.stringify({ list: [{ id: 1 }, null, 'x'], staples: { salt: 'yes' }, cook: 7 });
    const state = createStore(memoryStorage({ [STORAGE_KEY]: odd })).get();
    expect(state).toEqual({ list: [], staples: {}, lastFinished: null, lastView: '', cook: null });
  });

  it('keeps working in memory when storage refuses to save', () => {
    const store = createStore({
      getItem: () => null,
      setItem: () => {
        throw new Error('quota');
      },
    });
    store.update((state) => ({ ...state, list: addManual(state.list, 'milk', noLookup) }));
    expect(store.get().list).toHaveLength(1);
  });

  it('exports a backup that restores to the same state', () => {
    const store = createStore(memoryStorage());
    store.update((state) => ({
      ...state,
      list: addIngredients(state.list, pasta.ingredients, noLookup, 'pasta'),
      staples: { salt: true, lemon: false },
    }));
    store.update((state) => ({ ...state, list: toggleBought(state.list, state.list[0].id, 3) }));
    expect(importBackup(exportBackup(store.get()))).toEqual(store.get());
  });

  it('refuses files that are not a backup', () => {
    expect(() => importBackup('{"hello":"world"}')).toThrow();
    expect(() => importBackup('not json')).toThrow();
  });
});
