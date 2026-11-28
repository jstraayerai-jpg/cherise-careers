/**
 * The memory inbox: everything that has arrived, newest first, grouped into days and
 * moments. Its most important job is to make one thing unmistakable on every tile —
 * whether a photograph stays PRIVATE in the archive or MAY BE SHARED on a postcard.
 */
import { WEIGHTS } from "@shared/curation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, CircleAlert, Columns2, Download, Heart, ImagePlus, Images, Laptop, Layers, Lock, Pause, Play, RefreshCw, Search, Send, Smartphone, Trash2, Upload, Video, X } from "lucide-react";
import type { Media, Sharing } from "@shared/types";
import { api, mediaUrl, useMe, useMilestones, useRecipients, useRefresh, type MediaPage, type UploadResult } from "../api";
import { ago, Busy, bytes, ErrorNote, fail, Loading, Photo, plural, Segmented, Sheet, Spinner, toast } from "../ui";
import "../pages-inbox.css";

type Filter = "all" | "eligible" | "private" | "held" | "favorites" | "videos" | "errors";

const FILTER_PARAMS: Record<Filter, Record<string, string>> = {
  all: {},
  eligible: { sharing: "eligible" },
  private: { sharing: "private" },
  held: { sharing: "held" },
  favorites: { favorite: "1" },
  videos: { kind: "video" },
  errors: { status: "error" },
};

const PAGE = 150;
const MOMENT_GAP_MS = 45 * 60_000;

const SHARE_WORDS: Record<Sharing, { short: string; long: string }> = {
  eligible: { short: "Shareable", long: "May be shared on a postcard" },
  private: { short: "Private", long: "Private — archive only" },
  held: { short: "On hold", long: "On hold — waiting for you to check" },
};

const SOURCE_WORDS: Record<string, string> = {
  upload: "Uploaded here",
  companion: "From the Afterglow album (Mac companion)",
  shortcut: "From an iPhone Shortcut",
  api: "Through the API",
  demo: "Demonstration illustration",
};

export function ShareMark({ sharing }: { sharing: Sharing }) {
  return (
    <span className={`share-mark ${sharing}`} aria-hidden>
      {sharing === "eligible" ? <Send /> : sharing === "held" ? <Pause /> : <Lock />}
    </span>
  );
}

const inZone = (iso: string, timeZone: string, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone, ...opts }).format(new Date(iso));

function describedBy(m: Media): string {
  const a = m.analysis;
  if (!a || a.provider === "local") return "Not looked at by an AI";
  if (a.provider === "demo") return "Described by hand for the demonstration — no AI was used";
  if (a.provider === "anthropic") return `Described by Claude (${a.model})`;
  return `Described by ${a.provider}`;
}

/** Keep the subject in frame when a photograph is cropped to a square tile. */
const focusStyle = (m: Media): React.CSSProperties => {
  const f = m.analysis?.focus ?? m.metrics?.focus;
  return f ? ({ "--focus": `${Math.round(f.x * 100)}% ${Math.round(f.y * 100)}%` } as React.CSSProperties) : {};
};

const sharpWords = (v: number | undefined) => (v == null ? "not measured" : v >= 0.6 ? "sharp" : v >= 0.4 ? "fairly sharp" : v >= 0.25 ? "a little soft" : "soft");

/**
 * How the weekly curator would weigh a photograph on its own. Mirrors the weights in
 * server/src/curation/curate.ts, leaving out "different from recent cards", which
 * depends on who the card is for.
 */
function curatorScore(m: Media): number {
  const a = m.analysis;
  const looked = !!a && a.provider !== "local";
  const k = m.metrics;
  const measured = k ? Math.max(0, Math.min(1, k.sharpness * 0.7 + (1 - Math.abs(k.exposure - 0.5) * 2) * 0.3)) : 0.5;
  const quality = looked ? ((a!.scores.quality ?? 5) / 10) * 0.6 + measured * 0.4 : measured;
  return WEIGHTS.emotion * ((a?.scores.emotion ?? 5) / 10) + WEIGHTS.story * ((a?.scores.story ?? 5) / 10) + WEIGHTS.interaction * ((a?.scores.interaction ?? 5) / 10) + WEIGHTS.quality * quality + (m.favorite ? WEIGHTS.favorite : 0) + (m.note ? WEIGHTS.note : 0);
}

interface Day {
  key: string;
  label: string;
  count: number;
  moments: { key: string; time: string; items: Media[] }[];
}

function groupByDay(items: Media[], timeZone: string): Day[] {
  const days: Day[] = [];
  const thisYear = new Date().getFullYear();
  let last = 0;
  for (const m of items) {
    const key = inZone(m.capturedAt, timeZone, { year: "numeric", month: "2-digit", day: "2-digit" });
    let day = days[days.length - 1];
    if (!day || day.key !== key) {
      const year = new Date(m.capturedAt).getFullYear();
      day = { key, label: inZone(m.capturedAt, timeZone, { weekday: "long", day: "numeric", month: "long", ...(year !== thisYear ? { year: "numeric" } : {}) }), count: 0, moments: [] };
      days.push(day);
      last = 0;
    }
    const t = Date.parse(m.capturedAt);
    // Items arrive newest first, so a new moment starts when we step back more than the gap.
    if (day.moments.length === 0 || last - t > MOMENT_GAP_MS) day.moments.push({ key: m.id, time: "", items: [] });
    const moment = day.moments[day.moments.length - 1];
    moment.items.push(m);
    moment.time = inZone(m.capturedAt, timeZone, { hour: "2-digit", minute: "2-digit" });
    day.count++;
    last = t;
  }
  return days;
}

// ───────────────────────────── page ─────────────────────────────

