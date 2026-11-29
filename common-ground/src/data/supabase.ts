import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY

/** True when the build was given a Supabase project to talk to. */
export const isConfigured = Boolean(url && key)

// Only the public URL and the publishable key ever reach the browser. Access
// to data is decided by row-level security on the server, not by this key.
export const supabase: SupabaseClient = createClient(url || 'http://localhost', key || 'missing', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'common-ground-auth' },
})

export const sampleContentEnabled = import.meta.env.VITE_SAMPLE_CONTENT === 'true'
