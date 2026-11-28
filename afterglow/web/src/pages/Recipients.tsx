/**
 * Recipients: the people who find a postcard in their letterbox.
 * A calm list, one sheet to add or change someone, and each person's delivery history.
 */
import { useMemo, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Plus, Users } from "lucide-react";
import type { Frequency, Language, Order, PostcardDesign, Recipient, Tone } from "@shared/types";
import { FREQUENCIES, LANGUAGES, TONES } from "@shared/types";
import { COUNTRIES, countryName, formatAddress, validateAddress } from "@shared/address";
import { defaultGreeting, defaultSignoff, weekLabel } from "@shared/i18n";
import { PRINT_SPECS } from "@shared/postcard/specs";
import { api, useMe, useRecipients, useRefresh, type Me } from "../api";
import { PostcardFace } from "../postcard";
import { Busy, Empty, ErrorNote, fail, Field, fmtDate, Loading, ModeTag, money, plural, Segmented, Sheet, toast, Toggle } from "../ui";
import "../pages-people.css";

const FREQUENCY_WORDS: Record<Frequency, string> = { weekly: "Every week", biweekly: "Every two weeks", monthly: "Once a month" };
const SHORT: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" };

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

const SAMPLE: Record<Language, (name: string) => string> = {
  en: (n) => `This is where the week's few lines will go — written for ${n}, in English.`,
  da: (n) => `Her kommer ugens par linjer – skrevet til ${n}, på dansk.`,
  pt: (n) => `Aqui ficam as poucas linhas da semana — escritas para ${n}, em português.`,
};

/** The printer a card to this country would use right now (mirrors the server's routing). */
function routedProvider(me: Me | undefined, country: string): string {
  if (!me || me.household.isDemo) return "simulated";
  const routing = me.fulfillment.routing;
  const wanted = routing[country] ?? routing.default ?? "simulated";
  if (wanted === "simulated") return "simulated";
  const provider = me.fulfillment.providers.find((p) => p.id === wanted);
  if (!provider?.configured || !provider.ok) return "simulated";
  if (wanted === "lob" && country !== "US" && me.fulfillment.returnAddress?.address.country !== "US") return "simulated";
  return wanted;
}

function isoWeek(d = new Date()): number {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  return Math.ceil(((t.getTime() - Date.UTC(t.getUTCFullYear(), 0, 1)) / 86400e3 + 1) / 7);
}

const useOrders = () => useQuery({ queryKey: ["orders"], queryFn: () => api<{ orders: Order[] }>("/orders") });

export function Recipients() {
  const { data, error, isLoading, refetch } = useRecipients();
  const me = useMe();
  const orders = useOrders();
  const [sheet, setSheet] = useState<Recipient | "new" | null>(null);

  if (isLoading) return <div className="page"><Loading lines={5} /></div>;
  if (error || !data) return <div className="page"><ErrorNote error={error} retry={() => refetch()} /></div>;
  const people = data.recipients;
  const child = me.data?.subject?.name ?? null;
  const active = people.filter((r) => r.status === "active").length;

  return (
    <div className="page">
      <header className="pagehead">
        <span className="label">Recipients</span>
        <div className="row between wrap">
          <h1>{people.length === 0 ? "Who should hear from you?" : "The people who hear from you"}</h1>
          {people.length > 0 && (
            <button className="btn" onClick={() => setSheet("new")}>
              <Plus aria-hidden />
              Add someone
            </button>
          )}
        </div>
        {people.length > 0 && (
          <p className="lede">
            {active === people.length ? `${plural(people.length, "person", "people")} receiving postcards` : `${active} of ${plural(people.length, "person", "people")} receiving postcards`}
            {child ? ` from ${child}` : ""}. Each gets their own card, in their own language, at their own pace.
          </p>
        )}
      </header>

      {people.length === 0 ? (
        <Empty
          icon={<Users />}
          title="Nobody yet"
          action={
            <button className="btn" onClick={() => setSheet("new")}>
              <Plus aria-hidden />
              Add the first person
            </button>
          }
        >
          Add a grandparent, an aunt, a godparent — anyone with a letterbox. Afterglow writes to each of them in their own language and keeps track of who has received what.
        </Empty>
      ) : (
        <ul className="people">
          {people.map((r) => (
            <Person key={r.id} recipient={r} orders={orders.data?.orders.filter((o) => o.recipientId === r.id) ?? []} ordersLoading={orders.isLoading} onEdit={() => setSheet(r)} />
          ))}
        </ul>
      )}

      {sheet && <RecipientSheet recipient={sheet === "new" ? null : sheet} me={me.data} child={child} onClose={() => setSheet(null)} />}
    </div>
  );
}

