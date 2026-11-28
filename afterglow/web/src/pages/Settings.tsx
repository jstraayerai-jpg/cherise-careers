/**
 * Settings & privacy. Written for a parent, not an administrator: each section says what
 * a choice means for the child's photographs before it offers the switch.
 */
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { CircleAlert, Copy, Download, ShieldCheck } from "lucide-react";
import type { PostalAddress, Settings, Sharing } from "@shared/types";
import { COUNTRIES, countryName, formatAddress, validateAddress } from "@shared/address";
import { api, useMe, useRefresh, useSettings, useTokens, type FulfillmentStatus, type Me, type ProviderStatus, type TokenRow } from "../api";
import { ago, Busy, ErrorNote, fail, Field, fmtDate, Loading, ModeTag, Segmented, Sheet, toast, Toggle } from "../ui";
import "../pages-workings.css";

const ZONES = [
  "Europe/Lisbon",
  "Atlantic/Madeira",
  "Atlantic/Azores",
  "Europe/London",
  "Europe/Dublin",
  "Europe/Madrid",
  "Europe/Paris",
  "Europe/Amsterdam",
  "Europe/Berlin",
  "Europe/Copenhagen",
  "Europe/Stockholm",
  "Europe/Oslo",
  "Europe/Rome",
  "Europe/Athens",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Toronto",
  "America/Sao_Paulo",
  "Asia/Dubai",
  "Asia/Tokyo",
  "Australia/Sydney",
  "UTC",
];
const CURRENCIES = ["EUR", "USD", "GBP", "DKK", "AUD"];

const patchSettings = (body: unknown) => api<{ settings: Settings }>("/settings", { method: "PATCH", body });
const message = (err: unknown) => (err instanceof Error ? err.message : "That could not be saved. Nothing was changed.");

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast(`${what} copied.`);
  } catch {
    toast("Copying isn't available here — select the text and copy it by hand.", { bad: true });
  }
}

function Section({ id, title, about, children }: { id: string; title: string; about: ReactNode; children: ReactNode }) {
  return (
    <section className="setting" id={id} aria-labelledby={`${id}-h`}>
      <div className="about">
        <h2 id={`${id}-h`}>{title}</h2>
        <div className="small muted stack s">{about}</div>
      </div>
      <div className="controls">{children}</div>
    </section>
  );
}

const SECTIONS = [
  ["household", "Household"],
  ["privacy", "Privacy & consent"],
  ["photos", "Connect your photographs"],
  ["printing", "Printing & post"],
  ["notifications", "Notifications"],
  ["display", "Currency"],
  ["data", "Your data"],
  ["demo", "Demonstration & sign out"],
] as const;

export function SettingsPage() {
  const me = useMe();
  const settings = useSettings();
  const location = useLocation();
  const ready = !!me.data && !!settings.data;

  // Arrive at the right section when linked with a #hash (the app scrolls to the top on navigation).
  useEffect(() => {
    if (!ready || !location.hash) return;
    const el = document.getElementById(location.hash.slice(1));
    if (el) requestAnimationFrame(() => el.scrollIntoView({ block: "start" }));
  }, [ready, location.hash]);

  if (me.isLoading || settings.isLoading) return <div className="page"><Loading lines={5} /></div>;
  if (me.error || settings.error || !me.data || !settings.data) return <div className="page"><ErrorNote error={me.error ?? settings.error} retry={() => (void me.refetch(), void settings.refetch())} /></div>;
  const m = me.data;
  const s = settings.data.settings;
  const demo = m.household.isDemo;

  return (
    <div className="page">
      <header className="pagehead">
        <span className="label">Settings &amp; privacy</span>
        <h1>How Afterglow looks after things</h1>
        <p className="lede">Sensible defaults are already in place: photographs are private unless you say otherwise, and nothing is printed without your approval.</p>
        <nav className="anchors" aria-label="Sections">
          {SECTIONS.map(([id, label]) => (
            <a key={id} href={`#${id}`}>
              {label}
            </a>
          ))}
        </nav>
      </header>

      <Section id="household" title="Household" about={<p>The name shown in the app, the clock the weekly run follows, and whose memories these are.</p>}>
        <HouseholdForm s={s} />
        <SubjectForm me={m} />
      </Section>

      <Section
        id="privacy"
        title="Privacy & consent"
        about={
          <>
            <p>These are photographs of a child. Every one is private until you mark it shareable, and nothing leaves this server unless a setting here allows it.</p>
            <p>An automatic check can only ever hold a photograph back for you to look at. It never clears one.</p>
          </>
        }
      >
        <Consent s={s} demo={demo} />
        <AiChoices s={s} me={m} demo={demo} />
        <DefaultSharing s={s} />
        <LocationChoice s={s} />
      </Section>

      <Section
        id="photos"
        title="Connect your photographs"
        about={
          <>
            <p>Apple offers no way to reach your iCloud library from a server, so photographs are sent here from your own devices, from an album you choose.</p>
            <p>Each device gets its own token, which can only add photographs — it cannot read, change or delete anything.</p>
          </>
        }
      >
        <ConnectPhotos demo={demo} />
      </Section>

      <Section
        id="printing"
        title="Printing & post"
        about={
          <>
            <p>Which printer handles each country. The simulated printer exercises everything and sends nothing.</p>
            <p>Printer keys live in the server's environment, never in this page.</p>
          </>
        }
      >
        <Printing s={s} f={m.fulfillment} demo={demo} />
      </Section>

      <Section id="notifications" title="Notifications" about={<p>Where Afterglow tells you a week is ready or something needs you. Messages carry a title and a link — never a photograph or an address.</p>}>
        <Notifications s={s} secret={settings.data.webhookSecret} demo={demo} />
      </Section>

      <Section id="display" title="Currency" about={<p>Printers charge in different currencies. Costs are shown in one, converted at rates you set here — nothing is fetched live.</p>}>
        <Display s={s} />
      </Section>

      <Section id="data" title="Your data" about={<p>It is yours. Take a complete copy whenever you like, or remove it all.</p>}>
        <YourData demo={demo} />
      </Section>

      <Section id="demo" title="Demonstration & sign out" about={<p>The demonstration is a separate, invented household: illustrated memories, made-up recipients, a simulated printer and no AI.</p>}>
        <DemoAndExit me={m} />
      </Section>
    </div>
  );
}

