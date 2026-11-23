// Bundles scripts/validate-data.ts with esbuild (ships with Vite) and runs it.
// Usage: npm run validate-data
import { build } from 'esbuild'
import { pathToFileURL } from 'node:url'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const out = join(mkdtempSync(join(tmpdir(), 'cruise-validate-')), 'validate.mjs')
await build({
  entryPoints: [new URL('./validate-data.ts', import.meta.url).pathname],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: out,
  loader: { '.json': 'json' },
  define: { 'import.meta.env.BASE_URL': '"/"' },
  logLevel: 'error',
})
await import(pathToFileURL(out).href)
