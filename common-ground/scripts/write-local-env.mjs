// Writes .env.local and .env.e2e pointing at the local Supabase stack.
import { execSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'

const out = execSync('npx supabase status -o json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
const status = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1))
const base = `VITE_SUPABASE_URL=${status.API_URL}\nVITE_SUPABASE_ANON_KEY=${status.ANON_KEY}\n`
writeFileSync('.env.local', base)
writeFileSync('.env.e2e', base + 'VITE_SAMPLE_CONTENT=true\n')
writeFileSync('.env.test.local', base + `CG_DB_URL=${status.DB_URL}\n`)
console.log('Wrote .env.local, .env.e2e and .env.test.local for', status.API_URL)
