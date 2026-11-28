/**
 * Claude as curator and writer. Two narrow jobs:
 *   1. look at small thumbnails and say only what is visibly there;
 *   2. write a short card message from those descriptions and the parent's own notes.
 * Neither prompt allows guessing names, places, relationships or milestones.
 */
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import type { Language, MediaAnalysis, SensitiveFlag } from "../../../shared/types.ts";
import { clamp } from "../util.ts";
import { tokenCostMicros, type Story, type StoryInput, type StoryProvider, type Usage, type VisionInput, type VisionProvider, type VisionResult } from "./provider.ts";

const PROMPT_VERSION = "v3";

const VISION_SYSTEM = `You help a parent choose photographs of their own child for a weekly postcard to grandparents. You are looking at small thumbnails from the family's private album.

For each photograph, report only what is plainly visible. This matters because your words may be printed and mailed, and because a parent will trust them:
- Describe in one plain sentence what can be seen: who is in frame in generic terms ("a baby", "an adult's hands"), what they are doing, the setting in generic terms ("a beach", "a kitchen"). Do not name people. Do not guess a place name, a relationship, an age, or what happened before or after.
- A slightly blurry photograph of a real moment is worth more than a sharp, empty one. Score "emotion" for how much feeling the frame carries, "story" for how much a grandparent would learn from it about the child's week, "interaction" for connection between people (or with an animal or object), and "quality" for technical quality. Each is 0 to 10. Use the whole range.
- possible_milestone: only if the frame itself strongly suggests a first (for example a baby upright and mid-step with nobody holding them). Phrase it as a short question for the parent, such as "First steps?". Otherwise null. Never state a milestone as fact.
- sensitive: list any reason a parent should look before this is ever shared — a child who is undressed or in the bath, anything medical, a child in real distress, other people's children clearly identifiable, a document or screen with personal details. Use an empty list when there is none. When unsure, flag it; a person will decide.
- focus_x / focus_y: where the most important subject is, as fractions of width and height (0 to 1), so the photograph can be cropped well.
- tags: three to six lowercase single words for searching ("beach", "laughing", "bath", "dog").

If the parent wrote a note for a photograph it is given to you as context. You may rely on it, but do not repeat it as if you had seen it.`;

const SENSITIVE = ["undressed", "bath", "medical", "distress", "other_children", "document", "other"] as const;

const PhotoSchema = z.object({
  id: z.string(),
  description: z.string(),
  tags: z.array(z.string()),
  setting: z.enum(["indoor", "outdoor", "unclear"]),
  people: z.number(),
  expression: z.enum(["joyful", "calm", "curious", "sleepy", "upset", "neutral", "not_visible"]),
  emotion: z.number(),
  story: z.number(),
  quality: z.number(),
  interaction: z.number(),
  possible_milestone: z.string().nullable(),
  sensitive: z.array(z.enum(SENSITIVE)),
  focus_x: z.number(),
  focus_y: z.number(),
});
const BatchSchema = z.object({ photos: z.array(PhotoSchema) });

const BATCH = 6;

function usageOf(model: string, u: { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null }): Usage {
  const input = u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
  return { inputTokens: input, outputTokens: u.output_tokens, costMicros: tokenCostMicros(model, input, u.output_tokens) };
}

const add = (a: Usage, b: Usage): Usage => ({ inputTokens: a.inputTokens + b.inputTokens, outputTokens: a.outputTokens + b.outputTokens, costMicros: a.costMicros + b.costMicros });

export class AnthropicVision implements VisionProvider {
  id = "anthropic";
  external = true;
  model: string;
  cacheKey: string;
  private client: Anthropic;

  constructor(opts: { apiKey: string; model: string; client?: Anthropic }) {
    this.model = opts.model;
    this.cacheKey = `anthropic:${opts.model}:${PROMPT_VERSION}`;
    this.client = opts.client ?? new Anthropic({ apiKey: opts.apiKey, maxRetries: 3 });
  }

  async analyze(photos: VisionInput[]): Promise<VisionResult> {
    const result: VisionResult = { analyses: new Map(), declined: [], usage: { inputTokens: 0, outputTokens: 0, costMicros: 0 } };
    for (let i = 0; i < photos.length; i += BATCH) {
      await this.batch(photos.slice(i, i + BATCH), result);
    }
    return result;
  }

  private async batch(photos: VisionInput[], result: VisionResult): Promise<void> {
    const content: Anthropic.Beta.BetaContentBlockParam[] = [];
    for (const p of photos) {
      content.push({ type: "text", text: `Photograph id: ${p.id}${p.note ? `\nParent's note: ${p.note}` : ""}` });
      content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: p.jpeg.toString("base64") } });
    }
    content.push({ type: "text", text: `Report on each of the ${photos.length} photograph(s) above, using the ids given.` });

