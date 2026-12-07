import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'
import type { AiStatus } from '../domain/aiContract'
import { parseBackup } from '../domain/backup'
import { sampleItems, sampleObjectives, sampleSources } from '../domain/sample'
import { seedData } from '../domain/seed'
import type { Session, Settings } from '../domain/types'
import { AiError, askCoach, buildCoachRequest, capEvidence, extractItems, sanitizeStructured, structureSession, validateCoachAnswer, type AiContext, type AiTransport } from './ai'
import { IndexedDbAdapter, MemoryAdapter } from './db'
import { Store } from './store'
import { syncOnce, type RemoteRecord, type RemoteStore } from './sync'

const NOW = '2026-06-01T10:00:00.000Z'

function session(id: string, text: string, extra: Partial<Session> = {}): Session {
  return { id, date: '2026-05-30', originalText: text, addenda: [], focusObjectiveIds: [], structureReviewed: false, createdAt: NOW, updatedAt: NOW, ...extra }
}

describe('Store persistence', () => {
  it('seeds once and keeps data across reopen (IndexedDB)', async () => {
    const factory = new IDBFactory()
    const a = new Store(new IndexedDbAdapter(factory, 'test1'))
    await a.load()
    expect(a.status).toBe('ready')
    expect(a.getSnapshot().skills.length).toBeGreaterThan(20)
    await a.put('sessions', session('s1', 'Bottom turns felt lower today.'))
    await a.updateProfile({ stance: 'regular' })

    const b = new Store(new IndexedDbAdapter(factory, 'test1'))
    await b.load()
    const snap = b.getSnapshot()
    expect(snap.sessions.map((s) => s.originalText)).toEqual(['Bottom turns felt lower today.'])
    expect(snap.meta.profile.stance).toBe('regular')
    expect(snap.skills.length).toBe(a.getSnapshot().skills.length) // not re-seeded
  })

  it('tombstones deletes so they can sync, and hides them', async () => {
    const s = new Store(new MemoryAdapter())
    await s.load()
    await s.put('sessions', session('s1', 'x'))
    await s.remove('sessions', 's1')
    expect(s.getSnapshot().sessions).toHaveLength(0)
    expect(s.all('sessions')[0].deleted).toBe(true)
  })

  it('surfaces write failures and keeps memory consistent', async () => {
    const adapter = new MemoryAdapter()
    const s = new Store(adapter)
    await s.load()
    adapter.failNextWrite = true
    await expect(s.put('sessions', session('s1', 'x'))).rejects.toThrow('Simulated storage failure')
    expect(s.getSnapshot().sessions).toHaveLength(0)
    await s.put('sessions', session('s1', 'x'))
    expect(s.getSnapshot().sessions).toHaveLength(1)
  })

  it('reports a load error instead of crashing', async () => {
    const broken = new MemoryAdapter()
    broken.getAll = async () => {
      throw new Error('disk gone')
    }
    const s = new Store(broken)
    await s.load()
    expect(s.status).toBe('error')
    expect(s.loadError).toContain('disk gone')
  })

  it('exports without the access passphrase and imports by merge', async () => {
    const s = new Store(new MemoryAdapter())
    await s.load()
    await s.updateSettings({ accessToken: 'hunter2' })
    await s.put('sources', sampleSources)
    await s.put('items', sampleItems)
    const text = JSON.stringify(s.exportBackup())
    expect(text).not.toContain('hunter2')

    const t = new Store(new MemoryAdapter())
    await t.load()
    await t.updateSettings({ accessToken: 'mine' })
    const parsed = parseBackup(text)
    if (!parsed.ok) throw new Error(parsed.error)
    const sum = await t.importBackup(parsed.backup, 'merge')
    expect(sum.added).toBeGreaterThanOrEqual(sampleItems.length)
    expect(t.getSnapshot().items).toHaveLength(sampleItems.length)
    expect(t.getSnapshot().meta.settings.accessToken).toBe('mine')
  })
})

class FakeRemote implements RemoteStore {
  rows = new Map<string, RemoteRecord>()
  tick = 0
  async pull(cursor?: string) {
    return [...this.rows.values()].filter((r) => !cursor || r.server_updated_at! > cursor).sort((a, b) => a.server_updated_at!.localeCompare(b.server_updated_at!))
  }
  async push(records: RemoteRecord[]) {
    for (const r of records) {
      this.tick++
      this.rows.set(`${r.collection}:${r.id}`, { ...structuredClone(r), server_updated_at: `S${String(this.tick).padStart(6, '0')}` })
    }
  }
}

