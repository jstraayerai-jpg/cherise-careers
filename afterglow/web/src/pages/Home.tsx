import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Check, CircleAlert, ImagePlus, Info } from "lucide-react";
import { useOverview, type Overview } from "../api";
import { PostcardFace } from "../postcard";
import { ago, ErrorNote, fmtDate, Loading, ModeTag, money, Photo, plural, Steps, until } from "../ui";

function greeting(): string {
  const h = new Date().getHours();
  return h < 5 ? "Still up" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

/** One sentence that says what state the week is in — the heart of the page. */
function headline(o: Overview): { title: string; sub: string } {
  const e = o.edition;
  const who = o.child ?? "the family";
  if (o.schedule.paused) return { title: "Everything is paused.", sub: "No photographs are being collected for a card and nothing will be sent until you resume." };
  if (!e) return { title: `Ready when ${who} is.`, sub: o.counts.memories === 0 ? "Add a few photographs and Afterglow will take it from there." : `The first postcards will be prepared ${until(o.schedule.nextRunAt)}.` };
  const drafts = e.postcards.filter((p) => p.status === "draft");
  const names = e.postcards.map((p) => p.recipientName);
  const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
  if (e.status === "ready" && drafts.length) return { title: `${e.label}'s postcards are ready for you.`, sub: `${plural(drafts.length, "card")} for ${list}. A look takes about half a minute.` };
  if (e.status === "approved") return { title: "On their way to the printer.", sub: `You approved ${e.label.toLowerCase()}. ${list} will have something in the letterbox soon.` };
  if (e.status === "sent") return { title: "This week is taken care of.", sub: `${e.label}'s postcards are in the post to ${list}. Next week's arrive for review ${until(o.schedule.nextRunAt)}.` };
  if (e.status === "skipped") return { title: "You skipped this week.", sub: `Nothing was sent. Next week's cards arrive for review ${until(o.schedule.nextRunAt)}.` };
  if (e.status === "empty") return { title: "A quiet week.", sub: "There were no new photographs marked for sharing, so nothing is waiting. Add some and run the week again." };
  if (e.status === "failed") return { title: "This week's run stopped part-way.", sub: "Nothing was sent. It will be retried — or you can run it again from Automation." };
  return { title: "Choosing this week's moments…", sub: "Afterglow is looking through the week. This usually takes under a minute." };
}

export function Home() {
  const { data: o, error, isLoading, refetch } = useOverview();
  const navigate = useNavigate();
  if (isLoading) return <div className="page"><Loading lines={5} /></div>;
  if (error || !o) return <div className="page"><ErrorNote error={error} retry={() => refetch()} /></div>;

  const e = o.edition;
  const h = headline(o);
  const drafts = e?.postcards.filter((p) => p.status === "draft") ?? [];
  const hero = e?.postcards.find((p) => p.status === "draft") ?? e?.postcards[0];
  const total = drafts.reduce((s, p) => s + (p.estimate?.totalCents ?? 0), 0);
  const currency = drafts[0]?.estimate?.currency ?? "USD";
  const selected = e?.curation ? o.recent.filter((m) => e.curation!.selected.includes(m.id)) : [];

  return (
    <div className="page stack xl">
      <section className="home-hero">
        <div className="stack l">
          <div className="stack">
            <span className="label">
              {greeting()}
              {o.userName && o.userName !== "Guest" ? `, ${o.userName.split(" ")[0]}` : ""}
            </span>
            <h1 className="display-xl fade-in">{h.title}</h1>
            <p className="lede">{h.sub}</p>
          </div>
          <div className="row wrap">
            {e?.status === "ready" && drafts.length > 0 ? (
              <>
                <Link to="/review" className="btn big">
                  Review this week <ArrowRight aria-hidden />
                </Link>
                <span className="small muted">
                  About {money(total, currency, { cents: true })} {drafts[0]?.estimate && <ModeTag mode={drafts[0].estimate.mode} />}
                </span>
              </>
            ) : o.counts.memories === 0 ? (
              <Link to="/inbox" className="btn big">
                <ImagePlus aria-hidden /> Add photographs
              </Link>
            ) : e ? (
              <Link to="/review" className="btn ghost">
                See this week
              </Link>
            ) : null}
          </div>
        </div>
        {hero && (
          <button className={`hero-card ${hero.design.orientation}`} onClick={() => navigate("/review")} aria-label={`${hero.recipientName} · ${hero.design.text.kicker} — open this week's postcard`}>
            <PostcardFace design={hero.design} specId={hero.specId} side="front" lift />
            <span className="tiny faint">
              {hero.recipientName} · {hero.design.text.kicker}
            </span>
          </button>
        )}
      </section>

      {!e || (e.status === "empty" && o.counts.weeks === 0) ? (
        <section className="section" aria-label="Getting started">
          <header>
            <h2 className="display-s">Three things, once</h2>
            <span className="small muted">After this, Afterglow runs by itself.</span>
          </header>
          <ol className="firststeps">
            {[
              { done: o.counts.recipients > 0, to: "/recipients", title: "Add someone to send to", body: "A grandparent's name and address. You can add more people later." },
              { done: o.counts.eligible > 0, to: "/inbox", title: "Add a few photographs", body: "Pick five or six from this week and say they may go on postcards." },
              { done: false, to: "/review", title: "Prepare your first card", body: "Afterglow chooses, designs and writes. Nothing is posted until you approve — and until a printer is connected, nothing is posted at all." },
            ].map((s, i) => (
              <li key={s.to} className={s.done ? "done" : ""}>
                <span className="n" aria-hidden>
                  {s.done ? <Check size={15} /> : i + 1}
                </span>
                <span className="grow stack s">
                  <Link to={s.to} style={{ fontWeight: 600 }}>
                    {s.title}
                  </Link>
                  <span className="small muted">{s.body}</span>
                </span>
                {s.done && <span className="tag ok">Done</span>}
              </li>
            ))}
          </ol>
        </section>
      ) : (
        <section aria-label="Where this week stands" className="stack">
          <Steps stage={o.stage} />
        </section>
      )}

      {o.attention.length > 0 && (
        <section className="section" aria-label="Needs your attention">
          <header>
            <h2 className="display-s">Needs you</h2>
          </header>
          <div className="stack s">
            {o.attention.map((a, i) => (
              <Link key={i} to={a.link} className={`notice ${a.level === "error" ? "bad" : a.level === "warn" ? "warn" : ""}`} style={{ textDecoration: "none" }}>
                {a.level === "info" ? <Info aria-hidden /> : <CircleAlert aria-hidden />}
                <span className="grow">
                  <strong style={{ fontWeight: 600 }}>{a.title}.</strong> {a.body}
                </span>
                <ArrowRight aria-hidden />
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="figures" aria-label="So far">
        <div>
          <span className="figure num">{o.counts.memories}</span>
          <span className="label">Memories preserved</span>
        </div>
        <div>
          <span className="figure num">{o.counts.postcards}</span>
          <span className="label">Postcards sent</span>
        </div>
        <div>
          <span className="figure num">{o.counts.delivered}</span>
          <span className="label">Delivered</span>
        </div>
        <div>
          <span className="figure num">{until(o.schedule.nextRunAt).replace(/^in /, "")}</span>
          <span className="label">{o.schedule.paused ? "Paused" : "Until the next review"}</span>
        </div>
      </section>

      {selected.length > 0 && e && (
        <section className="section">
          <header>
            <h2 className="display-s">Chosen this week</h2>
            <Link to="/review" className="small">
              Why these?
            </Link>
          </header>
          <div className="chosen">
            {selected.slice(0, 3).map((m) => (
              <figure key={m.id}>
                <Photo media={m} variant="display" style={{ aspectRatio: "4/5" }} />
                <figcaption className="small muted">{e.curation?.ranked.find((r) => r.mediaId === m.id)?.headline ?? m.analysis?.description}</figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}

      <section className="section">
        <header>
          <h2 className="display-s">Lately</h2>
          <Link to="/inbox" className="small">
            Open the inbox
          </Link>
        </header>
        {o.recent.length === 0 ? (
          <p className="muted">Nothing here yet. Photographs appear as soon as they are added.</p>
        ) : (
          <div className="strip">
            {o.recent.map((m) => (
              <Link key={m.id} to="/inbox" aria-label={m.analysis?.description || "Open in the inbox"}>
                <Photo media={m} style={{ height: 168, width: Math.round(168 * Math.min(1.5, Math.max(0.66, m.width / Math.max(1, m.height)))) }} />
              </Link>
            ))}
          </div>
        )}
        <p className="tiny faint">
          {o.counts.lastImportAt ? `Last photograph arrived ${ago(o.counts.lastImportAt)}.` : "No photographs have arrived yet."} {o.counts.eligible} may be shared · {o.counts.held} on hold.
        </p>
      </section>

      <section className="split">
        <div className="section">
          <header>
            <h2 className="display-s">Coming up</h2>
            <Link to="/automation" className="small">
              Automation
            </Link>
          </header>
          {o.upcoming.length === 0 ? (
            <p className="muted">Nothing is scheduled while everything is paused.</p>
          ) : (
            <ul className="list" style={{ listStyle: "none", margin: 0, padding: 0 }}>
              {o.upcoming.map((u, i) => (
                <li key={i} className="row top">
                  <span className="label" style={{ minWidth: 92, paddingTop: 3 }}>
                    {fmtDate(u.at, { weekday: "short", day: "numeric", month: "short" })}
                  </span>
                  <span>{u.label}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="section">
          <header>
            <h2 className="display-s">Looking after things</h2>
          </header>
          <ul className="list" style={{ listStyle: "none", margin: 0, padding: 0 }}>
            <li className="row top">
              {o.counts.recipients ? <Check aria-hidden size={17} style={{ marginTop: 3, color: "var(--sage)" }} /> : <Info aria-hidden size={17} style={{ marginTop: 3, color: "var(--ink-3)" }} />}
              <span>
                {o.counts.recipients ? `${plural(o.counts.recipients, "recipient")} receiving postcards` : "No recipients yet"}
                <span className="small muted"> · {plural(o.counts.weeks, "week")} sent so far</span>
              </span>
            </li>
            <li className="row top">
              {o.ai.connected ? <Check aria-hidden size={17} style={{ marginTop: 3, color: "var(--sage)" }} /> : <Info aria-hidden size={17} style={{ marginTop: 3, color: "var(--ink-3)" }} />}
              <span>
                {o.ai.connected ? `Curated with ${o.ai.model}` : o.ai.provider === "demo" ? "Curated from demonstration fixtures" : "Curated without AI"}
                {o.ai.reason && <span className="small muted"> · {o.ai.reason}</span>}
              </span>
            </li>
          </ul>
        </div>
      </section>
    </div>
  );
}
