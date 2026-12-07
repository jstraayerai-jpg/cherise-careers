import { defaultTaxonomy } from './taxonomy'
import type { MetaRecord, Skill, SkillCategory } from './types'

export const META_ID = 'meta'

export function defaultMeta(now: string): MetaRecord {
  return {
    id: META_ID,
    createdAt: now,
    updatedAt: now,
    profile: { homeBreaks: [], boards: [] },
    settings: { aiMode: 'auto', dismissedSuggestions: [] },
  }
}

export function seedData(now: string): { categories: SkillCategory[]; skills: Skill[]; meta: MetaRecord } {
  return { ...defaultTaxonomy(now), meta: defaultMeta(now) }
}
