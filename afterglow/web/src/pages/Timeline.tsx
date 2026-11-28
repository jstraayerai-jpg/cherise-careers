/**
 * The timeline: a childhood kept as a yearbook rather than a folder of files.
 * Months are chapters, weeks are spreads, and the postcards that were actually sent sit
 * among the photographs they were made from.
 */
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { BookHeart, Plus } from "lucide-react";
import type { Edition, Media, Milestone, Order, Postcard } from "@shared/types";
import { ageLabel } from "@shared/i18n";
import { api, mediaUrl, useEditions, useMe, useMilestones, useRecipients, useRefresh, useTimeline, type Timeline, type TimelineWeek } from "../api";
import { PostcardFace, PostcardFlip } from "../postcard";
import { Busy, Empty, ErrorNote, fail, Field, fmtDate, Loading, ModeTag, Photo, plural, Segmented, Sheet, toast } from "../ui";
import "../pages-inbox.css";

type View = "months" | "milestones" | "postcards";

const ORDER_WORDS: Record<Order["status"], string> = {
  pending: "Waiting to go to the printer",
  submitting: "Being handed to the printer",
  submitted: "Accepted by the printer",
  in_production: "Being printed",
  mailed: "In the post",
  in_transit: "On its way",
  delivered: "Delivered",
  cancelled: "Cancelled",
  failed: "Could not be sent",
  needs_attention: "Waiting on you",
};

/** Anything that is not real post says so, wherever a card is shown. */
function NotReal({ order }: { order: Order | null }) {
  if (!order || order.mode === "live") return null;
  return <span className="tag sim">{order.mode === "test" ? "Printer test" : "Simulated"}</span>;
}

function cardLine(card: Postcard): string {
  if (card.order) return `${card.recipientName} · ${ORDER_WORDS[card.order.status].toLowerCase()}`;
  if (card.status === "draft") return `${card.recipientName} · waiting for your review`;
  return `${card.recipientName} · ${card.status}`;
}

