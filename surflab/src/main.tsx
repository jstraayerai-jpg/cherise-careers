import '@fontsource-variable/inter'
import '@fontsource-variable/newsreader'
import './styles/app.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { IndexedDbAdapter, MemoryAdapter } from './data/db'
import { Store } from './data/store'

const persistent = typeof indexedDB !== 'undefined'
const store = new Store(persistent ? new IndexedDbAdapter() : new MemoryAdapter())
void store.load()
// Ask the browser not to evict SurfLab's data under storage pressure (best effort).
void navigator.storage?.persist?.().catch(() => {})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App store={store} persistent={persistent} />
  </StrictMode>,
)
