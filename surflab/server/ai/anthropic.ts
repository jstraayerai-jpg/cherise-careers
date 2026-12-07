// Anthropic provider. Runs only on the server (Vite dev middleware or the
// Vercel function); the API key never reaches the browser.
import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import type { z } from 'zod'
import {
  BriefingNoteResponse,
  CoachResponse,
  ExtractResponse,
  StructureResponse,
  type BriefingNoteRequest,
  type CoachRequest,
  type ExtractRequest,
  type StructureRequest,
} from '../../src/domain/aiContract'
import { BRIEFING_NOTE_SYSTEM, COACH_SYSTEM, EXTRACT_SYSTEM, STRUCTURE_SYSTEM } from './prompts'
import { InvalidOutputError, RefusedError, type AIProvider } from './provider'

export const DEFAULT_MODEL = 'claude-opus-5-5'
type Effort = 'low' | 'medium' | 'high'

export class AnthropicProvider implements AIProvider {
  readonly name = 'anthropic'
  private client: Anthropic

  constructor(
    readonly model: string = DEFAULT_MODEL,
    client?: Anthropic,
  ) {
    // The zero-argument client reads ANTHROPIC_API_KEY (or ANTHROPIC_AUTH_TOKEN) from the environment.
    this.client = client ?? new Anthropic()
  }

  private async run<S extends z.ZodType>(system: string, payload: unknown, schema: S, effort: Effort, maxTokens: number): Promise<z.infer<S>> {
    const message = await this.client.beta.messages.parse({
      model: this.model,
      max_tokens: maxTokens,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: JSON.stringify(payload) }],
      output_config: { effort, format: betaZodOutputFormat(schema) },
    })
    if (message.stop_reason === 'refusal') {
      throw new RefusedError(message.stop_details?.type === 'refusal' ? message.stop_details.category : null)
    }
    if (message.stop_reason === 'max_tokens') throw new InvalidOutputError('The answer was cut off before it finished.')
    if (message.parsed_output == null) throw new InvalidOutputError('The model returned no usable answer.')
    return message.parsed_output as z.infer<S>
  }

  structureSession(req: StructureRequest) {
    return this.run(STRUCTURE_SYSTEM, req, StructureResponse, 'low', 8000)
  }
  extractItems(req: ExtractRequest) {
    return this.run(EXTRACT_SYSTEM, req, ExtractResponse, 'medium', 12000)
  }
  coach(req: CoachRequest) {
    return this.run(COACH_SYSTEM, req, CoachResponse, 'medium', 8000)
  }
  briefingNote(req: BriefingNoteRequest) {
    return this.run(BRIEFING_NOTE_SYSTEM, req, BriefingNoteResponse, 'low', 2000)
  }
}