function Person({ recipient: r, orders, ordersLoading, onEdit }: { recipient: Recipient; orders: Order[]; ordersLoading: boolean; onEdit: () => void }) {
  const refresh = useRefresh();
  const [status, setStatus] = useState(r.status);
  const [open, setOpen] = useState(false);
  const paused = status === "paused";
  const language = LANGUAGES.find((l) => l.id === r.language)?.native ?? r.language;
  const tone = TONES.find((t) => t.id === r.tone)?.label ?? r.tone;
  const sent = r.stats?.sent ?? 0;

  const toggle = async (on: boolean) => {
    const next = on ? "active" : "paused";
    setStatus(next); // the switch answers at once; the server confirms
    try {
      await api(`/recipients/${r.id}`, { method: "PATCH", body: { status: next } });
      await refresh(["recipients"], ["overview"], ["costs"]);
      toast(on ? `${r.name} will receive postcards again.` : `Paused. ${r.name} will not receive postcards until you switch this back on.`);
    } catch (err) {
      setStatus(r.status);
      fail(err);
    }
  };

  return (
    <li className={`person ${paused ? "paused" : ""}`}>
      <div className="person-main">
        <div className="stack s">
          <h2 className="display-m">{r.name}</h2>
          <p className="muted">
            {[r.relationship, `${r.address.city}, ${countryName(r.address.country)}`].filter(Boolean).join(" · ")}
          </p>
          <p className="small muted">
            {language} · {FREQUENCY_WORDS[r.frequency]} · {tone} tone
          </p>
        </div>

        <div className="stack s">
          <span className="label">As printed</span>
          <address className="person-address">
            {formatAddress(r.addressee, r.address).map((line, i) => (
              <span key={i}>{line}</span>
            ))}
          </address>
        </div>

        <div className="stack s">
          <span className="label">Postcards</span>
          <p>
            <span className="serif person-count">{sent}</span> <span className="muted">{sent === 1 ? "card so far" : "cards so far"}</span>
          </p>
          <p className="small muted">
            {r.stats?.lastSentAt ? `Last: week ending ${fmtDate(r.stats.lastSentAt, SHORT)}` : "Nothing sent yet"}
            <br />
            {paused ? "Paused — nothing is due" : r.stats?.nextDue ? `Next due ${fmtDate(r.stats.nextDue, SHORT)}` : "Due with the next weekly run"}
          </p>
        </div>

        <div className="person-actions">
          <Toggle checked={!paused} onChange={toggle} title={paused ? "Paused" : "Receiving"} />
          <button className="btn small ghost" onClick={onEdit} aria-label={`Edit ${r.name}`}>
            Edit
          </button>
        </div>
      </div>

      <div className="person-history">
        <button className="link quiet small" aria-expanded={open} onClick={() => setOpen(!open)}>
          Delivery history{orders.length ? ` · ${orders.length}` : ""}
          <ChevronDown size={13} aria-hidden style={{ display: "inline", verticalAlign: -2, marginLeft: 4, transform: open ? "rotate(180deg)" : undefined }} />
        </button>
        {open &&
          (ordersLoading ? (
            <p className="small muted">Loading…</p>
          ) : orders.length === 0 ? (
            <p className="small muted">No postcard has been sent to {r.name} yet. The first appears here once you approve a week.</p>
          ) : (
            <ol className="history fade-in">
              {orders.map((o) => (
                <li key={o.id}>
                  <span className="label">{o.weekKey ? weekLabel("en", Number(o.weekKey.split("-W")[1])) : fmtDate(o.createdAt)}</span>
                  <span className="grow">
                    <span className={`dot ${o.status === "delivered" ? "ok" : o.status === "failed" || o.status === "needs_attention" ? "bad" : o.status === "cancelled" ? "" : "warn"}`} aria-hidden />
                    {ORDER_WORDS[o.status]}
                    <span className="faint small"> · {fmtDate(o.submittedAt ?? o.createdAt, { day: "numeric", month: "short", year: "numeric" })}</span>
                  </span>
                  <ModeTag mode={o.mode} />
                  <span className="num small">{money(o.totalCents, o.currency, { cents: true })}</span>
                </li>
              ))}
            </ol>
          ))}
      </div>
    </li>
  );
}

