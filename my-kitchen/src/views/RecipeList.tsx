import { useRef, useState, type ChangeEvent } from 'react';
import { store } from '../lib/app';
import { recipes } from '../lib/recipes';
import { exportBackup, importBackup } from '../lib/store';
import type { Recipe } from '../lib/types';

export function recipeMeta(recipe: Recipe): string {
  return [recipe.servings && `Serves ${recipe.servings}`, recipe.time].filter(Boolean).join(' · ');
}

async function saveBackup(): Promise<string> {
  const name = `my-kitchen-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([exportBackup(store.get())], name, { type: 'application/json' });
  // On iPhone this opens the share sheet: "Save to Files" keeps it in iCloud.
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return 'Backup ready.';
    } catch (error) {
      if ((error as Error).name === 'AbortError') return '';
    }
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  return 'Backup saved.';
}

function Backup() {
  const picker = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState('');

  const restore = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const restored = importBackup(await file.text());
      store.update((state) => ({ ...restored, lastView: state.lastView }));
      setMessage('Restored your shopping list and pantry staples.');
    } catch {
      setMessage('That file is not a My Kitchen backup. Nothing was changed.');
    }
  };

  return (
    <footer className="backup">
      <p>Your shopping list and pantry staples live on this phone only.</p>
      <div>
        <button type="button" onClick={async () => setMessage(await saveBackup())}>
          Save a backup
        </button>
        <button type="button" onClick={() => picker.current?.click()}>
          Restore
        </button>
        <input ref={picker} type="file" accept="application/json,.json" hidden onChange={restore} />
      </div>
      {message && <p role="status">{message}</p>}
    </footer>
  );
}

export function RecipeList() {
  return (
    <main className="page">
      <header className="title">
        <h1>My Kitchen</h1>
        <p>What are we cooking?</p>
      </header>

      <ul className="cards">
        {recipes.map((recipe, index) => (
          <li key={recipe.id}>
            <a className="card" href={`#/recipe/${encodeURIComponent(recipe.id)}`}>
              {recipe.photo ? (
                <img className="card-photo" src={recipe.photo} alt="" loading="lazy" />
              ) : (
                <span className={`card-photo card-plain tint-${index % 4}`} aria-hidden="true">
                  {recipe.name.charAt(0)}
                </span>
              )}
              <span className="card-body">
                <span className="card-name">{recipe.name}</span>
                <span className="card-meta">
                  {recipe.sample && <span className="badge">Sample</span>}
                  {recipeMeta(recipe)}
                </span>
              </span>
            </a>
          </li>
        ))}
      </ul>

      <Backup />
    </main>
  );
}
