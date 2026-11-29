import type { Session } from '@supabase/supabase-js'
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { toCgError } from './errors'
import { supabase } from './supabase'

interface SessionValue {
  session: Session | null
  loading: boolean
  /** True after following a password-reset link, until a new password is set. */
  recovering: boolean
  signIn(email: string, password: string): Promise<void>
  /** Returns false when the account was created but the e-mail still needs confirming. */
  signUp(name: string, email: string, password: string): Promise<boolean>
  signOut(): Promise<void>
  requestPasswordReset(email: string): Promise<void>
  setNewPassword(password: string): Promise<void>
}

const SessionContext = createContext<SessionValue | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [recovering, setRecovering] = useState(false)

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setLoading(false)
    })
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      setSession(next)
      if (event === 'PASSWORD_RECOVERY') setRecovering(true)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  const value = useMemo<SessionValue>(
    () => ({
      session,
      loading,
      recovering,
      async signIn(email, password) {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
        if (error) throw toCgError(error)
      },
      async signUp(name, email, password) {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { display_name: name.trim() }, emailRedirectTo: window.location.origin },
        })
        if (error) throw toCgError(error)
        return Boolean(data.session)
      },
      async signOut() {
        await supabase.auth.signOut()
      },
      async requestPasswordReset(email) {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin })
        if (error) throw toCgError(error)
      },
      async setNewPassword(password) {
        const { error } = await supabase.auth.updateUser({ password })
        if (error) throw toCgError(error)
        setRecovering(false)
      },
    }),
    [session, loading, recovering],
  )

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext)
  if (!value) throw new Error('useSession must be used inside SessionProvider')
  return value
}
