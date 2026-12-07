// Framework-agnostic handler for /api/ai/:task. The Vite middleware and the
// Vercel function both call this, so the rules live in one place.
import { timingSafeEqual } from 'node:crypto'
import Anthropic from '@anthropic-ai/sdk'
import { AI_TASKS, REQUEST_SCHEMAS, type AiErrorCode, type AiStatus, type AiTask } from '../../src/domain/aiContract'
import { AnthropicProvider, DEFAULT_MODEL } from './anthropic'
import { InvalidOutputError, RefusedError, type AIProvider } from './provider'

export type Env = Record<string, string | undefined>
export interface HandlerResult {
  status: number
  body: unknown
}

const fail = (status: number, error: AiErrorCode, message: string): HandlerResult => ({ status, body: { error, message } })

const isProduction = (env: Env) => Boolean(env.VERCEL) || env.NODE_ENV === 'production'

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

export function aiStatus(env: Env): AiStatus {
  const tokenRequired = Boolean(env.SURFLAB_ACCESS_TOKEN)
  if (!env.ANTHROPIC_API_KEY && !env.ANTHROPIC_AUTH_TOKEN) {
    return { configured: false, tokenRequired, reason: 'No model API key is set on the server (ANTHROPIC_API_KEY).' }
  }
  if (!tokenRequired && isProduction(env)) {
    return { configured: false, tokenRequired: true, reason: 'SURFLAB_ACCESS_TOKEN must be set before AI is enabled on a hosted deployment.' }
  }
  return { configured: true, provider: 'anthropic', model: env.SURFLAB_MODEL || DEFAULT_MODEL, tokenRequired }
}

export type ProviderFactory = (env: Env) => AIProvider
export const defaultProviderFactory: ProviderFactory = (env) => new AnthropicProvider(env.SURFLAB_MODEL || DEFAULT_MODEL)

export async function handleAi(opts: {
  task: string
  method: string
  authorization?: string | null
  body: unknown
  env: Env
  providerFactory?: ProviderFactory
}): Promise<HandlerResult> {
  const { task, method, env } = opts

  if (task === 'status') {
    if (method !== 'GET') return fail(405, 'bad_request', 'Use GET.')
    return { status: 200, body: aiStatus(env) }
  }
  if (!(AI_TASKS as readonly string[]).includes(task)) return fail(404, 'unknown_task', `Unknown task "${task}".`)
  if (method !== 'POST') return fail(405, 'bad_request', 'Use POST.')

  const status = aiStatus(env)
  if (!status.configured) {
    const code: AiErrorCode = env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN ? 'access_token_not_configured' : 'ai_not_configured'
    return fail(503, code, status.reason ?? 'AI is not configured.')
  }

  const expected = env.SURFLAB_ACCESS_TOKEN
  if (expected) {
    const given = (opts.authorization ?? '').replace(/^Bearer\s+/i, '')
    if (!given || !safeEqual(given, expected)) return fail(401, 'unauthorized', 'The access passphrase is missing or wrong.')
  }

  const parsed = REQUEST_SCHEMAS[task as AiTask].safeParse(opts.body)
  if (!parsed.success) {
    return fail(400, 'bad_request', `Invalid request: ${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`)
  }

  const provider = (opts.providerFactory ?? defaultProviderFactory)(env)
  try {
    let result: unknown
    switch (task as AiTask) {
      case 'structure':
        result = await provider.structureSession(parsed.data as never)
        break
      case 'extract':
        result = await provider.extractItems(parsed.data as never)
        break
      case 'coach':
        result = await provider.coach(parsed.data as never)
        break
      case 'briefing-note':
        result = await provider.briefingNote(parsed.data as never)
        break
    }
    return { status: 200, body: { result, provider: provider.name, model: provider.model } }
  } catch (err) {
    return mapError(err)
  }
}

export function mapError(err: unknown): HandlerResult {
  if (err instanceof RefusedError) return fail(422, 'refused', 'The model declined this request.')
  if (err instanceof InvalidOutputError) return fail(502, 'invalid_output', err.message)
  if (err instanceof Anthropic.RateLimitError) return fail(429, 'rate_limited', 'The model provider is rate limiting requests. Try again shortly.')
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
    return fail(502, 'provider_error', 'The server’s model API key was rejected.')
  }
  if (err instanceof Anthropic.APIError) {
    return fail(502, 'provider_error', `The model provider returned an error${err.status ? ` (${err.status})` : ''}.`)
  }
  // Output that failed schema validation surfaces as a plain Error from the parser.
  if (err instanceof Error && /parse|json|schema/i.test(err.message)) return fail(502, 'invalid_output', 'The model’s answer did not match the expected shape.')
  return fail(502, 'provider_error', 'The AI request failed.')
}
