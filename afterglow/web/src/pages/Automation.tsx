/**
 * Delivery & automation. Everything Afterglow does on its own, said in plain words:
 * what is running, what is waiting, what went wrong and the one thing to do about it.
 */
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, CircleAlert, Pause, Play } from "lucide-react";
import type { Job, Order, PipelineStage } from "@shared/types";
import { PIPELINE_STAGES } from "@shared/types";
import { countryName } from "@shared/address";
import { api, ApiError, useAutomation, useRefresh, type Automation, type FulfillmentStatus } from "../api";
import { ago, Busy, ErrorNote, fail, Field, fmtDate, fmtDateTime, Loading, ModeTag, money, plural, Sheet, toast, Toggle, until } from "../ui";
import "../pages-workings.css";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const CURRENCIES = ["EUR", "USD", "GBP", "DKK"];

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
const IN_FLIGHT: Order["status"][] = ["pending", "submitting", "submitted", "in_production", "mailed", "in_transit"];

const SOURCE_WORDS: Record<string, string> = {
  upload: "uploaded here",
  companion: "from the Mac companion",
  shortcut: "from the iPhone Shortcut",
  api: "through the API",
  demo: "from the demonstration",
};

const JOB_WORDS: Record<Job["status"], { label: string; dot: string }> = {
  queued: { label: "Waiting its turn", dot: "" },
  running: { label: "Working", dot: "live" },
  succeeded: { label: "Done", dot: "ok" },
  failed: { label: "Stopped", dot: "bad" },
  cancelled: { label: "Cancelled", dot: "" },
};

const curatorName = (provider: string) => (provider === "anthropic" ? "AI" : provider === "demo" ? "demonstration fixtures (no AI)" : "no AI — your favourites, notes, variety and sharpness");

const pad = (n: number) => String(n).padStart(2, "0");

export function AutomationPage() {
  const { data, error, isLoading, refetch } = useAutomation();
  if (isLoading) return <div className="page"><Loading lines={5} /></div>;
  if (error || !data) return <div className="page"><ErrorNote error={error} retry={() => refetch()} /></div>;
  return <Body a={data} />;
}

function Body({ a }: { a: Automation }) {
  const trouble = a.orders.filter((o) => o.status === "failed" || o.status === "needs_attention").length + a.jobs.filter((j) => j.status === "failed").length;
  return (
    <div className="page">
      <header className="pagehead">
        <span className="label">Delivery &amp; automation</span>
        <h1 aria-live="polite">{a.paused ? "Everything is paused." : trouble ? "Running — but something needs you." : "Running on its own."}</h1>
        <p className="lede">
          {a.paused ? (
            "No weekly run will happen and no post will go out until you resume. Photographs that arrive are still kept safely."
          ) : (
            <>
              The next weekly run is <strong style={{ fontWeight: 600, color: "var(--ink)" }}>{a.schedule.nextLabel}</strong> ({a.schedule.timezone.replace(/_/g, " ")} time) — {until(a.schedule.nextRunAt)}.
            </>
          )}
        </p>
      </header>

      <PauseBox a={a} />

      <section className="setting" aria-labelledby="journey-h">
        <div className="about">
          <h2 id="journey-h">This week's journey</h2>
          <p className="small muted">Seven steps, the same every week. Each line is what is actually true right now.</p>
        </div>
        <div className="controls">
          <Journey a={a} />
          <PrepareNow a={a} />
        </div>
      </section>

      <section className="setting" aria-labelledby="orders-h">
        <div className="about">
          <h2 id="orders-h">Postcards</h2>
          <p className="small muted">Every card that has been approved: where it is, what it cost, and what to do if it got stuck.</p>
          <p className="tiny faint">A striped tag means nothing was really printed or mailed.</p>
        </div>
        <div className="controls">
          <Orders orders={a.orders} />
        </div>
      </section>

      <section className="setting" aria-labelledby="schedule-h">
        <div className="about">
          <h2 id="schedule-h">The weekly moment</h2>
          <p className="small muted">When Afterglow gathers the week, chooses the photographs and prepares the cards for you to look at. If the server was off at that moment, it catches up as soon as it is back — never twice.</p>
        </div>
        <div className="controls">
          <ScheduleForm a={a} />
        </div>
      </section>

      <section className="setting" aria-labelledby="money-h">
        <div className="about">
          <h2 id="money-h">Spending and sending</h2>
          <p className="small muted">Two guard rails. A monthly limit on real postage, and whether a card may ever leave without you looking at it first.</p>
        </div>
        <div className="controls">
          <Budget a={a} />
          <AutoSend a={a} />
        </div>
      </section>

      <section className="setting" aria-labelledby="printers-h">
        <div className="about">
          <h2 id="printers-h">Who prints what</h2>
          <p className="small muted">Which printer handles each country, and whether it is real.</p>
          <p className="small">
            <Link to="/settings#printing">Change printing in Settings</Link>
          </p>
        </div>
        <div className="controls">
          <Printers f={a.fulfillment} />
        </div>
      </section>

      <section className="setting" aria-labelledby="jobs-h">
        <div className="about">
          <h2 id="jobs-h">Behind the scenes</h2>
          <p className="small muted">The small tasks Afterglow runs for you. They retry by themselves a few times; one that gives up is shown here with a way to try again.</p>
        </div>
        <div className="controls">
          <Jobs jobs={a.jobs} />
        </div>
      </section>
    </div>
  );
}

