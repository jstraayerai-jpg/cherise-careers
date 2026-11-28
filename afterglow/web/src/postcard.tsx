/**
 * Postcards on screen. The browser runs the same renderer the print pipeline uses, so
 * what you approve is what is printed — the type is outlines, the crops are identical.
 */
import { useEffect, useId, useMemo, useState } from "react";
import type { PostalAddress, PostcardDesign } from "@shared/types";
import { buildBackPlan, buildFrontPlan, planToSvg, type RenderPlan } from "@shared/postcard/render";
import { getSpec } from "@shared/postcard/specs";
import type { FontKey, FontSet } from "@shared/postcard/text";
import { mediaUrl } from "./api";

import display from "@fontsource/cormorant-garamond/files/cormorant-garamond-latin-500-normal.woff?url";
import displayItalic from "@fontsource/cormorant-garamond/files/cormorant-garamond-latin-500-italic.woff?url";
import text from "@fontsource/eb-garamond/files/eb-garamond-latin-400-normal.woff?url";
import textItalic from "@fontsource/eb-garamond/files/eb-garamond-latin-400-italic.woff?url";
import sans from "@fontsource/hanken-grotesk/files/hanken-grotesk-latin-500-normal.woff?url";
import sansBold from "@fontsource/hanken-grotesk/files/hanken-grotesk-latin-600-normal.woff?url";
import mono from "@fontsource/courier-prime/files/courier-prime-latin-400-normal.woff?url";
import hand from "@fontsource/caveat/files/caveat-latin-500-normal.woff?url";

const URLS: Record<FontKey, string> = { display, displayItalic, text, textItalic, sans, sansBold, mono, hand };

let loaded: FontSet | null = null;
let loading: Promise<FontSet> | null = null;

function loadFonts(): Promise<FontSet> {
  // The font engine is the heaviest thing in the app; fetch it alongside the fonts rather
  // than in the first script, so the page itself appears before any card is drawn.
  loading ??= Promise.all([
    import("opentype.js"),
    ...(Object.keys(URLS) as FontKey[]).map(async (key) => {
      const res = await fetch(URLS[key]);
      if (!res.ok) throw new Error(`font ${key} failed to load`);
      return [key, await res.arrayBuffer()] as const;
    }),
  ]).then(([engine, ...files]) => {
    const opentype = engine.default;
    return (loaded = Object.fromEntries(files.map(([key, data]) => [key, opentype.parse(data)])) as FontSet);
  });
  return loading;
}

export function useFonts(): FontSet | null {
  const [fonts, setFonts] = useState<FontSet | null>(loaded);
  useEffect(() => {
    if (!fonts) loadFonts().then(setFonts, () => (loading = null));
  }, [fonts]);
  return fonts;
}

export interface FaceProps {
  design: PostcardDesign;
  specId: string;
  side: "front" | "back";
  addressee?: string;
  address?: PostalAddress;
  providerLabel?: string;
  /** "thumb" for small cards in lists, "display" where the card is the subject. */
  quality?: "thumb" | "display";
  lift?: boolean;
  className?: string;
  /** Receives the plan so callers can lay controls over the photo windows. */
  onPlan?: (plan: RenderPlan) => void;
  children?: React.ReactNode;
}

export function usePlan(props: Pick<FaceProps, "design" | "specId" | "side" | "addressee" | "address" | "providerLabel">): RenderPlan | null {
  const fonts = useFonts();
  const { design, specId, side, addressee, address, providerLabel } = props;
  return useMemo(() => {
    if (!fonts) return null;
    try {
      const spec = getSpec(specId);
      return side === "front" ? buildFrontPlan(design, spec, fonts) : buildBackPlan(design, spec, fonts, { mode: "preview", addressee, address, providerLabel });
    } catch {
      return null;
    }
  }, [fonts, design, specId, side, addressee, address, providerLabel]);
}

export function aspectOf(specId: string, design: PostcardDesign, side: "front" | "back"): number {
  const spec = getSpec(specId);
  return side === "front" && design.orientation === "portrait" ? spec.trimH / spec.trimW : spec.trimW / spec.trimH;
}

export function PostcardFace(props: FaceProps) {
  const plan = usePlan(props);
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const { quality = "display", onPlan } = props;
  useEffect(() => {
    if (plan && onPlan) onPlan(plan);
  }, [plan, onPlan]);
  const svg = useMemo(() => (plan ? planToSvg(plan, { href: (mediaId) => mediaUrl(mediaId, quality), idPrefix: id }) : ""), [plan, quality, id]);
  const label = props.side === "front" ? `Postcard front: ${props.design.text.caption || props.design.text.title}` : `Postcard back with the message: ${props.design.text.message}`;
  return (
    <div className={`postcard ${props.lift ? "lift" : ""} ${props.className ?? ""}`} style={{ aspectRatio: aspectOf(props.specId, props.design, props.side) }} role="img" aria-label={label}>
      {plan ? <div style={{ position: "absolute", inset: 0 }} dangerouslySetInnerHTML={{ __html: svg }} /> : <div className="wait skeleton" />}
      {props.children}
    </div>
  );
}

/** Tap to turn the card over. */
export function PostcardFlip(props: Omit<FaceProps, "side"> & { side?: "front" | "back"; onSide?: (s: "front" | "back") => void; maxWidth?: number }) {
  const [inner, setInner] = useState<"front" | "back">("front");
  const side = props.side ?? inner;
  const turn = () => {
    const next = side === "front" ? "back" : "front";
    setInner(next);
    props.onSide?.(next);
  };
  const portrait = props.design.orientation === "portrait";
  return (
    <div
      className={`flip ${side === "back" ? "back" : ""}`}
      style={{ maxWidth: props.maxWidth ?? (portrait ? 400 : 620) }}
      role="button"
      tabIndex={0}
      aria-label={`Postcard, showing the ${side}. Press to turn it over.`}
      onClick={turn}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), turn())}
    >
      <div className="flip-inner">
        <div className="flip-face">
          <PostcardFace {...props} side="front" lift />
        </div>
        <div className="flip-face rear">
          <div style={{ width: "100%" }}>
            <PostcardFace {...props} side="back" lift />
          </div>
        </div>
      </div>
    </div>
  );
}
