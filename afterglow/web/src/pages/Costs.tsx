/**
 * Costs: where the money goes, said plainly. Real spending and simulated placeholder
 * amounts are never added together — simulated cards cost nothing.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { Frequency } from "@shared/types";
import { FREQUENCIES } from "@shared/types";
import { countryName } from "@shared/address";
import { api, useCosts, useRefresh, type Costs } from "../api";
import { Busy, bytes, ErrorNote, fail, Loading, money, Segmented, toast } from "../ui";
import "../pages-people.css";

const FREQUENCY_WORDS: Record<Frequency, string> = { weekly: "Weekly", biweekly: "Every two weeks", monthly: "Monthly" };
const perYearOf = (f: Frequency) => FREQUENCIES.find((x) => x.id === f)?.perYear ?? 52;

const BASIS: Record<string, string> = {
  quote: "a live quote from the printer",
  "price-list": "the printer's published price list",
  simulated: "a placeholder — the simulated printer charges nothing",
};

export function CostsPage() {
  const { data: c, error, isLoading, refetch } = useCosts();
  if (isLoading) return <div className="page"><Loading lines={5} /></div>;
  if (error || !c) return <div className="page"><ErrorNote error={error} retry={() => refetch()} /></div>;
  const m = (n: number) => money(n, c.currency);
  const budgetUsed = c.budget.monthlyCents > 0 ? Math.min(1, c.budget.spentCents / c.budget.monthlyCents) : 0;
  const onlySimulated = c.recipients.length > 0 && c.recipients.every((r) => r.simulated || r.perCard == null);

  return (
    <div className="page stack xl">
      <header className="pagehead">
        <span className="label">Costs</span>
        <h1>What this costs</h1>
        <p className="lede">Printing, postage, a little AI and somewhere to keep the photographs. Nothing else, and nothing hidden.</p>
      </header>

      <section className="stack l" aria-label="This month">
        <div className="month">
          <div className="month-total">
            <span className="label">Spent this month</span>
            <span className="month-figure">{m(c.thisMonth.print + c.thisMonth.postage + c.thisMonth.ai)}</span>
            <span className="small muted">Real money only: printing, postage and AI.</span>
          </div>
          <dl className="month-parts">
            <div>
              <dt>Printing</dt>
              <dd>{m(c.thisMonth.print)}</dd>
            </div>
            <div>
              <dt>Postage</dt>
              <dd>{m(c.thisMonth.postage)}</dd>
            </div>
            <div>
              <dt>AI processing</dt>
              <dd>{m(c.thisMonth.ai)}</dd>
            </div>
            <div>
              <dt>Storage, est.</dt>
              <dd>{m(c.thisMonth.storage)}</dd>
            </div>
          </dl>
        </div>
        {c.thisMonth.simulated > 0 && (
          <p className="simulated-line">
            <span className="tag sim">Simulated · not spent</span>
            <span>
              <strong className="num">{m(c.thisMonth.simulated)}</strong> of placeholder prices this month, for cards that were approved but never printed or mailed. This is not money.
            </span>
          </p>
        )}
        <p className="small muted">
          Storage holds {bytes(c.storage.bytes)} and is an estimate, kept out of the total. {c.storage.note.replace(/^Estimated/, "It is priced")}
        </p>
      </section>

      <section className="section">
        <header>
          <h2 className="display-s">The last twelve months</h2>
          <span className="tiny faint">{c.currency}</span>
        </header>
        <MonthsChart costs={c} />
      </section>

      <section className="section">
        <header>
          <h2 className="display-s">By recipient</h2>
        </header>
        {c.recipients.length === 0 ? (
          <p className="muted">
            Nobody is receiving postcards yet. <Link to="/recipients">Add a recipient</Link> to see what each person costs.
          </p>
        ) : (
          <table className="ledger">
            <thead>
              <tr>
                <th scope="col">Person</th>
                <th scope="col">One card</th>
                <th scope="col" className="r">
                  Cards a year
                </th>
                <th scope="col" className="r">
                  A year
                </th>
              </tr>
            </thead>
            <tbody>
              {c.recipients.map((r) => (
                <tr key={r.id} className={r.status === "paused" ? "paused" : ""}>
                  <th scope="row">
                    <span className="serif ledger-name">{r.name}</span>
                    <span className="small muted">
                      {countryName(r.country)}
                      {r.status === "paused" ? " · paused" : ""}
                    </span>
                  </th>
                  <td data-label="One card">
                    {r.perCard == null ? (
                      <span className="muted">No price yet — it appears with their first card.</span>
                    ) : (
                      <>
                        <span className="num">{m(r.perCard)}</span> {r.simulated && <span className="tag sim">Simulated</span>}
                        <span className="small muted ledger-basis">From {BASIS[r.basis ?? "simulated"] ?? "an estimate"}.</span>
                      </>
                    )}
                  </td>
                  <td data-label="Cards a year" className="r num">
                    {r.status === "paused" ? "—" : r.perYear}
                  </td>
                  <td data-label="A year" className="r num">
                    {r.annual == null ? "—" : m(r.annual)}
                    {r.sentLive > 0 && <span className="small muted ledger-basis">{m(r.spentLive)} really spent so far</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="split">
        <div className="section">
          <header>
            <h2 className="display-s">A year at this pace</h2>
          </header>
          <p className="figure">{m(c.projection.total)}</p>
          <dl className="kv">
            <dt>Postcards</dt>
            <dd className="num">{m(c.projection.postcards)}</dd>
            <dt>AI processing</dt>
            <dd className="num">{m(c.projection.ai)}</dd>
            <dt>Storage</dt>
            <dd className="num">{m(c.projection.storage)}</dd>
          </dl>
          <p className="small muted">
            Postcards are each active person's price × cards a year. AI is the average of the last three months.
            {onlySimulated ? " Every price here is a simulated placeholder until a real printer is connected." : ""}
          </p>
        </div>
        <div className="section">
          <header>
            <h2 className="display-s">This month's limit</h2>
            <Link to="/automation" className="small">
              Change it
            </Link>
          </header>
          <p>
            <span className="figure">{money(c.budget.spentCents, c.budget.currency, { cents: true })}</span> <span className="muted">of {money(c.budget.monthlyCents, c.budget.currency, { cents: true })}</span>
          </p>
          <div className={`bar ${budgetUsed >= 0.9 ? "accent" : ""}`} role="progressbar" aria-label="Monthly spending limit used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(budgetUsed * 100)}>
            <i style={{ width: `${budgetUsed * 100}%` }} />
          </div>
          <p className="small muted">Real post stops when the limit is reached, and the card waits for you instead. Simulated cards never count towards it.</p>
        </div>
      </section>

      <Calculator costs={c} />

      <section className="stack s">
        <p className="small muted">AI typically costs a few cents a week: only small thumbnails are analysed, and each photograph is analysed once and never paid for again.</p>
        <p className="tiny faint">{c.fxNote}</p>
      </section>
    </div>
  );
}

// ───────────────────────────── the frequency calculator ─────────────────────────────

function Calculator({ costs: c }: { costs: Costs }) {
  const refresh = useRefresh();
  const [draft, setDraft] = useState<Record<string, Frequency>>({});
  const [busy, setBusy] = useState("");
  const m = (n: number) => money(n, c.currency);
  const signed = (n: number) => (Math.abs(n) < 0.005 ? "no change" : `${n > 0 ? "+" : "−"}${m(Math.abs(n))} a year`);

  const rows = c.recipients.map((r) => {
    const chosen = draft[r.id] ?? r.frequency;
    const counts = r.status === "active" && r.perCard != null;
    const now = counts ? r.perCard! * perYearOf(r.frequency) : 0;
    const then = counts ? r.perCard! * perYearOf(chosen) : 0;
    return { r, chosen, counts, now, then, changed: chosen !== r.frequency };
  });
  const totalNow = rows.reduce((s, x) => s + x.now, 0);
  const totalThen = rows.reduce((s, x) => s + x.then, 0);
  const anyChanged = rows.some((x) => x.changed);

  const apply = async (id: string, name: string, frequency: Frequency) => {
    setBusy(id);
    try {
      await api(`/recipients/${id}`, { method: "PATCH", body: { frequency } });
      await refresh(["costs"], ["recipients"], ["overview"]);
      setDraft((d) => {
        const { [id]: _done, ...rest } = d;
        return rest;
      });
      toast(`${name} now receives a card ${FREQUENCY_WORDS[frequency].toLowerCase()}.`);
    } catch (err) {
      fail(err);
    } finally {
      setBusy("");
    }
  };

  if (c.recipients.length === 0) return null;
  return (
    <section className="section" aria-label="Delivery frequency calculator">
      <header>
        <h2 className="display-s">What if they heard from you more — or less — often?</h2>
      </header>
      <p className="muted">Try a different rhythm for anyone. Nothing changes until you apply it.</p>
      <ul className="calc">
        {rows.map(({ r, chosen, counts, now, then, changed }) => (
          <li key={r.id}>
            <div className="stack s">
              <span className="serif ledger-name">{r.name}</span>
              <span className="small muted">
                {r.status === "paused" ? "Paused — not counted in the total" : r.perCard == null ? "No price yet — appears with their first card" : `${m(r.perCard)} a card`}
              </span>
            </div>
            <Segmented label={`How often ${r.name} receives a card`} value={chosen} onChange={(v) => setDraft((d) => ({ ...d, [r.id]: v }))} options={FREQUENCIES.map((f) => ({ id: f.id, label: FREQUENCY_WORDS[f.id] }))} />
            <div className="calc-result" aria-live="polite">
              <span className="num">{counts ? `${m(then)} a year` : "—"}</span>
              <span className="small muted">{changed ? (counts ? signed(then - now) : `${perYearOf(chosen)} cards a year`) : "as it is now"}</span>
            </div>
            <div className="calc-apply">
              {changed && (
                <Busy busy={busy === r.id} className="btn small" onClick={() => apply(r.id, r.name, chosen)}>
                  Apply
                </Busy>
              )}
            </div>
          </li>
        ))}
      </ul>
      <p className="calc-total" aria-live="polite">
        <span className="label">Postcards, a year</span>
        <span className="figure">{m(totalThen)}</span>
        <span className="muted">{anyChanged ? `${signed(totalThen - totalNow)} compared with today (${m(totalNow)})` : "at today's settings"}</span>
      </p>
    </section>
  );
}

// ───────────────────────────── twelve months, stacked ─────────────────────────────

// Validated with the dataviz palette checker against the paper surface (all pairs,
// light mode): terracotta is the app's accent; gold and blue are stepped until they pass.
const SERIES = [
  { key: "ai", label: "AI processing", color: "#c9a13f" },
  { key: "print", label: "Printing", color: "#2a7fa8" },
  { key: "postage", label: "Postage", color: "#b5654a" },
] as const;

/** The tooltip sits beside the hovered month, on whichever side has more room, so it never covers the bar. */
function tipSide(bandLeft: number, band: number, width: number): React.CSSProperties {
  const TIP = 196;
  const roomRight = width - (bandLeft + band);
  return roomRight >= bandLeft ? { left: Math.min(bandLeft + band + 8, Math.max(0, width - TIP)) } : { right: Math.min(width - bandLeft + 8, Math.max(0, width - TIP)) };
}