    const response = await this.client.beta.messages.parse({
      model: this.model,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      // If a safety classifier declines the request, the API retries it on a fallback model in the same call.
      fallbacks: "default",
      system: [{ type: "text", text: VISION_SYSTEM, cache_control: { type: "ephemeral" } }],
      output_config: { effort: "low", format: betaZodOutputFormat(BatchSchema) },
      messages: [{ role: "user", content }],
    });
    result.usage = add(result.usage, usageOf(this.model, response.usage));

    if (response.stop_reason === "refusal" || !response.parsed_output) {
      // Fail closed. Narrow a declined batch down to the single photographs that caused it.
      if (photos.length > 1) {
        for (const p of photos) await this.batch([p], result);
      } else {
        result.declined.push(photos[0].id);
      }
      return;
    }
    const wanted = new Set(photos.map((p) => p.id));
    for (const p of response.parsed_output.photos) {
      if (!wanted.has(p.id)) continue;
      result.analyses.set(p.id, {
        provider: this.id,
        model: response.model ?? this.model,
        description: p.description.trim(),
        tags: p.tags.map((t) => t.toLowerCase().trim()).filter(Boolean).slice(0, 8),
        setting: p.setting,
        people: Math.max(0, Math.round(p.people)),
        expression: p.expression,
        scores: { emotion: clamp(p.emotion, 0, 10), story: clamp(p.story, 0, 10), quality: clamp(p.quality, 0, 10), interaction: clamp(p.interaction, 0, 10) },
        possibleMilestone: p.possible_milestone?.trim() || null,
        sensitive: p.sensitive as SensitiveFlag[],
        focus: { x: clamp(p.focus_x, 0.05, 0.95), y: clamp(p.focus_y, 0.05, 0.95) },
      } satisfies MediaAnalysis);
    }
    for (const p of photos) if (!result.analyses.has(p.id)) result.declined.push(p.id);
  }
}

const STORY_SYSTEM = `You write the short message on the back of a family postcard. A parent mails one each week to their child's grandparents; a person will read your words on real paper, and the parent will approve them first.

Write as the family would — in the child's voice or the parent's, whichever the sign-off suggests — in the language requested for each recipient. Write natively in that language rather than translating from English.

You are given the only facts you may use: what is visibly in each chosen photograph, the parent's own notes, and any milestones the parent has confirmed. Everything on the card must be supported by those. Do not add events, places, weather, people, feelings the child "must have had", or firsts that are not in the facts. If the facts are thin, write a shorter, simpler card; a few true words are better than a lovely invention. Do not mention that photographs were selected or described.

Each message is 35 to 60 words, plain and warm, with no greeting and no sign-off (those are printed separately), no hashtags and no emoji. Match the tone requested for the recipient. Also write one caption of at most seven words for the front of the card in each language requested; the caption names what the week was, not what a photograph "shows".`;

const StorySchema = z.object({
  captions: z.array(z.object({ language: z.enum(["en", "da", "pt"]), caption: z.string() })),
  messages: z.array(z.object({ recipient_id: z.string(), message: z.string() })),
});

export class AnthropicStory implements StoryProvider {
  id = "anthropic";
  model: string;
  private client: Anthropic;

  constructor(opts: { apiKey: string; model: string; client?: Anthropic }) {
    this.model = opts.model;
    this.client = opts.client ?? new Anthropic({ apiKey: opts.apiKey, maxRetries: 3 });
  }

  async write(input: StoryInput): Promise<{ story: Story; usage: Usage }> {
    const languages = [...new Set(input.recipients.map((r) => r.language))];
    const facts = {
      child: input.child,
      age: input.age,
      week: input.weekLabel,
      photographs: input.photos.map((p) => ({ day: p.day, visible: p.description, parent_note: p.note })),
      parent_note_for_the_week: input.weekNote,
      confirmed_milestones: input.milestones,
      recipients: input.recipients.map((r) => ({ recipient_id: r.id, addressed_as: r.name, relationship: r.relationship, language: r.language, tone: r.tone, printed_greeting: r.greeting, printed_signoff: r.signoff })),
      caption_languages: languages,
    };
    const response = await this.client.beta.messages.parse({
      model: this.model,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: [{ type: "text", text: STORY_SYSTEM, cache_control: { type: "ephemeral" } }],
      output_config: { effort: "medium", format: betaZodOutputFormat(StorySchema) },
      messages: [{ role: "user", content: `Here are the facts for this week's card.\n\n${JSON.stringify(facts, null, 2)}` }],
    });
    if (response.stop_reason === "refusal" || !response.parsed_output) {
      throw new Error("The AI provider declined to write this week's message.");
    }
    const caption = { en: "", da: "", pt: "" } as Record<Language, string>;
    for (const c of response.parsed_output.captions) caption[c.language] = c.caption.trim();
    const messages: Record<string, string> = {};
    for (const m of response.parsed_output.messages) messages[m.recipient_id] = m.message.trim();
    return { story: { caption, messages }, usage: usageOf(this.model, response.usage) };
  }
}

export { Anthropic };
