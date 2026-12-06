import { createClient } from '@supabase/supabase-js'

// Vite exposes NEXT_PUBLIC_* here because vite.config.js adds it to envPrefix.
const url = import.meta.env.VITE_SUPABASE_URL || import.meta.env.NEXT_PUBLIC_SUPABASE_URL || ''
const key =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  import.meta.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  ''

if (!url || !key) {
  console.warn('[findthem] Supabase URL/key missing — set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env')
}

export const supabase = createClient(url, key, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storageKey: 'findthem.auth',
  },
})

export const supabaseConfigured = Boolean(url && key)
export const SUPABASE_URL = url
