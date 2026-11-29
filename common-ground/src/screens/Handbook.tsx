import { Printer, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { buildFullBackup, fileStem } from '../data/exports'
import { useHousehold } from '../data/household'
import {
  actionLine, buildHandbook, formatDate, groupAreas, handbookMarkdown, ownerDisplay, type HandbookEntry, type UnresolvedItem,
} from '../domain/handbook'
import { titleCase } from '../domain/pack'
import { AgreementView } from '../ui/AgreementView'
import { Button, Card, cx, Disclosure, downloadFile, ErrorText, Notice, Page, useAction } from '../ui/kit'

function matches(query: string, ...texts: (string | undefined)[]): boolean {
  if (!query) return true
  const haystack = texts.filter(Boolean).join(' ').toLowerCase()
  return query.toLowerCase().split(/\s+/).every((word) => haystack.includes(word))
}

function Allocation({ query, print = false }: { query: string; print?: boolean }) {
  const { data } = useHousehold()
  const doc = data.documents.find((d) => d.kind === 'responsibility_agreement')
  const groups = groupAreas(data.areas)
    .map((g) => ({ ...g, areas: g.areas.filter((a) => matches(query, a.name, a.description, a.owner_label, ownerDisplay(a, data.members), g.category)) }))
    .filter((g) => g.areas.length > 0)

  if (data.areas.length === 0) {
    return <Notice tone="sand">The Household Responsibility Agreement hasn’t been imported yet.</Notice>
  }
  if (groups.length === 0) return null
  return (
    <section aria-labelledby="allocation-heading">
      <h2 id="allocation-heading" className="text-2xl">Responsibility allocation</h2>
      <p className="mt-1 text-[0.9375rem] text-ink-soft">
        From the {doc?.title ?? 'Household Responsibility Agreement'}
        {doc?.document_date ? `, dated ${formatDate(doc.document_date)}` : ''}. This allocation is authoritative.
      </p>
      <div className="mt-4 grid gap-5">
        {groups.map((group) => (
          <div key={group.category}>
            <h3 className="eyebrow mb-2 font-sans">{titleCase(group.category)}</h3>
            <ul className={cx('overflow-hidden rounded-2xl border border-line bg-raised', !print && 'shadow-soft')}>
              {group.areas.map((area) => (
                <li key={area.id} className="grid gap-0.5 border-b border-line px-4 py-3 last:border-0 sm:grid-cols-[1fr_auto] sm:gap-4">
                  <div>
                    <p className="font-semibold leading-snug">{area.name}</p>
                    {area.description ? <p className="text-[0.9375rem] text-ink-soft">{area.description}</p> : null}
                  </div>
                  <p
                    className={cx(
                      'text-[0.9375rem] font-semibold sm:text-right',
                      area.owner_kind === 'member' ? 'text-ink' : area.owner_kind === 'joint' ? 'text-sage-700' : 'text-blue-700',
                    )}
                  >
                    {ownerDisplay(area, data.members)}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  )
}

function Entry({ entry, print = false }: { entry: HandbookEntry; print?: boolean }) {
  return (
    <article className={cx('rounded-2xl border border-line bg-raised p-5', !print && 'shadow-soft')}>
      <h3 className="text-xl">{entry.topic.title}</h3>
      <div className="mt-3"><AgreementView topic={entry.topic} version={entry.version} /></div>
      {entry.amendmentOpen ? (
        <p className="mt-3 text-[0.9375rem] text-blue-700">
          A change to this agreement is being discussed. This wording stays in force until you both approve a new one.
        </p>
      ) : null}
      {!print ? (
        <Link
          to={`/build/${entry.module.key}/${entry.topic.key}`}
          className="mt-3 inline-flex min-h-12 items-center font-semibold text-blue-700 underline-offset-2 hover:underline"
        >
          {entry.amendmentOpen ? 'Open the amendment' : 'Review or propose an amendment'}
        </Link>
      ) : null}
    </article>
  )
}

function UnresolvedList({ heading, items, showNote, print }: { heading: string; items: UnresolvedItem[]; showNote?: boolean; print?: boolean }) {
  if (items.length === 0) return null
  return (
    <div>
      <h3 className="eyebrow mb-2 font-sans">{heading}</h3>
      <ul className="grid gap-1">
        {items.map(({ topic, module, version }) => (
          <li key={topic.id}>
            {print ? (
              <span>{module.title}: {topic.title}</span>
            ) : (
              <Link to={`/build/${module.key}/${topic.key}`} className="inline-flex min-h-11 items-center text-blue-700 underline-offset-2 hover:underline">
                {topic.title}
              </Link>
            )}
            {showNote && version?.status_note.trim() ? <span className="text-ink-soft"> ({version.status_note.trim()})</span> : null}
          </li>
        ))}
      </ul>
    </div>
  )
}

function HandbookBody({ query, print = false }: { query: string; print?: boolean }) {
  const { data } = useHousehold()
  const handbook = useMemo(() => buildHandbook(data), [data])
  const sections = handbook.sections
    .map((s) => ({
      ...s,
      entries: s.entries.filter((e) => matches(query, e.topic.title, e.version.wording, e.version.additional_details, JSON.stringify(e.version.details), s.heading)),
    }))
    .filter((s) => (query ? s.entries.length > 0 : true))
  const openActions = data.actions.filter((a) => a.status === 'open')
  const u = handbook.unresolved
  const anyUnresolved = u.declined.length + u.deferred.length + u.inDiscussion.length + u.notStarted.length > 0
  const nothingFound = query && sections.length === 0

  return (
    <div className="grid gap-10">
      <Allocation query={query} print={print} />

      {sections.map((section) => (
        <section key={section.key} aria-label={section.heading}>
          <h2 className="text-2xl">{section.heading}</h2>
          {section.entries.length === 0 ? (
            <p className="mt-2 text-ink-faint">Nothing agreed yet.</p>
          ) : (
            <div className="mt-4 grid gap-4">{section.entries.map((entry) => <Entry key={entry.topic.id} entry={entry} print={print} />)}</div>
          )}
        </section>
      ))}

      {nothingFound ? <p className="text-ink-soft">No active agreement mentions “{query}”.</p> : null}

      {!query && openActions.length ? (
        <section>
          <h2 className="text-2xl">Implementation actions</h2>
          <ul className="mt-3 grid list-disc gap-1 pl-5">{openActions.map((a) => <li key={a.id}>{actionLine(a, data.members)}</li>)}</ul>
        </section>
      ) : null}

      {!query && anyUnresolved ? (
        <section aria-label="Not agreed" className={cx('rounded-2xl border border-dashed border-line-strong p-5', print && 'break-before-page')}>
          <h2 className="text-2xl">Not agreed</h2>
          <p className="mt-1 text-[0.9375rem] text-ink-soft">
            None of the following is an agreement. Draft wording is deliberately not shown here.
          </p>
          <div className="mt-4 grid gap-5">
            <UnresolvedList heading="Declined" items={u.declined} showNote print={print} />
            <UnresolvedList heading="Set aside for later" items={u.deferred} showNote print={print} />
            <UnresolvedList heading="In discussion" items={u.inDiscussion} print={print} />
            {print ? (
              <UnresolvedList heading="Not yet discussed" items={u.notStarted} print />
            ) : u.notStarted.length ? (
              <Disclosure summary={`Not yet discussed (${u.notStarted.length})`}>
                <UnresolvedList heading="" items={u.notStarted} />
              </Disclosure>
            ) : null}
          </div>
        </section>
      ) : null}
    </div>
  )
}

export function Handbook() {
  const { data } = useHousehold()
  const [query, setQuery] = useState('')

  const markdown = () => downloadFile(`${fileStem(data)}-family-agreement.md`, handbookMarkdown(data), 'text/markdown;charset=utf-8')
  const backup = useAction(async () => {
    const full = await buildFullBackup(data)
    downloadFile(`${fileStem(data)}-backup.json`, JSON.stringify(full, null, 2), 'application/json')
  })

  return (
    <Page>
      <div className="animate-rise">
        <p className="eyebrow">Live</p>
        <h1 className="mt-1 text-3xl sm:text-4xl">Family handbook</h1>
        <p className="mt-3 text-lg text-ink-soft">What is in force today: who owns what, and everything you have both approved.</p>
      </div>

      <div className="relative mt-6">
        <Search aria-hidden className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-ink-faint" />
        <input
          type="search"
          aria-label="Search the handbook"
          placeholder="Search the handbook"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="block min-h-12 w-full rounded-xl border border-line-strong bg-raised py-3 pl-12 pr-4 placeholder:text-ink-faint/70 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
        />
      </div>

      <div className="mt-8"><HandbookBody query={query.trim()} /></div>

      <Card className="mt-10">
        <h2 className="text-xl">Keep a copy</h2>
        <p className="mt-1 text-[0.9375rem] text-ink-soft">
          The printed and Markdown versions contain your complete agreement. The backup contains everything, drafts and photographs included,
          and can be restored.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <Link to="/live/print" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-line-strong bg-raised px-5 font-semibold hover:border-sage-500">
            <Printer aria-hidden className="size-5" /> Print or PDF
          </Link>
          <Button onClick={markdown}>Markdown</Button>
          <Button busy={backup.busy} onClick={() => void backup.run()}>Full backup</Button>
        </div>
        <ErrorText>{backup.error}</ErrorText>
      </Card>
    </Page>
  )
}

/** A clean, paper-shaped rendering of the whole agreement for printing or saving as PDF. */
export function PrintView() {
  const { data } = useHousehold()
  return (
    <div className="print-page mx-auto max-w-3xl px-6 py-8">
      <div className="no-print mb-8 flex flex-wrap items-center justify-between gap-3">
        <Link to="/live" className="inline-flex min-h-12 items-center font-semibold text-blue-700">← Back to the handbook</Link>
        <Button variant="primary" onClick={() => window.print()}><Printer aria-hidden className="size-5" /> Print or save as PDF</Button>
      </div>
      <header className="mb-8 border-b border-line pb-6">
        <h1 className="text-4xl">{data.household.name}</h1>
        <p className="mt-1 font-serif text-xl text-ink-soft">Family Agreement</p>
        <p className="mt-3 text-[0.9375rem] text-ink-soft">
          {data.members.map((m) => m.display_name).join(' and ')} · {formatDate(new Date().toISOString())}
        </p>
        <p className="mt-3 text-[0.9375rem] text-ink-soft">
          Every agreement in this document was approved by both of us, separately, in exactly this wording. Topics we have not both approved
          are listed at the end by title only.
        </p>
      </header>
      <HandbookBody query="" print />
    </div>
  )
}
