import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import pg from 'pg'
import { loadEnv } from 'vite'
import { acceptInvite, createHousehold, importContent, inviteMember, myInvites } from '../../src/data/api'
import { buildSamplePack } from '../../src/domain/sample'

const env = loadEnv('test', process.cwd(), '')
export const SUPABASE_URL = env.VITE_SUPABASE_URL!
export const ANON_KEY = env.VITE_SUPABASE_ANON_KEY!

const pool = new pg.Pool({ connectionString: env.CG_DB_URL, max: 2 })

/** Direct database access, bypassing the API. Used for set-up and for probing triggers. */
export async function sql<T extends pg.QueryResultRow = pg.QueryResultRow>(text: string, params: unknown[] = []): Promise<T[]> {
  const result = await pool.query<T>(text, params)
  return result.rows
}

export async function closeDb(): Promise<void> {
  await pool.end()
}

export function anonClient(): SupabaseClient {
  return createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
}

export interface TestUser {
  client: SupabaseClient
  id: string
  email: string
  name: string
}

export const PASSWORD = 'correct-horse-battery'
let counter = 0

export function uniqueEmail(name: string): string {
  counter += 1
  return `${name.toLowerCase()}-${Date.now().toString(36)}-${counter}-${Math.random().toString(36).slice(2, 7)}@example.test`
}

export async function signUp(name: string, email: string): Promise<TestUser> {
  const client = anonClient()
  const { data, error } = await client.auth.signUp({ email, password: PASSWORD, options: { data: { display_name: name } } })
  if (error || !data.user) throw new Error(`sign-up failed for ${email}: ${error?.message}`)
  return { client, id: data.user.id, email, name }
}

/** A signed-in person who has been let past the invite gate but belongs to no household. */
export async function newUser(name: string): Promise<TestUser> {
  const email = uniqueEmail(name)
  await sql('insert into private.signup_allowlist (email) values ($1)', [email])
  return signUp(name, email)
}

export interface TestHousehold {
  id: string
  a: TestUser
  b: TestUser
}

/** Two parents in one household, optionally with the sample content imported. */
export async function newHousehold(options: { content?: boolean; join?: boolean } = {}): Promise<TestHousehold> {
  const a = await newUser('Alex')
  const id = await createHousehold(a.client, 'Test household')
  if (options.content !== false) await importContent(a.client, id, buildSamplePack())
  const bEmail = uniqueEmail('Sam')
  await inviteMember(a.client, id, bEmail)
  const b = await signUp('Sam', bEmail) // allowed by the invitation alone
  if (options.join !== false) {
    const invites = await myInvites(b.client)
    await acceptInvite(b.client, invites[0]!.invite_id)
  }
  return { id, a, b }
}

export async function topicId(household: string, key: string): Promise<string> {
  const rows = await sql<{ id: string }>('select id from public.topics where household_id = $1 and key = $2', [household, key])
  if (!rows[0]) throw new Error(`no topic ${key}`)
  return rows[0].id
}

/** A tiny valid JPEG. */
export function tinyJpeg(): Blob {
  const base64 =
    '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA='
  return new Blob([Uint8Array.from(Buffer.from(base64, 'base64'))], { type: 'image/jpeg' })
}
