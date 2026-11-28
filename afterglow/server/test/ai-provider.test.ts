/**
 * The Anthropic adapters, against a fake client (no network), and the rule that an
 * external AI is only ever used when the parent has switched it on.
 */
import type Anthropic from "@anthropic-ai/sdk";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { AnthropicStory, AnthropicVision } from "../src/curation/anthropic.ts";
import { aiStatus, LocalVision, resolveStory, resolveVision } from "../src/curation/curate.ts";
import { tokenCostMicros, type StoryInput, type VisionInput } from "../src/curation/provider.ts";
import { fulfillmentStatus } from "../src/fulfillment/registry.ts";
import { household, http, makeCtx, sessionCookie } from "./helpers.ts";

type Params = Record<string, any>;

/** Stands in for the SDK client. `reply` decides what "Claude" answers for each request. */
function fakeClient(reply: (params: Params, call: number) => Params) {
  const requests: Params[] = [];
  const client = {
    beta: {
      messages: {
        parse: async (params: Params) => {
          requests.push(params);
          return { model: params.model, stop_reason: "end_turn", usage: { input_tokens: 1000, output_tokens: 100 }, ...reply(params, requests.length) };
        },
      },
    },
  } as unknown as Anthropic;
  return { client, requests };
}

const idsIn = (params: Params): string[] =>
  (params.messages[0].content as Params[]).filter((b) => b.type === "text" && /^Photograph id: /.test(b.text)).map((b) => /^Photograph id: (\S+)/.exec(b.text)![1]);

const report = (id: string, over: Params = {}) => ({
  id,
  description: "A baby sits on a striped blanket.",
  tags: ["Baby", " blanket "],
  setting: "indoor",
  people: 1,
  expression: "calm",
  emotion: 6,
  story: 5,
  quality: 7,
  interaction: 4,
  possible_milestone: null,
  sensitive: [],
  focus_x: 0.5,
  focus_y: 0.4,
  ...over,
});

async function thumbs(n: number, notes: Record<number, string> = {}): Promise<VisionInput[]> {
  const jpeg = await sharp({ create: { width: 64, height: 48, channels: 3, background: "#c8a080" } }).jpeg().toBuffer();
  return Array.from({ length: n }, (_, i) => ({ id: `med_${i}`, jpeg, note: notes[i] ?? null }));
}