function niceStep(max: number): number {
  if (max <= 0) return 1;
  const rough = max / 3;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const unit = rough / pow;
  return (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 5 ? 5 : 10) * pow;
}

function MonthsChart({ costs: c }: { costs: Costs }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => setWidth(Math.max(280, Math.round(entries[0].contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const months = c.months;
  const hasSim = months.some((x) => x.simulated > 0.004);
  const hasReal = months.some((x) => x.ai + x.print + x.postage > 0.004);
  const max = Math.max(0, ...months.map((x) => Math.max(x.ai + x.print + x.postage, x.simulated)));
  const tick = (v: number, step: number) => {
    try {
      return new Intl.NumberFormat("en-GB", { style: "currency", currency: c.currency, maximumFractionDigits: step < 1 ? 2 : 0, minimumFractionDigits: step < 1 ? 2 : 0 }).format(v);
    } catch {
      return v.toFixed(step < 1 ? 2 : 0);
    }
  };
  const m = (n: number) => money(n, c.currency);

  const layout = useMemo(() => {
    const step = niceStep(max);
    const top = Math.max(step, Math.ceil(max / step) * step);
    const H = 232;
    const left = 46;
    const right = 6;
    const padTop = 18;
    const bottom = 30;
    const plotW = width - left - right;
    const plotH = H - padTop - bottom;
    const band = plotW / months.length;
    const pair = hasSim && hasReal;
    const barW = Math.max(6, Math.min(pair ? 16 : 24, band * (pair ? 0.3 : 0.46)));
    const y = (v: number) => padTop + plotH - (v / top) * plotH;
    const ticks: number[] = [];
    for (let v = 0; v <= top + step / 2; v += step) ticks.push(Number(v.toFixed(6)));
    return { step, top, H, left, right, padTop, bottom, plotW, plotH, band, barW, pair, y, ticks };
  }, [max, width, months.length, hasSim, hasReal]);

  if (!hasReal && !hasSim) return <p className="muted">Nothing has been spent yet. This fills in as cards are sent.</p>;

  const { H, left, plotH, padTop, band, barW, pair, y, ticks, step } = layout;
  const base = padTop + plotH;
  const everyOther = band < 34;
  const GAP = 2;

  /** A column segment with a rounded top (only the topmost segment gets the round). */
  const column = (x: number, yTop: number, h: number, round: boolean) => {
    const r = round ? Math.min(4, h, barW / 2) : 0;
    return `M${x} ${yTop + h}V${yTop + r}${r ? `Q${x} ${yTop} ${x + r} ${yTop}` : ""}H${x + barW - r}${r ? `Q${x + barW} ${yTop} ${x + barW} ${yTop + r}` : ""}V${yTop + h}Z`;
  };

  const lastIndex = months.length - 1;
  const hovered = hover != null ? months[hover] : null;

  return (
    <div className="chart" ref={wrap}>
      <ul className="chart-legend" aria-label="Legend">
        {hasReal &&
          SERIES.map((s) => (
            <li key={s.key}>
              <i style={{ background: s.color }} aria-hidden />
              {s.label}
            </li>
          ))}
        {hasSim && (
          <li>
            <i className="sim-stripes" aria-hidden />
            Simulated — not spent
          </li>
        )}
      </ul>

      <div className="chart-plot">
        <svg width={width} height={H} viewBox={`0 0 ${width} ${H}`} role="group" aria-label={`Costs for the last twelve months in ${c.currency}. A table follows the chart.`}>
          <defs>
            <pattern id="cost-sim" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
              <rect width="6" height="6" fill="#f7ebdf" />
              <rect width="3" height="6" fill="#e3c4ad" />
            </pattern>
          </defs>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={left} x2={width - layout.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? "var(--line-2)" : "var(--line)"} strokeWidth={1} />
              <text x={left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="chart-tick">
                {tick(t, step)}
              </text>
            </g>
          ))}
          {months.map((mo, i) => {
            const cx = left + band * i + band / 2;
            const realX = pair ? cx - barW - GAP / 2 : cx - barW / 2;
            const simX = pair ? cx + GAP / 2 : cx - barW / 2;
            const realTotal = mo.ai + mo.print + mo.postage;
            const parts = SERIES.map((s) => ({ ...s, value: mo[s.key] })).filter((p) => p.value > 0.004);
            let cursor = base;
            const label = `${mo.label}: ${SERIES.map((s) => `${s.label} ${m(mo[s.key])}`).join(", ")}${hasSim ? `, simulated ${m(mo.simulated)}` : ""}`;
            return (
              <g key={mo.key} tabIndex={0} role="img" aria-label={label} className="chart-month" onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover((h) => (h === i ? null : h))} onFocus={() => setHover(i)} onBlur={() => setHover((h) => (h === i ? null : h))}>
                <rect x={left + band * i} y={padTop - 8} width={band} height={plotH + 8} fill={hover === i ? "var(--paper-2)" : "transparent"} />
                {parts.map((p, j) => {
                  // every segment keeps a 2px surface gap from its neighbour; tiny amounts stay visible
                  const full = Math.max(2 + (j > 0 ? GAP : 0), ((p.value / layout.top) * plotH));
                  const h = Math.max(2, full - (j > 0 ? GAP : 0));
                  const yTop = cursor - full;
                  cursor = yTop;
                  return <path key={p.key} d={column(realX, yTop, h, j === parts.length - 1)} fill={p.color} />;
                })}
                {mo.simulated > 0.004 && <path d={column(simX, y(mo.simulated), Math.max(2, base - y(mo.simulated)), true)} fill="url(#cost-sim)" />}
                {i === lastIndex && realTotal > 0.004 && band >= 44 && (
                  <text x={realX + barW / 2} y={cursor - 6} textAnchor="middle" className="chart-value">
                    {m(realTotal)}
                  </text>
                )}
                {(!everyOther || (lastIndex - i) % 2 === 0) && (
                  <text x={cx} y={base + 19} textAnchor="middle" className={`chart-tick ${i === lastIndex ? "now" : ""}`}>
                    {mo.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        {hovered && hover != null && (
          <div className="chart-tip" style={tipSide(left + band * hover, band, width)} role="presentation">
            <span className="label">{hovered.label}</span>
            {SERIES.map((s) => (
              <span key={s.key} className="chart-tip-row">
                <i style={{ background: s.color }} aria-hidden />
                <strong className="num">{m(hovered[s.key])}</strong>
                <span>{s.label}</span>
              </span>
            ))}
            {hasSim && (
              <span className="chart-tip-row">
                <i className="sim-stripes" aria-hidden />
                <strong className="num">{m(hovered.simulated)}</strong>
                <span>Simulated</span>
              </span>
            )}
          </div>
        )}
      </div>

      <details className="chart-table">
        <summary>Show these months as a table</summary>
        <table className="ledger compact">
          <thead>
            <tr>
              <th scope="col">Month</th>
              {SERIES.map((s) => (
                <th key={s.key} scope="col" className="r">
                  {s.label}
                </th>
              ))}
              <th scope="col" className="r">
                Total spent
              </th>
              {hasSim && (
                <th scope="col" className="r">
                  Simulated (not spent)
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {months.map((mo) => (
              <tr key={mo.key}>
                <th scope="row">
                  {mo.label} {mo.key.slice(0, 4)}
                </th>
                {SERIES.map((s) => (
                  <td key={s.key} className="r num" data-label={s.label}>
                    {m(mo[s.key])}
                  </td>
                ))}
                <td className="r num" data-label="Total spent">
                  {m(mo.ai + mo.print + mo.postage)}
                </td>
                {hasSim && (
                  <td className="r num" data-label="Simulated (not spent)">
                    {m(mo.simulated)}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
