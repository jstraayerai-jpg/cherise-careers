/** Supermarket departments, in the order you walk through them. */
export const DEPTS = [
  'produce',
  'bakery',
  'meat',
  'dairy',
  'pantry',
  'spices',
  'frozen',
  'drinks',
  'household',
  'other',
] as const;

export type Dept = (typeof DEPTS)[number];

export const DEPT_LABELS: Record<Dept, { en: string; pt: string }> = {
  produce: { en: 'Fruit & Vegetables', pt: 'Frutas e Legumes' },
  bakery: { en: 'Bakery', pt: 'Padaria' },
  meat: { en: 'Meat & Fish', pt: 'Talho e Peixaria' },
  dairy: { en: 'Dairy & Eggs', pt: 'Laticínios e Ovos' },
  pantry: { en: 'Pantry', pt: 'Mercearia' },
  spices: { en: 'Spices & Seasoning', pt: 'Especiarias e Temperos' },
  frozen: { en: 'Frozen', pt: 'Congelados' },
  drinks: { en: 'Drinks', pt: 'Bebidas' },
  household: { en: 'Household', pt: 'Casa e Higiene' },
  other: { en: 'Other', pt: 'Outros' },
};

/** One line of a recipe, exactly as written. See README "Adding recipes". */
export interface Ingredient {
  name: string;
  /** Amount as written: "2", "1 1/2", "½", "a pinch". Optional. */
  qty?: string;
  /** Unit as written: "g", "tbsp", "cloves", "cans". Optional. */
  unit?: string;
  /** Preparation or detail, shown with the recipe only: "finely chopped". */
  note?: string;
  /** European Portuguese name, shown under the item while shopping. */
  pt?: string;
  dept?: Dept;
}

export interface Recipe {
  id: string;
  name: string;
  /** True for placeholder recipes; shows a "Sample" label. */
  sample?: boolean;
  /** Path under public/, e.g. "photos/lemon-chicken.jpg". */
  photo?: string;
  servings?: string;
  time?: string;
  ingredients: Ingredient[];
  /** Spice measurements, kept apart from the main ingredients. */
  spices?: Ingredient[];
  steps: string[];
  notes?: string;
}

/** One amount of a shopping item. Several recipes can each contribute one. */
export interface Part {
  qty: string;
  unit: string;
  /** Recipe id this amount came from; absent for hand-added items. */
  from?: string;
}

export interface ShopItem {
  id: string;
  /** Normalised name, used to spot the same ingredient across recipes. */
  key: string;
  name: string;
  pt?: string;
  dept: Dept;
  parts: Part[];
  bought: boolean;
  boughtAt?: number;
}
