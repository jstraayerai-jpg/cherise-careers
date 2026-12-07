// Load or remove the FICTIONAL sample (for exploring the app and for tests).
// Every sample record id contains "_sample", so removal is exact.
import { sampleItems, sampleObjectives, sampleSession, sampleSources } from '../domain/sample'
import { structureLocally } from '../domain/structurer'
import type { CollectionName } from '../domain/types'
import type { Store } from './store'

export async function loadSample(store: Store) {
  await store.put('sources', sampleSources)
  await store.put('items', sampleItems)
  await store.put('objectives', sampleObjectives)
  const text =
    'Pool session, rights. Worked on staying low in the bottom turn. First few waves I stood up tall again as soon as I got speed. After that I bent more at the waist and the turn felt longer. Why do I lose it on the bigger waves? Maybe my front foot is too far forward.'
  const focus = ['obj_sample_bt']
  const skills = store.getSnapshot().skills
  await store.put('sessions', [
    {
      ...sampleSession('ses_sample_1', '2026-01-10', text, structureLocally(text, skills, sampleObjectives, focus)),
      focusObjectiveIds: focus,
      location: 'Sample wave pool',
      locationType: 'pool',
      direction: 'right',
      structuredBy: 'rules',
    },
  ])
  await store.updateSettings({ onboarded: true })
}

export async function removeSample(store: Store): Promise<number> {
  let n = 0
  const cols: CollectionName[] = ['sources', 'items', 'objectives', 'sessions', 'briefings', 'footage']
  for (const c of cols) {
    for (const r of store.all(c)) {
      if (!r.deleted && r.id.includes('_sample')) {
        await store.remove(c, r.id)
        n++
      }
    }
  }
  return n
}
