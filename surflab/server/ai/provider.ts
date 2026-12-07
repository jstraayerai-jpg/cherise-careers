// Any model provider implements this interface. The Anthropic provider is the
// one implemented; another provider is a new file with the same shape.
import type {
  BriefingNoteRequest,
  BriefingNoteResponse,
  CoachRequest,
  CoachResponse,
  ExtractRequest,
  ExtractResponse,
  StructureRequest,
  StructureResponse,
} from '../../src/domain/aiContract'

export interface AIProvider {
  readonly name: string
  readonly model: string
  structureSession(req: StructureRequest): Promise<StructureResponse>
  extractItems(req: ExtractRequest): Promise<ExtractResponse>
  coach(req: CoachRequest): Promise<CoachResponse>
  briefingNote(req: BriefingNoteRequest): Promise<BriefingNoteResponse>
}

/** Thrown when the model declined the request (safety stop) after any fallback. */
export class RefusedError extends Error {
  constructor(public category?: string | null) {
    super('The model declined this request.')
  }
}

/** Thrown when the model's output could not be parsed against the schema. */
export class InvalidOutputError extends Error {}
