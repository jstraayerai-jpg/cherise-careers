// Skill dependency graph: what depends on what, and how much a skill unlocks.
import type { Skill, SkillState } from './types'

const RANK: Record<SkillState, number> = {
  unassessed: 0,
  understood: 1,
  attempting: 2,
  executing: 3,
  consistent: 4,
  automatic: 5,
}

export function stateRank(s: SkillState): number {
  return RANK[s]
}

/** True if the skill is not yet reliable (below Consistent). Unassessed counts as not yet reliable. */
export function isOpen(s: Skill): boolean {
  return RANK[s.state] < RANK.consistent
}

/** Map of skill id → ids of skills that list it as a prerequisite. */
export function dependentsMap(skills: Skill[]): Map<string, string[]> {
  const m = new Map<string, string[]>()
  for (const s of skills) {
    if (s.deleted) continue
    for (const p of s.prerequisites) {
      if (!m.has(p)) m.set(p, [])
      m.get(p)!.push(s.id)
    }
  }
  return m
}

/** All skills that depend on `skillId`, directly or transitively. */
export function downstream(skillId: string, skills: Skill[]): Skill[] {
  const deps = dependentsMap(skills)
  const byId = new Map(skills.filter((s) => !s.deleted).map((s) => [s.id, s]))
  const seen = new Set<string>()
  const queue = [...(deps.get(skillId) ?? [])]
  while (queue.length) {
    const id = queue.shift()!
    if (seen.has(id) || id === skillId) continue
    seen.add(id)
    queue.push(...(deps.get(id) ?? []))
  }
  return [...seen].map((id) => byId.get(id)).filter((s): s is Skill => !!s)
}

/** Downstream skills that are still open: the "impact" of improving this skill. */
export function downstreamImpact(skillId: string, skills: Skill[]): { count: number; names: string[] } {
  const open = downstream(skillId, skills).filter(isOpen)
  return { count: open.length, names: open.map((s) => s.name) }
}

/** Prerequisites (direct) that are less developed than the skill itself or still open. */
export function weakPrerequisites(skill: Skill, skills: Skill[]): Skill[] {
  const byId = new Map(skills.map((s) => [s.id, s]))
  return skill.prerequisites
    .map((id) => byId.get(id))
    .filter((p): p is Skill => !!p && !p.deleted && isOpen(p))
    // Assessed-but-low first; unassessed means unknown, not weak.
    .sort((a, b) => (a.state === 'unassessed' ? 99 : RANK[a.state]) - (b.state === 'unassessed' ? 99 : RANK[b.state]))
}
