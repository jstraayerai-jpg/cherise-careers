import { useState, type FormEvent } from 'react'
import { useSession } from '../data/session'
import { Button, ErrorText, Notice, TextField, useAction } from '../ui/kit'

type Mode = 'sign-in' | 'create' | 'forgot'

export function Brand() {
  return (
    <div className="flex items-center gap-3">
      <svg viewBox="0 0 64 40" className="h-8 w-auto" aria-hidden>
        <circle cx="22" cy="20" r="15" fill="none" stroke="#557059" strokeWidth="3" />
        <circle cx="42" cy="20" r="15" fill="none" stroke="#4d6b86" strokeWidth="3" />
      </svg>
      <span className="font-serif text-2xl font-medium tracking-tight">Common Ground</span>
    </div>
  )
}

export function AuthScreen() {
  const session = useSession()
  const [mode, setMode] = useState<Mode>('sign-in')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')

  const submit = useAction(async () => {
    setMessage('')
    if (mode === 'sign-in') {
      await session.signIn(email, password)
    } else if (mode === 'create') {
      const signedIn = await session.signUp(name, email, password)
      if (!signedIn) {
        setMode('sign-in')
        setMessage('Almost there. We’ve sent a confirmation link to your e-mail. Open it, then sign in here.')
      }
    } else {
      await session.requestPasswordReset(email)
      setMode('sign-in')
      setMessage('If that address has an account, a link to set a new password is on its way.')
    }
  })

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    void submit.run()
  }

  const switchTo = (next: Mode) => {
    setMode(next)
    submit.clearError()
    setMessage('')
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-6 py-10">
      <div className="animate-rise">
        <Brand />
        <p className="mt-4 text-lg leading-relaxed text-ink-soft">
          A private place for the two of you to work out, write down and look after your family agreements.
        </p>

        <form onSubmit={onSubmit} className="mt-8 grid gap-4" noValidate>
          <h1 className="text-2xl">
            {mode === 'sign-in' ? 'Sign in' : mode === 'create' ? 'Create your account' : 'Set a new password'}
          </h1>
          {message ? <Notice tone="sage">{message}</Notice> : null}
          {mode === 'create' ? (
            <TextField label="Your first name" autoComplete="given-name" value={name} onChange={(e) => setName(e.target.value)} required />
          ) : null}
          <TextField
            label="E-mail"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            hint={mode === 'create' ? 'If you were invited, use the address your invitation was sent to.' : undefined}
            required
          />
          {mode !== 'forgot' ? (
            <TextField
              label="Password"
              type="password"
              autoComplete={mode === 'create' ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              hint={mode === 'create' ? 'At least 10 characters.' : undefined}
              required
            />
          ) : null}
          <ErrorText>{submit.error}</ErrorText>
          <Button
            type="submit"
            variant="primary"
            busy={submit.busy}
            disabled={!email || (mode !== 'forgot' && !password) || (mode === 'create' && (!name.trim() || password.length < 10))}
          >
            {mode === 'sign-in' ? 'Sign in' : mode === 'create' ? 'Create account' : 'Send me a link'}
          </Button>
        </form>

        <div className="mt-4 grid gap-1">
          {mode !== 'sign-in' ? <Button variant="quiet" onClick={() => switchTo('sign-in')}>I already have an account</Button> : null}
          {mode !== 'create' ? <Button variant="quiet" onClick={() => switchTo('create')}>Create an account</Button> : null}
          {mode === 'sign-in' ? <Button variant="quiet" onClick={() => switchTo('forgot')}>Forgotten your password?</Button> : null}
        </div>

        <p className="mt-8 text-[0.9375rem] leading-relaxed text-ink-faint">
          Invitation only. No advertising, no tracking, nothing shared outside your household.
        </p>
      </div>
    </main>
  )
}

export function NewPasswordScreen() {
  const session = useSession()
  const [password, setPassword] = useState('')
  const save = useAction(() => session.setNewPassword(password))
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-6 py-10">
      <Brand />
      <form
        className="mt-8 grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void save.run()
        }}
      >
        <h1 className="text-2xl">Choose a new password</h1>
        <TextField label="New password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} hint="At least 10 characters." />
        <ErrorText>{save.error}</ErrorText>
        <Button type="submit" variant="primary" busy={save.busy} disabled={password.length < 10}>Save password</Button>
      </form>
    </main>
  )
}
