import { useAppState } from '../lib/app';
import { isOnList } from '../lib/shopping';
import type { Ingredient, Recipe } from '../lib/types';
import { recipeMeta } from './RecipeList';

/** "2 tbsp" — exactly as the recipe wrote it. */
export function amountOf(ingredient: Ingredient): string {
  return `${ingredient.qty ?? ''} ${ingredient.unit ?? ''}`.trim();
}

export function IngredientList({ items }: { items: Ingredient[] }) {
  return (
    <ul className="ingredients">
      {items.map((ingredient, index) => (
        <li key={index}>
          <span className="ing-amount">{amountOf(ingredient)}</span>
          <span>
            {ingredient.name}
            {ingredient.note && <span className="ing-note">, {ingredient.note}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function RecipePage({ recipe }: { recipe: Recipe }) {
  const { list } = useAppState();
  const id = encodeURIComponent(recipe.id);
  const meta = recipeMeta(recipe);

  return (
    <main className="page recipe">
      <a className="back" href="#/">
        ‹ Recipes
      </a>
      {recipe.photo && <img className="hero" src={recipe.photo} alt="" />}

      <header className="title">
        <h1>{recipe.name}</h1>
        {(meta || recipe.sample) && (
          <p>
            {recipe.sample && <span className="badge">Sample</span>}
            {meta}
          </p>
        )}
      </header>

      <div className="actions">
        <a className="btn btn-primary" href={`#/prep/${id}`}>
          Make this tonight
        </a>
        {isOnList(list, recipe.id) && <p className="on-list">Already on your shopping list</p>}
        <a className="btn btn-quiet" href={`#/cook/${id}`}>
          Start cooking
        </a>
      </div>

      <section>
        <h2>Ingredients</h2>
        <IngredientList items={recipe.ingredients} />
      </section>

      {recipe.spices && recipe.spices.length > 0 && (
        <section className="spices">
          <h2>Spices</h2>
          <IngredientList items={recipe.spices} />
        </section>
      )}

      <section>
        <h2>Method</h2>
        <ol className="steps">
          {recipe.steps.map((step, index) => (
            <li key={index}>{step}</li>
          ))}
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