interface Form {
  name: string;
  addressee: string;
  relationship: string;
  line1: string;
  line2: string;
  city: string;
  region: string;
  postalCode: string;
  country: string;
  language: Language;
  frequency: Frequency;
  tone: Tone;
  format: string;
  digitalEmail: string;
  greeting: string;
  signoff: string;
  note: string;
}

type Errors = Partial<Record<keyof Form | "form", string>>;

function fromRecipient(r: Recipient | null): Form {
  return {
    name: r?.name ?? "",
    addressee: r && r.addressee !== r.name ? r.addressee : (r?.addressee ?? ""),
    relationship: r?.relationship ?? "",
    line1: r?.address.line1 ?? "",
    line2: r?.address.line2 ?? "",
    city: r?.address.city ?? "",
    region: r?.address.region ?? "",
    postalCode: r?.address.postalCode ?? "",
    country: r?.address.country ?? "US",
    language: r?.language ?? "en",
    frequency: r?.frequency ?? "weekly",
    tone: r?.tone ?? "warm",
    format: r?.format ?? "auto",
    digitalEmail: r?.digitalEmail ?? "",
    greeting: r?.greeting ?? "",
    signoff: r?.signoff ?? "",
    note: r?.note ?? "",
  };
}

const addressOf = (f: Form) => ({ line1: f.line1.trim(), line2: f.line2.trim(), city: f.city.trim(), region: f.region.trim().toUpperCase(), postalCode: f.postalCode.trim(), country: f.country });

/** Put each of validateAddress's sentences under the field it is about. */
function check(f: Form): Errors {
  const errors: Errors = {};
  if (!f.name.trim()) errors.name = "Give this person a name.";
  for (const problem of validateAddress(addressOf(f))) {
    const key: keyof Form = /street/i.test(problem) ? "line1" : /city/i.test(problem) ? "city" : /state/i.test(problem) ? "region" : /country/i.test(problem) ? "country" : "postalCode";
    errors[key] ??= problem;
  }
  if (f.digitalEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.digitalEmail.trim())) errors.digitalEmail = "That email address doesn't look right.";
  return errors;
}