// ───────────────────────────── pause ─────────────────────────────

function PauseBox({ a }: { a: Automation }) {
  const refresh = useRefresh();
  const [busy, setBusy] = useState(false);
  const flip = async () => {
    setBusy(true);
    try {
      const res = await api<{ paused: boolean; released: number }>("/automation/pause", { body: { paused: !a.paused } });
      await refresh();
      toast(res.paused ? "Paused. Nothing will be prepared or sent until you resume." : res.released ? `Resumed. ${plural(res.released, "waiting postcard")} went on to the printer.` : "Resumed. Afterglow is running again.");
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={`pausebox ${a.paused ? "paused" : ""}`} role="region" aria-label="Pause everything">
      <div className="stack s">
        <h2 className="display-s">{a.paused ? "Nothing is being prepared or sent." : "Need everything to stop?"}</h2>
        <p className="muted" style={{ maxWidth: "62ch" }}>
          {a.paused
            ? "The weekly run is skipped and every outgoing postcard is held — including ones you had already approved. Resume and anything that was waiting goes on its way."
            : "Pausing stops the weekly run and every outgoing postcard at once, including approved cards that have not yet reached the printer. Photographs keep arriving and stay in your archive. A card already at the printer cannot be called back from here."}
        </p>
      </div>
      <Busy busy={busy} className={`btn big ${a.paused ? "" : "ghost"}`} onClick={flip} aria-pressed={a.paused}>
        {!busy && (a.paused ? <Play aria-hidden /> : <Pause aria-hidden />)}
        {a.paused ? "Resume everything" : "Pause everything"}
      </Busy>
    </div>
  );
}

// ───────────────────────────── the seven steps ─────────────────────────────

type StepState = "done" | "now" | "todo" | "trouble";

function Journey({ a }: { a: Automation }) {
  const e = a.edition;
  const mine = e ? a.orders.filter((o) => o.weekKey === e.weekKey) : [];
  const stuck = mine.filter((o) => o.status === "failed" || o.status === "needs_attention");
  const moving = mine.filter((o) => IN_FLIGHT.includes(o.status));
  const delivered = mine.filter((o) => o.status === "delivered");

  let at: PipelineStage = "Collect";
  if (e) {
    at = ({ collecting: "Collect", curating: "Curate", ready: "Approve", approved: "Deliver", sent: "Deliver", skipped: "Preserve", empty: "Collect", failed: "Curate" } as const)[e.status];
    if (e.status === "sent" && mine.length > 0 && mine.every((o) => o.status === "delivered" || o.status === "cancelled")) at = "Preserve";
  }
  const atIndex = PIPELINE_STAGES.indexOf(at);

  const total = a.ingest.bySource.reduce((s, b) => s + b.n, 0);
  const sources = a.ingest.bySource
    .slice()
    .sort((x, y) => y.n - x.n)
    .map((b) => `${b.n} ${SOURCE_WORDS[b.source] ?? b.source}`)
    .join(", ");

  const lines: Record<PipelineStage, { line: ReactNode; trouble?: boolean; active?: boolean }> = {
    Capture: {
      line: total === 0 ? (
        <>
          Nothing has arrived yet. <Link to="/settings#photos">Connect your photographs</Link> or add a few in the <Link to="/inbox">inbox</Link>.
        </>
      ) : (
        `You take photographs as usual. The last one arrived ${ago(a.ingest.lastImportAt)}.`
      ),
    },
    Collect: {
      trouble: a.ingest.errors > 0,
      line: (
        <>
          {total === 0 ? "Waiting for the first photograph." : `${plural(total, "memory", "memories")} in the archive — ${sources}.`}
          {a.ingest.processing > 0 && ` ${plural(a.ingest.processing, "photograph")} still being prepared.`}
          {a.ingest.errors > 0 && (
            <>
              {" "}
              {plural(a.ingest.errors, "file")} could not be read — <Link to="/inbox?filter=errors">open the inbox</Link> to retry or remove {a.ingest.errors === 1 ? "it" : "them"}.
            </>
          )}
        </>
      ),
    },
    Curate: {
      trouble: e?.status === "failed",
      line: !e ? (
        "Waits for the weekly run."
      ) : e.status === "failed" ? (
        `This week's run stopped part-way${e.error ? `: ${e.error}` : "."} Nothing was sent. It retries by itself, or prepare the week again below.`
      ) : e.status === "collecting" || e.status === "curating" ? (
        "Looking through the week now…"
      ) : e.curated ? (
        `${e.label}: looked at ${plural(e.curated.considered, "photograph")}, ${e.curated.eligible} may be shared, chose ${e.curated.selected}. Chosen with ${curatorName(e.curated.provider)}.`
      ) : e.status === "empty" ? (
        `${e.label}: nobody was due a card, or there was nothing new to share.`
      ) : (
        "Waits for the weekly run."
      ),
    },
    Create: {
      line: !e || e.postcards === 0 ? "Cards are designed as soon as the photographs are chosen." : `${plural(e.postcards, "postcard")} designed and written for ${e.label.toLowerCase()}.`,
    },
    Approve: {
      line: !e ? (
        "You look before anything is printed."
      ) : e.status === "ready" ? (
        <>
          Waiting for you — <Link to="/review">review this week</Link>. It takes about half a minute.
        </>
      ) : e.status === "approved" || e.status === "sent" ? (
        "You approved this week."
      ) : e.status === "skipped" ? (
        "You skipped this week. Nothing was sent."
      ) : (
        "You look before anything is printed."
      ),
    },
    Deliver: {
      trouble: stuck.length > 0,
      active: mine.length > 0,
      line: mine.length === 0 ? (
        "Approved cards are printed and posted."
      ) : (
        [
          stuck.length ? `${plural(stuck.length, "card")} ${stuck.length === 1 ? "needs" : "need"} you — see Postcards below` : "",
          moving.length ? `${plural(moving.length, "card")} on the way` : "",
          delivered.length ? `${delivered.length} delivered` : "",
        ]
          .filter(Boolean)
          .join(" · ") + (mine.some((o) => o.mode !== "live") ? ` (${mine.every((o) => o.mode !== "live") ? "all" : "some"} simulated — not real post)` : "")
      ),
    },
    Preserve: {
      line: at === "Preserve" && e?.status !== "skipped" ? (
        <>
          This week's cards are kept in the <Link to="/timeline">timeline</Link>, exactly as they were sent.
        </>
      ) : (
        "Every sent card is kept in the timeline, exactly as it was printed."
      ),
    },
  };

  return (
    <ol className="journey" aria-label={`This week is at: ${at}`}>
      {PIPELINE_STAGES.map((name, i) => {
        const state: StepState = lines[name].trouble ? "trouble" : i < atIndex ? "done" : i === atIndex ? "now" : "todo";
        return (
          <li key={name} className={`${state} ${lines[name].active ? "active" : ""}`} aria-current={i === atIndex ? "step" : undefined}>
            <span className="mark" aria-hidden />
            <span className="name">{name}</span>
            <span className="line">{lines[name].line}</span>
          </li>
        );
      })}
    </ol>
  );
}

function PrepareNow({ a }: { a: Automation }) {
  const refresh = useRefresh();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [force, setForce] = useState(false);
  const exists = !!a.edition && a.edition.status !== "empty" && a.edition.status !== "failed";

  const run = async (startOver: boolean) => {
    setConfirm(false);
    setBusy(true);
    setProgress(null);
    try {
      const { jobId } = await api<{ jobId: string }>("/editions/run", { body: { force: startOver } });
      let done: Job | null = null;
      for (let i = 0; i < 240 && !done; i++) {
        await new Promise((r) => setTimeout(r, 900));
        const { job } = await api<{ job: Job }>(`/jobs/${jobId}`);
        setProgress(job.events[job.events.length - 1]?.message ?? null);
        if (job.status === "succeeded") done = job;
        if (job.status === "failed") throw new Error(job.lastError ?? "The run did not finish. Nothing was sent.");
      }
      await refresh();
      toast(done ? (done.events[done.events.length - 1]?.message ?? "The week is prepared.") : "Still working — this page will update when it is done.");
    } catch (err) {
      fail(err);
      await refresh();
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  return (
    <div className="stack s">
      <div className="row wrap">
        <Busy busy={busy} className="btn ghost" disabled={a.paused} onClick={() => (exists ? setConfirm(true) : void run(false))}>
          {busy ? (progress ?? "Looking through the week…") : "Prepare this week now"}
        </Busy>
        <span className="small muted" aria-live="polite">
          {a.paused ? "Resume first — nothing is prepared while everything is paused." : "You don't need to: it happens by itself at the weekly moment."}
        </span>
      </div>
      {confirm && a.edition && (
        <Sheet
          title={`${a.edition.label} has already been prepared`}
          onClose={() => setConfirm(false)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setConfirm(false)}>
                Leave it
              </button>
              <button className="btn" onClick={() => run(force)}>
                Prepare it again
              </button>
            </>
          }
        >
          <div className="stack">
            <p>Preparing again looks through the week afresh — useful after adding photographs or a note. Cards you have approved or sent are never touched, and nothing is printed without your approval.</p>
            <Toggle checked={force} onChange={setForce} title="Start over completely">
              Also replace drafts whose message you edited by hand. Leave this off to keep your edits.
            </Toggle>
          </div>
        </Sheet>
      )}
    </div>
  );
}

// ───────────────────────────── orders ─────────────────────────────

function Orders({ orders }: { orders: Order[] }) {
  const [all, setAll] = useState(false);
  if (orders.length === 0) return <p className="muted">No postcard has been approved yet. When one is, it appears here from printer to letterbox.</p>;
  const urgent = orders.filter((o) => o.status === "failed" || o.status === "needs_attention");
  const rest = orders.filter((o) => !urgent.includes(o));
  const shown = [...urgent, ...(all ? rest : rest.slice(0, Math.max(0, 6 - urgent.length)))];
  return (
    <div className="stack">
      <div className="list">
        {shown.map((o) => (
          <OrderEntry key={o.id} order={o} />
        ))}
      </div>
      {orders.length > shown.length && (
        <button className="link quiet small" onClick={() => setAll(true)} style={{ justifySelf: "start" }}>
          Show all {orders.length} postcards
        </button>
      )}
    </div>
  );
}

function OrderEntry({ order }: { order: Order }) {
  const refresh = useRefresh();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<"" | "retry" | "cancel">("");
  const [cancelling, setCancelling] = useState(false);
  const [mustConfirm, setMustConfirm] = useState<string | null>(null);
  const bad = order.status === "failed" || order.status === "needs_attention";
  const canCancel = ["pending", "needs_attention", "failed", "submitted"].includes(order.status);
  const week = order.weekKey ? `Week ${Number(order.weekKey.split("-W")[1])}` : "";

  const retry = async (confirmed: boolean) => {
    setBusy("retry");
    try {
      await api(`/orders/${order.id}/retry`, { body: confirmed ? { confirm: true } : {} });
      setMustConfirm(null);
      await refresh();
      toast(`Trying again — the card for ${order.recipientName} is back in the queue.`);
    } catch (err) {
      if (err instanceof ApiError && err.code === "confirm_required") setMustConfirm(err.message);
      else fail(err);
    } finally {
      setBusy("");
    }
  };
  const cancel = async () => {
    setBusy("cancel");
    try {
      await api(`/orders/${order.id}/cancel`, { method: "POST" });
      await refresh();
      toast(`Cancelled. The card for ${order.recipientName} will not be sent.`);
    } catch (err) {
      fail(err);
    } finally {
      setBusy("");
      setCancelling(false);
    }
  };

  return (
    <div className="entry">
      <div className="head">
        <span className={`dot ${order.status === "delivered" ? "ok" : bad ? "bad" : IN_FLIGHT.includes(order.status) ? "live" : ""}`} aria-hidden />
        <div className="stack s">
          <span className="title">
            {order.recipientName}
            {week && <span className="muted" style={{ fontWeight: 400 }}> · {week}</span>}
          </span>
          <span className="meta small">
            <span className={bad ? "error-text" : "muted"}>{ORDER_WORDS[order.status]}</span>
            <ModeTag mode={order.mode} />
            {order.expectedDelivery && !["delivered", "cancelled", "failed"].includes(order.status) && <span className="muted">expected {fmtDate(order.expectedDelivery)}</span>}
          </span>
        </div>
        <div className="aside stack s">
          <span className="num">{money(order.totalCents, order.currency, { cents: true })}</span>
          <span className="tiny faint">{ago(order.submittedAt ?? order.createdAt)}</span>
        </div>
      </div>
      <div className="more">
        {bad && (
          <div className="notice bad" role="alert">
            <CircleAlert aria-hidden />
            <span>{order.lastError ?? "This card could not be sent. Nothing was charged."}</span>
          </div>
        )}
        <div className="actions">
          {bad && (
            <Busy busy={busy === "retry"} className="btn small" onClick={() => retry(false)}>
              Try again
            </Busy>
          )}
          {canCancel &&
            (cancelling ? (
              <>
                <Busy busy={busy === "cancel"} className="btn small danger" onClick={cancel}>
                  Yes, cancel this card
                </Busy>
                <button className="btn small ghost" onClick={() => setCancelling(false)}>
                  Keep it
                </button>
              </>
            ) : (
              <button className="btn small ghost" onClick={() => setCancelling(true)}>
                Cancel this card
              </button>
            ))}
          <button className="link quiet small expander" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "Hide the history" : "History"} <ChevronDown aria-hidden />
          </button>
        </div>
        {open && (
          <ol className="log">
            {order.events.map((ev, i) => (
              <li key={i}>
                <time dateTime={ev.at}>{fmtDateTime(ev.at)}</time>
                <span>
                  {ORDER_WORDS[ev.status as Order["status"]] ?? ev.status}
                  {ev.note ? ` — ${ev.note}` : ""}
                </span>
              </li>
            ))}
            <li>
              <time>Printer</time>
              <span>
                {order.provider}
                {order.providerOrderId ? ` · reference ${order.providerOrderId}` : " · no reference yet"}
                {order.attempts > 1 ? ` · ${order.attempts} attempts` : ""}
              </span>
            </li>
          </ol>
        )}
      </div>
      {mustConfirm && (
        <Sheet
          title="Have you checked with the printer?"
          onClose={() => setMustConfirm(null)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setMustConfirm(null)}>
                Not yet
              </button>
              <Busy busy={busy === "retry"} className="btn accent" onClick={() => retry(true)}>
                I've checked — send it again
              </Busy>
            </>
          }
        >
          <div className="stack">
            <p>{mustConfirm}</p>
            <p className="muted">If the first attempt did arrive, sending again prints and posts a second card to {order.recipientName} and you are charged twice. Look for this week's card in the printer's own dashboard first.</p>
          </div>
        </Sheet>
      )}
    </div>
  );
}

