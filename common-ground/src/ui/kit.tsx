import { ChevronDown } from 'lucide-react'
import {
  useEffect, useId, useLayoutEffect, useRef, useState,
  type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes,
} from 'react'

// Small, quiet building blocks. Everything interactive is at least 48px tall.

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ')
}

type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger'

const BUTTON_STYLES: Record<ButtonVariant, string> = {
  primary: 'bg-sage-700 text-white hover:bg-sage-800 active:bg-sage-800 disabled:bg-sage-300',
  secondary: 'bg-raised text-ink border border-line-strong hover:border-sage-500 active:bg-sage-50 disabled:text-ink-faint',
  quiet: 'text-blue-700 hover:bg-blue-50 active:bg-blue-100 disabled:text-ink-faint',
  danger: 'bg-raised text-clay-700 border border-clay-100 hover:bg-clay-50 disabled:text-ink-faint',
}

export function Button({
  variant = 'secondary', busy = false, className, children, disabled, ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; busy?: boolean }) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={cx(
        'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-5 text-base font-semibold transition-colors duration-150 disabled:cursor-not-allowed',
        BUTTON_STYLES[variant],
        className,
      )}
    >
      {children}
    </button>
  )
}

export function Label({ htmlFor, children, hint }: { htmlFor?: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="mb-1.5">
      <label htmlFor={htmlFor} className="block text-[0.9375rem] font-semibold text-ink">
        {children}
      </label>
      {hint ? <p className="mt-0.5 text-[0.9375rem] leading-snug text-ink-faint">{hint}</p> : null}
    </div>
  )
}

const FIELD =
  'block w-full rounded-xl border border-line-strong bg-raised px-4 py-3 text-ink placeholder:text-ink-faint/70 transition-colors focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:bg-surface disabled:text-ink-soft'

export function TextField({
  label, hint, className, id, ...rest
}: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; hint?: ReactNode }) {
  const auto = useId()
  const fieldId = id ?? auto
  return (
    <div className={className}>
      <Label htmlFor={fieldId} hint={hint}>{label}</Label>
      <input id={fieldId} {...rest} className={cx(FIELD, 'min-h-12')} />
    </div>
  )
}