export function Inbox() {
  const me = useMe();
  const refresh = useRefresh();
  const [params, setParams] = useSearchParams();
  const raw = params.get("filter") ?? "all";
  const filter: Filter = raw in FILTER_PARAMS ? (raw as Filter) : "all";
  const [search, setSearch] = useState(params.get("q") ?? "");
  const [q, setQ] = useState(search);
  const [open, setOpen] = useState<string | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [upload, setUpload] = useState<File[] | null>(null);
  const [dragging, setDragging] = useState(false);
  const [compare, setCompare] = useState<[Media, Media] | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState("");
  const zone = me.data?.settings.household.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;

  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const qs = useMemo(() => new URLSearchParams({ ...FILTER_PARAMS[filter], ...(q ? { q } : {}), limit: String(PAGE) }).toString(), [filter, q]);
  const query = useInfiniteQuery({
    queryKey: ["media", "inbox", qs],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => api<MediaPage>(`/media?${qs}&offset=${pageParam}`),
    getNextPageParam: (lastPage, pages) => {
      const loaded = pages.reduce((n, p) => n + p.items.length, 0);
      return lastPage.items.length > 0 && loaded < lastPage.total ? loaded : undefined;
    },
    // While anything is still being prepared, keep looking so it appears by itself.
    refetchInterval: (state) => (Number(state.state.data?.pages[0]?.counts.processing ?? 0) > 0 ? 2000 : false),
    placeholderData: keepPreviousData,
  });

  const items = useMemo(() => query.data?.pages.flatMap((p) => p.items) ?? [], [query.data]);
  const counts = query.data?.pages[0]?.counts;
  const total = query.data?.pages[0]?.total ?? 0;
  const days = useMemo(() => groupByDay(items, zone), [items, zone]);
  const n = (v: number | null | undefined) => Number(v ?? 0);

  const setFilter = (f: Filter) => {
    const next = new URLSearchParams(params);
    if (f === "all") next.delete("filter");
    else next.set("filter", f);
    setParams(next, { replace: true });
  };

  // Drop files anywhere on the page.
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files");
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setDragging(true);
    };
    const over = (e: DragEvent) => hasFiles(e) && e.preventDefault();
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const files = Array.from(e.dataTransfer!.files);
      if (files.length) setUpload((current) => [...(current ?? []), ...files]);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, []);

  const toggle = useCallback((id: string) => {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const stopSelecting = () => {
    setSelecting(false);
    setSelected(new Set());
  };
  const startSelecting = useCallback((id: string) => {
    setSelecting(true);
    setSelected((s) => new Set(s).add(id));
  }, []);

  const bulk = async (name: string, body: { patch?: Partial<Pick<Media, "sharing" | "favorite">>; delete?: boolean }, done: (count: number) => string) => {
    setBusy(name);
    try {
      const res = await api<{ ok: boolean; done: number; failed: { id: string; message: string }[] }>("/media/bulk", { body: { ids: [...selected], ...body } });
      await refresh();
      if (res.failed.length) toast(`${res.done ? `${done(res.done)} ` : ""}${plural(res.failed.length, "item")} left unchanged: ${res.failed[0].message}`, { bad: true, ms: 9000 });
      else toast(done(res.done));
      setConfirmDelete(false);
      stopSelecting();
    } catch (err) {
      fail(err);
    } finally {
      setBusy("");
    }
  };

  const chosen = items.filter((m) => selected.has(m.id));
  const comparable = chosen.length === 2 && chosen.every((m) => m.kind === "photo" && m.status === "ready");
  const allFavourite = chosen.length > 0 && chosen.every((m) => m.favorite);
  const archiveEmpty = counts != null && n(counts.total) === 0;

  const chips: { id: Filter; label: string; count: number | null; show?: boolean }[] = [
    { id: "all", label: "All", count: counts ? n(counts.total) - n(counts.duplicates) : null },
    { id: "eligible", label: "May be shared", count: counts ? n(counts.eligible) : null },
    { id: "private", label: "Private", count: counts ? n(counts.private) : null },
    { id: "held", label: "On hold", count: counts ? n(counts.held) : null },
    { id: "favorites", label: "Favourites", count: counts ? n(counts.favorites) : null },
    { id: "videos", label: "Videos", count: counts ? n(counts.videos) : null },
    { id: "errors", label: "Couldn't be read", count: counts ? n(counts.errors) : null, show: n(counts?.errors) > 0 || filter === "errors" },
  ];

  return (
    <div className="page">
      <header className="pagehead">
        <span className="label">Memory inbox</span>
        <h1>Everything you’ve kept</h1>
        {counts && !archiveEmpty && (
          <div className="inbox-legend" role="group" aria-label="What may be shared">
            <span>
              <ShareMark sharing="eligible" />
              <span>
                <b>{n(counts.eligible)}</b> may be shared on postcards
              </span>
            </span>
            <span>
              <ShareMark sharing="private" />
              <span>
                <b>{n(counts.private)}</b> private — archive only
              </span>
            </span>
            {n(counts.held) > 0 && (
              <span>
                <ShareMark sharing="held" />
                <span>
                  <b>{n(counts.held)}</b> on hold for you to check
                </span>
              </span>
            )}
          </div>
        )}
      </header>

      {!archiveEmpty && (
        <div className="inbox-tools">
          <div className="bar-row">
            <label className="search">
              <span className="sr-only">Search your memories</span>
              <Search aria-hidden />
              <input className="input" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search memories" enterKeyHint="search" />
            </label>
            <span className="grow" />
            <button className="btn small ghost" aria-pressed={selecting} onClick={() => (selecting ? stopSelecting() : setSelecting(true))}>
              {selecting ? "Done" : "Select"}
            </button>
            <button className="btn small" onClick={() => setUpload([])}>
              <ImagePlus aria-hidden />
              Add<span className="sr-only"> photographs</span>
            </button>
          </div>
          <div className="chips" role="group" aria-label="Show">
            {chips
              .filter((c) => c.show !== false)
              .map((c) => (
                <button key={c.id} className="chip" aria-pressed={filter === c.id} onClick={() => setFilter(c.id)}>
                  {c.id === "eligible" || c.id === "private" || c.id === "held" ? <ShareMark sharing={c.id} /> : null}
                  {c.label}
                  {c.count != null && <span className="count">{c.count}</span>}
                </button>
              ))}
          </div>
          {n(counts?.processing) > 0 && (
            <p className="small muted row" role="status">
              <Spinner /> Preparing {plural(n(counts?.processing), "new file")}… they appear here by themselves.
            </p>
          )}
        </div>
      )}

      {query.isLoading ? (
        <Loading lines={4} />
      ) : query.error ? (
        <ErrorNote error={query.error} retry={() => query.refetch()} />
      ) : archiveEmpty ? (
        <FirstTime onAdd={() => setUpload([])} />
      ) : items.length === 0 ? (
        <div className="empty fade-in">
          <div className="mark">
            <Images />
          </div>
          <h3>{q ? `Nothing matches “${q}”` : filter === "held" ? "Nothing is on hold" : filter === "errors" ? "Every file was read" : "Nothing here"}</h3>
          <p>{q ? "Search looks through your notes, file names and descriptions." : filter === "held" ? "When something needs a second look before it can be shared, it waits here." : "Try a different filter."}</p>
          {(q || filter !== "all") && (
            <button
              className="link"
              onClick={() => {
                setSearch("");
                setFilter("all");
              }}
            >
              Show everything
            </button>
          )}
        </div>
      ) : (
        <>
          {filter === "held" && (
            <div className="notice warn" style={{ marginBottom: 22 }}>
              <Pause aria-hidden />
              <span>These were set aside for you to look at. Nothing here goes on a card until you say so — open one and choose “Share it” or “Keep it private”.</span>
            </div>
          )}
          {days.map((day) => (
            <section key={day.key} className="day" aria-label={day.label}>
              <header>
                <h2>{day.label}</h2>
                <span className="tiny faint num">{day.count}</span>
              </header>
              <div className="dayflow">
                {day.moments.map((moment) => (
                  <div key={moment.key} className="moment">
                    {moment.items.map((m, i) => (
                      <Tile key={m.id} media={m} zone={zone} time={day.moments.length > 1 && i === 0 ? moment.time : null} selecting={selecting} selected={selected.has(m.id)} onOpen={setOpen} onToggle={toggle} onLongPress={startSelecting} />
                    ))}
                  </div>
                ))}
              </div>
            </section>
          ))}
          <div className="row" style={{ justifyContent: "center", paddingTop: 8 }}>
            {query.hasNextPage ? (
              <Busy busy={query.isFetchingNextPage} className="btn ghost" onClick={() => query.fetchNextPage()}>
                Show older memories
              </Busy>
            ) : (
              <span className="tiny faint">
                {plural(total, "memory", "memories")}
                {n(counts?.duplicates) > 0 && filter === "all" && !q ? ` · ${plural(n(counts?.duplicates), "near-duplicate")} tucked behind their best frame` : ""}
              </span>
            )}
          </div>
        </>
      )}

      {selecting && (
        <div className="bulkbar" role="toolbar" aria-label="Actions for the selected memories">
          <span className="n" aria-live="polite">
            {selected.size}
            <span className="long">&nbsp;selected</span>
          </span>
          <button disabled={!selected.size || !!busy} onClick={() => bulk("share", { patch: { sharing: "eligible" } }, (c) => `${plural(c, "photograph")} may now be shared.`)}>
            <Send aria-hidden />
            Shareable
          </button>
          <button disabled={!selected.size || !!busy} onClick={() => bulk("private", { patch: { sharing: "private" } }, (c) => `${plural(c, "memory", "memories")} made private.`)}>
            <Lock aria-hidden />
            Private
          </button>
          <button disabled={!selected.size || !!busy} onClick={() => bulk("fav", { patch: { favorite: !allFavourite } }, (c) => (allFavourite ? `Removed ${c} from favourites.` : `${plural(c, "favourite")} marked.`))}>
            <Heart aria-hidden />
            {allFavourite ? "Unfavourite" : "Favourite"}
          </button>
          {comparable && (
            <button onClick={() => setCompare([chosen[0], chosen[1]])}>
              <Columns2 aria-hidden />
              Compare
            </button>
          )}
          <button className="danger" disabled={!selected.size || !!busy} onClick={() => setConfirmDelete(true)}>
            <Trash2 aria-hidden />
            Delete
          </button>
          <button onClick={stopSelecting}>
            <X aria-hidden />
            Done
          </button>
        </div>
      )}

      {dragging && (
        <div className="dropveil" aria-hidden>
          <div>
            <Upload size={30} strokeWidth={1.3} />
            <span className="display-m serif">Drop to add them</span>
            <span className="small muted">You choose whether they may be shared before anything is saved.</span>
          </div>
        </div>
      )}

      {upload && <UploadSheet initial={upload} onClose={() => setUpload(null)} />}
      {open && <DetailSheet id={open} zone={zone} onClose={() => setOpen(null)} onOpen={setOpen} />}
      {compare && <CompareSheet pair={compare} onClose={() => setCompare(null)} />}
      {confirmDelete && (
        <Sheet
          title={`Delete ${plural(selected.size, "memory", "memories")} forever?`}
          onClose={() => setConfirmDelete(false)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setConfirmDelete(false)}>
                Keep them
              </button>
              <Busy busy={busy === "delete"} className="btn danger" onClick={() => bulk("delete", { delete: true }, (c) => `${plural(c, "memory", "memories")} deleted.`)}>
                Delete forever
              </Busy>
            </>
          }
        >
          <p className="muted">The originals and every copy Afterglow made are removed from this archive. This cannot be undone, and if the same files arrive again from a sync they will not be imported a second time.</p>
        </Sheet>
      )}
    </div>
  );
}