// ───────────────────────────── household ─────────────────────────────

function HouseholdForm({ s }: { s: Settings }) {
  const refresh = useRefresh();
  const [name, setName] = useState(s.household.name);
  const [zone, setZone] = useState(s.household.timezone);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty = name !== s.household.name || zone !== s.household.timezone;
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError("Give the household a name.");
    setBusy(true);
    setError(null);
    try {
      await patchSettings({ household: { name: name.trim(), timezone: zone } });
      await refresh();
      toast("Household saved.");
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="sub" onSubmit={save} noValidate>
      <div className="cols-2 collapse">
        <Field label="Family name" error={error}>
          <input className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} aria-invalid={!!error} />
        </Field>
        <Field label="Time zone" hint="the weekly run follows it">
          <select className="select" value={zone} onChange={(e) => setZone(e.target.value)}>
            {[...new Set([s.household.timezone, ...ZONES])].map((z) => (
              <option key={z} value={z}>
                {z.replace(/_/g, " ")}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {dirty && (
        <div className="savebar">
          <Busy busy={busy} className="btn" type="submit">
            Save
          </Busy>
          <button type="button" className="link quiet" onClick={() => (setName(s.household.name), setZone(s.household.timezone), setError(null))}>
            Undo
          </button>
        </div>
      )}
    </form>
  );
}

function SubjectForm({ me }: { me: Me }) {
  const refresh = useRefresh();
  const saved = { name: me.subject?.name ?? "", birth: me.subject?.birthDate ?? "" };
  const [name, setName] = useState(saved.name);
  const [birth, setBirth] = useState(saved.birth);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty = name !== saved.name || birth !== saved.birth;
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError("A name is needed.");
    setBusy(true);
    setError(null);
    try {
      await api("/subject", { method: "PUT", body: { name: name.trim(), birthDate: birth || null } });
      await refresh();
      toast("Saved.");
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="sub" onSubmit={save} noValidate>
      <h3>Whose memories are these?</h3>
      <div className="cols-2 collapse">
        <Field label="Name" hint="printed on the cards" error={error}>
          <input className="input" value={name} maxLength={40} placeholder="Noah" onChange={(e) => setName(e.target.value)} aria-invalid={!!error} />
        </Field>
        <Field label="Birthday" hint="optional">
          <input className="input" type="date" value={birth} onChange={(e) => setBirth(e.target.value)} />
        </Field>
      </div>
      <p className="small muted">The birthday is used only to say an age (“nine months old”) in the timeline and, if an AI writer is connected, in a message. It is never guessed.</p>
      {dirty && (
        <div className="savebar">
          <Busy busy={busy} className="btn" type="submit">
            Save
          </Busy>
          <button type="button" className="link quiet" onClick={() => (setName(saved.name), setBirth(saved.birth), setError(null))}>
            Undo
          </button>
        </div>
      )}
    </form>
  );
}

// ───────────────────────────── privacy ─────────────────────────────

/** A switch or choice that saves the moment it is changed. */
function useInstant() {
  const refresh = useRefresh();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (body: unknown, done: string) => {
    setBusy(true);
    setError(null);
    try {
      await patchSettings(body);
      await refresh();
      toast(done);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };
  return { save, busy, error };
}

function Consent({ s, demo }: { s: Settings; demo: boolean }) {
  const refresh = useRefresh();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const granted = !!s.consent.parentalConsentAt;
  const set = async (value: boolean) => {
    setBusy(true);
    try {
      const res = await api<{ settings: Settings; released: number }>("/settings/consent", { body: { granted: value } });
      await refresh();
      setAsking(false);
      // Never claim a withdrawal the server did not record.
      if (!value && res.settings.consent.parentalConsentAt) {
        toast("The withdrawal was not recorded — consent is still on. To stop all post right now, pause everything in Delivery & automation.", { bad: true, ms: 12000 });
        return;
      }
      toast(value ? (res.released ? `Consent confirmed. ${res.released} waiting postcard${res.released === 1 ? "" : "s"} went on to the printer.` : "Consent confirmed.") : "Consent withdrawn. Nothing more will go to a printer, and automatic sending is off.");
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="sub">
      <h3>Parental consent</h3>
      <p className="muted">
        Sending a postcard means giving a printing company your child's photograph and a relative's home address. Confirming here says that you are the child's parent or guardian, that you are happy for the photographs you mark as shareable to be printed and mailed to the recipients you have added, and that those recipients are happy to receive post at the addresses you entered.
      </p>
      <p className="small muted">It covers real printers and their test modes. The simulated printer sends nothing anywhere, so it works without consent. You can withdraw at any time; cards already in the post cannot be recalled.</p>
      {demo ? (
        <div className="notice">
          <ShieldCheck aria-hidden />
          <span>The demonstration never sends anything to a printer or an AI, so there is nothing to consent to here.</span>
        </div>
      ) : granted ? (
        <div className="notice ok" role="status">
          <ShieldCheck aria-hidden />
          <span className="grow">
            Confirmed{s.consent.parentalConsentBy ? ` by ${s.consent.parentalConsentBy}` : ""} on {fmtDate(s.consent.parentalConsentAt, { day: "numeric", month: "long", year: "numeric" })}.
          </span>
          <Busy busy={busy} className="link" onClick={() => set(false)}>
            Withdraw
          </Busy>
        </div>
      ) : (
        <div className="savebar">
          <button className="btn" onClick={() => setAsking(true)}>
            Confirm parental consent
          </button>
          <span className="small muted" role="status">
            Not confirmed. Nothing can go to a real printer.
          </span>
        </div>
      )}
      {asking && (
        <Sheet
          title="Confirm parental consent"
          onClose={() => setAsking(false)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setAsking(false)}>
                Not now
              </button>
              <Busy busy={busy} className="btn" onClick={() => set(true)}>
                I confirm
              </Busy>
            </>
          }
        >
          <div className="stack">
            <p>By confirming, you say that:</p>
            <ul style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 8 }}>
              <li>you are this child's parent or legal guardian;</li>
              <li>photographs you mark as shareable may be sent to the printer you choose, printed, and mailed to the recipients you have added;</li>
              <li>those recipients are content to receive post at the addresses you entered.</li>
            </ul>
            <p className="small muted">Private and held photographs are never included. Every card still waits for your approval unless you separately turn on automatic sending.</p>
          </div>
        </Sheet>
      )}
    </div>
  );
}

function AiChoices({ s, me, demo }: { s: Settings; me: Me; demo: boolean }) {
  const { save, busy, error } = useInstant();
  const provider: "anthropic" | "local" = s.ai.provider === "anthropic" ? "anthropic" : "local";
  return (
    <div className="sub">
      <h3>Help from an AI</h3>
      <p className="muted">An AI can look at the week's photographs to judge which moments matter and write the card's few lines. Without one, Afterglow ranks by your favourites, your notes, variety and sharpness, and writes from a plain template.</p>
      <div className={`notice ${me.ai.connected ? "ok" : ""}`} role="status">
        {me.ai.connected ? <ShieldCheck aria-hidden /> : <CircleAlert aria-hidden />}
        <span>{me.ai.connected ? `Connected: Anthropic (${me.ai.model}).` : (me.ai.reason ?? "No AI is in use.")}</span>
      </div>
      <div className={`option-row ${demo ? "inert" : ""}`} inert={demo}>
        <span className="what">
          <span>Provider</span>
          <span className="small muted">The API key itself is set on the server (ANTHROPIC_API_KEY), not here.</span>
        </span>
        <Segmented
          label="AI provider"
          value={provider}
          onChange={(v) => !busy && !demo && v !== provider && save({ ai: { provider: v } }, v === "anthropic" ? "Anthropic selected." : "AI switched off. Curation is local from now on.")}
          options={[
            { id: "anthropic", label: "Anthropic" },
            { id: "local", label: "None" },
          ]}
        />
      </div>
      <div className={`option-row ${demo ? "inert" : ""}`} inert={demo}>
        <span className="what">
          <span>What it may see</span>
          <span className="small muted">Only ever small, metadata-free thumbnails ({s.ai.thumbnailPx}px) — never an original.</span>
        </span>
        <Segmented
          label="What the AI may see"
          value={s.ai.scope}
          onChange={(v) => !busy && !demo && v !== s.ai.scope && save({ ai: { scope: v } }, v === "eligible" ? "Thumbnails of shareable photographs may be sent." : "No photograph will be sent to an AI.")}
          options={[
            { id: "eligible", label: "Shareable thumbnails" },
            { id: "none", label: "Nothing" },
          ]}
        />
      </div>
      {error && <p className="error-text" role="alert">{error}</p>}
      <p className="small muted">
        Private photographs and photographs on hold are never sent, whatever is chosen here. If the AI thinks a photograph may be sensitive — bath time, something medical, another family's child — it is put on hold for you. The AI's opinion never makes a photograph shareable; only you do.
      </p>
      {demo && <p className="small faint">The demonstration uses pre-written descriptions and never calls an AI, so these choices have no effect here.</p>}
    </div>
  );
}

const ARRIVALS: { id: "upload" | "companion" | "shortcut"; label: string; hint: string }[] = [
  { id: "upload", label: "Uploaded here", hint: "Added by hand in the inbox" },
  { id: "companion", label: "Mac companion", hint: "From your “Afterglow” album on the Mac" },
  { id: "shortcut", label: "iPhone Shortcut", hint: "From your “Afterglow” album on the phone" },
];

function DefaultSharing({ s }: { s: Settings }) {
  const { save, busy, error } = useInstant();
  return (
    <div className="sub">
      <h3>How photographs start out</h3>
      <p className="muted">Putting a photograph in your “Afterglow” album is itself the gesture that it may be shared, so those arrive shareable. Anything uploaded by hand stays private until you say so. Videos always stay private.</p>
      <div>
        {ARRIVALS.map((a) => {
          const value: Sharing = s.privacy.defaultSharing[a.id] === "eligible" ? "eligible" : "private";
          return (
            <div className="option-row" key={a.id}>
              <span className="what">
                <span>{a.label}</span>
                <span className="small muted">{a.hint}</span>
              </span>
              <Segmented
                label={`${a.label} start as`}
                value={value}
                onChange={(v) => !busy && v !== value && save({ privacy: { defaultSharing: { [a.id]: v } } }, `${a.label}: new photographs start ${v === "eligible" ? "shareable" : "private"}.`)}
                options={[
                  { id: "private", label: "Private" },
                  { id: "eligible", label: "May be shared" },
                ]}
              />
            </div>
          );
        })}
      </div>
      {error && <p className="error-text" role="alert">{error}</p>}
      <p className="small faint">This only affects photographs that arrive from now on.</p>
    </div>
  );
}

function LocationChoice({ s }: { s: Settings }) {
  const { save, busy, error } = useInstant();
  return (
    <div className="sub">
      <h3>Where photographs were taken</h3>
      <Toggle checked={s.privacy.keepLocation} disabled={busy} onChange={(v) => save({ privacy: { keepLocation: v } }, v ? "Location will be kept, privately, for new photographs." : "Location will not be kept for new photographs.")} title="Keep the location recorded by the camera">
        Off by default. When on, coordinates from new photographs are stored privately in your archive. Either way they are never printed, never put in a print file, and never sent to an AI or a printer.
      </Toggle>
      {error && <p className="error-text" role="alert">{error}</p>}
    </div>
  );
}

// ───────────────────────────── connect photographs ─────────────────────────────

function ConnectPhotos({ demo }: { demo: boolean }) {
  const tokens = useTokens();
  const status = useQuery({ queryKey: ["ingest-status"], queryFn: () => api<{ endpoint: string }>("/ingest/status") });
  const endpoint = status.data?.endpoint ?? `${window.location.origin}/api/ingest`;
  const list = tokens.data?.tokens ?? [];
  return (
    <>
      <div className="sub">
        <h3>Two ways in</h3>
        <ul style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 8 }} className="muted">
          <li>
            <strong style={{ color: "var(--ink)", fontWeight: 600 }}>Mac companion.</strong> A small helper on your Mac reads the “Afterglow” album through Apple's own PhotoKit and sends anything new, on a timer. Originals in full quality, Live Photos included.
          </li>
          <li>
            <strong style={{ color: "var(--ink)", fontWeight: 600 }}>iPhone Shortcut.</strong> A Shortcut on a daily timer finds recent photographs in the “Afterglow” album and posts them. No Mac needed — and the easy route for a second parent's phone.
          </li>
        </ul>
        <p className="small muted">
          Step-by-step instructions are in <code>docs/APPLE_PHOTOS.md</code>. Sending the same photograph twice is harmless: it is recognised and ignored, and one you deleted here is never brought back.
        </p>
        <Field label="Where devices send photographs">
          <div className="row">
            <input className="input" readOnly value={endpoint} onFocus={(e) => e.currentTarget.select()} aria-label="Ingest address" />
            <button className="btn ghost" type="button" onClick={() => copy(endpoint, "Address")}>
              <Copy aria-hidden />
              Copy
            </button>
          </div>
        </Field>
      </div>

      {tokens.error ? (
        <ErrorNote error={tokens.error} retry={() => tokens.refetch()} />
      ) : (
        <>
          <TokenBlock
            kind="ingest"
            title="Device tokens"
            about="One per device or person. A device token can add photographs and nothing else."
            tokens={list.filter((t) => t.kind === "ingest")}
            endpoint={endpoint}
            disabled={demo}
            disabledNote="The demonstration does not accept real photographs, so device tokens are switched off here."
          />
          <TokenBlock
            kind="api"
            title="Assistant tokens"
            about={
              <>
                For a personal assistant or script that should read the week's status or act for you. These can do what you can do — treat one like a password. The endpoints are described in <code>docs/API.md</code>.
              </>
            }
            tokens={list.filter((t) => t.kind === "api")}
            endpoint={endpoint}
          />
        </>
      )}
    </>
  );
}

