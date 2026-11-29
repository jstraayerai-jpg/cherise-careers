import { useQuery } from '@tanstack/react-query'
import { Navigate, Route, Routes } from 'react-router'
import { findMyHouseholdId } from './data/api'
import { HouseholdProvider, useHouseholdQuery } from './data/household'
import { useSession } from './data/session'
import { isConfigured, supabase } from './data/supabase'
import { AuthScreen, Brand, NewPasswordScreen } from './screens/AuthScreen'
import { BuildHome } from './screens/BuildHome'
import { Handbook, PrintView } from './screens/Handbook'
import { DocumentScreen, HouseholdScreen } from './screens/HouseholdScreen'
import { Improve } from './screens/Improve'
import { ModuleScreen } from './screens/ModuleScreen'
import { TopicScreen } from './screens/TopicScreen'
import { Welcome } from './screens/Welcome'
import { Button } from './ui/kit'
import { Shell } from './ui/Shell'

function Centered({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-6">{children}</main>
}

export function App() {
  const { session, loading, recovering } = useSession()
  const userId = session?.user.id ?? null

  const membership = useQuery({
    queryKey: ['my-household', userId],
    queryFn: () => findMyHouseholdId(supabase, userId!),
    enabled: Boolean(userId),
  })
  const household = useHouseholdQuery(membership.data ?? null)

  if (!isConfigured) {
    return (
      <Centered>
        <Brand />
        <p className="text-ink-soft">
          This build hasn’t been connected to a Supabase project yet. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY and rebuild. See the
          README for the steps.
        </p>
      </Centered>
    )
  }
  if (loading) return <Centered><p className="text-ink-faint">One moment…</p></Centered>
  if (recovering) return <NewPasswordScreen />
  if (!session || !userId) return <AuthScreen />
  if (membership.isLoading) return <Centered><p className="text-ink-faint">One moment…</p></Centered>
  if (membership.isError || household.isError) {
    return (
      <Centered>
        <Brand />
        <p className="text-ink-soft">We couldn’t load your household. Check your connection and try again.</p>
        <Button onClick={() => { void membership.refetch(); void household.refetch() }}>Try again</Button>
      </Centered>
    )
  }
  if (!membership.data) return <Welcome />
  // Membership can disappear (the household was deleted); fall back to the welcome screen.
  if (!household.data) return <Centered><p className="text-ink-faint">Opening your household…</p></Centered>
  if (!household.data.members.some((m) => m.user_id === userId)) return <Welcome />

  return (
    <HouseholdProvider data={household.data} userId={userId}>
      <Routes>
        <Route path="/build/:moduleKey/:topicKey" element={<TopicScreen />} />
        <Route path="/live/print" element={<PrintView />} />
        <Route
          path="*"
          element={
            <Shell>
              <Routes>
                <Route path="/build" element={<BuildHome />} />
                <Route path="/build/:moduleKey" element={<ModuleScreen />} />
                <Route path="/live" element={<Handbook />} />
                <Route path="/improve" element={<Improve />} />
                <Route path="/household" element={<HouseholdScreen />} />
                <Route path="/household/documents/:key" element={<DocumentScreen />} />
                <Route path="*" element={<Navigate to="/build" replace />} />
              </Routes>
            </Shell>
          }
        />
      </Routes>
    </HouseholdProvider>
  )
}