// ───────────────────────────── tile ─────────────────────────────

function Tile({ media: m, zone, time, selecting, selected, onOpen, onToggle, onLongPress }: { media: Media; zone: string; time: string | null; selecting: boolean; selected: boolean; onOpen: (id: string) => void; onToggle: (id: string) => void; onLongPress: (id: string) => void }) {
  const press = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const swallow = useRef(false);
  const cancel = () => {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  };
  useEffect(() => cancel, []);
  const words = SHARE_WORDS[m.sharing];
  const what = m.status === "processing" ? "Being prepared" : m.status === "error" ? "Could not be read" : m.analysis?.description || m.note || (m.kind === "video" ? "Video" : "Photograph");
  const duration = m.durationMs ? `${Math.floor(m.durationMs / 60000)}:${String(Math.round((m.durationMs % 60000) / 1000)).padStart(2, "0")}` : null;
  return (
    <button
      className={`tile ${m.sharing}`}
      aria-pressed={selecting ? selected : undefined}
      onClick={() => {
        if (swallow.current) return void (swallow.current = false);
        if (selecting) onToggle(m.id);
        else onOpen(m.id);
      }}
      onPointerDown={(e) => {
        if (selecting || e.button !== 0) return;
        cancel();
        press.current = {
          x: e.clientX,
          y: e.clientY,
          timer: setTimeout(() => {
            swallow.current = true;
            press.current = null;
            onLongPress(m.id);
            navigator.vibrate?.(12);
          }, 480),
        };
      }}
      onPointerMove={(e) => {
        if (press.current && Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > 9) cancel();
      }}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onContextMenu={(e) => (e.nativeEvent as PointerEvent).pointerType !== "mouse" && (e.nativeEvent as PointerEvent).pointerType !== undefined && e.preventDefault()}
    >
      {/* No aria-label: the button is named by what it shows — the picture's description,
          then its badges — so what is read out always matches what is seen. */}
      <Photo media={m} alt={what} style={focusStyle(m)}>
        {m.status === "processing" && (
          <span className="waiting skeleton">
            <span>Preparing…</span>
          </span>
        )}
        {m.status === "error" && (
          <span className="waiting bad">
            <CircleAlert aria-hidden />
            <span>Couldn't be read</span>
          </span>
        )}
        <span className="marks">
          {m.duplicateCount > 0 && (
            <span className="pill" title={`${m.duplicateCount} similar frames set aside`}>
              <Layers aria-hidden />
              {m.duplicateCount + 1}
              <span className="sr-only"> similar frames</span>
            </span>
          )}
          {m.isLive && <span className="pill">Live</span>}
          {m.kind === "video" && (
            <span className="pill">
              <Video aria-hidden />
              <span className="sr-only">Video </span>
              {duration}
            </span>
          )}
          {m.favorite && (
            <span className="fav">
              <Heart aria-hidden />
              <span className="sr-only">Favourite</span>
            </span>
          )}
        </span>
        {m.status !== "error" && (
          <span className={`state ${m.sharing}`}>
            <ShareMark sharing={m.sharing} />
            {words.short}
          </span>
        )}
        {selecting ? (
          <span className="check" aria-hidden>
            <Check />
          </span>
        ) : (
          time && <span className="pill time">{time}</span>
        )}
        <span className="sr-only">{inZone(m.capturedAt, zone, { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}</span>
      </Photo>
    </button>
  );
}

// ───────────────────────────── first time ─────────────────────────────

function FirstTime({ onAdd }: { onAdd: () => void }) {
  return (
    <div className="empty fade-in">
      <div className="mark">
        <Images />
      </div>
      <h3>Nothing has arrived yet</h3>
      <p>Photographs can reach Afterglow three ways. Whichever you choose, you keep taking pictures the way you always have.</p>
      <div className="ways">
        <div>
          <span className="label">Now</span>
          <strong style={{ fontWeight: 600 }}>
            <ImagePlus size={16} style={{ display: "inline", verticalAlign: -3, marginRight: 6 }} aria-hidden />
            Add them here
          </strong>
          <span className="small muted">Choose or drop files — from your phone's library too. You decide whether each batch may be shared.</span>
        </div>
        <div>
          <span className="label">Automatic · Mac</span>
          <strong style={{ fontWeight: 600 }}>
            <Laptop size={16} style={{ display: "inline", verticalAlign: -3, marginRight: 6 }} aria-hidden />
            The Afterglow album
          </strong>
          <span className="small muted">A small companion on your Mac sends whatever you add to an album named “Afterglow” in Photos.</span>
        </div>
        <div>
          <span className="label">Automatic · iPhone</span>
          <strong style={{ fontWeight: 600 }}>
            <Smartphone size={16} style={{ display: "inline", verticalAlign: -3, marginRight: 6 }} aria-hidden />
            An iPhone Shortcut
          </strong>
          <span className="small muted">A Shortcut on a timer sends the album from the phone itself. No Mac needed.</span>
        </div>
      </div>
      <div className="row wrap" style={{ justifyContent: "center", marginTop: 10 }}>
        <button className="btn" onClick={onAdd}>
          <ImagePlus aria-hidden />
          Add photographs
        </button>
        <Link to="/settings" className="small">
          Set up automatic arrival in Settings
        </Link>
      </div>
    </div>
  );
}

// ───────────────────────────── upload ─────────────────────────────

const ACCEPT = "image/*,video/*,.heic,.heif,.mov,.mp4";
const CHUNK = 4;

function sendChunk(files: File[], sharing: "eligible" | "private", onProgress: (sent: number) => void, hold: { xhr: XMLHttpRequest | null }): Promise<UploadResult> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    for (const f of files) form.append("file", f, f.name);
    const xhr = new XMLHttpRequest();
    hold.xhr = xhr;
    xhr.open("POST", `/api/media/upload?sharing=${sharing}`);
    xhr.responseType = "text";
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onerror = () => reject(new Error("The connection dropped. Files already added are safe; add the rest again."));
    xhr.onabort = () => reject(new Error("Stopped."));
    xhr.onload = () => {
      let data: { error?: { message?: string } } & Partial<UploadResult> = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        /* handled below */
      }
      if (xhr.status >= 200 && xhr.status < 300 && data.results) resolve(data as UploadResult);
      else reject(new Error(data.error?.message ?? `The server answered ${xhr.status}. Nothing from this batch was added.`));
    };
    xhr.send(form);
  });
}

