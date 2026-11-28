/**
 * The AI boundary. Everything that can see a photograph or write a sentence sits behind
 * these two interfaces, so providers can be swapped (or removed) without touching the
 * pipeline. Three implementations ship: Anthropic (real), Local (no network, no vision),
 * and Demo (fixtures for the synthetic demonstration household).
 */
import type { Language, MediaAnalysis, Tone } from "../../../shared/types.ts";

export interface VisionInput {
  id: string;
  /** A small, metadata-free JPEG. Never the original. */
  jpeg: Buffer;
  /** The parent's own note about this photograph, if any. */
  note: string | null;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  costMicros: number; // millionths of a US dollar
}

export interface VisionResult {
  /** Missing ids were declined by the provider and must go to a human. */
  analyses: Map<string, MediaAnalysis>;
  declined: string[];
  usage: Usage;
}

export interface VisionProvider {
  id: string;
  model: string;
  /** External providers receive image data; the parent controls which photographs may be sent. */
  external: boolean;
  /** Bump when the prompt changes, so cached analyses are refreshed. */
  cacheKey: string;
  analyze(photos: VisionInput[]): Promise<VisionResult>;
}

export interface StoryRecipient {
  id: string;
  name: string; // how the child would address them: "Grandma", "Mormor og Morfar"
  relationship: string;
  language: Language;
  tone: Tone;
  greeting: string;
  signoff: string;
}

export interface StoryInput {
  child: string;
  age: string | null; // "9 months old", derived from a birth date
  weekLabel: string;
  /** What is visibly in each chosen photograph, plus the parent's note. The only facts available. */
  photos: { id: string; description: string; note: string | null; day: string }[];
  weekNote: string | null;
  /** Milestones the parent has confirmed. Unconfirmed guesses are never passed in. */
  milestones: string[];
  recipients: StoryRecipient[];
}

export interface Story {
  caption: Record<Language, string>;
  messages: Record<string, string>; // by recipient id
}

export interface StoryProvider {
  id: string;
  model: string;
  write(input: StoryInput): Promise<{ story: Story; usage: Usage }>;
}

export const NO_USAGE: Usage = { inputTokens: 0, outputTokens: 0, costMicros: 0 };

/** US dollars per million tokens, for the cost dashboard. Override with AFTERGLOW_AI_PRICES (JSON). */
export const TOKEN_PRICES: Record<string, { input: number; output: number }> = {
  "claude-opus-5-5": { input: 4, output: 20 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  "claude-fable-5-2": { input: 8, output: 40 },
  ...(process.env.AFTERGLOW_AI_PRICES ? (JSON.parse(process.env.AFTERGLOW_AI_PRICES) as Record<string, { input: number; output: number }>) : {}),
};

export function tokenCostMicros(model: string, inputTokens: number, outputTokens: number): number {
  const price = TOKEN_PRICES[model] ?? TOKEN_PRICES["claude-opus-5-5"];
  return Math.round(inputTokens * price.input + outputTokens * price.output);
}
