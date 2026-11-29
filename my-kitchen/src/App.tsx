import { useEffect } from 'react';
import { useAppState, useRoute, wake } from './lib/app';
import { findRecipe } from './lib/recipes';
import { remaining } from './lib/shopping';
import { Cook } from './views/Cook';
import { Prep } from './views/Prep';
import { RecipeList } from './views/RecipeList';
import { RecipePage } from './views/RecipePage';
import { Shopping } from './views/Shopping';

export function App() {
  const route = useRoute();
  const { list } = useAppState();
  const left = remaining(list);
  const recipe = 'id' in route ? findRecipe(route.id) : undefined;

  // The screen stays awake in exactly two places: a shopping list with
  // something on it, and cooking mode. Everywhere else the lock is released.
  const keepAwake = (route.name === 'shopping' && list.length > 0) || (route.name === 'cook' && !!recipe);
  useEffect(() => {
    wake.setWanted(keepAwake);
  }, [keepAwake]);

  // If iOS refused or dropped the lock, the next touch quietly asks again.
  useEffect(() => {
    const retry = () => wake.retry();
    document.addEventListener('pointerdown', retry);
    return () => document.removeEventListener('pointerdown', retry);
  }, []);

  if (route.name === 'cook' && recipe) return <Cook key={recipe.id} recipe={recipe} />;

  let view = <RecipeList />;
  if (route.name === 'shopping') view = <Shopping />;
  else if (route.name === 'recipe' && recipe) view = <RecipePage recipe={recipe} />;
  else if (route.name === 'prep' && recipe) view = <Prep key={recipe.id} recipe={recipe} />;

  const onShopping = route.name === 'shopping';
  return (
    <>
      {view}
      <nav className="tabs" aria-label="Main">
        <a href="#/" className="tab" aria-current={onShopping ? undefined : 'page'}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 4.5h9.5a3 3 0 0 1 3 3V20H8a3 3 0 0 1-3-3V4.5Z" />
            <path d="M9 9h5M9 12.5h5" />
          </svg>
          Recipes
        </a>
        <a href="#/shopping" className="tab" aria-current={onShopping ? 'page' : undefined}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 8.5h14l-1.2 9.6a2 2 0 0 1-2 1.9H8.2a2 2 0 0 1-2-1.9L5 8.5Z" />
            <path d="M9 8.5V7a3 3 0 0 1 6 0v1.5" />
          </svg>
          Shopping
          {left > 0 && <span className="tab-count">{left}</span>}
        </a>
      </nav>
    </>
  );
}
