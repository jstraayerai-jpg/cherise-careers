// Small, consistent building blocks. Large tap targets (44px+), high contrast,
// one serif for titles and the read-out, one sans for everything else.
import { ChevronLeft, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, type ButtonHTMLAttributes, type ReactNode, type TextareaHTMLAttributes, type InputHTMLAttributes } from 'react'
import { Link, useNavigate } from 'react-router'
import type { EvidenceKind } from '../domain/types'
import { EVIDENCE_LABEL } from '../domain/types'

export function cx(...xs: (string | false | null | undefined)[]) {
  return xs.filter(Boolean).join(' ')
}

export function Page({
  title,
  kicker,
  back,
  actions,
  children,
  wide,
}: {
  title: ReactNode
  kicker?: ReactNode
  back?: string | true
  actions?: ReactNode
  children: ReactNode
  wide?: boolean
}) {
  const nav = useNavigate()
  return (
    <div className={cx('mx-auto px-5 pb-32 pt-[calc(env(safe-area-inset-top)+20px)]', wide ? 'max-w-3xl' : 'max-w-xl')}>
      <header className="mb-6">
        {back && (
          <button
            onClick={() => (back === true ? nav(-1) : nav(back))}
            className="-ml-2 mb-2 flex h-11 items-center gap-1 rounded-full pr-3 pl-1 text-[15px] text-sea"
            aria-label="Back"
          >
            <ChevronLeft size={20} /> Back
          </button>
        )}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {kicker && <div className="mb-1 text-[13px] font-medium tracking-wide text-ink-3 uppercase">{kicker}</div>}
            <h1 className="font-serif text-[34px] leading-[1.1] font-medium tracking-tight text-ink">{title}</h1>
          </div>
          {actions && <div className="flex shrink-0 items-center gap-1 pt-1">{actions}</div>}
        </div>
      </header>
      {children}
    </div>
  )
}

export function Section({ title, aside, children, className }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('mb-8', className)}>
      {(title || aside) && (
        <div className="mb-3 flex items-baseline justify-between gap-3">
          {title && <h2 className="text-[13px] font-semibold tracking-wide text-ink-3 uppercase">{title}</h2>}
          {aside}
        </div>
      )}
      {children}
    </section>
  )
}

export function Card({ children, className, as: As = 'div', ...rest }: { children: ReactNode; className?: string; as?: 'div' | 'article' | 'li' } & Record<string, unknown>) {
  return (
    <As className={cx('rounded-3xl border border-line bg-white p-5', className)} {...rest}>
      {children}
    </As>
  )
}

type BtnVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'quiet'
const BTN: Record<BtnVariant, string> = {
  primary: 'bg-sea-deep text-white active:bg-sea disabled:bg-ink-3/40',
  secondary: 'bg-white text-sea-deep border border-line active:bg-sand disabled:text-ink-3',
  ghost: 'bg-transparent text-sea active:bg-sea-50 disabled:text-ink-3',
  danger: 'bg-white text-danger border border-danger/30 active:bg-danger-50',
  quiet: 'bg-sand text-ink active:bg-line disabled:text-ink-3',
}

export function Button({
  variant = 'secondary',
  size = 'md',
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <button
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-full font-medium transition-colors disabled:cursor-not-allowed',
        size === 'lg' ? 'h-14 px-6 text-[17px]' : size === 'sm' ? 'h-9 px-3.5 text-[14px]' : 'h-11 px-5 text-[16px]',
        BTN[variant],
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  )
}

export function LinkButton({ to, children, variant = 'secondary', className }: { to: string; children: ReactNode; variant?: BtnVariant; className?: string }) {
  return (
    <Link to={to} className={cx('inline-flex h-11 items-center justify-center gap-2 rounded-full px-5 text-[16px] font-medium', BTN[variant], className)}>
      {children}
    </Link>
  )
}

export function IconButton({ label, children, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button aria-label={label} title={label} className={cx('flex h-11 w-11 items-center justify-center rounded-full text-ink-2 active:bg-sand', className)} {...rest}>
      {children}
    </button>
  )
}

