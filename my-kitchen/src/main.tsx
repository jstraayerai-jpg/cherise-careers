import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { parseRoute, resumeUnfinished } from './lib/app';
import './styles.css';

resumeUnfinished();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Offline support. When a new version (say, new recipes) has been downloaded,
// show it straight away — but only from the recipe list, never mid-shop.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const hadWorker = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadWorker && parseRoute(window.location.hash).name === 'recipes') window.location.reload();
  });
}
