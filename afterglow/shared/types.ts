/**
 * Domain types shared by the server, the web app and the tests.
 * The engine is: ingest → curate → story → render → approve → fulfil → archive.
 */

export type Language = "en" | "da" | "pt";
export const LANGUAGES: { id: Language; label: string; native: string }[] = [
  { id: "en", label: "English", native: "English" },
  { id: "da", label: "Danish", native: "Dansk" },
  { id: "pt", label: "Portuguese", native: "Português" },
];

export type Frequency = "weekly" | "biweekly" | "monthly";
export const FREQUENCIES: { id: Frequency; label: string; perYear: number; days: number }[] = [
  { id: "weekly", label: "Every week", perYear: 52, days: 7 },
  { id: "biweekly", label: "Every two weeks", perYear: 26, days: 14 },
  { id: "monthly", label: "Once a month", perYear: 12, days: 28 },
];

export type Tone = "warm" | "playful" | "simple" | "poetic";
export const TONES: { id: Tone; label: string; hint: string }[] = [
  { id: "warm", label: "Warm", hint: "Affectionate and unhurried" },
  { id: "playful", label: "Playful", hint: "Light, a little cheeky" },
  { id: "simple", label: "Simple", hint: "Plain and short" },
  { id: "poetic", label: "Poetic", hint: "Quiet, observational" },
];

/** Who may ever see a photograph. `private` never leaves the archive. */
export type Sharing = "private" | "eligible" | "held";

export type MediaKind = "photo" | "video";
export type MediaStatus = "processing" | "ready" | "error";
export type MediaSource = "upload" | "companion" | "shortcut" | "api" | "demo";

export interface FocusPoint {
  x: number; // 0..1 from the left
  y: number; // 0..1 from the top
}

export interface MediaMetrics {
  sharpness: number; // 0..1, relative
  exposure: number; // 0..1, 0.5 is balanced
  contrast: number; // 0..1
  megapixels: number;
  focus: FocusPoint;
  dominant: { r: number; g: number; b: number };
}

/** What a vision model (or the demo fixture) says is visibly in a photograph. Never a guess about names, places or meaning. */
export interface MediaAnalysis {
  provider: string;
  model: string;
  description: string;
  tags: string[];
  setting: "indoor" | "outdoor" | "unclear";
  people: number;
  expression: "joyful" | "calm" | "curious" | "sleepy" | "upset" | "neutral" | "not_visible";
  scores: { emotion: number; story: number; quality: number; interaction: number }; // 0..10
  /** Something that *might* be a first — only ever shown as a question for the parent to confirm. */
  possibleMilestone: string | null;
  /** Reasons a human should look before this is ever shared. */
  sensitive: SensitiveFlag[];
  focus: FocusPoint | null;
}

export type SensitiveFlag = "undressed" | "bath" | "medical" | "distress" | "other_children" | "document" | "other";

export interface Media {
  id: string;
  kind: MediaKind;
  status: MediaStatus;
  error: string | null;
  originalName: string;
  mime: string;
  bytes: number;
  width: number;
  height: number;
  durationMs: number | null;
  isLive: boolean;
  capturedAt: string; // ISO
  importedAt: string;
  source: MediaSource;
  contributor: string | null;
  sharing: Sharing;
  favorite: boolean;
  note: string | null;
  duplicateOf: string | null;
  duplicateCount: number;
  metrics: MediaMetrics | null;
  analysis: MediaAnalysis | null;
  heldReason: string | null;
  blockedRecipientIds: string[];
  usedOn: number; // how many approved postcards carry this photograph
}

export interface PostalAddress {
  line1: string;
  line2?: string;
  city: string;
  region?: string; // state / province
  postalCode: string;
  country: string; // ISO 3166-1 alpha-2
}

export interface Recipient {
  id: string;
  name: string; // "Grandma Carol"
  addressee: string; // the name printed on the card, e.g. "Carol Bennett"
  relationship: string;
  address: PostalAddress;
  language: Language;
  frequency: Frequency;
  tone: Tone;
  status: "active" | "paused";
  format: string; // preferred print spec id, or "auto"
  digitalEmail: string | null;
  signoff: string | null;
  greeting: string | null;
  note: string | null;
  createdAt: string;
  stats?: { sent: number; lastSentAt: string | null; nextDue: string | null };
}

export interface Subject {
  id: string;
  name: string;
  birthDate: string | null;
}

// ───────────────────────────── Postcards ─────────────────────────────

export type Orientation = "landscape" | "portrait";
export type Voice = "serif" | "typewriter" | "hand";
export type PaletteId = "ivory" | "oat" | "sage" | "blush" | "sky" | "ink";

export interface PhotoPlacement {
  mediaId: string;
  width: number; // natural pixels, upright
  height: number;
  focus: FocusPoint;
  zoom: number; // 1 = cover exactly
}

export interface PostcardText {
  title: string; // e.g. "Noah"
  kicker: string; // small-caps label, e.g. "Week 47"
  caption: string; // short line on the front
  dateline: string; // "17–23 November 2026"
  greeting: string; // "Dear Grandma,"
  message: string;
  signoff: string; // "Love, Noah"
}

export interface PostcardDesign {
  templateId: string;
  orientation: Orientation;
  palette: PaletteId;
  voice: Voice;
  language: Language;
  photos: PhotoPlacement[];
  text: PostcardText;
  /** Number in this recipient's series — printed small on the back like an edition number. */
  seriesNumber: number;
}

