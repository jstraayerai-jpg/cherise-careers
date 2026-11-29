import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { acceptInvite, createHousehold, myInvites } from '../data/api'
import { useSession } from '../data/session'
import { supabase } from '../data/supabase'
import { Button, Card, ErrorText, TextField, useAction } from '../ui/kit'
import { Brand } from './AuthScreen'

/** Shown to someone who is signed in but not yet part of a household. */
export function Welcome() {
  const { signOut, session } = useSession()
  const queryClient = useQueryClient()
  const invites = useQuery({ queryKey: ['my-invites'], queryFn: () => myInvites(supabase) })
  const [name, setName] = useState('')

  const done = () => queryClient.invalidateQueries({ queryKey: ['my-household'] })
  const join = useAction(async (inviteId: string) => {
    await acceptInvite(supabase, inviteId)
    await done()
  })
  const create = useAction(async () => {
    await createHousehold(supabase, name.trim())
    await done()
  })

  const pending = invites.data ?? []

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-6 py-10">
      <div className="animate-rise grid gap-6">
        <Brand />
        {invites.isLoading ? (
          <p className="text-ink-faint">One moment…</p>
        ) : pending.length > 0 ? (
          pending.map((invite) => (
            <Card key={invite.invite_id}>
              <h1 className="text-2xl">You’ve been invited</h1>
              <p className="mt-2 text-ink-soft">
                {invite.invited_by_name} has invited you to share <strong className="font-semibold text-ink">{invite.household_name}</strong>.
                Once you join, you’ll both see the same agreements, and nothing becomes final without your own approval.
              </p>
              <div className="mt-5 grid gap-3">
                <ErrorText>{join.error}</ErrorText>
                <Button variant="primary" busy={join.busy} onClick={() => void join.run(invite.invite_id)}>
                  Join {invite.household_name}
                </Button>
              </div>
            </Card>
          ))
        ) : (
          <Card>
            <h1 className="text-2xl">Start your household</h1>
            <p className="mt-2 text-ink-soft">
              Give your shared space a name. You’ll invite your co-parent next; they join with their own account and their own say.
            </p>
            <form
              className="mt-5 grid gap-4"
              onSubmit={(e) => {
                e.preventDefault()
                void create.run()
              }}
            >
              <TextField label="Household name" placeholder="Our family" value={name} onChange={(e) => setName(e.target.value)} />
              <ErrorText>{create.error}</ErrorText>
              <Button type="submit" variant="primary" busy={create.busy} disabled={!name.trim()}>Create household</Button>
            </form>
            <p className="mt-4 text-[0.9375rem] text-ink-faint">
              Expecting an invitation? It is tied to the e-mail address it was sent to. You’re signed in as {session?.user.email}.
            </p>
          </Card>
        )}
        <Button variant="quiet" onClick={() => void signOut()}>Sign out</Button>
      </div>
    </main>
  )
}
