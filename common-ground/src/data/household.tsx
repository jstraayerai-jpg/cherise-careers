import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react'
import { versionsByTopic } from '../domain/status'
import type { AgreementVersion, HouseholdData, Member } from '../domain/types'
import { loadHouseholdData } from './api'
import { supabase } from './supabase'

interface HouseholdValue {
  data: HouseholdData
  me: Member
  other: Member | null
  byTopic: Map<string, AgreementVersion[]>
  nameOf(userId: string | null | undefined): string
  refresh(): Promise<void>
  /** Puts a version returned by the server straight into the cached data. */
  applyVersion(version: AgreementVersion): void
}

const HouseholdContext = createContext<HouseholdValue | null>(null)

export const householdKey = (id: string) => ['household', id] as const

export function useHouseholdQuery(householdId: string | null) {
  return useQuery({
    queryKey: householdKey(householdId ?? 'none'),
    queryFn: () => loadHouseholdData(supabase, householdId!),
    enabled: Boolean(householdId),
    // Kept gently fresh so each person sees the other's drafts and approvals.
    refetchInterval: 20_000,
    refetchOnWindowFocus: true,
    staleTime: 5_000,
  })
}

export function HouseholdProvider({ data, userId, children }: { data: HouseholdData; userId: string; children: ReactNode }) {
  const queryClient = useQueryClient()
  const householdId = data.household.id

  const refresh = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: householdKey(householdId) })
  }, [queryClient, householdId])

  const applyVersion = useCallback(
    (version: AgreementVersion) => {
      queryClient.setQueryData<HouseholdData>(householdKey(householdId), (current) => {
        if (!current) return current
        const others = current.versions.filter((v) => v.id !== version.id)
        return { ...current, versions: [...others, version].sort((a, b) => a.version_no - b.version_no) }
      })
      // Activation also supersedes the previous version; pick that up too.
      if (version.status === 'active') void queryClient.invalidateQueries({ queryKey: householdKey(householdId) })
    },
    [queryClient, householdId],
  )

  const value = useMemo<HouseholdValue>(() => {
    const me = data.members.find((m) => m.user_id === userId)!
    const other = data.members.find((m) => m.user_id !== userId) ?? null
    return {
      data,
      me,
      other,
      byTopic: versionsByTopic(data.versions),
      nameOf: (id) => (id ? (data.members.find((m) => m.user_id === id)?.display_name ?? 'A former member') : ''),
      refresh,
      applyVersion,
    }
  }, [data, userId, refresh, applyVersion])

  return <HouseholdContext.Provider value={value}>{children}</HouseholdContext.Provider>
}

export function useHousehold(): HouseholdValue {
  const value = useContext(HouseholdContext)
  if (!value) throw new Error('useHousehold must be used inside HouseholdProvider')
  return value
}