describe("looking at photographs with Claude", () => {
  it("sends thumbnails in small batches, each labelled with its id and the parent's note", async () => {
    const { client, requests } = fakeClient((params) => ({ parsed_output: { photos: idsIn(params).map((id) => report(id)) } }));
    const vision = new AnthropicVision({ apiKey: "sk-ant-test-not-a-key", model: "claude-opus-5-5", client });
    const photos = await thumbs(14, { 3: "First time at the sea." });

    const result = await vision.analyze(photos);

    expect(requests.map((r) => idsIn(r).length)).toEqual([6, 6, 2]);
    expect(result.analyses.size).toBe(14);
    expect(result.declined).toEqual([]);

    const first = requests[0];
    const content = first.messages[0].content as Params[];
    const images = content.filter((b) => b.type === "image");
    expect(images).toHaveLength(6);
    for (const img of images) {
      expect(img.source).toMatchObject({ type: "base64", media_type: "image/jpeg" });
      expect(Buffer.from(img.source.data, "base64").subarray(0, 2).toString("hex")).toBe("ffd8"); // a JPEG, nothing else
    }
    // every image is immediately preceded by its own label
    content.forEach((b, i) => {
      if (b.type === "image") expect(content[i - 1].text).toMatch(/^Photograph id: med_\d+/);
    });
    expect(content.find((b) => b.type === "text" && b.text.includes("med_3"))!.text).toContain("Parent's note: First time at the sea.");
    expect(content.filter((b) => b.type === "text" && /Parent's note/.test(b.text))).toHaveLength(1);
  });

  it("asks for the configured model, modest effort, structured output and the refusal fallback", async () => {
    const { client, requests } = fakeClient((params) => ({ parsed_output: { photos: idsIn(params).map((id) => report(id)) } }));
    await new AnthropicVision({ apiKey: "x", model: "claude-haiku-5-5", client }).analyze(await thumbs(1));
    const req = requests[0];
    expect(req.model).toBe("claude-haiku-5-5");
    expect(req.output_config.effort).toBe("low");
    expect(req.output_config.format).toBeTruthy();
    expect(req.betas).toContain("server-side-fallback-2026-07-01");
    expect(req.fallbacks).toBe("default");
    expect(req.system[0].cache_control).toEqual({ type: "ephemeral" });
    // parameters the current models reject must not creep in
    expect(req).not.toHaveProperty("temperature");
    expect(req).not.toHaveProperty("tool_choice");
    expect(req.thinking?.type).not.toBe("disabled");
  });

  it("instructs the model to describe only what is visible and to treat firsts as questions", async () => {
    const { client, requests } = fakeClient((params) => ({ parsed_output: { photos: idsIn(params).map((id) => report(id)) } }));
    await new AnthropicVision({ apiKey: "x", model: "claude-opus-5-5", client }).analyze(await thumbs(1));
    const system = requests[0].system[0].text as string;
    expect(system).toMatch(/only what is plainly visible/i);
    expect(system).toMatch(/Do not name people/i);
    expect(system).toMatch(/Do not guess a place name/i);
    expect(system).toMatch(/Never state a milestone as fact/i);
    expect(system).toMatch(/blurry photograph of a real moment is worth more/i);
    expect(system).toMatch(/When unsure, flag it/i);
  });

  it("normalises what comes back: clamps scores and focus, tidies tags, and keeps milestones as questions", async () => {
    const { client } = fakeClient(() => ({
      parsed_output: {
        photos: [
          report("med_0", { emotion: 14, story: -3, quality: 7.5, interaction: 10.0001, people: 2.4, focus_x: 1.7, focus_y: -0.2, tags: ["Beach", "  LAUGHING ", "", "a", "b", "c", "d", "e", "f", "g"], possible_milestone: "  First steps?  " }),
        ],
      },
    }));
    const { analyses } = await new AnthropicVision({ apiKey: "x", model: "claude-opus-5-5", client }).analyze(await thumbs(1));
    const a = analyses.get("med_0")!;
    expect(a.scores).toEqual({ emotion: 10, story: 0, quality: 7.5, interaction: 10 });
    expect(a.people).toBe(2);
    expect(a.focus).toEqual({ x: 0.95, y: 0.05 });
    expect(a.tags).toEqual(["beach", "laughing", "a", "b", "c", "d", "e", "f"]);
    expect(a.possibleMilestone).toBe("First steps?");
    expect(a.provider).toBe("anthropic");
    expect(a.model).toBe("claude-opus-5-5");
  });

  it("ignores a report about a photograph it was not sent, and holds back one the model skipped", async () => {
    const { client } = fakeClient(() => ({ parsed_output: { photos: [report("med_0"), report("med_made_up")] } }));
    const result = await new AnthropicVision({ apiKey: "x", model: "claude-opus-5-5", client }).analyze(await thumbs(2));
    expect([...result.analyses.keys()]).toEqual(["med_0"]);
    expect(result.declined).toEqual(["med_1"]);
  });

  it("fails closed on a refusal: narrows it down to the single photograph and declines only that one", async () => {
    const { client, requests } = fakeClient((params) => {
      const ids = idsIn(params);
      if (ids.includes("med_1")) return { stop_reason: "refusal", parsed_output: null, stop_details: { type: "refusal", category: null } };
      return { parsed_output: { photos: ids.map((id) => report(id)) } };
    });
    const result = await new AnthropicVision({ apiKey: "x", model: "claude-opus-5-5", client }).analyze(await thumbs(3));

    expect([...result.analyses.keys()].sort()).toEqual(["med_0", "med_2"]);
    expect(result.declined).toEqual(["med_1"]);
    expect(requests.map((r) => idsIn(r))).toEqual([["med_0", "med_1", "med_2"], ["med_0"], ["med_1"], ["med_2"]]);
    // every request is paid for, including the refused ones
    expect(result.usage).toEqual({ inputTokens: 4000, outputTokens: 400, costMicros: tokenCostMicros("claude-opus-5-5", 4000, 400) });
  });

  it("treats unparseable output like a refusal rather than guessing", async () => {
    const { client } = fakeClient(() => ({ parsed_output: null }));
    const result = await new AnthropicVision({ apiKey: "x", model: "claude-opus-5-5", client }).analyze(await thumbs(2));
    expect(result.analyses.size).toBe(0);
    expect(result.declined.sort()).toEqual(["med_0", "med_1"]);
  });

  it("counts cached prompt tokens as input when working out the cost", async () => {
    const { client } = fakeClient((params) => ({ usage: { input_tokens: 200, cache_read_input_tokens: 700, cache_creation_input_tokens: 100, output_tokens: 50 }, parsed_output: { photos: idsIn(params).map((id) => report(id)) } }));
    const result = await new AnthropicVision({ apiKey: "x", model: "claude-opus-5-5", client }).analyze(await thumbs(1));
    expect(result.usage.inputTokens).toBe(1000);
    expect(result.usage.outputTokens).toBe(50);
  });
});

describe("pricing", () => {
  it("prices tokens per million in millionths of a dollar", () => {
    // 1,000,000 input tokens of Opus 5.5 at $4 → $4.00 = 4,000,000 micro-dollars
    expect(tokenCostMicros("claude-opus-5-5", 1_000_000, 0)).toBe(4_000_000);
    expect(tokenCostMicros("claude-opus-5-5", 0, 1_000_000)).toBe(20_000_000);
    expect(tokenCostMicros("claude-haiku-5-5", 14_000, 6_000)).toBe(1_400 + 3_000);
    // a typical week on the default model stays in cents
    expect(tokenCostMicros("claude-opus-5-5", 15_000, 6_000) / 1e6).toBeLessThan(0.25);
  });

  it("does not report zero for a model it has no price for", () => {
    expect(tokenCostMicros("claude-some-future-model", 1000, 1000)).toBeGreaterThan(0);
  });
});

describe("writing the card with Claude", () => {
  const input: StoryInput = {
    child: "Noah",
    age: "9 months old",
    weekLabel: "Week 47",
    photos: [{ id: "med_0", description: "A baby sits on grass beside a watering can.", note: "Avó's garden", day: "Tuesday" }],
    weekNote: "He clapped for the first time.",
    milestones: ["Sat up unaided"],
    recipients: [
      { id: "rcp_en", name: "Grandma", relationship: "Grandmother", language: "en", tone: "warm", greeting: "Dear Grandma,", signoff: "With love, Noah" },
      { id: "rcp_da", name: "Farmor", relationship: "Grandmother", language: "da", tone: "playful", greeting: "Kære Farmor,", signoff: "Knus fra Noah" },
    ],
  };

  it("gives the writer the facts — and the rule against inventing — and returns a message per recipient", async () => {
    const { client, requests } = fakeClient(() => ({
      parsed_output: {
        captions: [{ language: "en", caption: " A week in the garden " }, { language: "da", caption: "En uge i haven" }],
        messages: [{ recipient_id: "rcp_en", message: " Noah sat in Avó's garden. " }, { recipient_id: "rcp_da", message: "Noah sad i haven." }],
      },
    }));
    const { story, usage } = await new AnthropicStory({ apiKey: "x", model: "claude-opus-5-5", client }).write(input);

    expect(story.messages).toEqual({ rcp_en: "Noah sat in Avó's garden.", rcp_da: "Noah sad i haven." });
    expect(story.caption).toEqual({ en: "A week in the garden", da: "En uge i haven", pt: "" });
    expect(usage.costMicros).toBe(tokenCostMicros("claude-opus-5-5", 1000, 100));

    const req = requests[0];
    expect(req.model).toBe("claude-opus-5-5");
    expect(req.fallbacks).toBe("default");
    const system = req.system[0].text as string;
    expect(system).toMatch(/Do not add events, places, weather, people/i);
    expect(system).toMatch(/a few true words are better than a lovely invention/i);
    expect(system).toMatch(/Write natively in that language/i);

    const user = req.messages[0].content as string;
    const facts = JSON.parse(user.slice(user.indexOf("{")));
    expect(facts.photographs).toEqual([{ day: "Tuesday", visible: "A baby sits on grass beside a watering can.", parent_note: "Avó's garden" }]);
    expect(facts.confirmed_milestones).toEqual(["Sat up unaided"]);
    expect(facts.parent_note_for_the_week).toBe("He clapped for the first time.");
    expect(facts.caption_languages.sort()).toEqual(["da", "en"]);
    expect(facts.recipients.map((r: Params) => [r.recipient_id, r.language, r.tone])).toEqual([["rcp_en", "en", "warm"], ["rcp_da", "da", "playful"]]);
    // no internal ids of photographs, and nothing that was not in the input
    expect(user).not.toContain("med_0");
    expect(Object.keys(facts).sort()).toEqual(["age", "caption_languages", "child", "confirmed_milestones", "parent_note_for_the_week", "photographs", "recipients", "week"]);
  });

  it("raises a refusal so the pipeline can fall back to the plain template", async () => {
    const { client } = fakeClient(() => ({ stop_reason: "refusal", parsed_output: null }));
    await expect(new AnthropicStory({ apiKey: "x", model: "claude-opus-5-5", client }).write(input)).rejects.toThrow(/declined/);
  });
});

describe("an external AI is opt-in", () => {
  it("is not used just because a key exists on the server", () => {
    const t = makeCtx({ anthropicApiKey: "sk-ant-api03-not-a-real-key" });
    const hh = household(t);
    const status = aiStatus(t.ctx, hh);
    expect(status).toMatchObject({ provider: "local", connected: false });
    expect(status.reason).toMatch(/switched off/i);
    const vision = resolveVision(t.ctx, hh);
    expect(vision).toBeInstanceOf(LocalVision);
    expect(vision.external).toBe(false);
    expect(resolveStory(t.ctx, hh)).toBeNull();
  });

  it("is used once the parent turns it on, with the configured models", () => {
    const t = makeCtx({ anthropicApiKey: "sk-ant-api03-not-a-real-key", aiAnalysisModel: "claude-haiku-5-5", aiModel: "claude-opus-5-5" });
    const hh = household(t, { settings: { ai: { provider: "anthropic" } } });
    expect(aiStatus(t.ctx, hh)).toMatchObject({ provider: "anthropic", connected: true, model: "claude-haiku-5-5", reason: null });
    const vision = resolveVision(t.ctx, hh);
    expect(vision).toBeInstanceOf(AnthropicVision);
    expect(vision).toMatchObject({ external: true, model: "claude-haiku-5-5" });
    expect(resolveStory(t.ctx, hh)).toMatchObject({ id: "anthropic", model: "claude-opus-5-5" });
    // a different model or prompt version must not reuse another's cached analyses
    expect(vision.cacheKey).toContain("claude-haiku-5-5");
  });

  it("falls back to the local curator, and says why, without a key or when the parent sends nothing", () => {
    const noKey = makeCtx();
    const a = household(noKey, { settings: { ai: { provider: "anthropic" } } });
    expect(aiStatus(noKey.ctx, a)).toMatchObject({ provider: "local", connected: false });
    expect(aiStatus(noKey.ctx, a).reason).toMatch(/ANTHROPIC_API_KEY/);
    expect(resolveVision(noKey.ctx, a)).toBeInstanceOf(LocalVision);

    const withKey = makeCtx({ anthropicApiKey: "sk-ant-api03-not-a-real-key" });
    const b = household(withKey, { settings: { ai: { provider: "anthropic", scope: "none" } } });
    expect(aiStatus(withKey.ctx, b)).toMatchObject({ provider: "local", connected: false });
    expect(resolveVision(withKey.ctx, b)).toBeInstanceOf(LocalVision);
    expect(resolveStory(withKey.ctx, b)).toBeNull();
  });

  it("the demonstration never uses an AI, whatever is configured", () => {
    const t = makeCtx({ anthropicApiKey: "sk-ant-api03-not-a-real-key" });
    const demo = household(t, { demo: true, settings: { ai: { provider: "anthropic" } } });
    expect(aiStatus(t.ctx, demo)).toMatchObject({ provider: "demo", connected: false });
    expect(resolveVision(t.ctx, demo).external).toBe(false);
    expect(resolveStory(t.ctx, demo)?.id).toBe("demo");
  });

  it("keys configured on the server never appear in anything the browser is sent", async () => {
    const t = makeCtx({ anthropicApiKey: "sk-ant-api03-SECRET-AI-KEY", lobApiKey: "test_SECRETLOBKEY0000000000000000000" });
    const hh = household(t, { settings: { ai: { provider: "anthropic" } } });
    const me = (await http(t)).as(sessionCookie(t, hh));
    const everything = JSON.stringify([(await me.get("/api/me")).json, (await me.get("/api/settings")).json, (await me.get("/api/overview")).json, (await me.get("/api/automation")).json, fulfillmentStatus(t.ctx, hh)]);
    expect(everything).not.toContain("SECRET-AI-KEY");
    expect(everything).not.toContain("SECRETLOBKEY");
    expect(everything).toContain("claude-opus-5-5"); // the model name is fine to show
  });
});
