import { store, useAppState } from '../lib/app';
import type { Ingredient, Recipe } from '../lib/types';
import { recipeMeta } from './RecipeList';
import { amountOf } from './RecipePage';
import { WakeHint, WakePill } from './WakePill';

/**
 * Cooking mode: the recipe, large, with the screen kept awake. Tapping a line
 * dims it so you can keep your place. Nothing else.
 */
export function Cook({ recipe }: { recipe: Recipe }) {
  const { cook } = useAppState();
  const done = cook?.recipeId === recipe.id ? cook.done : [];

  const toggle = (line: string) =>
    store.update((state) => {
      const current = state.cook?.recipeId === recipe.id ? state.cook.done : [];
      const next = current.includes(line) ? current.filter((d) => d !== line) : [...current, line];
      return { ...state, cook: { recipeId: recipe.id, done: next } };
    });

  const finish = () => store.update((state) => ({ ...state, cook: null }));

  const ingredients = (items: Ingredient[], prefix: string) => (
    <ul className="cook-ingredients">
      {items.map((ingredient, index) => {
        const line = `${prefix}${index}`;
        return (
          <li key={line}>
            <button type="button" aria-pressed={done.includes(line)} onClick={() => toggle(line)}>
              <span className="ing-amount">{amountOf(ingredient)}</span>
              <span>
                {ingredient.name}
                {ingredient.note && <span className="ing-note">, {ingredient.note}</span>}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );

  return (
    <main className="page cook">
      <header className="cook-head">
        <a className="back" href={`#/recipe/${encodeURIComponent(recipe.id)}`} onClick={finish}>
          ‹ Done cooking
        </a>
        <WakePill />
      </header>
      <WakeHint />

      <header className="title">
        <h1>{recipe.name}</h1>
        {recipeMeta(recipe) && <p>{recipeMeta(recipe)}</p>}
      </header>

      <section>
        <h2>Ingredients</h2>
        {ingredients(recipe.ingredients, 'i')}
      </section>

      {recipe.spices && recipe.spices.length > 0 && (
        <section className="spices">
          <h2>Spices</h2>
          {ingredients(recipe.spices, 's')}
        </section>
      )}

      <section>
        <h2>Method</h2>
        <ol className="cook-steps">
          {recipe.steps.map((step, index) => {
            const line = `m${index}`;
            return (
              <li key={line}>
                <button type="button" aria-pressed={done.includes(line)} onClick={() => toggle(line)}>
                  <span className="step-number" aria-hidden="true">
                    {index + 1}
                  </span>
                  <span>{step}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </section>

      {recipe.notes && (
        <section className="notes">
          <h2>Notes</h2>
          <p>{recipe.notes}</p>
        </section>
      )}
    </main>
  );
}
