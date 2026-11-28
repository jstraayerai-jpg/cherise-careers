/**
 * The weekly review. Designed to take half a minute: look, turn the card over, approve.
 * Everything else — a different photograph, a reworded line — is one tap away.
 */
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeftRight, Check, ChevronDown, CircleAlert, Images, Mail, PenLine, RefreshCw, Shuffle, SkipForward, Undo2 } from "lucide-react";
import type { Edition, Job, Media, Order, Postcard, SelectionReason } from "@shared/types";
import { getTemplate } from "@shared/postcard/templates";
import { api, useEdition, useMe, useRecipients, useRefresh, type EditionBundle } from "../api";
import { PostcardFace, PostcardFlip } from "../postcard";
import { Busy, Empty, ErrorNote, fail, fmtDate, Loading, ModeTag, money, Photo, plural, Sheet, toast } from "../ui";

const ORDER_WORDS: Record<Order["status"], string> = {
  pending: "Waiting to be sent to the printer",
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

function usePrepare(onDone: () => void) {
  const [job, setJob] = useState<Job | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (force = false) => {
    setBusy(true);
    try {
      const { jobId } = await api<{ jobId: string }>("/editions/run", { body: { force } });
      for (let i = 0; i < 240; i++) {
        await new Promise((r) => setTimeout(r, 900));
        const res = await api<{ job: Job }>(`/jobs/${jobId}`);
        setJob(res.job);
        if (res.job.status === "succeeded") break;
        if (res.job.status === "failed") throw new Error(res.job.lastError ?? "The run did not finish.");
      }
      onDone();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
      setJob(null);
    }
  };
  return { run, busy, progress: job?.events[job.events.length - 1]?.message ?? null };
}

export function Review() {
  const { editionId } = useParams();
  const { data, error, isLoading, refetch } = useEdition(editionId ?? "current");
  const refresh = useRefresh();
  const prepare = usePrepare(() => void refresh());

  if (isLoading) return <div className="page"><Loading lines={5} /></div>;
  if (error || !data) return <div className="page"><ErrorNote error={error} retry={() => refetch()} /></div>;
  const e = data.edition;

  if (!e || e.status === "empty" || (e.postcards.length === 0 && e.status !== "curating" && e.status !== "collecting")) {
    return (
      <div className="page narrow">
        <Empty
          icon={<Mail />}
          title={e?.status === "empty" ? "Nothing to send this week" : "No postcard has been prepared yet"}
          action={
            <Busy busy={prepare.busy} className="btn" onClick={() => prepare.run()}>
              {prepare.busy ? (prepare.progress ?? "Looking through the week…") : "Prepare this week now"}
            </Busy>
          }
        >
          {e?.status === "empty"
            ? (e.curation?.summary ?? "There were no new photographs marked for sharing.") + " Mark a few in the inbox, then prepare the week again."
            : "Afterglow prepares the week's postcards on its own schedule. You can also ask for them now."}
        </Empty>
        {e?.error && <ErrorNote error={new Error(e.error)} />}
        <p className="small faint" style={{ textAlign: "center" }}>
          <Link to="/inbox">Open the inbox</Link>
        </p>
      </div>
    );
  }
  if (e.status === "collecting" || e.status === "curating") {
    return (
      <div className="page narrow">
        <Empty icon={<span className="spinner" />} title="Choosing this week's moments…">
          Looking at the week's photographs, setting duplicates aside and designing the cards. This page updates by itself.
        </Empty>
        <AutoRefresh />
      </div>
    );
  }
  return <ReviewBody bundle={data} prepare={prepare} />;
}

function AutoRefresh() {
  const refresh = useRefresh();
  useEffect(() => {
    const t = setInterval(() => void refresh(), 2500);
    return () => clearInterval(t);
  }, [refresh]);
  return null;
}

function ReviewBody({ bundle, prepare }: { bundle: EditionBundle; prepare: ReturnType<typeof usePrepare> }) {
  const e = bundle.edition!;
  const refresh = useRefresh();
  const me = useMe();
  const recipients = useRecipients();
  const [active, setActive] = useState(e.postcards.find((p) => p.status === "draft")?.id ?? e.postcards[0]?.id);
  const [side, setSide] = useState<"front" | "back">("front");
  const [sheet, setSheet] = useState<null | "message" | "photo" | "confirm" | "note">(null);
  const [busy, setBusy] = useState<string>("");
  const card = e.postcards.find((p) => p.id === active) ?? e.postcards[0];
  const recipient = recipients.data?.recipients.find((r) => r.id === card.recipientId);
  const drafts = e.postcards.filter((p) => p.status === "draft");
  const total = drafts.reduce((s, p) => s + (p.estimate?.totalCents ?? 0), 0);
  const currency = drafts[0]?.estimate?.currency ?? "USD";
  const anyLive = drafts.some((p) => p.estimate?.mode === "live");
  const providerLabel = me.data?.fulfillment.providers.find((p) => p.id === card.provider)?.label;
  const pending = e.postcards.some((p) => p.order && ["pending", "submitting", "submitted", "in_production", "mailed", "in_transit"].includes(p.order.status));
  const byId = useMemo(() => new Map(bundle.candidates.map((m) => [m.id, m])), [bundle.candidates]);
  const needed = getTemplate(card.design.templateId).photos;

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

  const approve = (ids: string[] | null) =>
    act("approve", async () => {
      const res = await api<{ approved: number; problems: { recipientName: string; message: string }[] }>(`/editions/${e.id}/approve`, { body: ids ? { recipientIds: ids } : {} });
      setSheet(null);
      if (res.problems.length) toast(`${res.problems[0].recipientName}: ${res.problems[0].message}`, { bad: true, ms: 9000 });
      else toast(res.approved === 1 ? "Approved. One postcard is on its way to the printer." : `Approved. ${res.approved} postcards are on their way to the printer.`);
    });

  const askApprove = (ids: string[] | null) => (anyLive ? setSheet("confirm") : void approve(ids));

  return (
    <div className="page review">
      {pending && <AutoRefresh />}
      <header className="pagehead">
        <span className="label">
          {e.label} · {fmtDate(e.periodStart, { day: "numeric", month: "short" })} – {fmtDate(new Date(Date.parse(e.periodEnd) - 1).toISOString(), { day: "numeric", month: "short" })}
        </span>
        <h1>{drafts.length ? "This week's postcards" : e.status === "skipped" ? "You skipped this week" : "This week is taken care of"}</h1>
        {e.curation && <p className="lede">{e.curation.summary}</p>}
      </header>

      <div className="chips" role="tablist" aria-label="Recipients">
        {e.postcards.map((p) => (
          <button key={p.id} role="tab" aria-selected={p.id === card.id} className="chip" aria-pressed={p.id === card.id} onClick={() => (setActive(p.id), setSide("front"))}>
            <span className={`dot ${p.status === "ordered" ? "ok" : p.status === "approved" ? "live" : p.status === "skipped" ? "" : "warn"}`} aria-hidden />
            {p.recipientName}
            <span className="count">{p.status === "draft" ? "to review" : p.status === "ordered" ? "sent" : p.status}</span>
          </button>
        ))}
      </div>

      <div className="review-grid">
        <div className="stack">
          <div className="stage">
            <PostcardFlip key={card.id} design={card.design} specId={card.specId} addressee={recipient?.addressee} address={recipient?.address} providerLabel={providerLabel} side={side} onSide={setSide} />
          </div>
          <div className="row between wrap">
            <button className="link quiet small" onClick={() => setSide(side === "front" ? "back" : "front")}>
              <ArrowLeftRight size={14} style={{ display: "inline", verticalAlign: -2, marginRight: 6 }} aria-hidden />
              Turn over — showing the {side}
            </button>
            <span className="small muted row">
              {card.estimate && (
                <>
                  {money(card.estimate.totalCents, card.estimate.currency, { cents: true })}
                  <ModeTag mode={card.estimate.mode} />
                </>
              )}
            </span>
          </div>
          {card.warnings.map((w) => (
            <div key={w} className="notice warn">
              <CircleAlert aria-hidden />
              <span>{w}</span>
            </div>
          ))}
          {card.order && <OrderLine order={card.order} />}
        </div>

        <div className="stack l">
          {card.status === "draft" ? (
            <div className="quick" role="group" aria-label="Change this card">
              <button onClick={() => setSheet("photo")}>
                <Images aria-hidden />
                Replace a photograph
              </button>
              <button onClick={() => setSheet("message")}>
                <PenLine aria-hidden />
                Edit the message
              </button>
              <Busy busy={busy === "shuffle"} onClick={() => act("shuffle", () => api(`/postcards/${card.id}/reshuffle`, { method: "POST" }))}>
                <Shuffle aria-hidden />
                Try another layout
              </Busy>
              <Busy
                busy={busy === "rewrite"}
                onClick={() =>
                  act("rewrite", async () => {
                    const res = await api<{ changed: boolean; note: string | null }>(`/postcards/${card.id}/rewrite`, { method: "POST" });
                    if (!res.changed) toast(res.note ?? "The message is already the best the writer has.", { ms: 7000 });
                    else setSide("back");
                  })
                }
              >
                <RefreshCw aria-hidden />
                Write it again
              </Busy>
            </div>
          ) : (
            <div className="notice ok">
              <Check aria-hidden />
              <span className="grow">{card.status === "skipped" ? "You chose not to send this card." : card.status === "approved" ? "Approved. It will go to the printer shortly." : "This card has gone to the printer and is kept in the timeline."}</span>
              {(card.status === "skipped" || (card.status === "approved" && (!card.order || ["pending", "needs_attention", "failed"].includes(card.order.status)))) && (
                <Busy busy={busy === "reopen"} className="link" onClick={() => act("reopen", () => api(`/postcards/${card.id}/status`, { body: { status: "draft" } }))}>
                  <Undo2 size={14} aria-hidden style={{ display: "inline", verticalAlign: -2, marginRight: 4 }} />
                  Reopen
                </Busy>
              )}
            </div>
          )}

          <section className="section">
            <header>
              <h2 className="display-s">Why these photographs</h2>
              <span className="tiny faint">{e.curation?.provider === "anthropic" ? e.curation.model : e.curation?.provider === "demo" ? "demonstration fixtures" : "no AI"}</span>
            </header>
            <div className="stack">
              {card.design.photos.slice(0, needed).map((p) => (
                <Why key={p.mediaId} media={byId.get(p.mediaId)} reason={e.curation?.ranked.find((r) => r.mediaId === p.mediaId)} />
              ))}
            </div>
            {e.curation?.notes.map((n) => (
              <p key={n} className="small muted">
                {n}
              </p>
            ))}
          </section>

          <section className="stack s">
            <span className="label">A note about the week</span>
            <button className="note-btn" onClick={() => setSheet("note")}>
              {e.weekNote ? <span className="serif" style={{ fontSize: "1.15rem" }}>“{e.weekNote}”</span> : <span className="muted">Anything you'd like the card to mention? Your own words are the only extra facts the writer may use.</span>}
            </button>
          </section>

          <div className="row wrap small">
            <Link to={`/studio/${card.id}`}>Open in the studio</Link>
            <span className="faint">·</span>
            {card.status === "draft" && (
              <>
                <Busy busy={busy === "one"} className="link" onClick={() => askApprove([card.recipientId])}>
                  Approve only {card.recipientName}
                </Busy>
                <span className="faint">·</span>
                <Busy busy={busy === "skipone"} className="link quiet" onClick={() => act("skipone", () => api(`/postcards/${card.id}/status`, { body: { status: "skipped" } }), `No card for ${card.recipientName} this week.`)}>
                  Skip {card.recipientName}
                </Busy>
              </>
            )}
            {drafts.length > 0 && (
              <Busy busy={prepare.busy} className="link quiet" onClick={() => prepare.run(true)}>
                {prepare.busy ? "Starting over…" : "Start the week over"}
              </Busy>
            )}
          </div>
        </div>
      </div>

      {drafts.length > 0 && (
        <div className="actionbar">
          <Busy busy={busy === "approve"} className="btn big" onClick={() => askApprove(null)}>
            <Check aria-hidden />
            {drafts.length === 1 ? `Approve and send to ${drafts[0].recipientName}` : `Approve and send all ${drafts.length}`}
          </Busy>
          <div className="actionbar-meta">
            <span className="small muted">
              About {money(total, currency, { cents: true })} {anyLive ? "· real post" : "· nothing is charged"}
            </span>
            <Busy busy={busy === "skip"} className="btn ghost small" onClick={() => act("skip", () => api(`/editions/${e.id}/skip`, { method: "POST" }), "Skipped. Nothing will be sent this week.")}>
              <SkipForward aria-hidden />
              Skip this week
            </Busy>
          </div>
        </div>
      )}

      {sheet === "message" && <MessageSheet card={card} onClose={() => setSheet(null)} />}
      {sheet === "photo" && <PhotoSheet card={card} candidates={bundle.candidates} edition={e} onClose={() => setSheet(null)} />}
      {sheet === "note" && <NoteSheet edition={e} onClose={() => setSheet(null)} />}
      {sheet === "confirm" && (
        <Sheet
          title="Send real post?"
          onClose={() => setSheet(null)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setSheet(null)}>
                Not yet
              </button>
              <Busy busy={busy === "approve"} className="btn accent" onClick={() => approve(null)}>
                Print and mail {plural(drafts.length, "postcard")}
              </Busy>
            </>
          }
        >
          <div className="stack">
            <p>These will be printed and put in the post. Your card on file with the printer is charged.</p>
            <ul className="list framed" style={{ listStyle: "none", margin: 0, padding: 0 }}>
              {drafts.map((p) => (
                <li key={p.id} className="row between">
                  <span>{p.recipientName}</span>
                  <span className="row small">
                    {p.estimate && money(p.estimate.totalCents, p.estimate.currency, { cents: true })} {p.estimate && <ModeTag mode={p.estimate.mode} />}
                  </span>
                </li>
              ))}
            </ul>
            <p className="small muted">Estimated total {money(total, currency, { cents: true })}. A card can be cancelled only for a few minutes after it is sent to the printer.</p>
          </div>
        </Sheet>
      )}
    </div>
  );
}

function OrderLine({ order }: { order: Order }) {
  const bad = order.status === "failed" || order.status === "needs_attention";
  return (
    <div className={`notice ${bad ? "bad" : ""}`}>
      <span className={`dot ${order.status === "delivered" ? "ok" : bad ? "bad" : "live"}`} style={{ marginTop: 8 }} aria-hidden />
      <span className="grow stack s">
        <span>
          <strong style={{ fontWeight: 600 }}>{ORDER_WORDS[order.status]}</strong>
          {order.expectedDelivery && ` · expected ${fmtDate(order.expectedDelivery)}`}
        </span>
        {order.lastError && <span className="small">{order.lastError}</span>}
        <span className="tiny row">
          <ModeTag mode={order.mode} /> {order.providerOrderId && <span className="num">{order.providerOrderId}</span>}
          {bad && <Link to="/automation">Sort it out</Link>}
        </span>
      </span>
    </div>
  );
}

function Why({ media, reason }: { media?: Media; reason?: SelectionReason }) {
  const [open, setOpen] = useState(false);
  if (!media) return null;
  return (
    <div className="why">
      <Photo media={media} style={{ width: 64, height: 64, flex: "none" }} />
      <div className="grow stack s">
        <span>{reason?.headline ?? "You chose this one yourself."}</span>
        {media.analysis?.description && <span className="small muted">{media.analysis.description}</span>}
        {media.note && <span className="small serif italic">“{media.note}”</span>}
        {reason && (
          <>
            <button className="link quiet tiny" aria-expanded={open} onClick={() => setOpen(!open)} style={{ justifySelf: "start" }}>
              {open ? "Hide the reasoning" : "Show the reasoning"} <ChevronDown size={12} style={{ display: "inline", verticalAlign: -2, transform: open ? "rotate(180deg)" : "" }} aria-hidden />
            </button>
            {open && (
              <dl className="factors">
                {reason.factors.map((f) => (
                  <div key={f.key}>
                    <dt>
                      {f.label}
                      {f.detail && <span className="faint"> · {f.detail}</span>}
                    </dt>
                    <dd>
                      <span className="bar" aria-hidden>
                        <i style={{ width: `${Math.round(f.value * 100)}%` }} />
                      </span>
                      <span className="tiny num faint">+{f.contribution.toFixed(2)}</span>
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function MessageSheet({ card, onClose }: { card: Postcard; onClose: () => void }) {
  const refresh = useRefresh();
  const [text, setText] = useState(card.design.text);
  const [busy, setBusy] = useState(false);
  const design = useMemo(() => ({ ...card.design, text }), [card.design, text]);
  const save = async () => {
    setBusy(true);
    try {
      await api(`/postcards/${card.id}/design`, { method: "PUT", body: design });
      await refresh();
      onClose();
      toast("Message saved.");
    } catch (err) {
      fail(err);
      setBusy(false);
    }
  };
  return (
    <Sheet
      title={`Message for ${card.recipientName}`}
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <Busy busy={busy} className="btn" onClick={save}>
            Save message
          </Busy>
        </>
      }
    >
      <div className="split" style={{ gap: 24 }}>
        <div className="stack">
          <label className="field">
            <span>Greeting</span>
            <input className="input" value={text.greeting} maxLength={80} onChange={(e) => setText({ ...text, greeting: e.target.value })} />
          </label>
          <label className="field">
            <span>
              Message <span className="hint">· {text.message.trim().split(/\s+/).filter(Boolean).length} words</span>
            </span>
            <textarea className="textarea letter" value={text.message} maxLength={700} onChange={(e) => setText({ ...text, message: e.target.value })} autoFocus />
          </label>
          <label className="field">
            <span>Sign-off</span>
            <input className="input" value={text.signoff} maxLength={80} onChange={(e) => setText({ ...text, signoff: e.target.value })} />
          </label>
          <label className="field">
            <span>
              Caption on the front <span className="hint">· optional</span>
            </span>
            <input className="input" value={text.caption} maxLength={120} onChange={(e) => setText({ ...text, caption: e.target.value })} />
          </label>
        </div>
        <div className="stack s">
          <span className="label">As it will print</span>
          <PostcardFace design={design} specId={card.specId} side="back" />
        </div>
      </div>
    </Sheet>
  );
}

function PhotoSheet({ card, candidates, edition, onClose }: { card: Postcard; candidates: Media[]; edition: Edition; onClose: () => void }) {
  const refresh = useRefresh();
  const needed = getTemplate(card.design.templateId).photos;
  const [slot, setSlot] = useState(0);
  const [busy, setBusy] = useState("");
  const onCard = card.design.photos.slice(0, needed).map((p) => p.mediaId);
  const rank = new Map(edition.curation?.ranked.map((r, i) => [r.mediaId, i]) ?? []);
  const options = candidates
    .filter((m) => m.sharing === "eligible" && m.kind === "photo" && !m.blockedRecipientIds.includes(card.recipientId))
    .sort((a, b) => (rank.get(a.id) ?? 999) - (rank.get(b.id) ?? 999));
  const choose = async (mediaId: string) => {
    setBusy(mediaId);
    try {
      await api(`/postcards/${card.id}/replace-photo`, { body: { slot, mediaId } });
      await refresh();
      onClose();
    } catch (err) {
      fail(err);
      setBusy("");
    }
  };
  return (
    <Sheet title="Replace a photograph" onClose={onClose} wide>
      <div className="stack l">
        {needed > 1 && (
          <div className="stack s">
            <span className="label">Which one?</span>
            <div className="row">
              {onCard.map((id, i) => {
                const m = candidates.find((c) => c.id === id);
                return (
                  <button key={id} className="photo-btn" style={{ width: 84 }} aria-pressed={slot === i} onClick={() => setSlot(i)} aria-label={`Photograph ${i + 1}`}>
                    {m && <Photo media={m} className={slot === i ? "selected" : ""} style={{ aspectRatio: "1" }} />}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        <div className="stack s">
          <span className="label">Put this one there instead</span>
          {options.length <= needed ? (
            <p className="muted">There are no other shareable photographs from this week. Mark more as shareable in the inbox.</p>
          ) : (
            <div className="mosaic">
              {options.map((m) => (
                <button key={m.id} className="photo-btn" disabled={!!busy || onCard[slot] === m.id} onClick={() => choose(m.id)} aria-label={m.analysis?.description || "Photograph"}>
                  <Photo media={m} className={onCard[slot] === m.id ? "selected" : ""}>
                    {onCard.includes(m.id) && <span className="badge">On the card</span>}
                    {busy === m.id && <span className="badge">Placing…</span>}
                  </Photo>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </Sheet>
  );
}

function NoteSheet({ edition, onClose }: { edition: Edition; onClose: () => void }) {
  const refresh = useRefresh();
  const [note, setNote] = useState(edition.weekNote ?? "");
  const [busy, setBusy] = useState(false);
  const save = async (rewrite: boolean) => {
    setBusy(true);
    try {
      await api(`/editions/${edition.id}`, { method: "PATCH", body: { weekNote: note.trim() || null } });
      if (rewrite) for (const p of edition.postcards.filter((c) => c.status === "draft")) await api(`/postcards/${p.id}/rewrite`, { method: "POST" });
      await refresh();
      onClose();
      toast(rewrite ? "Saved, and the messages were written again." : "Note saved.");
    } catch (err) {
      fail(err);
      setBusy(false);
    }
  };
  return (
    <Sheet
      title="A note about the week"
      onClose={onClose}
      footer={
        <>
          <Busy busy={busy} className="btn ghost" onClick={() => save(false)}>
            Save
          </Busy>
          <Busy busy={busy} className="btn" onClick={() => save(true)}>
            Save and rewrite the messages
          </Busy>
        </>
      }
    >
      <div className="stack">
        <p className="muted">A sentence or two in your own words — a first, a visit, a funny moment. The writer may use it; it will not invent anything beyond it.</p>
        <textarea className="textarea letter" value={note} maxLength={600} onChange={(e) => setNote(e.target.value)} placeholder="He tried avocado and was unimpressed." autoFocus />
      </div>
    </Sheet>
  );
}