function UploadSheet({ initial, onClose }: { initial: File[]; onClose: () => void }) {
  const refresh = useRefresh();
  const [files, setFiles] = useState<File[]>(initial);
  const [sharing, setSharing] = useState<"eligible" | "private">(() => (localStorage.getItem("afterglow.upload.sharing") === "eligible" ? "eligible" : "private"));
  const [phase, setPhase] = useState<"pick" | "sending" | "done">("pick");
  const [progress, setProgress] = useState(0);
  const [results, setResults] = useState<UploadResult["results"]>([]);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const hold = useRef<{ xhr: XMLHttpRequest | null }>({ xhr: null });
  const input = useRef<HTMLInputElement>(null);

  // Files dropped on the page while the sheet is open join the list.
  useEffect(() => {
    if (phase === "pick") setFiles((current) => [...current, ...initial.filter((f) => !current.includes(f))]);
  }, [initial, phase]);
  useEffect(() => () => hold.current.xhr?.abort(), []);

  const add = (list: FileList | File[] | null) => {
    // Copy now: the input is cleared straight after, which empties a live FileList.
    const picked = list ? Array.from(list) : [];
    if (picked.length) setFiles((current) => [...current, ...picked]);
  };
  const totalBytes = files.reduce((s, f) => s + f.size, 0);

  const start = async () => {
    localStorage.setItem("afterglow.upload.sharing", sharing);
    setPhase("sending");
    setError(null);
    const all: UploadResult["results"] = [];
    let sentBefore = 0;
    try {
      for (let i = 0; i < files.length; i += CHUNK) {
        const chunk = files.slice(i, i + CHUNK);
        const size = chunk.reduce((s, f) => s + f.size, 0);
        const res = await sendChunk(chunk, sharing, (sent) => setProgress(Math.min(1, (sentBefore + Math.min(sent, size)) / Math.max(1, totalBytes))), hold.current);
        all.push(...res.results);
        sentBefore += size;
        setResults([...all]);
        setProgress(Math.min(1, sentBefore / Math.max(1, totalBytes)));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "The upload stopped.");
    }
    setResults(all);
    setPhase("done");
    void refresh();
  };

  const stored = results.filter((r) => r.outcome === "stored" || r.outcome === "attached_live").length;
  const dupes = results.filter((r) => r.outcome === "duplicate" || r.outcome === "previously_deleted");
  const rejected = results.filter((r) => r.outcome === "rejected");

  return (
    <Sheet
      title={phase === "done" ? "Added" : "Add photographs"}
      onClose={onClose}
      footer={
        phase === "pick" ? (
          <>
            <button className="btn ghost" onClick={onClose}>
              Cancel
            </button>
            <button className="btn" disabled={files.length === 0} onClick={start}>
              {files.length ? `Add ${plural(files.length, "file")}` : "Choose files first"}
            </button>
          </>
        ) : phase === "sending" ? (
          <button className="btn ghost" onClick={() => hold.current.xhr?.abort()}>
            Stop
          </button>
        ) : (
          <button className="btn" onClick={onClose}>
            Done
          </button>
        )
      }
    >
      {phase === "pick" && (
        <div className="stack l">
          <label
            className={`dropzone ${over ? "over" : ""}`}
            onDragOver={(e) => (e.preventDefault(), setOver(true))}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setOver(false);
              add(e.dataTransfer.files);
            }}
          >
            <Upload aria-hidden />
            <strong style={{ fontWeight: 600 }}>Choose photographs and videos</strong>
            <span className="small muted">or drop them here · HEIC, JPEG, PNG, Live Photos, MOV, MP4</span>
            <input ref={input} className="sr-only" type="file" accept={ACCEPT} multiple onChange={(e) => (add(e.target.files), (e.target.value = ""))} />
          </label>

          <fieldset style={{ border: 0, padding: 0, margin: 0 }} className="stack s">
            <legend className="label" style={{ padding: 0, marginBottom: 8 }}>
              May these go on postcards?
            </legend>
            <div className="choice">
              <label>
                <input type="radio" name="sharing" checked={sharing === "private"} onChange={() => setSharing("private")} />
                <ShareMark sharing="private" />
                <strong>Keep private</strong>
                <span className="small muted">Archive only. Never on a card and never sent to an AI. You can change any of them later.</span>
              </label>
              <label>
                <input type="radio" name="sharing" checked={sharing === "eligible"} onChange={() => setSharing("eligible")} />
                <ShareMark sharing="eligible" />
                <strong>These may go on postcards</strong>
                <span className="small muted">The weekly curator may choose from them. Videos always stay private.</span>
              </label>
            </div>
          </fieldset>

          {files.length > 0 && (
            <div className="stack s">
              <span className="label">
                {plural(files.length, "file")} · {bytes(totalBytes)}
              </span>
              <ul className="filelist">
                {files.map((f, i) => (
                  <li key={`${f.name}-${i}`}>
                    <span>{f.name}</span>
                    <span className="row" style={{ gap: 10 }}>
                      <span className="faint num">{bytes(f.size)}</span>
                      <button className="link quiet" onClick={() => setFiles(files.filter((_, j) => j !== i))} aria-label={`Remove ${f.name}`}>
                        Remove
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {phase === "sending" && (
        <div className="stack" role="status" aria-live="polite">
          <p>
            Sending {plural(files.length, "file")} — {sharing === "eligible" ? "they may go on postcards" : "they will stay private"}.
          </p>
          <div className="bar accent" role="progressbar" aria-label="Sent" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
            <i style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
          <p className="small muted num">
            {Math.round(progress * 100)}% · {results.length} of {files.length} received
          </p>
        </div>
      )}

      {phase === "done" && (
        <div className="stack">
          {error && (
            <div className="notice bad" role="alert">
              <CircleAlert aria-hidden />
              <span>{error}</span>
            </div>
          )}
          <p className="display-s serif">
            {stored > 0 ? `${plural(stored, "new memory", "new memories")} ${sharing === "eligible" ? "added — they may be shared." : "added to your private archive."}` : results.length ? "Nothing new was added." : "Nothing was added."}
          </p>
          {stored > 0 && <p className="small muted">They are being prepared now and will appear in the inbox in a moment.</p>}
          {dupes.length > 0 && (
            <div className="stack s">
              <span className="label">{plural(dupes.length, "file")} already known</span>
              <ul className="filelist">
                {dupes.map((r, i) => (
                  <li key={i}>
                    <span>{r.filename}</span>
                    <span className="muted">{r.message}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {rejected.length > 0 && (
            <div className="stack s">
              <span className="label" style={{ color: "var(--rose)" }}>
                {plural(rejected.length, "file")} not accepted
              </span>
              <ul className="filelist">
                {rejected.map((r, i) => (
                  <li key={i}>
                    <span className="muted" style={{ whiteSpace: "normal" }}>
                      {r.message}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}

// ───────────────────────────── detail ─────────────────────────────

function DetailSheet({ id, zone, onClose, onOpen }: { id: string; zone: string; onClose: () => void; onOpen: (id: string) => void }) {
  const refresh = useRefresh();
  const queryClient = useQueryClient();
  const me = useMe();
  const recipients = useRecipients();
  const milestones = useMilestones();
  const detail = useQuery({
    queryKey: ["media", "detail", id],
    queryFn: () => api<{ media: Media; duplicates: Media[] }>(`/media/${id}`),
    refetchInterval: (state) => (state.state.data?.media.status === "processing" ? 1500 : false),
  });
  // Changes show at once and are confirmed by the server a moment later.
  const [pending, setPending] = useState<Partial<Pick<Media, "sharing" | "favorite" | "blockedRecipientIds">>>({});
  const m = useMemo(() => (detail.data ? { ...detail.data.media, ...pending } : undefined), [detail.data, pending]);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [playLive, setPlayLive] = useState(false);
  useEffect(() => {
    setNote(null);
    setConfirming(false);
    setPlayLive(false);
    setPending({});
  }, [id]);

  const act = async (name: string, fn: () => Promise<unknown>, done?: string) => {
    setBusy(name);
    try {
      await fn();
      await refresh();
      if (done) toast(done);
    } catch (err) {
      fail(err);
    } finally {
      setBusy("");
    }
  };
  // Refresh everything except this memory's own record: nothing should ask the server for one that is gone.
  const remove = async () => {
    setBusy("delete");
    try {
      await api(`/media/${id}`, { method: "DELETE" });
      onClose();
      toast("Deleted.");
      await queryClient.invalidateQueries({ predicate: (q) => !(q.queryKey[0] === "media" && q.queryKey[1] === "detail" && q.queryKey[2] === id) });
    } catch (err) {
      fail(err);
      setBusy("");
    }
  };
  const patch = async (name: string, body: Partial<Pick<Media, "sharing" | "favorite" | "blockedRecipientIds" | "note">>, done?: string) => {
    const { note: _note, ...visible } = body;
    setPending((p) => ({ ...p, ...visible }));
    await act(name, () => api(`/media/${id}`, { method: "PATCH", body }), done);
    setPending({});
  };

  if (detail.isLoading || !m) {
    return (
      <Sheet title="Memory" onClose={onClose} wide>
        {detail.error ? <ErrorNote error={detail.error} retry={() => detail.refetch()} /> : <Loading lines={4} />}
      </Sheet>
    );
  }

  const suggestion = milestones.data?.suggestions.find((s) => s.mediaId === m.id);
  const people = recipients.data?.recipients ?? [];
  const title = inZone(m.capturedAt, zone, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const noteValue = note ?? m.note ?? "";

  return (
    <Sheet
      title={title}
      label={`Memory from ${title}`}
      onClose={onClose}
      wide
      footer={
        confirming ? (
          <>
            <span className="small muted grow" style={{ alignSelf: "center" }}>
              Delete forever? This cannot be undone, and a sync will not bring it back.
            </span>
            <button className="btn ghost" onClick={() => setConfirming(false)}>
              Keep it
            </button>
            <Busy busy={busy === "delete"} className="btn danger" onClick={remove}>
              Delete forever
            </Busy>
          </>
        ) : (
          <>
            {m.status !== "error" && (
              <a className="btn ghost" href={mediaUrl(m.id, "original")} download>
                <Download aria-hidden />
                Original
              </a>
            )}
            <button className="btn danger" onClick={() => setConfirming(true)}>
              <Trash2 aria-hidden />
              Delete
            </button>
          </>
        )
      }
    >
      <div className="detail">
        <div className="view">
          <div className="frame">
            {m.status === "processing" ? (
              <div className="empty" style={{ padding: 40 }}>
                <Spinner />
                <span className="small">Still being prepared…</span>
              </div>
            ) : m.status === "error" ? (
              <div className="empty" style={{ padding: 40 }}>
                <CircleAlert aria-hidden />
                <span className="small">This file could not be read.</span>
              </div>
            ) : m.kind === "video" ? (
              // eslint-disable-next-line jsx-a11y/media-has-caption
              <video src={mediaUrl(m.id, "original")} poster={mediaUrl(m.id, "display")} controls playsInline preload="metadata" />
            ) : playLive ? (
              <video src={mediaUrl(m.id, "live")} autoPlay loop muted playsInline onError={() => (setPlayLive(false), toast("This Live Photo's motion can't be played in this browser.", { bad: true }))} />
            ) : (
              <img src={mediaUrl(m.id, "display")} alt={m.analysis?.description || m.note || "Photograph"} />
            )}
          </div>
          <div className="row between wrap small">
            <span className="row" style={{ gap: 8 }}>
              <ShareMark sharing={m.sharing} />
              <strong style={{ fontWeight: 600 }}>{SHARE_WORDS[m.sharing].long}</strong>
            </span>
            <span className="row">
              {m.isLive && m.status === "ready" && (
                <button className="btn small ghost" onClick={() => setPlayLive(!playLive)}>
                  <Play aria-hidden />
                  {playLive ? "Still" : "Live"}
                </button>
              )}
              <button className={`iconbtn ${m.favorite ? "on" : ""}`} aria-pressed={m.favorite} aria-label={m.favorite ? "Remove from favourites" : "Mark as a favourite"} disabled={busy === "fav"} onClick={() => patch("fav", { favorite: !m.favorite })}>
                <Heart />
              </button>
            </span>
          </div>
        </div>

        <div className="stack l">
          {m.status === "error" && (
            <div className="notice bad" role="alert">
              <CircleAlert aria-hidden />
              <span className="grow stack s">
                <span>{m.error ?? "This file could not be read."}</span>
                <span className="row">
                  <Busy busy={busy === "retry"} className="btn small" onClick={() => act("retry", () => api(`/media/${id}/reprocess`, { method: "POST" }), "Trying again…")}>
                    <RefreshCw aria-hidden />
                    Try again
                  </Busy>
                  <button className="btn small ghost" onClick={() => setConfirming(true)}>
                    Remove
                  </button>
                </span>
              </span>
            </div>
          )}

          <section className="stack">
            <span className="label">Who may see it</span>
            {m.sharing === "held" ? (
              <div className="notice warn">
                <Pause aria-hidden />
                <span className="grow stack">
                  <span>{m.heldReason ?? "Held for you to check before it can be shared."}</span>
                  <span className="row wrap">
                    <Busy busy={busy === "share"} className="btn small" onClick={() => patch("share", { sharing: "eligible" }, "It may be shared now.")}>
                      Share it
                    </Busy>
                    <Busy busy={busy === "private"} className="btn small ghost" onClick={() => patch("private", { sharing: "private" }, "Kept private.")}>
                      Keep it private
                    </Busy>
                  </span>
                </span>
              </div>
            ) : m.kind === "video" ? (
              <p className="small muted">Videos stay in the private archive. Postcards carry photographs.</p>
            ) : (
              <>
                <div>
                  <Segmented
                    label="Who may see it"
                  value={m.sharing}
                  onChange={(sharing) => sharing !== m.sharing && patch("sharing", { sharing }, sharing === "eligible" ? "It may be shared on postcards." : "Private — it stays in the archive.")}
                    options={[
                      { id: "private", label: "Private" },
                      { id: "eligible", label: "May be shared" },
                    ]}
                  />
                </div>
                <p className="small muted">
                  {m.sharing === "eligible"
                    ? `The weekly curator may choose it for a postcard.${me.data?.ai.connected ? " A small copy may be sent to your AI provider so it can be described." : ""}`
                    : "Only in your archive. It is never put on a card and never sent to an AI or a printer."}
                </p>
              </>
            )}
            {m.sharing === "eligible" && people.length > 0 && (
              <div className="stack s">
                <span className="small" style={{ fontWeight: 500 }}>
                  Don't send this one to…
                </span>
                <div className="checks">
                  {people.map((r) => (
                    <label key={r.id}>
                      <input
                        type="checkbox"
                        checked={m.blockedRecipientIds.includes(r.id)}
                        disabled={busy === "blocks"}
                        onChange={(e) => patch("blocks", { blockedRecipientIds: e.target.checked ? [...m.blockedRecipientIds, r.id] : m.blockedRecipientIds.filter((x) => x !== r.id) })}
                      />
                      {r.name}
                    </label>
                  ))}
                </div>
              </div>
            )}
          </section>

          {suggestion && (
            <section className="panel tint stack">
              <span className="label">A question, not a fact</span>
              <span className="serif" style={{ fontSize: "1.6rem", lineHeight: 1.1 }}>
                {suggestion.question}
              </span>
              <span className="row wrap">
                <Busy
                  busy={busy === "yes"}
                  className="btn small"
                  onClick={() => act("yes", () => api("/milestones", { body: { title: suggestion.question.replace(/\?+$/, "").trim(), date: suggestion.date, mediaId: m.id, source: "suggested" } }), "Added to the timeline as a milestone.")}
                >
                  Yes, that happened
                </Busy>
                <Busy
                  busy={busy === "no"}
                  className="btn small ghost"
                  onClick={() => act("no", () => api("/milestones", { body: { title: suggestion.question.replace(/\?+$/, "").trim(), date: suggestion.date, mediaId: m.id, source: "suggested", confirmed: false } }))}
                >
                  No
                </Busy>
              </span>
            </section>
          )}

          <section className="stack">
            <label className="field">
              <span>
                Your note <span className="hint">· in your own words; the card writer may use it</span>
              </span>
              <textarea
                className="textarea"
                style={{ minHeight: 76 }}
                maxLength={500}
                value={noteValue}
                placeholder="First time at the sea. He was not sure."
                onChange={(e) => setNote(e.target.value)}
                onBlur={() => note != null && note.trim() !== (m.note ?? "") && patch("note", { note: note.trim() || null }, "Note saved.")}
              />
            </label>
          </section>

          <section className="stack s">
            <span className="label">What's in it</span>
            {m.analysis?.description ? <p>{m.analysis.description}</p> : <p className="muted">No description.</p>}
            {m.analysis && m.analysis.tags.length > 0 && (
              <div className="taglist">
                {m.analysis.tags.map((t) => (
                  <span key={t}>{t}</span>
                ))}
              </div>
            )}
            <p className="tiny faint">{describedBy(m)}</p>
          </section>

          <dl className="kv">
            <dt>Taken</dt>
            <dd>{inZone(m.capturedAt, zone, { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })}</dd>
            <dt>Arrived</dt>
            <dd>
              {SOURCE_WORDS[m.source] ?? m.source} · {ago(m.importedAt)}
              {m.contributor ? ` · ${m.contributor}` : ""}
            </dd>
            <dt>File</dt>
            <dd className="num">
              {m.originalName}
              {m.width > 0 ? ` · ${m.width} × ${m.height}` : ""} · {bytes(m.bytes)}
            </dd>
            {m.kind === "photo" && (
              <>
                <dt>Sharpness</dt>
                <dd>{sharpWords(m.metrics?.sharpness)}</dd>
              </>
            )}
            <dt>Postcards</dt>
            <dd>{m.usedOn > 0 ? `Used on ${plural(m.usedOn, "postcard")}` : "Not on a postcard yet"}</dd>
          </dl>

          {(detail.data!.duplicates.length > 0 || m.duplicateOf) && (
            <section className="stack s">
              <span className="label">{m.duplicateOf ? "A near-duplicate" : `${plural(detail.data!.duplicates.length, "similar frame")} set aside`}</span>
              <p className="small muted">{m.duplicateOf ? "A sharper or favourite frame from the same moment represents this one in the inbox and for postcards." : "Taken moments apart. This one represents them; the others are kept in the archive."}</p>
              <div className="dupes">
                {detail.data!.duplicates.map((d) => (
                  <button key={d.id} className="photo-btn" onClick={() => onOpen(d.id)} aria-label={`Open the ${d.id === m.duplicateOf ? "frame that represents this one" : "similar frame"}`}>
                    <Photo media={d} style={{ aspectRatio: "1" }} className={d.id === m.duplicateOf ? "selected" : ""} />
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </Sheet>
  );
}

// ───────────────────────────── compare ─────────────────────────────

function CompareSheet({ pair, onClose }: { pair: [Media, Media]; onClose: () => void }) {
  const refresh = useRefresh();
  const [busy, setBusy] = useState("");
  const [state, setState] = useState(pair);
  const scores = state.map(curatorScore);
  const winner = Math.abs(scores[0] - scores[1]) < 0.005 ? -1 : scores[0] > scores[1] ? 0 : 1;
  const update = async (i: number, body: Partial<Pick<Media, "favorite" | "sharing">>) => {
    setBusy(`${i}`);
    try {
      const res = await api<{ media: Media }>(`/media/${state[i].id}`, { method: "PATCH", body });
      setState((s) => s.map((m, j) => (j === i ? res.media : m)) as [Media, Media]);
      await refresh();
    } catch (err) {
      fail(err);
    } finally {
      setBusy("");
    }
  };
  const Meter = ({ label, value, words }: { label: string; value: number | null; words: string }) => (
    <div className="meter">
      <span>{label}</span>
      <span className="bar" aria-hidden>
        <i style={{ width: `${Math.round((value ?? 0) * 100)}%` }} />
      </span>
      <span className="tiny faint">{words}</span>
    </div>
  );
  return (
    <Sheet title="Side by side" onClose={onClose} wide>
      <div className="stack l">
        <div className="compare">
          {state.map((m, i) => {
            const looked = !!m.analysis && m.analysis.provider !== "local";
            return (
              <div key={m.id}>
                <Photo media={m} variant="display" className={`contain ${winner === i ? "selected" : ""}`} />
                <span className="pick" style={{ visibility: winner === i ? "visible" : "hidden" }}>
                  <Check aria-hidden />
                  The curator would choose this one
                </span>
                <p className="small">{m.analysis?.description || <span className="muted">No description.</span>}</p>
                {m.note && <p className="small serif italic">“{m.note}”</p>}
                <div className="stack s">
                  <Meter label="Sharpness" value={m.metrics?.sharpness ?? null} words={sharpWords(m.metrics?.sharpness)} />
                  <Meter label="Feeling" value={looked ? m.analysis!.scores.emotion / 10 : null} words={looked ? `${m.analysis!.scores.emotion.toFixed(0)}/10` : "unknown"} />
                  <Meter label="Story" value={looked ? m.analysis!.scores.story / 10 : null} words={looked ? `${m.analysis!.scores.story.toFixed(0)}/10` : "unknown"} />
                </div>
                <div className="row wrap">
                  <Busy busy={busy === `${i}`} className="btn small ghost" aria-pressed={m.favorite} onClick={() => update(i, { favorite: !m.favorite })}>
                    <Heart aria-hidden style={m.favorite ? { fill: "currentColor", color: "var(--accent)" } : undefined} />
                    {m.favorite ? "Favourite" : "Make favourite"}
                  </Busy>
                  <span className="row small" style={{ gap: 6 }}>
                    <ShareMark sharing={m.sharing} />
                    {SHARE_WORDS[m.sharing].short}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
        <p className="small muted">
          {winner === -1 ? "The curator has no preference between these two." : "The curator weighs feeling and story first, then your favourites and notes, then sharpness — a slightly soft photograph of a real moment beats a sharp, empty one."} Marking a favourite is the strongest signal you can give it.
        </p>
      </div>
    </Sheet>
  );
}