function clock(start: number) {
  let t = start
  return () => new Date(t++ * 1000).toISOString()
}

describe('sync', () => {
  it('a fresh device never overwrites real skill states with its seed', async () => {
    const remote = new FakeRemote()
    const phone = new Store(new MemoryAdapter(), clock(1_000_000))
    await phone.load()
    await phone.update('skills', 'bt-fh', { state: 'executing' })
    await syncOnce(phone, remote)
    const laptop = new Store(new MemoryAdapter(), clock(2_000_000)) // later clock, fresh seed
    await laptop.load()
    await syncOnce(laptop, remote)
    await syncOnce(phone, remote)
    expect(laptop.get('skills', 'bt-fh')?.state).toBe('executing')
    expect(phone.get('skills', 'bt-fh')?.state).toBe('executing')
  })

  it('moves records between two devices, last write wins, secrets stay local', async () => {
    const remote = new FakeRemote()
    const shared = clock(1_000_000) // one real-time clock for both devices
    const phone = new Store(new MemoryAdapter(), shared)
    const laptop = new Store(new MemoryAdapter(), shared)
    await phone.load()
    await laptop.load()
    await phone.updateSettings({ accessToken: 'phone-secret' })
    await phone.put('sessions', session('s1', 'Logged on the phone.'))
    await syncOnce(phone, remote)
    expect([...remote.rows.values()].some((r) => JSON.stringify(r.data).includes('phone-secret'))).toBe(false)

    await syncOnce(laptop, remote)
    expect(laptop.getSnapshot().sessions.map((s) => s.originalText)).toEqual(['Logged on the phone.'])
    expect(laptop.getSnapshot().meta.settings.accessToken).toBeUndefined()

    // Laptop edits later; phone receives the edit.
    await laptop.update('sessions', 's1', { location: 'Pool' })
    await syncOnce(laptop, remote)
    await syncOnce(phone, remote)
    expect(phone.getSnapshot().sessions[0].location).toBe('Pool')
    expect(phone.getSnapshot().meta.settings.accessToken).toBe('phone-secret')

    // Deletes travel as tombstones.
    await phone.remove('sessions', 's1')
    await syncOnce(phone, remote)
    await syncOnce(laptop, remote)
    expect(laptop.getSnapshot().sessions).toHaveLength(0)
  })

  it('does not echo pulled records back', async () => {
    const remote = new FakeRemote()
    const a = new Store(new MemoryAdapter(), clock(1_000_000))
    const b = new Store(new MemoryAdapter(), clock(2_000_000))
    await a.load()
    await b.load()
    await a.put('sessions', session('s1', 'From a.'))
    await syncOnce(a, remote)
    const r = await syncOnce(b, remote)
    expect(r.pulled).toBe(1)
    const second = await syncOnce(b, remote)
    expect(second.pushed).toBe(0)
  })
})

// ---------- AI layer ----------

const skills = seedData(NOW).skills
const settings: Settings = { aiMode: 'auto', dismissedSuggestions: [], accessToken: 'pw' }
const okStatus: AiStatus = { configured: true, tokenRequired: true, provider: 'fake', model: 'm' }

function ctxWith(call: AiTransport['call'], status: AiStatus = okStatus, s: Settings = settings): AiContext {
  return { transport: { status: async () => status, call }, status, settings: s }
}

const coachData = {
  sources: sampleSources,
  items: sampleItems,
  skills,
  objectives: sampleObjectives,
  sessions: [session('s1', 'Bottom turns still too tall on the rights.')],
  profile: { homeBreaks: [], boards: [] },
}

