/**
 * The demonstration's "writer". It calls no AI: each synthetic scene carries a
 * hand-written sentence in every language, and a message is those sentences in order.
 */
import type { Language } from "../../../shared/types.ts";
import { NO_USAGE, type Story, type StoryInput, type StoryProvider, type Usage } from "../curation/provider.ts";
import { DEMO_SCENES } from "./scenes.ts";

export class DemoStory implements StoryProvider {
  id = "demo";
  model = "demo-fixtures";
  private sceneOf: (mediaId: string) => string | null;

  constructor(sceneOf: (mediaId: string) => string | null) {
    this.sceneOf = sceneOf;
  }

  async write(input: StoryInput): Promise<{ story: Story; usage: Usage }> {
    const scenes = input.photos.map((p) => DEMO_SCENES.find((s) => s.id === this.sceneOf(p.id))).filter((s) => s != null);
    if (scenes.length === 0) throw new Error("No demonstration text exists for these photographs.");
    const caption = { en: scenes[0].caption.en, da: scenes[0].caption.da, pt: scenes[0].caption.pt } as Record<Language, string>;
    const messages: Record<string, string> = {};
    for (const r of input.recipients) messages[r.id] = scenes.map((s) => s.lines[r.language]).join(" ");
    return { story: { caption, messages }, usage: NO_USAGE };
  }
}
