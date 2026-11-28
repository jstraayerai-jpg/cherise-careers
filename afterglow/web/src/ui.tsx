/** Small reusable pieces. Everything visual lives in styles.css; these add behaviour. */
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { X } from "lucide-react";
import type { Media, OrderMode, PipelineStage } from "@shared/types";
import { PIPELINE_STAGES } from "@shared/types";
import { mediaUrl } from "./api";

// ───────────── formatting ─────────────

export function money(amount: number, currency: string, opts: { cents?: boolean } = {}): string {
  const value = opts.cents ? amount / 100 : amount;
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
  } catch {
    return `${value.toFixed(2)} ${currency}`;
  }
}

export const fmtDate = (iso: string | null | undefined, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "long" }) =>
  iso ? new Intl.DateTimeFormat("en-GB", opts).format(new Date(iso)) : "—";

export const fmtDateTime = (iso: string | null | undefined) => fmtDate(iso, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function ago(iso: string | null | undefined): string {
  if (!iso) return "never";
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 0) return until(iso);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 2) return "yesterday";
  if (s < 86400 * 14) return `${Math.floor(s / 86400)} days ago`;
  return fmtDate(iso, { day: "numeric", month: "short", year: "numeric" });
}

export function until(iso: string): string {
  const s = (Date.parse(iso) - Date.now()) / 1000;
  if (s <= 0) return "now";
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  if (d >= 2) return `in ${d} days`;
  if (d === 1) return h ? `in 1 day, ${h} h` : "in 1 day";
  if (h >= 1) return `in ${h} h`;
  return `in ${Math.max(1, Math.floor(s / 60))} min`;
}

export const bytes = (n: number) => (n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n > 1e6 ? `${(n / 1e6).toFixed(0)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ───────────── photographs ─────────────

export function Photo({ media, variant = "thumb", className = "", style, children, alt }: { media: Pick<Media, "id" | "kind" | "sharing"> & Partial<Media>; variant?: "thumb" | "display"; className?: string; style?: React.CSSProperties; children?: ReactNode; alt?: string }) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    if (ref.current?.complete && ref.current.naturalWidth > 0) setLoaded(true);
  }, []);
  const description = alt ?? media.analysis?.description ?? media.note ?? (media.kind === "video" ? "Video" : "Photograph");
  return (
    <div className={`photo ${media.sharing === "private" ? "private" : ""} ${className}`} style={style}>
      {!failed && media.status !== "processing" && media.status !== "error" && (
        <img ref={ref} src={mediaUrl(media.id, variant)} alt={description} loading="lazy" decoding="async" draggable={false} className={loaded ? "loaded" : ""} onLoad={() => setLoaded(true)} onError={() => setFailed(true)} />
      )}
      {children}
    </div>
  );
}

// ───────────── the seven steps ─────────────

export function Steps({ stage }: { stage: PipelineStage }) {
  const at = PIPELINE_STAGES.indexOf(stage);
  return (
    <ol className="steps" aria-label={`This week is at: ${stage}`}>
      {PIPELINE_STAGES.map((s, i) => (
        <li key={s} className={i < at ? "done" : i === at ? "now" : ""} aria-current={i === at ? "step" : undefined}>
          {s}
        </li>
      ))}
    </ol>
  );
}

/** Simulated and test orders are always marked — the same tag everywhere. */
export function ModeTag({ mode }: { mode: OrderMode }) {
  if (mode === "live") return <span className="tag ok">Real post</span>;
  if (mode === "test") return <span className="tag sim">Printer test · not mailed</span>;
  return <span className="tag sim">Simulated · not mailed</span>;
}

// ───────────── sheet (modal on desktop, bottom sheet on a phone) ─────────────

export function Sheet({ title, onClose, children, footer, wide, label }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean; label?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab" && ref.current) {
        const focusable = ref.current.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) (e.preventDefault(), last.focus());
        else if (!e.shiftKey && document.activeElement === last) (e.preventDefault(), first.focus());
      }
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    ref.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`sheet ${wide ? "wide" : ""}`} role="dialog" aria-modal="true" aria-label={label ?? (typeof title === "string" ? title : undefined)} ref={ref} tabIndex={-1}>
        <header>
          <h3>{title}</h3>
          <button className="iconbtn" onClick={onClose} aria-label="Close">
            <X />
          </button>
        </header>
        <div className="body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </div>
  );
}

// ───────────── toasts ─────────────

interface Toast {
  id: number;
  message: string;
  bad?: boolean;
  action?: { label: string; run: () => void };
}
let toasts: Toast[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function toast(message: string, opts: { bad?: boolean; action?: Toast["action"]; ms?: number } = {}): void {
  const id = Date.now() + Math.random();
  toasts = [...toasts.slice(-2), { id, message, bad: opts.bad, action: opts.action }];
  emit();
  setTimeout(() => {
    toasts = toasts.filter((t) => t.id !== id);
    emit();
  }, opts.ms ?? (opts.bad ? 7000 : 4200));
}

/** Show a failure in the parent's terms. Always says what did not happen. */
export const fail = (err: unknown) => toast(err instanceof Error ? err.message : "That didn't work. Nothing was changed.", { bad: true });

export function Toasts() {
  const list = useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => toasts,
  );
  return (
    <div className="toasts" role="status" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className={`toast ${t.bad ? "bad" : ""}`}>
          <span>{t.message}</span>
          {t.action && (
            <button className="link" onClick={t.action.run}>
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

// ───────────── form pieces ─────────────

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string | null; children: ReactNode }) {
  return (
    <label className="field">
      <span>
        {label}
        {hint && <span className="hint"> · {hint}</span>}
      </span>
      {children}
      {error && <span className="error-text">{error}</span>}
    </label>
  );
}

export function Toggle({ checked, onChange, title, children, disabled }: { checked: boolean; onChange: (v: boolean) => void; title: string; children?: ReactNode; disabled?: boolean }) {
  return (
    <label className="toggle">
      <span className="stack s">
        <strong style={{ fontWeight: 500 }}>{title}</strong>
        {children && <span className="small muted">{children}</span>}
      </span>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="track" aria-hidden />
    </label>
  );
}

export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { id: T; label: string }[]; label: string }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={value === o.id} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty fade-in">
      {icon && <div className="mark">{icon}</div>}
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function Loading({ lines = 3 }: { lines?: number }) {
  return (
    <div className="stack" aria-busy="true" aria-label="Loading">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="skeleton" style={{ height: i === 0 ? 34 : 16, width: `${[52, 86, 70, 78][i % 4]}%` }} />
      ))}
    </div>
  );
}

export function ErrorNote({ error, retry }: { error: unknown; retry?: () => void }) {
  return (
    <div className="notice bad" role="alert">
      <span className="grow">{error instanceof Error ? error.message : "This could not be loaded."}</span>
      {retry && (
        <button className="link" onClick={retry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function Spinner() {
  return <span className="spinner" aria-hidden />;
}

/** A button that shows it is working and cannot be pressed twice. */
export function Busy({ busy, children, ...rest }: { busy: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button {...rest} disabled={busy || rest.disabled} aria-busy={busy}>
      {busy && <Spinner />}
      {children}
    </button>
  );
}