function TokenBlock({ kind, title, about, tokens, endpoint, disabled, disabledNote }: { kind: "ingest" | "api"; title: string; about: ReactNode; tokens: TokenRow[]; endpoint: string; disabled?: boolean; disabledNote?: string }) {
  const refresh = useRefresh();
  const [name, setName] = useState("");
  const [contributor, setContributor] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fresh, setFresh] = useState<{ name: string; token: string } | null>(null);
  const [revoking, setRevoking] = useState<string | null>(null);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError(kind === "ingest" ? "Name the device, for example “My iPhone”." : "Give the token a name.");
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ id: string; token: string }>("/tokens", { body: { name: name.trim(), kind, ...(contributor.trim() ? { contributor: contributor.trim() } : {}) } });
      setFresh({ name: name.trim(), token: res.token });
      setName("");
      setContributor("");
      await refresh(["tokens"], ["automation"]);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };
  const revoke = async (t: TokenRow) => {
    setBusy(true);
    try {
      await api(`/tokens/${t.id}`, { method: "DELETE" });
      await refresh(["tokens"], ["automation"]);
      toast(`“${t.name}” can no longer connect.`);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
      setRevoking(null);
    }
  };
  const curl = fresh
    ? kind === "ingest"
      ? `curl -X POST "${endpoint}" \\\n  -H "Authorization: Bearer ${fresh.token}" \\\n  -F "file=@/path/to/photo.heic"`
      : `curl "${endpoint.replace(/\/ingest$/, "/overview")}" \\\n  -H "Authorization: Bearer ${fresh.token}"`
    : "";

  return (
    <div className="sub">
      <h3>{title}</h3>
      <p className="muted">{about}</p>

      {fresh && (
        <div className="reveal" role="status" aria-live="polite">
          <strong style={{ fontWeight: 600 }}>“{fresh.name}” is ready. Copy the token now — it is shown this once and cannot be read again.</strong>
          <pre className="secret" aria-label="The new token">{fresh.token}</pre>
          <div className="row wrap">
            <button className="btn small" onClick={() => copy(fresh.token, "Token")}>
              <Copy aria-hidden />
              Copy the token
            </button>
            <button className="btn small ghost" onClick={() => copy(curl, "Example")}>
              <Copy aria-hidden />
              Copy a test command
            </button>
            <button className="link small" onClick={() => setFresh(null)}>
              I've saved it
            </button>
          </div>
          <pre className="secret" aria-label="Example command">{curl}</pre>
        </div>
      )}

      {tokens.length > 0 && (
        <div className="list framed">
          {tokens.map((t) => (
            <div key={t.id} className="row between wrap">
              <span className="stack s grow">
                <span>
                  {t.name}
                  {t.contributor && t.contributor !== t.name && <span className="muted"> · photographs credited to {t.contributor}</span>}
                </span>
                <span className="tiny faint num">
                  {t.hint} · created {fmtDate(t.createdAt, { day: "numeric", month: "short", year: "numeric" })} · {t.lastUsedAt ? `last used ${ago(t.lastUsedAt)}` : "never used"}
                </span>
              </span>
              {revoking === t.id ? (
                <span className="row">
                  <Busy busy={busy} className="btn small danger" onClick={() => revoke(t)}>
                    Yes, revoke
                  </Busy>
                  <button className="btn small ghost" onClick={() => setRevoking(null)}>
                    Keep
                  </button>
                </span>
              ) : (
                <button className="btn small ghost" onClick={() => setRevoking(t.id)}>
                  Revoke
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {disabled ? (
        <p className="small faint">{disabledNote}</p>
      ) : (
        <form className="stack" onSubmit={create} noValidate>
          <div className="cols-2 collapse">
            <Field label={kind === "ingest" ? "Device name" : "Token name"} error={error}>
              <input className="input" value={name} maxLength={60} placeholder={kind === "ingest" ? "MacBook Pro" : "Home assistant"} onChange={(e) => setName(e.target.value)} aria-invalid={!!error} />
            </Field>
            {kind === "ingest" && (
              <Field label="Whose photographs?" hint="optional">
                <input className="input" value={contributor} maxLength={40} placeholder="Dad's iPhone" onChange={(e) => setContributor(e.target.value)} />
              </Field>
            )}
          </div>
          <div className="savebar">
            <Busy busy={busy && !revoking} className="btn ghost" type="submit">
              {kind === "ingest" ? "Create a device token" : "Create an assistant token"}
            </Busy>
          </div>
        </form>
      )}
    </div>
  );
}

// ───────────────────────────── printing ─────────────────────────────

const ROUTES = ["US", "DK", "PT", "default"] as const;

function ProviderLine({ p }: { p: ProviderStatus }) {
  return (
    <div className="option-row">
      <span className="what">
        <span>{p.label}</span>
        <span className="small muted">
          {p.id === "simulated"
            ? "Built in. Exercises the whole flow; prints, mails and charges nothing."
            : p.ok
              ? p.mode === "test"
                ? "Connected with a test key: Lob checks the artwork and renders a proof, but never prints or mails."
                : "Connected with a live key: cards are really printed, mailed and charged."
              : p.reason}
        </span>
      </span>
      {p.id === "simulated" ? <ModeTag mode="simulated" /> : p.ok ? <ModeTag mode={p.mode} /> : <span className="tag">{p.configured ? "Not ready" : "Not connected"}</span>}
    </div>
  );
}

function Printing({ s, f, demo }: { s: Settings; f: FulfillmentStatus; demo: boolean }) {
  const { save, busy, error } = useInstant();
  const lob = f.providers.find((p) => p.id === "lob");
  const hasUsReturn = f.returnAddress?.address.country === "US";
  return (
    <>
      <div className="sub">
        <h3>Printers on this server</h3>
        <div>
          {f.providers.map((p) => (
            <ProviderLine key={p.id} p={p} />
          ))}
        </div>
        <p className="small muted">
          Real, paid orders are <strong style={{ fontWeight: 600, color: "var(--ink)" }}>{f.liveOrdersAllowed ? "allowed" : "switched off"}</strong> on this server. That switch is the environment variable <code>AFTERGLOW_ALLOW_LIVE_ORDERS</code> and can only be changed where the server runs.
          {!f.liveOrdersAllowed && " Until it is on, nothing here can charge you, even with a live key."}
        </p>
        {f.planned.length > 0 && (
          <div className="small faint stack s">
            <span>Looked into, not built yet:</span>
            {f.planned.map((p) => (
              <span key={p.id}>
                {p.label} — {p.note.charAt(0).toLowerCase() + p.note.slice(1)}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="sub">
        <h3>Who prints for each country</h3>
        {demo ? (
          <p className="muted">The demonstration only ever uses the simulated printer, whatever is chosen for your real household.</p>
        ) : (
          <>
            <div>
              {ROUTES.map((cc) => {
                const value = (s.fulfillment.routing[cc] ?? s.fulfillment.routing.default ?? "simulated") === "lob" ? "lob" : "simulated";
                const label = cc === "default" ? "Everywhere else" : countryName(cc);
                const why = value !== "lob" ? null : !lob?.ok ? (lob?.reason ?? "Lob is not connected.") : cc !== "US" && !hasUsReturn ? "Lob needs a United States return address to mail abroad — add one below." : null;
                return (
                  <div className="option-row" key={cc}>
                    <span className="what">
                      <span>{label}</span>
                      {why && (
                        <span className="small" style={{ color: "var(--amber)" }}>
                          {why} Until then these cards are simulated.
                        </span>
                      )}
                    </span>
                    <Segmented
                      label={`Printer for ${label}`}
                      value={value}
                      onChange={(v) => !busy && v !== value && save({ fulfillment: { routing: { [cc]: v } } }, `${label}: ${v === "lob" ? "Lob" : "the simulated printer"}.`)}
                      options={[
                        { id: "simulated", label: "Simulated" },
                        { id: "lob", label: "Lob" },
                      ]}
                    />
                  </div>
                );
              })}
            </div>
            {error && <p className="error-text" role="alert">{error}</p>}
            <p className="small muted">Lob prints in the United States and mails by USPS. Post to Denmark and Portugal travels from there, so allow two to four weeks. A card can also be exported from the studio as a print-ready PDF to print nearer the recipient yourself.</p>
          </>
        )}
      </div>

      {!demo && <ReturnAddress s={s} />}
    </>
  );
}

const EMPTY_ADDRESS: PostalAddress = { line1: "", line2: "", city: "", region: "", postalCode: "", country: "US" };

function ReturnAddress({ s }: { s: Settings }) {
  const refresh = useRefresh();
  const saved = s.fulfillment.returnAddress;
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(saved?.name ?? "");
  const [addr, setAddr] = useState<PostalAddress>({ ...EMPTY_ADDRESS, ...(saved?.address ?? {}) });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<PostalAddress>) => setAddr((a) => ({ ...a, ...patch }));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError("Whose name goes on the return address?");
    const problems = validateAddress(addr);
    if (problems.length) return setError(problems[0]);
    setBusy(true);
    setError(null);
    try {
      const address: PostalAddress = { line1: addr.line1.trim(), city: addr.city.trim(), postalCode: addr.postalCode.trim(), country: addr.country.toUpperCase(), ...(addr.line2?.trim() ? { line2: addr.line2.trim() } : {}), ...(addr.region?.trim() ? { region: addr.region.trim().toUpperCase() } : {}) };
      await patchSettings({ fulfillment: { returnAddress: { name: name.trim(), address } } });
      await refresh();
      setOpen(false);
      toast("Return address saved.");
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await patchSettings({ fulfillment: { returnAddress: null } });
      await refresh();
      if (res.settings.fulfillment.returnAddress) setError("The server kept the return address — it could not be removed. Nothing was changed.");
      else {
        setName("");
        setAddr(EMPTY_ADDRESS);
        setOpen(false);
        toast("Return address removed.");
      }
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sub">
      <h3>Return address</h3>
      <p className="muted">Printed as the sender. Lob requires a return address in the United States for anything it mails abroad — a US relative's address works, with their agreement. Cards within the US do not need one.</p>
      {saved && !open ? (
        <div className="row between wrap top">
          <address style={{ fontStyle: "normal" }} className="small">
            {formatAddress(saved.name, saved.address).map((line, i) => (
              <span key={i} style={{ display: "block" }}>
                {line}
              </span>
            ))}
          </address>
          <span className="row">
            <button className="btn small ghost" onClick={() => setOpen(true)}>
              Change
            </button>
            <Busy busy={busy} className="btn small ghost" onClick={remove}>
              Remove
            </Busy>
          </span>
        </div>
      ) : !open ? (
        <div className="savebar">
          <button className="btn ghost" onClick={() => setOpen(true)}>
            Add a return address
          </button>
        </div>
      ) : (
        <form className="stack" onSubmit={save} noValidate>
          <Field label="Name" hint="up to 40 characters">
            <input className="input" value={name} maxLength={40} autoComplete="off" onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Street address">
            <input className="input" value={addr.line1} maxLength={120} autoComplete="off" onChange={(e) => set({ line1: e.target.value })} />
          </Field>
          <Field label="Apartment, floor" hint="optional">
            <input className="input" value={addr.line2 ?? ""} maxLength={120} autoComplete="off" onChange={(e) => set({ line2: e.target.value })} />
          </Field>
          <div className="cols-2 collapse">
            <Field label="City">
              <input className="input" value={addr.city} maxLength={80} autoComplete="off" onChange={(e) => set({ city: e.target.value })} />
            </Field>
            <Field label="Country">
              <select className="select" value={addr.country} onChange={(e) => set({ country: e.target.value })}>
                {COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="cols-2">
            <Field label={addr.country === "US" ? "State" : "Region"} hint={addr.country === "US" ? "two letters" : "optional"}>
              <input className="input" value={addr.region ?? ""} maxLength={addr.country === "US" ? 2 : 60} autoComplete="off" autoCapitalize="characters" onChange={(e) => set({ region: e.target.value })} />
            </Field>
            <Field label={addr.country === "US" ? "ZIP code" : "Postal code"}>
              <input className="input" value={addr.postalCode} maxLength={20} autoComplete="off" onChange={(e) => set({ postalCode: e.target.value })} />
            </Field>
          </div>
          {addr.country !== "US" && <p className="small" style={{ color: "var(--amber)" }}>Lob will not mail abroad with a return address outside the United States.</p>}
          {error && <p className="error-text" role="alert">{error}</p>}
          <div className="savebar">
            <Busy busy={busy} className="btn" type="submit">
              Save the return address
            </Busy>
            <button type="button" className="link quiet" onClick={() => (setOpen(false), setError(null))}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {error && !open && <p className="error-text" role="alert">{error}</p>}
    </div>
  );
}

// ───────────────────────────── notifications ─────────────────────────────

type NoticeKey = "slackWebhookUrl" | "ntfyTopicUrl" | "webhookUrl";
const CHANNELS: { key: NoticeKey; label: string; hint: string; placeholder: string }[] = [
  { key: "slackWebhookUrl", label: "Slack", hint: "an incoming-webhook address", placeholder: "https://hooks.slack.com/services/…" },
  { key: "ntfyTopicUrl", label: "Phone push (ntfy)", hint: "a private topic address", placeholder: "https://ntfy.sh/a-long-private-topic-name" },
  { key: "webhookUrl", label: "Your own webhook", hint: "for a personal assistant", placeholder: "https://example.com/afterglow" },
];

function Notifications({ s, secret, demo }: { s: Settings; secret: string | null; demo: boolean }) {
  const refresh = useRefresh();
  const [draft, setDraft] = useState<Partial<Record<NoticeKey, string>>>({});
  const [errors, setErrors] = useState<Partial<Record<NoticeKey, string>>>({});
  const [busy, setBusy] = useState<"" | "save" | NoticeKey>("");
  const dirty = CHANNELS.some((c) => (draft[c.key] ?? "").trim() !== "");

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const next: typeof errors = {};
    const changed = CHANNELS.filter((c) => (draft[c.key] ?? "").trim() !== "");
    for (const c of changed) if (!/^https:\/\/\S+\.\S+/.test(draft[c.key]!.trim())) next[c.key] = "Use a full https:// address.";
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy("save");
    let saved = 0;
    // One field at a time, so a refusal from the server lands next to the field it is about.
    for (const c of changed) {
      try {
        await patchSettings({ notifications: { [c.key]: draft[c.key]!.trim() } });
        setDraft((d) => ({ ...d, [c.key]: "" }));
        saved++;
      } catch (err) {
        next[c.key] = message(err);
      }
    }
    setErrors(next);
    await refresh();
    setBusy("");
    if (saved) toast(saved === 1 ? "Notification address saved." : "Notification addresses saved.");
  };
  const clear = async (key: NoticeKey, label: string) => {
    setBusy(key);
    try {
      const res = await patchSettings({ notifications: { [key]: null } });
      await refresh();
      if (res.settings.notifications[key]) setErrors((x) => ({ ...x, [key]: "The server kept this address — it could not be removed. Nothing was changed." }));
      else toast(`${label} notifications removed.`);
    } catch (err) {
      setErrors((x) => ({ ...x, [key]: message(err) }));
    } finally {
      setBusy("");
    }
  };

  return (
    <>
      <form className="sub" onSubmit={save} noValidate>
        <p className="muted">You always see what needs you inside the app. Add any of these to hear about it elsewhere too.</p>
        {CHANNELS.map((c) => {
          const current = s.notifications[c.key];
          return (
            <div className="stack s" key={c.key}>
              <Field label={c.label} hint={c.hint} error={errors[c.key]}>
                <input
                  className="input"
                  type="url"
                  inputMode="url"
                  autoComplete="off"
                  spellCheck={false}
                  value={draft[c.key] ?? ""}
                  placeholder={current ? "Type a new address to replace it" : c.placeholder}
                  onChange={(e) => (setDraft((d) => ({ ...d, [c.key]: e.target.value })), setErrors((x) => ({ ...x, [c.key]: undefined })))}
                  aria-invalid={!!errors[c.key]}
                  disabled={demo}
                />
              </Field>
              {current && (
                <span className="row wrap small">
                  <span className="tag ok">On</span>
                  <span className="muted num" style={{ overflowWrap: "anywhere" }}>
                    {current}
                  </span>
                  <Busy busy={busy === c.key} type="button" className="link quiet" onClick={() => clear(c.key, c.label)}>
                    Remove
                  </Busy>
                </span>
              )}
            </div>
          );
        })}
        <p className="small muted">Addresses are kept on the server and only ever shown back shortened. Only https addresses are accepted.</p>
        {demo && <p className="small faint">The demonstration never sends notifications outside the app.</p>}
        {dirty && !demo && (
          <div className="savebar">
            <Busy busy={busy === "save"} className="btn" type="submit">
              Save notifications
            </Busy>
            <button type="button" className="link quiet" onClick={() => (setDraft({}), setErrors({}))}>
              Undo
            </button>
          </div>
        )}
      </form>
      {secret && (
        <div className="sub">
          <h3>Webhook signing secret</h3>
          <p className="muted">
            Each call to your own webhook carries an <code>x-afterglow-signature</code> header: the HMAC-SHA256 of the request body with this secret. Check it so nobody else can pretend to be Afterglow.
          </p>
          <div className="row">
            <input className="input num" readOnly value={secret} onFocus={(e) => e.currentTarget.select()} aria-label="Webhook signing secret" style={{ fontSize: 13 }} />
            <button className="btn ghost" type="button" onClick={() => copy(secret, "Secret")}>
              <Copy aria-hidden />
              Copy
            </button>
          </div>
        </div>
      )}
    </>
  );
}

// ───────────────────────────── currency ─────────────────────────────

function Display({ s }: { s: Settings }) {
  const refresh = useRefresh();
  const codes = [...new Set([...Object.keys(s.display.fx), s.display.currency])].sort();
  const [currency, setCurrency] = useState(s.display.currency);
  const [rates, setRates] = useState<Record<string, string>>(() => Object.fromEntries(codes.map((c) => [c, String(s.display.fx[c] ?? "")])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty = currency !== s.display.currency || codes.some((c) => rates[c] !== String(s.display.fx[c] ?? ""));
  const reset = () => (setCurrency(s.display.currency), setRates(Object.fromEntries(codes.map((c) => [c, String(s.display.fx[c] ?? "")]))), setError(null));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const fx: Record<string, number> = {};
    for (const c of codes) {
      const v = Number(String(rates[c]).replace(",", "."));
      if (!Number.isFinite(v) || v <= 0) return setError(`The rate for ${c} must be a number above zero.`);
      fx[c] = v;
    }
    setBusy(true);
    setError(null);
    try {
      await patchSettings({ display: { currency, fx } });
      await refresh();
      toast(`Costs are shown in ${currency}.`);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="sub" onSubmit={save} noValidate>
      <Field label="Show costs in">
        <select className="select" value={currency} onChange={(e) => setCurrency(e.target.value)} style={{ maxWidth: 220 }}>
          {[...new Set([...CURRENCIES, ...codes])].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </Field>
      <div className="stack s">
        <span className="small" style={{ fontWeight: 500, color: "var(--ink-2)" }}>
          What one unit of each currency is worth, in euros
        </span>
        <div className="fx">
          {codes.map((c) => (
            <FxRow key={c} code={c} value={rates[c] ?? ""} onChange={(v) => setRates((r) => ({ ...r, [c]: v }))} locked={c === "EUR"} />
          ))}
        </div>
      </div>
      <p className="small muted">These are your own approximate rates, used only to add costs together on the Costs page and against the monthly limit. What a printer actually charges is always in its own currency.</p>
      {error && <p className="error-text" role="alert">{error}</p>}
      {dirty && (
        <div className="savebar">
          <Busy busy={busy} className="btn" type="submit">
            Save currency
          </Busy>
          <button type="button" className="link quiet" onClick={reset}>
            Undo
          </button>
        </div>
      )}
    </form>
  );
}

function FxRow({ code, value, onChange, locked }: { code: string; value: string; onChange: (v: string) => void; locked: boolean }) {
  return (
    <>
      <label htmlFor={`fx-${code}`} className="num">
        1 {code}
      </label>
      <input id={`fx-${code}`} className="input num" inputMode="decimal" value={value} readOnly={locked} onChange={(e) => onChange(e.target.value)} />
      <span className="small faint">{locked ? "the base — always 1" : "EUR"}</span>
    </>
  );
}

// ───────────────────────────── data ─────────────────────────────

function YourData({ demo }: { demo: boolean }) {
  const refresh = useRefresh();
  const [open, setOpen] = useState(false);
  const [phrase, setPhrase] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => (setOpen(false), setPhrase(""), setError(null));
  const remove = async (e: FormEvent) => {
    e.preventDefault();
    if (phrase.trim().toLowerCase() !== "delete everything") return setError("Type the two words exactly: delete everything");
    setBusy(true);
    setError(null);
    try {
      await api("/data", { method: "DELETE", body: { confirm: phrase } });
      await refresh();
      close();
      toast("Everything has been deleted. Your account and settings remain.");
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="sub">
        <h3>Take a copy</h3>
        <p className="muted">A zip file with every original photograph and video exactly as it arrived, every postcard that was sent as a print-ready PDF, and a readable file of the rest: recipients, notes, descriptions, milestones, orders and costs.</p>
        <div className="savebar">
          <a className="btn ghost" href="/api/data/export" download>
            <Download aria-hidden />
            Download everything
          </a>
          <span className="small faint">Large archives take a while to prepare.</span>
        </div>
      </div>
      <div className="sub">
        <h3>Delete everything</h3>
        <p className="muted">Removes every photograph and video from this server, along with recipients and their addresses, postcards, orders, milestones, costs and device tokens. It cannot be undone, and there is no backup held anywhere else by Afterglow.</p>
        <div className="savebar">
          <button className="btn danger" onClick={() => setOpen(true)}>
            Delete everything…
          </button>
        </div>
      </div>
      {open && (
        <Sheet title={demo ? "Delete the demonstration's data?" : "Delete everything?"} onClose={close}>
          <form className="stack" onSubmit={remove} noValidate>
            <p>This permanently removes, from this server:</p>
            <ul style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 6 }}>
              <li>every photograph and video, originals included;</li>
              <li>recipients and their addresses;</li>
              <li>every postcard, order record, milestone and cost;</li>
              <li>all device and assistant tokens.</li>
            </ul>
            <p className="muted">Your account, passphrase and settings remain, so you can start again. Cards already at a printer or in the post are not affected. Download a copy first if you might want one.</p>
            <Field label="Type “delete everything” to confirm" error={error}>
              <input className="input" value={phrase} autoComplete="off" autoCapitalize="none" spellCheck={false} onChange={(e) => (setPhrase(e.target.value), setError(null))} aria-invalid={!!error} autoFocus />
            </Field>
            <div className="row wrap" style={{ justifyContent: "flex-end" }}>
              <button type="button" className="btn ghost" onClick={close}>
                Keep everything
              </button>
              <Busy busy={busy} className="btn danger" type="submit">
                Delete it all
              </Busy>
            </div>
          </form>
        </Sheet>
      )}
    </>
  );
}

// ───────────────────────────── demonstration & sign out ─────────────────────────────

function DemoAndExit({ me }: { me: Me }) {
  const [busy, setBusy] = useState<"" | "enter" | "reset" | "exit" | "out">("");
  const go = async (what: "enter" | "reset" | "exit" | "out", path: string) => {
    setBusy(what);
    try {
      await api(path, { method: "POST" });
      window.location.assign("/");
    } catch (err) {
      fail(err);
      setBusy("");
    }
  };
  const demo = me.household.isDemo;
  return (
    <>
      <div className="sub">
        <h3>{demo ? "You are in the demonstration" : "Try things safely"}</h3>
        <p className="muted">
          {demo
            ? "Change anything you like — none of it touches a real household. Resetting rebuilds the nine weeks of invented history from scratch."
            : "Open the demonstration to try the review, the studio or an approval without touching your own memories. Your household is exactly as you left it when you come back."}
        </p>
        <div className="savebar">
          {demo ? (
            <>
              <Busy busy={busy === "reset"} className="btn ghost" onClick={() => go("reset", "/demo/reset")}>
                {busy === "reset" ? "Rebuilding nine weeks of memories…" : "Reset the demonstration"}
              </Busy>
              <Busy busy={busy === "exit"} className="btn" onClick={() => go("exit", "/demo/exit")}>
                Leave the demonstration
              </Busy>
            </>
          ) : (
            <Busy busy={busy === "enter"} className="btn ghost" onClick={() => go("enter", "/demo/enter")}>
              {busy === "enter" ? "Preparing nine weeks of memories…" : "Open the demonstration"}
            </Busy>
          )}
        </div>
      </div>
      {!me.user.guest && (
        <div className="sub">
          <h3>Signed in as {me.user.name}</h3>
          <p className="muted">Signing out ends this browser's session. The weekly run and anything already approved carry on without you.</p>
          <div className="savebar">
            <Busy busy={busy === "out"} className="btn ghost" onClick={() => go("out", "/auth/logout")}>
              Sign out
            </Busy>
          </div>
        </div>
      )}
    </>
  );
}
