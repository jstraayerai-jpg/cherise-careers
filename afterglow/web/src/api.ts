import { useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
import type { CostEstimate, Edition, Job, Media, Milestone, Notice, Order, PipelineStage, Postcard, Recipient, Settings } from "@shared/types";

export class ApiError extends Error {
  status: number;
  code: string;
  /** Where the server says the problem is, e.g. { path: ["address", "postalCode"] }. */
  details?: { path?: (string | number)[]; [key: string]: unknown };
  constructor(status: number, code: string, message: string, details?: ApiError["details"]) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function api<T>(path: string, init: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: init.method ?? (init.body !== undefined || init.form ? "POST" : "GET"),
      headers: init.body !== undefined ? { "content-type": "application/json" } : undefined,
      body: init.form ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
      credentials: "same-origin",
    });
  } catch {
    throw new ApiError(0, "offline", "Afterglow can't be reached right now. Check your connection and try again.");
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(res.status, data?.error?.code ?? "error", data?.error?.message ?? "Something went wrong.", data?.error?.details);
  }
  return data as T;
}

// ───────────── response shapes ─────────────

export interface AiStatus {
  provider: "anthropic" | "local" | "demo";
  model: string;
  connected: boolean;
  reason: string | null;
}
export interface Schedule {
  timezone: string;
  weekday: number;
  hour: number;
  minute: number;
  paused: boolean;
  nextRunAt: string;
  lastSlotAt: string;
  nextLabel: string;
}
export interface ProviderStatus {
  id: string;
  label: string;
  mode: "simulated" | "test" | "live";
  configured: boolean;
  ok: boolean;
  reason: string | null;
  kind: string;
}
export interface FulfillmentStatus {
  demo: boolean;
  liveOrdersAllowed: boolean;
  routing: Record<string, string>;
  returnAddress: Settings["fulfillment"]["returnAddress"];
  providers: ProviderStatus[];
  planned: { id: string; label: string; note: string }[];
}
export interface Me {
  user: { name: string; guest: boolean };
  household: { id: string; name: string; isDemo: boolean };
  canLeaveDemo: boolean;
  subject: { id: string; name: string; birthDate: string | null } | null;
  settings: Settings;
  ai: AiStatus;
  fulfillment: FulfillmentStatus;
  schedule: Schedule;
  capabilities: { video: boolean };
}
export interface Attention {
  level: "info" | "warn" | "error";
  title: string;
  body: string;
  link: string;
}
export interface Overview {
  child: string | null;
  userName: string;
  stage: PipelineStage;
  edition: Edition | null;
  schedule: Schedule;
  ai: AiStatus;
  counts: { memories: number; eligible: number; held: number; processing: number; favorites: number; recipients: number; postcards: number; delivered: number; realPostcards: number; weeks: number; lastImportAt: string | null };
  recent: Media[];
  attention: Attention[];
  upcoming: { at: string; label: string }[];
  unread: number;
}
export interface MediaCounts {
  total: number;
  eligible: number;
  private: number;
  held: number;
  favorites: number;
  processing: number;
  errors: number;
  duplicates: number;
  videos: number;
  bytes: number;
  lastImportAt: string | null;
}
export interface MediaPage {
  items: Media[];
  total: number;
  counts: MediaCounts;
}
export interface EditionBundle {
  edition: Edition | null;
  candidates: Media[];
}
export interface PostcardBundle {
  postcard: Postcard;
  edition: Edition;
  candidates: Media[];
  recipient: Recipient;
}
export interface Automation {
  schedule: Schedule;
  paused: boolean;
  autoSend: boolean;
  consent: boolean;
  budget: { monthlyCents: number; currency: string; spentCents: number };
  ingest: { lastImportAt: string | null; processing: number; errors: number; bySource: { source: string; n: number; last: string }[]; tokens: number };
  edition: { id: string; weekKey: string; label: string; status: Edition["status"]; error: string | null; postcards: number; curated: { considered: number; eligible: number; selected: number; provider: string } | null } | null;
  jobs: Job[];
  orders: Order[];
  fulfillment: FulfillmentStatus;
}
export interface Costs {
  currency: string;
  demo: boolean;
  months: { key: string; label: string; ai: number; print: number; postage: number; simulated: number }[];
  thisMonth: { ai: number; print: number; postage: number; storage: number; total: number; simulated: number };
  storage: { bytes: number; monthly: number; note: string };
  recipients: { id: string; name: string; country: string; frequency: Recipient["frequency"]; status: Recipient["status"]; perCard: number | null; perYear: number; annual: number | null; provider: string | null; basis: CostEstimate["basis"] | null; simulated: boolean; sentLive: number; spentLive: number }[];
  projection: { postcards: number; ai: number; storage: number; total: number };
  budget: { monthlyCents: number; currency: string; spentCents: number };
  fxNote: string;
}
export interface TimelineWeek {
  weekKey: string;
  label: string;
  range: string;
  count: number;
  photos: Media[];
  edition: { id: string; status: Edition["status"]; weekNote: string | null; postcards: Postcard[] } | null;
}
export interface Timeline {
  subject: { name: string; birthDate: string | null } | null;
  totals: { memories: number; postcards: number; milestones: number; since: string | null };
  months: { key: string; label: string; age: string | null; count: number; weeks: TimelineWeek[]; milestones: Milestone[] }[];
}
export interface Milestones {
  milestones: Milestone[];
  suggestions: { mediaId: string; date: string; question: string }[];
}
export interface TokenRow {
  id: string;
  name: string;
  kind: "ingest" | "api";
  hint: string;
  contributor: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}