describe('AI client', () => {
  it('drops outcomes whose evidence is not in the entry, and unknown skills', () => {
    const text = 'Stayed low through the bottom turn on most rights.'
    const raw = {
      ...structuredEmpty(),
      skillMentions: [
        { skillId: 'bt-fh', note: 'stayed low', signal: 'positive' as const },
        { skillId: 'made-up', note: 'x', signal: 'neutral' as const },
      ],
      objectiveOutcomes: [
        { objectiveId: 'obj_sample_bt', outcome: 'worked' as const, evidence: 'Stayed low through the bottom turn' },
        { objectiveId: 'obj_sample_cut', outcome: 'worked' as const, evidence: 'Cutbacks were great' },
      ],
    }
    const out = sanitizeStructured(raw, { text, skills, objectives: sampleObjectives, focusObjectiveIds: ['obj_sample_bt', 'obj_sample_cut'] })
    expect(out.skillMentions.map((m) => m.skillId)).toEqual(['bt-fh'])
    expect(out.objectiveOutcomes.map((o) => o.objectiveId)).toEqual(['obj_sample_bt'])
  })

  it('falls back to the offline engine with a notice', async () => {
    const ctx = ctxWith(async () => {
      throw new AiError('unauthorized', 'bad pass', 401)
    })
    const r = await structureSession({ text: 'Bottom turns felt low. Why do I stand tall on lefts?', skills, objectives: [], focusObjectiveIds: [] }, ctx)
    expect(r.engine).toBe('rules')
    expect(r.notice).toMatch(/passphrase/)
    expect(r.value.questions.length).toBe(1)
  })

  it('does not call AI when offline mode or passphrase missing', async () => {
    let called = 0
    const call = async () => (called++, {})
    await structureSession({ text: 'x y z', skills, objectives: [], focusObjectiveIds: [] }, ctxWith(call, okStatus, { ...settings, aiMode: 'offline' }))
    await structureSession({ text: 'x y z', skills, objectives: [], focusObjectiveIds: [] }, ctxWith(call, okStatus, { ...settings, accessToken: undefined }))
    expect(called).toBe(0)
  })

  it('never lets extraction upgrade evidence or fake a quote', async () => {
    expect(capEvidence('self', 'coach')).toBe('self_report')
    expect(capEvidence('ai', 'coach')).toBe('ai')
    expect(capEvidence('coach', 'visual')).toBe('coach')
    const src = { ...sampleSources[0], authorRole: 'self' as const }
    const r = await extractItems(
      src,
      skills,
      ctxWith(async () => ({
        items: [
          { text: 'Bend at the knees and waist and stay low until you see the lip.', verbatim: true, evidence: 'coach', skillIds: ['bt-fh'], attributedTo: null },
          { text: 'Always stay low in every turn.', verbatim: true, evidence: 'coach', skillIds: ['nope'], attributedTo: 'Alex Example' },
        ],
      })),
    )
    expect(r.engine).toBe('ai')
    expect(r.value[0]).toMatchObject({ evidence: 'self_report', verbatim: true, review: 'unreviewed' })
    expect(r.value[1]).toMatchObject({ evidence: 'self_report', verbatim: false, skillIds: [], attributedTo: 'Alex Example' })
  })

  it('drops invented citations from coach answers', () => {
    const req = buildCoachRequest('What did my coach say about bottom turns?', coachData, [])
    expect(req.records.some((r) => r.id === 'item:itm_sample_1')).toBe(true)
    expect(req.records.some((r) => r.kind === 'missing')).toBe(true)
    const { answer, dropped } = validateCoachAnswer(
      {
        answer: 'Stay low.',
        known: [
          { text: 'Stay low until you see the lip.', refs: ['item:itm_sample_1', 'item:invented'] },
          { text: 'Your coach loves your turns.', refs: ['session:nope'] },
        ],
        inferred: [],
        gaps: [],
      },
      new Set(req.records.map((r) => r.id)),
    )
    expect(dropped).toBe(2)
    expect(answer.known).toEqual([{ text: 'Stay low until you see the lip.', refs: [{ type: 'item', id: 'itm_sample_1' }] }])
    expect(answer.inferred[0]).toMatch(/no source found/)
  })

  it('coach answers offline when AI is not configured', async () => {
    const r = await askCoach('What should I work on today?', coachData, [], ctxWith(async () => ({}), { configured: false, tokenRequired: false }))
    expect(r.engine).toBe('rules')
    expect(r.value.answer.length).toBeGreaterThan(0)
  })
})

function structuredEmpty() {
  return {
    summary: '', workedOn: [], happened: [], feltDifferent: [], worked: [], didntWork: [], discoveries: [], questions: [],
    hypotheses: [], improvements: [], equipment: [], conditions: [], reviewMoments: [], skillMentions: [], objectiveOutcomes: [],
  }
}