/** ISO week of a plain date, matching the server's week keys. */
function isoWeekKey(date: string): string {
  const d = new Date(`${date.slice(0, 10)}T12:00:00Z`);
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const week = Math.ceil(((d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/** Keep the subject in frame wherever a photograph is cropped to fit a spread. */
const focusStyle = (m: Media): React.CSSProperties => {
  const f = m.analysis?.focus ?? m.metrics?.focus;
  return f ? ({ "--focus": `${Math.round(f.x * 100)}% ${Math.round(f.y * 100)}%` } as React.CSSProperties) : {};
};

const dayOf = (date: string) => fmtDate(`${date.slice(0, 10)}T12:00:00Z`, { day: "numeric", month: "long" });

export function TimelinePage() {
  const timeline = useTimeline();
  const [view, setView] = useState<View>("months");
  const [card, setCard] = useState<{ card: Postcard; label: string } | null>(null);
  const [photo, setPhoto] = useState<Media | null>(null);

  if (timeline.isLoading) return <div className="page"><Loading lines={5} /></div>;
  if (timeline.error || !timeline.data) return <div className="page"><ErrorNote error={timeline.error} retry={() => timeline.refetch()} /></div>;
  const t = timeline.data;
  const name = t.subject?.name;
  const years = [...new Set(t.months.map((m) => m.key.slice(0, 4)))];

  if (t.months.length === 0) {
    return (
      <div className="page narrow">
        <Empty icon={<BookHeart />} title="The story starts with the first photograph" action={<Link to="/inbox" className="btn">Open the inbox</Link>}>
          As memories arrive they are kept here by month and week, alongside every postcard that was sent.
        </Empty>
      </div>
    );
  }

  return (
    <div className="page">
      <header className="pagehead">
        <span className="label">Timeline</span>
        <h1 className="display-xl">{name ? `${name}’s story so far` : "The story so far"}</h1>
        <p className="lede">
          {[plural(t.totals.memories, "memory", "memories"), t.totals.postcards > 0 ? plural(t.totals.postcards, "postcard") : null, t.totals.milestones > 0 ? plural(t.totals.milestones, "milestone") : null]
            .filter(Boolean)
            .join(", ")
            .replace(/, ([^,]*)$/, " and $1")}
          {t.totals.since ? ` since ${fmtDate(t.totals.since, { day: "numeric", month: "long", year: "numeric" })}` : ""}. Kept privately, for later.
        </p>
        <div className="row wrap" style={{ marginTop: 8, gap: 16 }}>
          <Segmented
            label="Arrange by"
            value={view}
            onChange={setView}
            options={[
              { id: "months", label: "By month" },
              { id: "milestones", label: "Milestones" },
              { id: "postcards", label: "Postcards" },
            ]}
          />
          {view === "months" && years.length > 1 && (
            <nav className="yearjump" aria-label="Jump to a year">
              {years.map((y) => (
                <button key={y} className="chip" onClick={() => document.getElementById(`y-${y}`)?.scrollIntoView({ behavior: "smooth", block: "start" })}>
                  {y}
                </button>
              ))}
            </nav>
          )}
        </div>
      </header>

      {view === "months" && <Months t={t} onCard={(c, label) => setCard({ card: c, label })} onPhoto={setPhoto} />}
      {view === "milestones" && <MilestonesView t={t} />}
      {view === "postcards" && <PostcardsView onCard={(c, label) => setCard({ card: c, label })} />}

      <aside className="yearbook" aria-label="Yearbook">
        <span className="label">Yearbook</span>
        <h3>A printed book of the year</h3>
        <p className="muted">
          Planned, not built yet. What exists today is this private archive and a print-ready file of every postcard — open any card to find it. An annual book would be assembled from exactly these chapters, with you choosing what goes in.
        </p>
      </aside>

      {card && <CardSheet card={card.card} label={card.label} onClose={() => setCard(null)} />}
      {photo && (
        <Sheet title={fmtDate(photo.capturedAt, { weekday: "long", day: "numeric", month: "long", year: "numeric" })} onClose={() => setPhoto(null)} wide>
          <div className="lightbox">
            <div className="frame">
              {photo.kind === "video" ? (
                // eslint-disable-next-line jsx-a11y/media-has-caption
                <video src={mediaUrl(photo.id, "original")} poster={mediaUrl(photo.id, "display")} controls playsInline style={{ maxHeight: "66dvh", maxWidth: "100%" }} />
              ) : (
                <img src={mediaUrl(photo.id, "display")} alt={photo.analysis?.description || photo.note || "Photograph"} />
              )}
            </div>
            <div className="stack s" style={{ justifyItems: "center", textAlign: "center", maxWidth: 560 }}>
              {photo.note && <p className="serif italic" style={{ fontSize: "1.3rem" }}>“{photo.note}”</p>}
              {photo.analysis?.description && <p className="small muted">{photo.analysis.description}</p>}
              <p className="tiny faint">
                {photo.sharing === "eligible" ? "May be shared" : photo.sharing === "held" ? "On hold" : "Private"}
                {photo.usedOn > 0 ? ` · on ${plural(photo.usedOn, "postcard")}` : ""} · <Link to="/inbox">Find it in the inbox</Link>
              </p>
            </div>
          </div>
        </Sheet>
      )}
    </div>
  );
}

// ───────────────────────────── by month ─────────────────────────────

function Months({ t, onCard, onPhoto }: { t: Timeline; onCard: (c: Postcard, label: string) => void; onPhoto: (m: Media) => void }) {
  const seenYears = new Set<string>();
  let spread = 0;
  return (
    <div>
      {t.months.map((month) => {
        const [monthName, year] = month.label.split(" ");
        const firstOfYear = !seenYears.has(year);
        seenYears.add(year);
        const weekKeys = new Set(month.weeks.map((w) => w.weekKey));
        // A milestone sits with its week when that week is on the page; otherwise it opens the chapter.
        const placed = (ms: Milestone) => (ms.mediaId && month.weeks.find((w) => w.photos.some((p) => p.id === ms.mediaId))?.weekKey) || (weekKeys.has(isoWeekKey(ms.date)) ? isoWeekKey(ms.date) : null);
        const loose = month.milestones.filter((ms) => !placed(ms));
        return (
          <section key={month.key} className="chapter" id={firstOfYear ? `y-${year}` : undefined} aria-label={month.label}>
            <header>
              <h2>
                {monthName}
                <small>{year}</small>
              </h2>
              <p className="muted">
                {month.age ? `${t.subject?.name ?? "The child"} at ${month.age.replace(/ old$/, "")} · ` : ""}
                {plural(month.count, "memory", "memories")}
              </p>
              {loose.map((ms) => (
                <Marker key={ms.id} milestone={ms} />
              ))}
            </header>
            {month.weeks.map((week) => (
              <Week key={week.weekKey} week={week} variant={spread++} milestones={month.milestones.filter((ms) => placed(ms) === week.weekKey)} onCard={onCard} onPhoto={onPhoto} />
            ))}
          </section>
        );
      })}
    </div>
  );
}

function Marker({ milestone }: { milestone: Milestone }) {
  return (
    <p className="marker">
      <span className="star" aria-hidden />
      <span className="serif">{milestone.title}</span>
      <span className="label">Milestone · {dayOf(milestone.date)}</span>
    </p>
  );
}

const SPREADS = ["lead-left", "lead-top", "lead-right", "tall"] as const;

function Week({ week, variant, milestones, onCard, onPhoto }: { week: TimelineWeek; variant: number; milestones: Milestone[]; onCard: (c: Postcard, label: string) => void; onPhoto: (m: Media) => void }) {
  const photos = week.photos;
  const lead = photos[0];
  const landscape = lead && lead.width > lead.height;
  let layout: string;
  let inSpread: number;
  if (photos.length === 1) {
    layout = `one ${landscape ? "land" : ""}`;
    inSpread = 1;
  } else if (photos.length === 2) {
    layout = `two ${variant % 2 ? "flip" : ""}`;
    inSpread = 2;
  } else {
    layout = SPREADS[variant % SPREADS.length];
    inSpread = 3;
  }
  const order = layout.startsWith("tall") && photos.length >= 3 ? [photos[1], photos[0], photos[2]] : layout.includes("flip") ? [photos[1], photos[0]] : photos.slice(0, inSpread);
  const rest = photos.slice(inSpread);
  const hidden = week.count - photos.length;
  const cards = week.edition?.postcards ?? [];
  const alt = (m: Media) => m.analysis?.description || m.note || (m.kind === "video" ? "Video" : "Photograph");

  return (
    <article className="week" aria-label={`${week.label}, ${week.range}`}>
      <div className="when">
        <span className="serif">{week.label}</span>
        <span className="tiny muted">{week.range}</span>
        <span className="tiny faint">{plural(week.count, "memory", "memories")}</span>
      </div>
      <div className="what">
        {milestones.map((ms) => (
          <Marker key={ms.id} milestone={ms} />
        ))}
        {week.edition?.weekNote && <blockquote className="pullquote">“{week.edition.weekNote}”</blockquote>}
        {photos.length > 0 && (
          <div className={`spread ${layout}`}>
            {order.map((m) => (
              <button key={m.id} className="photo-btn" onClick={() => onPhoto(m)} aria-label={alt(m)}>
                <Photo media={m} variant={m.id === lead.id ? "display" : "thumb"} alt="" style={focusStyle(m)} />
              </button>
            ))}
          </div>
        )}
        {rest.length > 0 && (
          <div className="rest">
            {rest.slice(0, 6).map((m) => (
              <button key={m.id} className="photo-btn" onClick={() => onPhoto(m)} aria-label={alt(m)}>
                <Photo media={m} alt="" style={focusStyle(m)} />
              </button>
            ))}
          </div>
        )}
        {hidden > 0 && (
          <p className="tiny faint">
            and {hidden} more in <Link to="/inbox">the inbox</Link>
          </p>
        )}
        {cards.length > 0 && (
          <div className="stack s">
            <span className="label">{cards.some((c) => c.status === "ordered") ? "Sent that week" : "This week's cards"}</span>
            <div className="sentcards">
              {cards.map((c) => (
                <button key={c.id} className="sentcard" onClick={() => onCard(c, week.label)}>
                  <span className={c.design.orientation === "portrait" ? "w-port" : "w-land"}>
                    <PostcardFace design={c.design} specId={c.specId} side="front" quality="thumb" />
                  </span>
                  <span className="tiny muted row wrap" style={{ gap: 6 }}>
                    {cardLine(c)}
                    <NotReal order={c.order} />
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </article>
  );
}

// ───────────────────────────── a card, opened ─────────────────────────────

function CardSheet({ card, label, onClose }: { card: Postcard; label: string; onClose: () => void }) {
  const me = useMe();
  const recipients = useRecipients();
  const recipient = recipients.data?.recipients.find((r) => r.id === card.recipientId);
  const providerLabel = me.data?.fulfillment.providers.find((p) => p.id === card.provider)?.label;
  const o = card.order;
  return (
    <Sheet title={`${label} · ${card.recipientName}`} onClose={onClose} wide>
      <div className="stack l" style={{ justifyItems: "center" }}>
        <div className="stage" style={{ width: "100%" }}>
          <PostcardFlip design={card.design} specId={card.specId} addressee={recipient?.addressee} address={recipient?.address} providerLabel={providerLabel} />
        </div>
        <p className="tiny faint">Tap the card to turn it over.</p>
        <dl className="kv" style={{ width: "100%", maxWidth: 560 }}>
          <dt>For</dt>
          <dd>
            {card.recipientName}
            {recipient ? ` · ${recipient.relationship || recipient.address.country}` : ""}
          </dd>
          <dt>Status</dt>
          <dd className="row wrap" style={{ gap: 8 }}>
            {o ? (
              <>
                <span>
                  {ORDER_WORDS[o.status]}
                  {o.status !== "delivered" && o.expectedDelivery ? ` · expected ${fmtDate(o.expectedDelivery)}` : ""}
                </span>
                <ModeTag mode={o.mode} />
              </>
            ) : card.status === "draft" ? (
              <Link to="/review">Waiting for your review</Link>
            ) : (
              <span style={{ textTransform: "capitalize" }}>{card.status}</span>
            )}
          </dd>
          {o?.submittedAt && (
            <>
              <dt>Sent</dt>
              <dd>
                {fmtDate(o.submittedAt, { day: "numeric", month: "long", year: "numeric" })}
                {o.providerOrderId ? <span className="faint num"> · {o.providerOrderId}</span> : null}
              </dd>
            </>
          )}
          <dt>Message</dt>
          <dd className="serif" style={{ fontSize: "1.12rem", lineHeight: 1.35 }}>
            {card.design.text.message}
          </dd>
        </dl>
        <div className="row wrap">
          <Link className="btn ghost" to={`/studio/${card.id}`}>
            Open in the studio
          </Link>
          <a className="btn ghost" href={`/api/postcards/${card.id}/export?kind=pdf`} download>
            Print-ready PDF
          </a>
        </div>
      </div>
    </Sheet>
  );
}

// ───────────────────────────── milestones ─────────────────────────────

function MilestonesView({ t }: { t: Timeline }) {
  const { data, error, isLoading, refetch } = useMilestones();
  const refresh = useRefresh();
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState("");
  const [titles, setTitles] = useState<Record<string, string>>({});
  if (isLoading) return <Loading lines={4} />;
  if (error || !data) return <ErrorNote error={error} retry={() => refetch()} />;
  const birth = t.subject?.birthDate ?? null;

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

  return (
    <div className="stack xl">
      {data.suggestions.length > 0 && (
        <section className="stack">
          <div className="stack s">
            <h2>Did this happen?</h2>
            <p className="muted" style={{ maxWidth: "58ch" }}>
              Something in these photographs looked like it might be a first. Afterglow only ever asks — nothing becomes a milestone, and nothing is written on a card, until you say so.
            </p>
          </div>
          <div>
            {data.suggestions.map((s) => {
              const fallback = s.question.replace(/\?+$/, "").trim();
              const title = titles[s.mediaId] ?? fallback;
              return (
                <div key={s.mediaId} className="asked">
                  <Photo media={{ id: s.mediaId, kind: "photo", sharing: "eligible" }} alt={`The photograph that prompted the question: ${s.question}`} />
                  <div className="stack">
                    <div className="stack s">
                      <span className="q">{s.question}</span>
                      <span className="label">{dayOf(s.date)}</span>
                    </div>
                    <Field label="If so, call it">
                      <input className="input" value={title} maxLength={80} onChange={(e) => setTitles({ ...titles, [s.mediaId]: e.target.value })} />
                    </Field>
                    <div className="row wrap">
                      <Busy
                        busy={busy === `yes-${s.mediaId}`}
                        className="btn small"
                        disabled={!title.trim()}
                        onClick={() => act(`yes-${s.mediaId}`, () => api("/milestones", { body: { title: title.trim(), date: s.date, mediaId: s.mediaId, source: "suggested" } }), "Added as a milestone.")}
                      >
                        Yes, that happened
                      </Busy>
                      <Busy busy={busy === `no-${s.mediaId}`} className="btn small ghost" onClick={() => act(`no-${s.mediaId}`, () => api("/milestones", { body: { title: fallback, date: s.date, mediaId: s.mediaId, source: "suggested", confirmed: false } }))}>
                        No
                      </Busy>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="stack">
        <div className="row between wrap">
          <h2>Milestones</h2>
          <button className="btn small ghost" onClick={() => setAdding(true)}>
            <Plus aria-hidden />
            Add a milestone
          </button>
        </div>
        {data.milestones.length === 0 ? (
          <p className="muted">None yet. Add the firsts you want remembered — a tooth, a word, a step. Confirmed milestones may be mentioned on that week's card.</p>
        ) : (
          <ul className="mlist">
            {data.milestones.map((ms) => (
              <li key={ms.id}>
                <span className="label date">{fmtDate(`${ms.date}T12:00:00Z`, { day: "numeric", month: "short", year: "numeric" })}</span>
                <span className="thumb">{ms.mediaId ? <Photo media={{ id: ms.mediaId, kind: "photo", sharing: "eligible" }} alt="" /> : <span className="photo" style={{ display: "block", aspectRatio: "1" }} aria-hidden />}</span>
                <span className="stack s title">
                  <span className="serif">{ms.title}</span>
                  <span className="small muted">
                    {birth ? ageLabel("en", birth, `${ms.date}T12:00:00Z`) : null}
                    {ms.note ? `${birth ? " · " : ""}“${ms.note}”` : ""}
                  </span>
                </span>
                <span className="act">
                  <Busy busy={busy === `rm-${ms.id}`} className="link quiet small" onClick={() => act(`rm-${ms.id}`, () => api(`/milestones/${ms.id}`, { method: "DELETE" }), "Removed.")} aria-label={`Remove the milestone ${ms.title}`}>
                    Remove
                  </Busy>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {adding && <AddMilestone onClose={() => setAdding(false)} />}
    </div>
  );
}

function AddMilestone({ onClose }: { onClose: () => void }) {
  const refresh = useRefresh();
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api("/milestones", { body: { title: title.trim(), date, note: note.trim() || null, source: "user" } });
      await refresh();
      toast("Milestone added.");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That could not be saved.");
      setBusy(false);
    }
  };
  return (
    <Sheet
      title="Add a milestone"
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <Busy busy={busy} className="btn" disabled={!title.trim() || !date} onClick={save}>
            Add it
          </Busy>
        </>
      }
    >
      <div className="stack">
        <Field label="What happened" error={error}>
          <input className="input" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="First tooth" autoFocus />
        </Field>
        <Field label="When">
          <input className="input" type="date" value={date} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="A note" hint="optional">
          <textarea className="textarea" style={{ minHeight: 76 }} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Sheet>
  );
}

// ───────────────────────────── every card sent ─────────────────────────────

function PostcardsView({ onCard }: { onCard: (c: Postcard, label: string) => void }) {
  const { data, error, isLoading, refetch } = useEditions();
  const groups = useMemo(() => {
    const by = new Map<string, { name: string; cards: { card: Postcard; edition: Edition }[] }>();
    for (const edition of data?.editions ?? []) {
      for (const card of edition.postcards) {
        if (card.status !== "ordered" && card.status !== "approved") continue;
        const g = by.get(card.recipientId) ?? { name: card.recipientName, cards: [] };
        g.cards.push({ card, edition });
        by.set(card.recipientId, g);
      }
    }
    return [...by.values()].sort((a, b) => b.cards.length - a.cards.length);
  }, [data]);
  if (isLoading) return <Loading lines={4} />;
  if (error) return <ErrorNote error={error} retry={() => refetch()} />;
  if (groups.length === 0) {
    return (
      <Empty icon={<BookHeart />} title="No postcards have been sent yet" action={<Link to="/review" className="btn">Go to this week</Link>}>
        Every card you approve is kept here exactly as it was printed, grouped by the person it went to.
      </Empty>
    );
  }
  return (
    <div className="stack xl">
      {groups.map((g) => (
        <section key={g.name} className="section">
          <header>
            <h2 className="display-m">{g.name}</h2>
            <span className="small muted">{plural(g.cards.length, "postcard")}</span>
          </header>
          <div className="cardwall">
            {g.cards.map(({ card, edition }) => (
              <button key={card.id} className="sentcard" onClick={() => onCard(card, edition.label)}>
                <span className={card.design.orientation === "portrait" ? "w-port" : "w-land"}>
                  <PostcardFace design={card.design} specId={card.specId} side="front" quality="thumb" />
                </span>
                <span className="tiny muted row wrap" style={{ gap: 6, justifyContent: "center" }}>
                  {edition.label} · {card.order ? ORDER_WORDS[card.order.status].toLowerCase() : card.status}
                  <NotReal order={card.order} />
                </span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
