import { useMemo, useState } from 'react';
import { go, store, useAppState } from '../lib/app';
import { defaultStaples, lookupGrocery } from '../lib/recipes';
import { addIngredients, defaultSelection, isStaple, prepLines, type PrepLine } from '../lib/shopping';
import type { Recipe } from '../lib/types';
import { amountOf } from './RecipePage';

/** "Make this tonight": untick what you already have, add the rest. */
export function Prep({ recipe }: { recipe: Recipe }) {
  const { staples } = useAppState();
  const lines = useMemo(() => prepLines(recipe), [recipe]);
  const staple = (key: string) => isStaple(key, staples, defaultStaples);
  const [picked, setPicked] = useState(() => defaultSelection(lines, staple));
  const count = picked.filter(Boolean).length;

  const setLine = (index: number, value: boolean) =>
    setPicked((current) => current.map((old, i) => (i === index ? value : old)));

  const toggleStaple = (line: PrepLine) => {
    const makeStaple = !staple(line.key);
    store.update((state) => ({ ...state, staples: { ...state.staples, [line.key]: makeStaple } }));
    // A new staple drops off this shop; one that is no longer a staple goes on.
    setPicked((current) => current.map((old, i) => (lines[i].key === line.key ? !makeStaple : old)));
  };

  const add = () => {
    const chosen = lines.filter((_, index) => picked[index]).map((line) => line.ingredient);
    store.update((state) => {
      // A list where everything is already bought is a finished shop: start fresh.
      const current = state.list.some((item) => !item.bought) ? state.list : [];
      return { ...state, list: addIngredients(current, chosen, lookupGrocery, recipe.id), lastFinished: null };
    });
    go('#/shopping');
  };

  const row = (line: PrepLine, index: number) => (
    <li key={index} className="prep-row">
      <label>
        <input
          type="checkbox"
          checked={picked[index]}
          onChange={(event) => setLine(index, event.target.checked)}
        />
        <span className="prep-box" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <path d="m6 12.5 4 4 8-9" />
          </svg>
        </span>
        <span className="prep-text">
          <span className="prep-name">{line.ingredient.name}</span>
          <span className="prep-amount">{amountOf(line.ingredient)}</span>
        </span>
      </label>
      <button
        type="button"
        className="staple"
        aria-pressed={staple(line.key)}
        aria-label={`${line.ingredient.name}: pantry staple, I always have this`}
        onClick={() => toggleStaple(line)}
      >
        {staple(line.key) ? 'Staple ✓' : 'Staple'}
      </button>
    </li>
  );

  const indexed = lines.map((line, index) => ({ line, index }));
  const toBuy = indexed.filter(({ line }) => !staple(line.key));
  const inPantry = indexed.filter(({ line }) => staple(line.key));

  return (
    <main className="page prep">
      <a className="back" href={`#/recipe/${encodeURIComponent(recipe.id)}`}>
        ‹ {recipe.name}
      </a>
      <header className="title">
        <h1>What do you need?</h1>
        <p>Untick anything you already have.</p>
      </header>

      {toBuy.length > 0 && <ul className="prep-list">{toBuy.map(({ line, index }) => row(line, index))}</ul>}

      {inPantry.length > 0 && (
        <section>
          <h2>Pantry staples</h2>
          <p className="prep-help">You always have these, so they start unticked. Tick one if you have run out.</p>
          <ul className="prep-list">{inPantry.map(({ line, index }) => row(line, index))}</ul>
        </section>
      )}

      <div className="sticky-action">
        <button type="button" className="btn btn-primary" disabled={count === 0} onClick={add}>
          {count === 0 ? 'Nothing ticked' : `Add ${count} to shopping list`}
        </button>
      </div>
    </main>
  );
}