export function Chip({ selected, children, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { selected?: boolean }) {
  return (
    <button
      aria-pressed={selected}
      className={cx(
        'inline-flex min-h-10 items-center gap-1.5 rounded-full border px-4 py-1.5 text-[15px] transition-colors',
        selected ? 'border-sea-deep bg-sea-deep text-white' : 'border-line bg-white text-ink-2 active:bg-sand',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  )
}

export function Segmented<T extends string>({ options, value, onChange, label }: { options: { value: T; label: string }[]; value: T | undefined; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-full bg-sand p-1">
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx('h-10 flex-1 rounded-full px-3 text-[15px] font-medium transition-colors', value === o.value ? 'bg-white text-ink shadow-sm' : 'text-ink-3')}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

const EVIDENCE_STYLE: Record<EvidenceKind, string> = {
  coach: 'bg-sea-50 text-sea-deep',
  self_report: 'bg-sand text-ink-2',
  ai: 'bg-warn-50 text-warn',
  hypothesis: 'bg-violet-50 text-violet',
  visual: 'bg-good-50 text-good',
  reference: 'bg-sand text-ink-3',
}

export function EvidenceBadge({ kind, verbatim, attributedTo }: { kind: EvidenceKind; verbatim?: boolean; attributedTo?: string }) {
  let label = EVIDENCE_LABEL[kind]
  if (kind === 'coach') label = verbatim ? 'Coach · quote' : 'Coach · paraphrase'
  if (kind === 'self_report' && attributedTo) label = `My recollection of ${attributedTo.split(' ')[0]}`
  if (kind === 'ai') label = 'AI · unverified'
  return <span className={cx('inline-flex items-center rounded-full px-2.5 py-0.5 text-[12px] font-semibold tracking-wide whitespace-nowrap', EVIDENCE_STYLE[kind])}>{label}</span>
}

export function Badge({ tone = 'neutral', children }: { tone?: 'neutral' | 'sea' | 'warn' | 'good' | 'danger' | 'violet'; children: ReactNode }) {
  const t = {
    neutral: 'bg-sand text-ink-2',
    sea: 'bg-sea-50 text-sea-deep',
    warn: 'bg-warn-50 text-warn',
    good: 'bg-good-50 text-good',
    danger: 'bg-danger-50 text-danger',
    violet: 'bg-violet-50 text-violet',
  }[tone]
  return <span className={cx('inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-[12px] font-semibold tracking-wide whitespace-nowrap', t)}>{children}</span>
}

export function Field({ label, hint, children, htmlFor }: { label: string; hint?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="mb-5">
      <label htmlFor={htmlFor} className="mb-1.5 block text-[14px] font-semibold text-ink-2">
        {label}
      </label>
      {children}
      {hint && <div className="mt-1.5 text-[13px] text-ink-3">{hint}</div>}
    </div>
  )
}

const inputCls = 'w-full rounded-2xl border border-line bg-white px-4 text-[17px] text-ink placeholder:text-ink-3/70 focus:border-sea focus:outline-none'

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx(inputCls, 'h-12', props.className)} />
}

export function TextArea({ minRows = 3, className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & { minRows?: number }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.max(el.scrollHeight + 2, minRows * 27 + 26)}px`
  }, [props.value, minRows])
  return <textarea ref={ref} rows={minRows} {...props} className={cx(inputCls, 'resize-none py-3 leading-[1.55]', className)} />
}

export function Select<T extends string>({ value, onChange, options, ...rest }: { value: T | ''; onChange: (v: T) => void; options: { value: T | ''; label: string }[]; id?: string; 'aria-label'?: string }) {
  return (
    <select {...rest} value={value} onChange={(e) => onChange(e.target.value as T)} className={cx(inputCls, 'h-12 appearance-none bg-white')}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  )
}

export function Notice({ tone = 'info', title, children, action }: { tone?: 'info' | 'warn' | 'error'; title?: ReactNode; children?: ReactNode; action?: ReactNode }) {
  const t = { info: 'bg-sea-50 text-sea-deep', warn: 'bg-warn-50 text-warn', error: 'bg-danger-50 text-danger' }[tone]
  return (
    <div className={cx('rounded-2xl px-4 py-3 text-[15px]', t)} role={tone === 'error' ? 'alert' : undefined}>
      {title && <div className="font-semibold">{title}</div>}
      {children && <div className={title ? 'mt-0.5' : ''}>{children}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}

export function Empty({ title, children, action }: { title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-3xl border border-dashed border-line px-5 py-8 text-center">
      <div className="font-serif text-[22px] text-ink">{title}</div>
      {children && <div className="mx-auto mt-2 max-w-sm text-[15px] text-ink-3">{children}</div>}
      {action && <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  )
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    panel.current?.focus()
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}>
      <div className="absolute inset-0 bg-ink/30" onClick={onClose} />
      <div ref={panel} tabIndex={-1} className="safe-bottom relative max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-t-[28px] bg-paper px-5 pt-4 pb-6 shadow-2xl outline-none sm:rounded-[28px]">
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-line sm:hidden" />
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="font-serif text-[24px] font-medium">{title}</h2>
          <IconButton label="Close" onClick={onClose}>
            <X size={22} />
          </IconButton>
        </div>
        {children}
      </div>
    </div>
  )
}

export function Divider() {
  return <hr className="my-6 border-line" />
}

/** Engine label: makes it explicit whether AI or the offline rules produced something. */
export function EngineTag({ engine }: { engine?: string }) {
  if (!engine) return null
  const ai = engine.startsWith('ai')
  return <Badge tone={ai ? 'warn' : 'neutral'}>{ai ? 'AI interpretation' : 'Offline rules'}</Badge>
}