export interface UploadResult {
  results: { filename: string; outcome: "stored" | "duplicate" | "previously_deleted" | "attached_live" | "rejected"; id: string | null; message: string }[];
  stored: number;
  duplicates: number;
  rejected: number;
}

// ───────────── queries ─────────────

export const keys = {
  auth: ["auth"] as QueryKey,
  me: ["me"] as QueryKey,
  overview: ["overview"] as QueryKey,
  media: (q: string) => ["media", q] as QueryKey,
  edition: (id: string) => ["edition", id] as QueryKey,
  postcard: (id: string) => ["postcard", id] as QueryKey,
  recipients: ["recipients"] as QueryKey,
  automation: ["automation"] as QueryKey,
  costs: ["costs"] as QueryKey,
  timeline: ["timeline"] as QueryKey,
  milestones: ["milestones"] as QueryKey,
  settings: ["settings"] as QueryKey,
  tokens: ["tokens"] as QueryKey,
  notices: ["notices"] as QueryKey,
  editions: ["editions"] as QueryKey,
};

export const useAuthState = () => useQuery({ queryKey: keys.auth, queryFn: () => api<{ hasOwner: boolean; demoAvailable: boolean; authenticated: boolean }>("/auth/state") });
export const useMe = (enabled = true) => useQuery({ queryKey: keys.me, queryFn: () => api<Me>("/me"), enabled });
export const useOverview = () => useQuery({ queryKey: keys.overview, queryFn: () => api<Overview>("/overview"), refetchInterval: 20_000 });
export const useEdition = (id: string) => useQuery({ queryKey: keys.edition(id), queryFn: () => api<EditionBundle>(`/editions/${id}`) });
export const useEditions = () => useQuery({ queryKey: keys.editions, queryFn: () => api<{ editions: Edition[] }>("/editions") });
export const usePostcard = (id: string) => useQuery({ queryKey: keys.postcard(id), queryFn: () => api<PostcardBundle>(`/postcards/${id}`) });
export const useRecipients = () => useQuery({ queryKey: keys.recipients, queryFn: () => api<{ recipients: Recipient[] }>("/recipients") });
export const useAutomation = () => useQuery({ queryKey: keys.automation, queryFn: () => api<Automation>("/automation"), refetchInterval: 8_000 });
export const useCosts = () => useQuery({ queryKey: keys.costs, queryFn: () => api<Costs>("/costs") });
export const useTimeline = () => useQuery({ queryKey: keys.timeline, queryFn: () => api<Timeline>("/timeline") });
export const useMilestones = () => useQuery({ queryKey: keys.milestones, queryFn: () => api<Milestones>("/milestones") });
export const useSettings = () => useQuery({ queryKey: keys.settings, queryFn: () => api<{ settings: Settings; webhookSecret: string | null }>("/settings") });
export const useTokens = () => useQuery({ queryKey: keys.tokens, queryFn: () => api<{ tokens: TokenRow[] }>("/tokens") });
export const useNotices = () => useQuery({ queryKey: keys.notices, queryFn: () => api<{ notices: Notice[] }>("/notices") });

export function useMedia(params: Record<string, string | undefined>, opts: { refetchInterval?: number | false } = {}) {
  const qs = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1])).toString();
  return useQuery({ queryKey: keys.media(qs), queryFn: () => api<MediaPage>(`/media?${qs}`), refetchInterval: opts.refetchInterval, placeholderData: (prev) => prev });
}

/** After any change, refresh everything that could show it. Data is small; correctness beats cleverness. */
export function useRefresh() {
  const qc = useQueryClient();
  return (...only: QueryKey[]) => (only.length ? Promise.all(only.map((k) => qc.invalidateQueries({ queryKey: k }))) : qc.invalidateQueries());
}

export const mediaUrl = (id: string, variant: "thumb" | "display" | "original" | "live" = "thumb") => `/api/media/${id}/file/${variant}`;
