import { useEffect, useState, type FormEvent } from 'react';
import { store, useAppState } from '../lib/app';
import { summarizeParts } from '../lib/quantity';
import { lookupGrocery } from '../lib/recipes';
import { addManual, byDepartment, purchased, toggleBought } from '../lib/shopping';
import { finishShopping, undoFinish } from '../lib/store';
import { DEPT_LABELS, type ShopItem } from '../lib/types';
import { WakeHint, WakePill } from './WakePill';

function Row({ item, onTap }: { item: ShopItem; onTap: () => void }) {
  const amount = summarizeParts(item.parts);
  return (
    <li>
      <button type="button" className={`shop-row${item.bought ? ' is-bought' : ''}`} onClick={onTap}>
        <span className="shop-check" aria-hidden="true">
          {item.bought && (
            <svg viewBox="0 0 24 24">
              <path d="m6 12.5 4 4 8-9" />
            </svg>
          )}
        </span>
        <span className="shop-text">
          <span className="shop-name">{item.name}</span>
          {item.pt && (
            <span className="shop-pt" lang="pt-PT">
              {item.pt}
            </span>
          )}
        </span>
        {amount && <span className="shop-qty">{amount}</span>}
        <span className="sr-only">{item.bought ? ', bought. Tap to put back.' : '. Tap when bought.'}</span>
      </button>
    </li>
  );
}

export function Shopping() {
  const { list, lastFinished } = useAppState();
  const [text, setText] = useState('');
  const [showBought, setShowBought] = useState(false);
  const [justBought, setJustBought] = useState<ShopItem | null>(null);

  const groups = byDepartment(list);
  const bought = purchased(list);
  const left = list.length - bought.length;

  // "Undo" for the last tap fades away by itself after a few seconds.
  useEffect(() => {
    if (!justBought) return;
    const timer = setTimeout(() => setJustBought(null), 5000);
    return () => clearTimeout(timer);
  }, [justBought]);

  const toggle = (item: ShopItem) => {
    store.update((state) => ({ ...state, list: toggleBought(state.list, item.id) }));
    setJustBought(item.bought ? null : item);
  };

  const add = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    store.update((state) => {
      // A list where everything is already bought is a finished shop: start fresh.
      const current = state.list.some((item) => !item.bought) ? state.list : [];
      return { ...state, list: addManual(current, text, lookupGrocery), lastFinished: null };
    });
    setText('');
  };

  const finish = () => {
    store.update((state) => finishShopping(state));
    setJustBought(null);
    setShowBought(false);
  };

  return (
    <main className="page shopping">
      <header className="shop-head">
        <div>
          <h1>Shopping</h1>
          {list.length > 0 && (
            <p className="shop-left" aria-live="polite">
              {left > 0 ? `${left} left` : 'All done'}
            </p>
          )}
        </div>
        {list.length > 0 && <WakePill />}
      </header>
      {list.length > 0 && <WakeHint />}

      <form className="add" onSubmit={add}>
        <input
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Add an item…"
          aria-label="Add an item"
          enterKeyHint="done"
          autoComplete="off"
          autoCorrect="on"
          autoCapitalize="sentences"
        />
        <button type="submit" disabled={!text.trim()}>
          Add
        </button>
      </form>

      {list.length === 0 && (
        <div className="empty">
          {lastFinished && lastFinished.items.length > 0 ? (
            <>
              <p className="empty-title">Shopping finished</p>
              <button type="button" className="btn btn-quiet" onClick={() => store.update(undoFinish)}>
                Undo — bring the list back
              </button>
            </>
          ) : (
            <>
              <p className="empty-title">Nothing to buy yet</p>
              <p>Pick a recipe and tap “Make this tonight”, or add an item above.</p>
              <a className="btn btn-quiet" href="#/">
                Choose a recipe
              </a>
            </>
          )}
        </div>
      )}

      {groups.map(({ dept, items }) => (
        <section key={dept} className="dept">
          <h2>
            {DEPT_LABELS[dept].en}
            <span lang="pt-PT">{DEPT_LABELS[dept].pt}</span>
          </h2>
          <ul>
            {items.map((item) => (
              <Row key={item.id} item={item} onTap={() => toggle(item)} />
            ))}
          </ul>
        </section>
      ))}

      {bought.length > 0 && (
        <section className="dept bought">
          <button
            type="button"
            className="bought-toggle"
            aria-expanded={showBought}
            onClick={() => setShowBought(!showBought)}
          >
            <span>Purchased ({bought.length})</span>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m8 10 4 4 4-4" />
            </svg>
          </button>
          {showBought && (
            <ul>
              {bought.map((item) => (
                <Row key={item.id} item={item} onTap={() => toggle(item)} />
              ))}
            </ul>
          )}
        </section>
      )}

      {list.length > 0 && (
        <button type="button" className={`btn finish ${left === 0 ? 'btn-primary' : 'btn-quiet'}`} onClick={finish}>
          Finish shopping
        </button>
      )}

      {justBought && (
        <div className="undo" role="status">
          <span>
            Bought <strong>{justBought.name}</strong>
          </span>
          <button type="button" onClick={() => toggle({ ...justBought, bought: true })}>
            Undo
          </button>
        </div>
      )}
    </main>
  );
}
