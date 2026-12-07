import Anthropic from '@anthropic-ai/sdk'
import { describe, expect, it } from 'vitest'
import { AnthropicProvider } from './anthropic'
import { aiStatus, handleAi, mapError } from './handler'
import { RefusedError, type AIProvider } from './provider'

const okStructure = {
  summary: 'Short session.',
  workedOn: [], happened: [], feltDifferent: [], worked: [], didntWork: [], discoveries: [], questions: [],
  hypotheses: [], improvements: [], equipment: [], conditions: [], reviewMoments: [], skillMentions: [], objectiveOutcomes: [],
}

function fakeProvider(overrides: Partial<AIProvider> = {}): AIProvider {
  return {
    name: 'fake',
    model: 'fake-1',
    structureSession: async () => okStructure,
    extractItems: async () => ({ items: [] }),
    coach: async () => ({ answer: 'a', known: [], inferred: [], gaps: [] }),
    briefingNote: async () => ({ todayNote: '' }),
    ...overrides,
  }
}

const env = { ANTHROPIC_API_KEY: 'k', SURFLAB_ACCESS_TOKEN: 'secret phrase' }
const structureBody = { text: 'Surfed rights, bottom turns felt compressed.', skills: [{ id: 'bt-fh', name: 'Forehand bottom turn' }], objectives: [] }

describe('AI handler', () => {
  it('reports status without exposing secrets', async () => {
    const r = await handleAi({ task: 'status', method: 'GET', body: undefined, env })
    expect(r.status).toBe(200)
    expect(r.body).toMatchObject({ configured: true, tokenRequired: true, provider: 'anthropic' })
    expect(JSON.stringify(r.body)).not.toContain('secret phrase')
  })

  it('is unconfigured without an API key', async () => {
    expect(aiStatus({}).configured).toBe(false)
    const r = await handleAi({ task: 'structure', method: 'POST', body: structureBody, env: {} })
    expect(r.status).toBe(503)
    expect(r.body).toMatchObject({ error: 'ai_not_configured' })
  })

  it('refuses to run hosted without an access passphrase', async () => {
    const r = await handleAi({ task: 'structure', method: 'POST', body: structureBody, env: { ANTHROPIC_API_KEY: 'k', VERCEL: '1' } })
    expect(r.status).toBe(503)
    expect(r.body).toMatchObject({ error: 'access_token_not_configured' })
  })

  it('allows local dev without a passphrase', async () => {
    const r = await handleAi({ task: 'structure', method: 'POST', body: structureBody, env: { ANTHROPIC_API_KEY: 'k' }, providerFactory: () => fakeProvider() })
    expect(r.status).toBe(200)
  })

  it('checks the passphrase', async () => {
    const wrong = await handleAi({ task: 'structure', method: 'POST', authorization: 'Bearer nope', body: structureBody, env, providerFactory: () => fakeProvider() })
    expect(wrong.status).toBe(401)
    const missing = await handleAi({ task: 'structure', method: 'POST', body: structureBody, env, providerFactory: () => fakeProvider() })
    expect(missing.status).toBe(401)
    const right = await handleAi({ task: 'structure', method: 'POST', authorization: 'Bearer secret phrase', body: structureBody, env, providerFactory: () => fakeProvider() })
    expect(right.status).toBe(200)
    expect(right.body).toMatchObject({ result: okStructure, provider: 'fake' })
  })

  it('validates requests and tasks', async () => {
    const auth = 'Bearer secret phrase'
    const bad = await handleAi({ task: 'structure', method: 'POST', authorization: auth, body: { text: '' }, env, providerFactory: () => fakeProvider() })
    expect(bad.status).toBe(400)
    const unknown = await handleAi({ task: 'drop-tables', method: 'POST', authorization: auth, body: {}, env })
    expect(unknown.status).toBe(404)
    const wrongMethod = await handleAi({ task: 'coach', method: 'GET', authorization: auth, body: undefined, env })
    expect(wrongMethod.status).toBe(405)
  })

  it('maps provider errors', async () => {
    const refused = await handleAi({
      task: 'coach',
      method: 'POST',
      authorization: 'Bearer secret phrase',
      body: { question: 'What should I work on?', records: [], state: '', history: [] },
      env,
      providerFactory: () => fakeProvider({ coach: async () => { throw new RefusedError('general_harms') } }),
    })
    expect(refused.status).toBe(422)
    expect(mapError(new Anthropic.RateLimitError(429, undefined, 'slow down', new Headers())).status).toBe(429)
    expect(mapError(new Error('boom'))).toMatchObject({ status: 502, body: { error: 'provider_error' } })
  })
})

describe('Anthropic provider', () => {
  function clientReturning(message: object) {
    const calls: unknown[] = []
    const client = { beta: { messages: { parse: async (p: unknown) => (calls.push(p), message) } } } as unknown as Anthropic
    return { client, calls }
  }

  it('sends structured-output requests with effort, caching and fallback', async () => {
    const { client, calls } = clientReturning({ stop_reason: 'end_turn', parsed_output: { todayNote: 'Rights only today.' } })
    const p = new AnthropicProvider('claude-opus-5-5', client)
    const out = await p.briefingNote({ objectiveTitle: 't', cues: [], why: 'w', recentNotes: [], relatedRecords: [] })
    expect(out.todayNote).toBe('Rights only today.')
    const req = calls[0] as Record<string, any>
    expect(req.model).toBe('claude-opus-5-5')
    expect(req.fallbacks).toBe('default')
    expect(req.output_config.effort).toBe('low')
    expect(req.output_config.format).toBeTruthy()
    expect(req.system[0].cache_control).toEqual({ type: 'ephemeral' })
  })

  it('turns a refusal into RefusedError', async () => {
    const { client } = clientReturning({ stop_reason: 'refusal', stop_details: { type: 'refusal', category: null }, parsed_output: null })
    const p = new AnthropicProvider('claude-opus-5-5', client)
    await expect(p.coach({ question: 'q', records: [], state: '', history: [] })).rejects.toBeInstanceOf(RefusedError)
  })
})