/** A textarea that grows with its content, so nothing scrolls inside the page. */
export function TextArea({
  label, hint, className, id, serif = false, minRows = 2, value, ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: ReactNode; hint?: ReactNode; serif?: boolean; minRows?: number }) {
  const auto = useId()
  const fieldId = id ?? auto
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight + 2}px`
  }, [value])
  return (
    <div className={className}>
      <Label htmlFor={fieldId} hint={hint}>{label}</Label>
      <textarea
        id={fieldId}
        ref={ref}
        rows={minRows}
        value={value}
        {...rest}
        className={cx(FIELD, 'resize-none overflow-hidden', serif && 'agreement-text')}
      />
    </div>
  )
}

export function Card({ children, className, tone = 'plain' }: { children: ReactNode; className?: string; tone?: 'plain' | 'sage' | 'blue' | 'sand' | 'clay' }) {
  const tones = {
    plain: 'bg-raised border-line',
    sage: 'bg-sage-50 border-sage-100',
    blue: 'bg-blue-50 border-blue-100',
    sand: 'bg-sand-50 border-sand-100',
    clay: 'bg-clay-50 border-clay-100',
  }
  return <div className={cx('rounded-2xl border p-5 shadow-soft sm:p-6', tones[tone], className)}>{children}</div>
}

export function Disclosure({ summary, children, defaultOpen = false }: { summary: ReactNode; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  const id = useId()
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl text-left text-base font-semibold text-blue-700"
      >
        <span>{summary}</span>
        <ChevronDown aria-hidden className={cx('size-5 shrink-0 transition-transform duration-200', open && 'rotate-180')} />
      </button>
      {open ? <div id={id} className="animate-fade pt-2">{children}</div> : null}
    </div>
  )
}

export interface ChoiceOption<T extends string> {
  value: T
  label: string
  description?: string
}

/** A group of large, tappable choices. Single or multiple selection. */
export function Choices<T extends string>({
  legend, hint, options, value, onChange, multiple = false, layout = 'wrap', disabled = false,
}: {
  legend: ReactNode
  hint?: ReactNode
  options: ChoiceOption<T>[]
  value: T[]
  onChange(next: T[]): void
  multiple?: boolean
  layout?: 'wrap' | 'stack'
  disabled?: boolean
}) {
  const toggle = (option: T) => {
    if (multiple) onChange(value.includes(option) ? value.filter((v) => v !== option) : [...value, option])
    else onChange(value.includes(option) ? [] : [option])
  }
  return (
    <fieldset disabled={disabled}>
      <legend className="mb-1.5 block text-[0.9375rem] font-semibold text-ink">{legend}</legend>
      {hint ? <p className="-mt-1 mb-2 text-[0.9375rem] leading-snug text-ink-faint">{hint}</p> : null}
      <div className={layout === 'stack' ? 'grid gap-2' : 'flex flex-wrap gap-2'}>
        {options.map((option) => {
          const selected = value.includes(option.value)
          return (
            <button
              key={option.value}
              type="button"
              role={multiple ? 'checkbox' : 'radio'}
              aria-checked={selected}
              onClick={() => toggle(option.value)}
              className={cx(
                'min-h-12 rounded-xl border px-4 py-2.5 text-left transition-colors duration-150',
                selected ? 'border-sage-600 bg-sage-50 text-sage-800 ring-1 ring-sage-600' : 'border-line-strong bg-raised text-ink hover:border-sage-500',
              )}
            >
              <span className="block font-semibold">{option.label}</span>
              {option.description ? <span className="block text-[0.9375rem] leading-snug text-ink-soft">{option.description}</span> : null}
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}

export type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error'

export function SaveIndicator({ state, onRetry }: { state: SaveState; onRetry?: () => void }) {
  const text = { idle: '', dirty: 'Saving…', saving: 'Saving…', saved: 'Saved', error: 'Not saved' }[state]
  return (
    <div role="status" aria-live="polite" data-testid="save-indicator" data-state={state} className="flex min-h-6 items-center gap-2 text-sm">
      {state === 'error' ? (
        <>
          <span className="font-semibold text-clay-700">Not saved</span>
          {onRetry ? (
            <button type="button" onClick={onRetry} className="min-h-10 rounded-lg px-2 font-semibold text-blue-700 underline underline-offset-2">
              Try again
            </button>
          ) : null}
        </>
      ) : (
        <span className={cx('transition-opacity duration-300', state === 'saved' ? 'text-sage-700' : 'text-ink-faint')}>{text}</span>
      )}
    </div>
  )
}

export function Notice({ tone = 'blue', title, children }: { tone?: 'blue' | 'sage' | 'sand' | 'clay'; title?: ReactNode; children: ReactNode }) {
  const tones = {
    blue: 'bg-blue-50 border-blue-100 text-blue-700',
    sage: 'bg-sage-50 border-sage-100 text-sage-800',
    sand: 'bg-sand-50 border-sand-100 text-sand-700',
    clay: 'bg-clay-50 border-clay-100 text-clay-700',
  }
  return (
    <div className={cx('rounded-xl border px-4 py-3 text-[0.9375rem] leading-relaxed', tones[tone])}>
      {title ? <p className="font-semibold">{title}</p> : null}
      <div className="text-ink-soft">{children}</div>
    </div>
  )
}

export function ErrorText({ children }: { children: ReactNode }) {
  if (!children) return null
  return (
    <p role="alert" className="rounded-xl border border-clay-100 bg-clay-50 px-4 py-3 text-[0.9375rem] text-clay-700">
      {children}
    </p>
  )
}

/** Runs an async action, exposing whether it is busy and what went wrong. */
export function useAction<A extends unknown[]>(action: (...args: A) => Promise<unknown>) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const mounted = useRef(true)
  useEffect(() => () => { mounted.current = false }, [])
  const run = async (...args: A) => {
    setBusy(true)
    setError('')
    try {
      await action(...args)
    } catch (e) {
      if (mounted.current) setError(e instanceof Error ? e.message : 'Something went wrong.')
    } finally {
      if (mounted.current) setBusy(false)
    }
  }
  return { run, busy, error, clearError: () => setError('') }
}

export function Page({ children, className }: { children: ReactNode; className?: string }) {
  return <main className={cx('mx-auto w-full max-w-2xl px-5 pb-32 pt-6 sm:px-8 sm:pt-10', className)}>{children}</main>
}

export function downloadFile(filename: string, contents: string, type: string) {
  const url = URL.createObjectURL(new Blob([contents], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
