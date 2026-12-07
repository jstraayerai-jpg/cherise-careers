import { ArrowUp, Eraser } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { askCoach } from '../data/ai'
import { useAi, useCoachData, useData, useSafeWrite, useStore, useToast } from '../data/AppData'
import { suggestedQuestions } from '../domain/coach'
import type { CoachMessage } from '../domain/types'
import { newId, nowISO } from '../domain/util'
import { Badge, Chip, IconButton, Page } from '../ui/kit'
import { RefChip } from '../ui/records'

export function CoachScreen() {
  const d = useData()
  const store = useStore()
  const write = useSafeWrite()
  const toast = useToast()
  const data = useCoachData()
  const { ctx: ai } = useAi()
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  const messages = d.coach
  const suggestions = useMemo(() => suggestedQuestions(data), [data])

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [messages.length, busy])

  const ask = async (question: string) => {
    const text = question.trim()
    if (!text || busy) return
    setQ('')
    setBusy(true)
    const mine: CoachMessage = { id: newId('msg'), role: 'me', text, createdAt: nowISO(), updatedAt: nowISO() }
    await write(() => store.put('coach', mine))
    const r = await askCoach(text, data, messages, ai)
    const reply: CoachMessage = {
      id: newId('msg'),
      role: 'coach',
      text: r.value.answer,
      answer: r.value,
      engine: r.engine === 'ai' ? `ai:${ai.status?.model ?? ''}` : 'rules',
      droppedRefs: r.dropped || undefined,
      createdAt: nowISO(),
      updatedAt: nowISO(),
    }
    await write(() => store.put('coach', reply))
    if (r.notice) toast(r.notice)
    setBusy(false)
  }

  return (
    <Page
      title="Coach"
      kicker="Answers from your records"
      actions={
        messages.length > 0 && (
          <IconButton
            label="Clear conversation"
            onClick={() => {
              if (confirm('Clear this conversation? Your records are not affected.')) void write(async () => { for (const m of messages) await store.remove('coach', m.id) })
            }}
          >
            <Eraser size={20} />
          </IconButton>
        )
      }
    >
      {messages.length === 0 && (
        <div className="mb-6">
          <p className="mb-4 text-[15px] text-ink-2">
            Ask anything about your surfing. Every answer separates what your records say from reasoning about them, and names what is missing.
          </p>
          <div className="flex flex-wrap gap-2">
            {suggestions.map((s) => (
              <Chip key={s} onClick={() => void ask(s)} className="text-left">
                {s}
              </Chip>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-5">
        {messages.map((m) =>
          m.role === 'me' ? (
            <div key={m.id} className="flex justify-end">
              <div className="max-w-[85%] rounded-3xl rounded-br-lg bg-sea-deep px-4 py-2.5 text-white">{m.text}</div>
            </div>
          ) : (
            <Answer key={m.id} m={m} d={d} />
          ),
        )}
        {busy && <div className="font-serif text-[18px] text-ink-3">Looking through your records…</div>}
      </div>
      <div ref={end} className="h-24" />

      <form
        onSubmit={(e) => {
          e.preventDefault()
          void ask(q)
        }}
        className="fixed inset-x-0 bottom-[calc(58px+env(safe-area-inset-bottom))] z-20 border-t border-line bg-paper/95 px-4 py-3 backdrop-blur"
      >
        <div className="mx-auto flex max-w-xl items-end gap-2">
          <textarea
            aria-label="Ask your coach"
            rows={1}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void ask(q)
              }
            }}
            placeholder="Ask about your surfing…"
            className="max-h-36 min-h-12 flex-1 resize-none rounded-3xl border border-line bg-white px-4 py-3 text-[17px] focus:border-sea focus:outline-none"
          />
          <button type="submit" aria-label="Ask" disabled={!q.trim() || busy} className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-sea-deep text-white disabled:bg-ink-3/40">
            <ArrowUp size={22} />
          </button>
        </div>
      </form>
    </Page>
  )
}

function Answer({ m, d }: { m: CoachMessage; d: ReturnType<typeof useData> }) {
  const a = m.answer
  const ai = m.engine?.startsWith('ai')
  return (
    <article className="rounded-3xl border border-line bg-white p-5" aria-label="Coach answer">
      <p className="font-serif text-[19px] leading-[1.45] whitespace-pre-wrap">{a?.answer ?? m.text}</p>
      {a && a.known.length > 0 && (
        <div className="mt-4">
          <h3 className="mb-2 text-[12px] font-semibold tracking-wide text-sea uppercase">From your records</h3>
          <ul className="space-y-3">
            {a.known.map((k, i) => (
              <li key={i} className="text-[16px]">
                <div>{k.text}</div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {k.refs.map((r, j) => (
                    <RefChip key={j} r={r} d={d} />
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {a && a.inferred.length > 0 && (
        <div className="mt-4 rounded-2xl bg-violet-50 px-4 py-3">
          <h3 className="mb-1 text-[12px] font-semibold tracking-wide text-violet uppercase">Inference, not in your records</h3>
          <ul className="list-disc space-y-1 pl-4 text-[15px]">
            {a.inferred.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </div>
      )}
      {a && a.gaps.length > 0 && (
        <div className="mt-3 rounded-2xl bg-warn-50 px-4 py-3 text-warn">
          <h3 className="mb-1 text-[12px] font-semibold tracking-wide uppercase">Missing</h3>
          <ul className="list-disc space-y-1 pl-4 text-[15px]">
            {a.gaps.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-2 text-[13px] text-ink-3">
        <Badge tone={ai ? 'warn' : 'neutral'}>{ai ? 'AI answer, citations checked' : 'Offline answer: search and rules'}</Badge>
        {m.droppedRefs ? <span>{m.droppedRefs} citation{m.droppedRefs === 1 ? '' : 's'} removed: not found in your records</span> : null}
      </div>
    </article>
  )
}