function RecipientSheet({ recipient, me, child, onClose }: { recipient: Recipient | null; me: Me | undefined; child: string | null; onClose: () => void }) {
  const refresh = useRefresh();
  const [f, setF] = useState<Form>(() => fromRecipient(recipient));
  const [errors, setErrors] = useState<Errors>({});
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState<"" | "save" | "remove">("");
  const [removing, setRemoving] = useState(false);
  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    const next = { ...f, [key]: value };
    setF(next);
    if (tried) setErrors(check(next)); // once they have tried, errors clear as they are fixed
  };

  const provider = routedProvider(me, f.country);
  const providerLabel = me?.fulfillment.providers.find((p) => p.id === provider)?.label ?? "the printer";
  const formats = PRINT_SPECS.filter((s) => s.provider === provider);
  const format = f.format !== "auto" && formats.some((s) => s.id === f.format) ? f.format : "auto";
  const specId = format !== "auto" ? format : (formats[0]?.id ?? "sim-a6");
  const kid = child ?? "your child";
  const shownName = f.name.trim() || "…";
  const greetingDefault = defaultGreeting(f.language, shownName);
  const signoffDefault = defaultSignoff(f.language, f.tone, kid);
  const usState = f.country === "US";

  const preview: PostcardDesign = useMemo(
    () => ({
      templateId: "gallery",
      orientation: "landscape",
      palette: "ivory",
      voice: "serif",
      language: f.language,
      photos: [],
      text: { title: kid, kicker: weekLabel(f.language, isoWeek()), caption: "", dateline: "", greeting: f.greeting.trim() || greetingDefault, message: SAMPLE[f.language](shownName), signoff: f.signoff.trim() || signoffDefault },
      seriesNumber: (recipient?.stats?.sent ?? 0) + 1,
    }),
    [f.language, f.greeting, f.signoff, greetingDefault, signoffDefault, shownName, kid, recipient],
  );

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    const found = check(f);
    setErrors(found);
    if (Object.keys(found).length) {
      document.querySelector<HTMLElement>('.sheet [aria-invalid="true"]')?.focus();
      return;
    }
    setBusy("save");
    const body = {
      name: f.name.trim(),
      addressee: f.addressee.trim(),
      relationship: f.relationship.trim(),
      address: addressOf(f),
      language: f.language,
      frequency: f.frequency,
      tone: f.tone,
      format,
      digitalEmail: f.digitalEmail.trim() || null,
      greeting: f.greeting.trim() || null,
      signoff: f.signoff.trim() || null,
      note: f.note.trim() || null,
    };
    try {
      if (recipient) await api(`/recipients/${recipient.id}`, { method: "PATCH", body });
      else await api("/recipients", { body });
      await refresh(["recipients"], ["overview"], ["costs"]);
      toast(recipient ? `${body.name} is up to date.` : `${body.name} will receive postcards.`);
      onClose();
    } catch (err) {
      setErrors({ form: err instanceof Error ? err.message : "That could not be saved. Nothing was changed." });
      setBusy("");
    }
  };

  const remove = async () => {
    if (!recipient) return;
    setBusy("remove");
    try {
      await api(`/recipients/${recipient.id}`, { method: "DELETE" });
      await refresh(["recipients"], ["overview"], ["costs"], ["orders"]);
      toast(`${recipient.name} was removed. Their past cards stay in the timeline.`);
      onClose();
    } catch (err) {
      fail(err);
      setBusy("");
    }
  };

  const invalid = (key: keyof Form) => (errors[key] ? { "aria-invalid": true as const } : {});

  return (
    <Sheet
      title={recipient ? recipient.name : "Add someone"}
      label={recipient ? `Edit ${recipient.name}` : "Add a recipient"}
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <Busy busy={busy === "save"} className="btn" type="submit" form="recipient-form">
            {recipient ? "Save changes" : "Add recipient"}
          </Busy>
        </>
      }
    >
      <form id="recipient-form" className="recipient-form" onSubmit={submit} noValidate>
        <div className="stack l">
          {errors.form && (
            <div className="notice bad" role="alert">
              {errors.form}
            </div>
          )}

          <fieldset className="stack">
            <legend className="label">Who</legend>
            <div className="cols-2 collapse">
              <Field label="What your child calls them" error={errors.name}>
                <input className="input" value={f.name} maxLength={80} onChange={(e) => set("name", e.target.value)} placeholder="Grandma Carol" autoComplete="off" required {...invalid("name")} />
              </Field>
              <Field label="Name on the card" hint="for the post">
                <input className="input" value={f.addressee} maxLength={80} onChange={(e) => set("addressee", e.target.value)} placeholder={f.name.trim() || "Carol Bennett"} autoComplete="off" />
              </Field>
            </div>
            <Field label="Relationship" hint="optional">
              <input className="input" value={f.relationship} maxLength={60} onChange={(e) => set("relationship", e.target.value)} placeholder="Grandmother" autoComplete="off" />
            </Field>
          </fieldset>

          <fieldset className="stack">
            <legend className="label">Where the card goes</legend>
            <Field label="Country" error={errors.country}>
              <select className="select" value={f.country} onChange={(e) => set("country", e.target.value)} {...invalid("country")}>
                {COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Street address" error={errors.line1}>
              <input className="input" value={f.line1} maxLength={120} onChange={(e) => set("line1", e.target.value)} autoComplete="off" {...invalid("line1")} />
            </Field>
            <Field label="Apartment, floor" hint="optional">
              <input className="input" value={f.line2} maxLength={120} onChange={(e) => set("line2", e.target.value)} autoComplete="off" />
            </Field>
            <div className="address-row">
              <Field label="City" error={errors.city}>
                <input className="input" value={f.city} maxLength={80} onChange={(e) => set("city", e.target.value)} autoComplete="off" {...invalid("city")} />
              </Field>
              <Field label={usState ? "State" : "Region"} hint={usState ? "two letters" : "optional"} error={errors.region}>
                <input className="input" value={f.region} maxLength={usState ? 2 : 60} onChange={(e) => set("region", e.target.value)} autoComplete="off" autoCapitalize="characters" placeholder={usState ? "FL" : ""} {...invalid("region")} />
              </Field>
              <Field label={usState ? "ZIP code" : "Postal code"} error={errors.postalCode}>
                <input className="input" value={f.postalCode} maxLength={20} onChange={(e) => set("postalCode", e.target.value)} autoComplete="off" placeholder={f.country === "US" ? "34236" : f.country === "DK" ? "8000" : f.country === "PT" ? "1200-195" : ""} {...invalid("postalCode")} />
              </Field>
            </div>
          </fieldset>

          <fieldset className="stack">
            <legend className="label">How they hear from you</legend>
            <div className="stack s">
              <span className="small muted" id="rf-language">
                Language
              </span>
              <Segmented label="Language" value={f.language} onChange={(v) => set("language", v)} options={LANGUAGES.map((l) => ({ id: l.id, label: l.native }))} />
            </div>
            <div className="stack s">
              <span className="small muted">How often</span>
              <Segmented label="How often" value={f.frequency} onChange={(v) => set("frequency", v)} options={FREQUENCIES.map((x) => ({ id: x.id, label: FREQUENCY_WORDS[x.id] }))} />
            </div>
            <div className="stack s">
              <span className="small muted">Tone of the message</span>
              <Segmented label="Tone of the message" value={f.tone} onChange={(v) => set("tone", v)} options={TONES.map((t) => ({ id: t.id, label: t.label }))} />
              <span className="tiny faint">{TONES.find((t) => t.id === f.tone)?.hint}.</span>
            </div>
            <div className="cols-2 collapse">
              <Field label="Greeting" hint="optional">
                <input className="input" value={f.greeting} maxLength={80} onChange={(e) => set("greeting", e.target.value)} placeholder={greetingDefault} autoComplete="off" />
              </Field>
              <Field label="Sign-off" hint="optional">
                <input className="input" value={f.signoff} maxLength={80} onChange={(e) => set("signoff", e.target.value)} placeholder={signoffDefault} autoComplete="off" />
              </Field>
            </div>
            <Field label="Card format" hint={`for ${providerLabel}`}>
              <select className="select" value={format} onChange={(e) => set("format", e.target.value)}>
                <option value="auto">Automatic{formats[0] ? ` — ${formats[0].size}` : ""}</option>
                {formats.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </Field>
          </fieldset>

          <fieldset className="stack">
            <legend className="label">For your eyes only</legend>
            <Field label="A private note" hint="never printed">
              <textarea className="textarea" style={{ minHeight: 76 }} value={f.note} maxLength={400} onChange={(e) => set("note", e.target.value)} placeholder="Prefers photographs of the garden." />
            </Field>
            <Field label="Email for a digital copy" hint="planned: digital copies are not sent yet" error={errors.digitalEmail}>
              <input className="input" type="email" inputMode="email" value={f.digitalEmail} onChange={(e) => set("digitalEmail", e.target.value)} autoComplete="off" {...invalid("digitalEmail")} />
            </Field>
          </fieldset>

          {recipient && (
            <div className="recipient-remove">
              {removing ? (
                <div className="notice bad" role="alertdialog" aria-label={`Remove ${recipient.name}?`}>
                  <span className="grow stack s">
                    <strong style={{ fontWeight: 600 }}>Remove {recipient.name}?</strong>
                    <span className="small">No more postcards will be prepared for them and their address is erased. The cards they have already received stay in your timeline.</span>
                    <span className="row wrap" style={{ marginTop: 6 }}>
                      <Busy busy={busy === "remove"} type="button" className="btn small danger" onClick={remove}>
                        Remove
                      </Busy>
                      <button type="button" className="btn small ghost" onClick={() => setRemoving(false)}>
                        Keep
                      </button>
                    </span>
                  </span>
                </div>
              ) : (
                <button type="button" className="link quiet small" onClick={() => setRemoving(true)}>
                  Remove {recipient.name}…
                </button>
              )}
            </div>
          )}
        </div>

        <aside className="recipient-preview" aria-label="Preview of the back of their card">
          <span className="label">The back of their card</span>
          <PostcardFace design={preview} specId={specId} side="back" addressee={f.addressee.trim() || f.name.trim() || "…"} address={addressOf(f)} providerLabel={providerLabel} quality="thumb" />
          <p className="tiny faint">A sample. The real message is written each week; the greeting, sign-off and address are as shown.</p>
        </aside>
      </form>
    </Sheet>
  );
}