export type PostcardStatus = "draft" | "approved" | "ordered" | "skipped";

export interface CostEstimate {
  provider: string;
  mode: OrderMode;
  currency: string;
  printCents: number;
  postageCents: number;
  totalCents: number;
  /** Where the number came from: a live quote, the provider's published price list, or a placeholder. */
  basis: "quote" | "price-list" | "simulated";
  note: string | null;
  deliveryDays: [number, number] | null;
  printedIn: string | null;
}

export interface Postcard {
  id: string;
  editionId: string;
  recipientId: string;
  recipientName: string;
  status: PostcardStatus;
  design: PostcardDesign;
  specId: string;
  provider: string;
  estimate: CostEstimate | null;
  version: number;
  approvedAt: string | null;
  messageSource: string; // "ai:claude-opus-5-5" | "template" | "edited" | "demo"
  /** A parent has changed this card by hand; an automatic re-run must not overwrite it. */
  edited: boolean;
  warnings: string[];
  order: Order | null;
}

export type EditionStatus = "collecting" | "curating" | "ready" | "approved" | "sent" | "skipped" | "empty" | "failed";

export interface SelectionReason {
  mediaId: string;
  score: number;
  /** Human sentence shown in the review. */
  headline: string;
  /** Structured factors behind the choice, strongest first. */
  factors: { key: string; label: string; weight: number; value: number; contribution: number; detail?: string }[];
}

export interface Curation {
  provider: string;
  model: string;
  windowStart: string;
  windowEnd: string;
  considered: number;
  eligible: number;
  skippedDuplicates: number;
  held: number;
  ranked: SelectionReason[]; // every candidate, best first
  selected: string[]; // media ids
  summary: string;
  notes: string[]; // caveats the parent should know
}

export interface Edition {
  id: string;
  weekKey: string; // 2026-W47
  label: string; // "Week 47"
  periodStart: string;
  periodEnd: string;
  status: EditionStatus;
  weekNote: string | null;
  curation: Curation | null;
  postcards: Postcard[];
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

// ───────────────────────────── Fulfilment ─────────────────────────────

/** `simulated` never leaves this machine. `test` hits a provider sandbox (no mail, no charge). `live` prints and mails. */
export type OrderMode = "simulated" | "test" | "live";

export type OrderStatus =
  | "pending" // recorded, not yet sent to a provider
  | "submitting"
  | "submitted" // accepted by provider
  | "in_production"
  | "mailed"
  | "in_transit"
  | "delivered"
  | "cancelled"
  | "failed"
  | "needs_attention"; // outcome unknown or blocked — a human must decide

export interface Order {
  id: string;
  postcardId: string;
  recipientId: string;
  recipientName: string;
  provider: string;
  mode: OrderMode;
  status: OrderStatus;
  providerOrderId: string | null;
  totalCents: number;
  currency: string;
  submittedAt: string | null;
  expectedDelivery: string | null;
  lastError: string | null;
  attempts: number;
  events: { at: string; status: string; note?: string }[];
  createdAt: string;
  weekKey?: string;
}

// ───────────────────────────── Automation ─────────────────────────────

export type JobStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled";

export interface Job {
  id: string;
  type: string;
  label: string;
  status: JobStatus;
  attempts: number;
  maxAttempts: number;
  runAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  lastError: string | null;
  createdAt: string;
  events: { at: string; level: "info" | "warn" | "error"; message: string }[];
}

export interface Settings {
  household: { name: string; timezone: string };
  schedule: { weekday: number; hour: number; minute: number }; // weekday 1=Mon … 7=Sun
  automation: {
    paused: boolean;
    /** Off by default. When on, approved-recipient postcards within budget are sent without a tap. */
    autoSend: boolean;
    monthlyBudgetCents: number;
    budgetCurrency: string;
  };
  consent: {
    /** A parent has confirmed they may share this child's photographs with the listed recipients. */
    parentalConsentAt: string | null;
    parentalConsentBy: string | null;
  };
  ai: {
    provider: "anthropic" | "local" | "demo";
    /** Which photographs may be sent (as small thumbnails) to an external AI provider. */
    scope: "none" | "eligible";
    thumbnailPx: number;
  };
  privacy: {
    keepLocation: boolean;
    defaultSharing: Record<MediaSource, Sharing>;
  };
  fulfillment: {
    /** provider id per ISO country, plus "default". */
    routing: Record<string, string>;
    /** Printed as the sender. Some providers require a return address in their own country for international mail. */
    returnAddress: { name: string; address: PostalAddress } | null;
  };
  notifications: {
    slackWebhookUrl: string | null;
    webhookUrl: string | null;
    ntfyTopicUrl: string | null;
  };
  display: { currency: string; fx: Record<string, number> };
}

export interface Notice {
  id: string;
  level: "info" | "success" | "warn" | "error";
  title: string;
  body: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface Milestone {
  id: string;
  title: string;
  date: string;
  mediaId: string | null;
  note: string | null;
  confirmed: boolean;
  source: "user" | "suggested";
}

export const PIPELINE_STAGES = ["Capture", "Collect", "Curate", "Create", "Approve", "Deliver", "Preserve"] as const;
export type PipelineStage = (typeof PIPELINE_STAGES)[number];