// ───────────────────────────── schedule ─────────────────────────────

function ScheduleForm({ a }: { a: Automation }) {
  const refresh = useRefresh();
  const saved = { weekday: a.schedule.weekday, time: `${pad(a.schedule.hour)}:${pad(a.schedule.minute)}` };
  const [weekday, setWeekday] = useState(saved.weekday);
  const [time, setTime] = useState(saved.time);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setWeekday(a.schedule.weekday);
    setTime(`${pad(a.schedule.hour)}:${pad(a.schedule.minute)}`);
  }, [a.schedule.weekday, a.schedule.hour, a.schedule.minute]);
  const dirty = weekday !== saved.weekday || time !== saved.time;

  const save = async () => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(time);
    if (!m) return setError("Choose a time, for example 08:00.");
    setBusy(true);
    setError(null);
    try {
      await api("/settings", { method: "PATCH", body: { schedule: { weekday, hour: Number(m[1]), minute: Number(m[2]) } } });
      await refresh();
      toast(`The weekly moment is now ${WEEKDAYS[weekday - 1]}s at ${pad(Number(m[1]))}:${m[2]}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "That could not be saved.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <div className="schedule-form">
        <Field label="Day">
          <select className="select" value={weekday} onChange={(e) => setWeekday(Number(e.target.value))}>
            {WEEKDAYS.map((d, i) => (
              <option key={d} value={i + 1}>
                {d}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Time">
          <input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-invalid={!!error} />
        </Field>
      </div>
      <p className="small muted">
        In {a.schedule.timezone.replace(/_/g, " ")} time. <Link to="/settings#household">Change the time zone</Link>
      </p>
      {error && <p className="error-text" role="alert">{error}</p>}
      {dirty && (
        <div className="savebar">
          <Busy busy={busy} className="btn" onClick={save}>
            Save the weekly moment
          </Busy>
          <button className="link quiet" onClick={() => (setWeekday(saved.weekday), setTime(saved.time), setError(null))}>
            Undo
          </button>
        </div>
      )}
    </div>
  );
}

// ───────────────────────────── budget and automatic sending ─────────────────────────────

function Budget({ a }: { a: Automation }) {
  const refresh = useRefresh();
  const savedLimit = (a.budget.monthlyCents / 100).toFixed(2).replace(/\.00$/, "");
  const [limit, setLimit] = useState(savedLimit);
  const [currency, setCurrency] = useState(a.budget.currency);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setLimit(savedLimit);
    setCurrency(a.budget.currency);
  }, [savedLimit, a.budget.currency]);
  const dirty = limit !== savedLimit || currency !== a.budget.currency;
  const share = a.budget.monthlyCents > 0 ? Math.min(100, (a.budget.spentCents / a.budget.monthlyCents) * 100) : a.budget.spentCents > 0 ? 100 : 0;
  const left = a.budget.monthlyCents - a.budget.spentCents;

  const save = async () => {
    const value = Number(limit.replace(",", "."));
    if (!Number.isFinite(value) || value < 0) return setError("Enter an amount, for example 40.");
    if (value > 5000) return setError("The limit can be at most 5,000 a month.");
    setBusy(true);
    setError(null);
    try {
      await api("/settings", { method: "PATCH", body: { automation: { monthlyBudgetCents: Math.round(value * 100), budgetCurrency: currency } } });
      await refresh();
      toast(`Monthly limit set to ${money(value, currency)}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "That could not be saved.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sub">
      <h3>Monthly spending limit</h3>
      <div className="stack s">
        <div className="row between small">
          <span>
            <strong className="num" style={{ fontWeight: 600 }}>
              {money(a.budget.spentCents, a.budget.currency, { cents: true })}
            </strong>{" "}
            <span className="muted">of {money(a.budget.monthlyCents, a.budget.currency, { cents: true })} spent on real post this month</span>
          </span>
          <span className={`num ${left < 0 ? "error-text" : "muted"}`}>{left >= 0 ? `${money(left, a.budget.currency, { cents: true })} left` : "over the limit"}</span>
        </div>
        <div className={`bar ${share >= 90 ? "accent" : ""}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share)} aria-label="Share of this month's limit used">
          <i style={{ width: `${share}%` }} />
        </div>
      </div>
      <p className="small muted">A real postcard that would take the month past this amount is not sent. It waits here, marked “Waiting on you”, until you raise the limit or the month turns. Simulated and test cards cost nothing and never count.</p>
      <div className="budget-form">
        <Field label="Limit per month" error={error}>
          <input className="input num" inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} aria-invalid={!!error} />
        </Field>
        <Field label="Currency">
          <select className="select" value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {[...new Set([...CURRENCIES, a.budget.currency])].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>
      </div>
      {dirty && (
        <div className="savebar">
          <Busy busy={busy} className="btn" onClick={save}>
            Save the limit
          </Busy>
          <button className="link quiet" onClick={() => (setLimit(savedLimit), setCurrency(a.budget.currency), setError(null))}>
            Undo
          </button>
        </div>
      )}
    </div>
  );
}

function AutoSend({ a }: { a: Automation }) {
  const refresh = useRefresh();
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const demo = a.fulfillment.demo;
  const change = async (on: boolean) => {
    setBusy(true);
    setRefused(null);
    try {
      await api("/settings", { method: "PATCH", body: { automation: { autoSend: on } } });
      await refresh();
      toast(on ? "Automatic sending is on. Cards with nothing to question will go without waiting for you." : "Automatic sending is off. Every card waits for your approval.");
    } catch (err) {
      setRefused(err instanceof Error ? err.message : "That could not be changed.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="sub">
      <h3>Automatic sending</h3>
      <Toggle checked={a.autoSend} onChange={change} disabled={busy || demo} title="Send cards without waiting for me">
        Off unless you turn it on. While it is off, nothing is ever printed until you have approved it.
      </Toggle>
      {refused && (
        <div className="notice warn" role="alert">
          <CircleAlert aria-hidden />
          <span>
            {refused} <Link to="/settings#privacy">Open consent in Settings</Link>
          </span>
        </div>
      )}
      <p className="small muted">When on, a card is sent by itself only if all of these hold — otherwise it waits for you as usual:</p>
      <ul className="small muted" style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 4 }}>
        <li>the card has no warnings at all (nothing soft, nothing shortened, no fallback printer);</li>
        <li>it fits inside the monthly spending limit;</li>
        <li>
          parental consent is confirmed {a.consent ? <span className="tag ok">confirmed</span> : <><span className="tag warn">not yet</span> <Link to="/settings#privacy">confirm it</Link></>};
        </li>
        <li>nothing is paused.</li>
      </ul>
      <p className="small muted">Photographs on hold are never used either way, and you can pause everything at the top of this page at any time.</p>
      {demo && <p className="small faint">The demonstration never sends anything by itself.</p>}
    </div>
  );
}

// ───────────────────────────── printers ─────────────────────────────

function Printers({ f }: { f: FulfillmentStatus }) {
  if (f.demo) {
    return (
      <div className="stack">
        <div className="route">
          <span>Every country</span>
          <span className="row wrap small">
            Simulated printer <ModeTag mode="simulated" />
          </span>
        </div>
        <p className="small muted">The demonstration only ever uses the simulated printer. Nothing is printed, mailed or charged.</p>
      </div>
    );
  }
  const rows = ["US", "DK", "PT", "default"].map((cc) => {
    const wanted = f.routing[cc] ?? f.routing.default ?? "simulated";
    const provider = f.providers.find((p) => p.id === wanted);
    const abroadBlocked = wanted === "lob" && cc !== "US" && f.returnAddress?.address.country !== "US";
    return { cc, wanted, provider, abroadBlocked };
  });
  return (
    <div className="stack">
      <div className="list">
        {rows.map(({ cc, wanted, provider, abroadBlocked }) => {
          const usable = wanted === "simulated" || (provider?.ok && !abroadBlocked);
          return (
            <div className="route" key={cc}>
              <span>{cc === "default" ? "Everywhere else" : countryName(cc)}</span>
              <span className="stack s">
                <span className="row wrap small">
                  {provider?.label ?? wanted}
                  {wanted === "simulated" ? <ModeTag mode="simulated" /> : usable && provider ? <ModeTag mode={provider.mode} /> : <span className="tag warn">Not ready — simulated instead</span>}
                </span>
                {!usable && <span className="small muted">{provider && !provider.ok ? provider.reason : abroadBlocked ? "Lob needs a United States return address to mail abroad. Add one in Settings." : `${wanted} is not set up on this server.`}</span>}
              </span>
            </div>
          );
        })}
      </div>
      <p className="small muted">
        {f.liveOrdersAllowed ? "Real, paid orders are allowed on this server." : "Real, paid orders are switched off on this server, so nothing here can charge you."} A card whose printer is not ready is simulated and says so on the card.
      </p>
    </div>
  );
}

// ───────────────────────────── jobs ─────────────────────────────

function Jobs({ jobs }: { jobs: Job[] }) {
  const [all, setAll] = useState(false);
  const routine = (j: Job) => j.status === "succeeded" && (j.type === "order.poll" || j.type === "media.process");
  const quiet = jobs.filter(routine);
  const shown = all ? jobs : jobs.filter((j) => !routine(j)).slice(0, 8);
  if (jobs.length === 0) return <p className="muted">Nothing recent to show. Tasks appear here as photographs arrive and each week is prepared.</p>;
  return (
    <div className="stack">
      {shown.length === 0 ? (
        <p className="muted">Nothing but routine work lately, and all of it finished.</p>
      ) : (
        <div className="list">
          {shown.map((j) => (
            <JobEntry key={j.id} job={j} />
          ))}
        </div>
      )}
      {!all && jobs.length > shown.length && (
        <p className="small muted">
          {quiet.length > 0 && `${plural(quiet.length, "routine task")} (preparing photographs, checking on deliveries) finished without trouble. `}
          <button className="link quiet" onClick={() => setAll(true)}>
            Show everything
          </button>
        </p>
      )}
    </div>
  );
}

function JobEntry({ job }: { job: Job }) {
  const refresh = useRefresh();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const words = JOB_WORDS[job.status];
  const when = job.status === "queued" ? (Date.parse(job.runAt) > Date.now() + 5000 ? `tries again ${until(job.runAt)}` : "any moment") : ago(job.finishedAt ?? job.startedAt ?? job.createdAt);
  const waitingRetry = job.status === "queued" && job.attempts > 0;
  const retry = async () => {
    setBusy(true);
    try {
      await api(`/jobs/${job.id}/retry`, { method: "POST" });
      await refresh();
      toast("Trying again now.");
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="entry">
      <div className="head">
        <span className={`dot ${waitingRetry ? "warn" : words.dot}`} aria-hidden />
        <div className="stack s">
          <span className="title">{job.label}</span>
          <span className="meta small muted">
            <span className={job.status === "failed" ? "error-text" : ""}>{waitingRetry ? "Hit a snag — will try again by itself" : words.label}</span>
            {job.attempts > 1 && <span>attempt {job.attempts} of {job.maxAttempts}</span>}
          </span>
        </div>
        <span className="aside tiny faint">{when}</span>
      </div>
      {(job.status === "failed" || waitingRetry || job.events.length > 0) && (
        <div className="more">
          {(job.status === "failed" || waitingRetry) && job.lastError && (
            <div className={`notice ${job.status === "failed" ? "bad" : "warn"}`} role={job.status === "failed" ? "alert" : undefined}>
              <CircleAlert aria-hidden />
              <span>{job.lastError}</span>
            </div>
          )}
          <div className="actions">
            {job.status === "failed" && (
              <Busy busy={busy} className="btn small" onClick={retry}>
                Retry
              </Busy>
            )}
            {job.events.length > 0 && (
              <button className="link quiet small expander" aria-expanded={open} onClick={() => setOpen(!open)}>
                {open ? "Hide the details" : "Details"} <ChevronDown aria-hidden />
              </button>
            )}
          </div>
          {open && (
            <ol className="log">
              {job.events.map((ev, i) => (
                <li key={i} className={ev.level}>
                  <time dateTime={ev.at}>{fmtDateTime(ev.at)}</time>
                  <span>{ev.message}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}
