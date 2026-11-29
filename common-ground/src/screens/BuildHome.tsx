import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router'
import { useHousehold } from '../data/household'
import { moduleProgress, progressSentence, topicStatus } from '../domain/status'
import type { Module, Topic } from '../domain/types'
import { Card, Notice, Page } from '../ui/kit'
import { ImportDocuments } from './ImportDocuments'

export function topicsOf(module: Module, topics: Topic[]): Topic[] {
  return topics.filter((t) => t.module_id === module.id).sort((a, b) => a.position - b.position)
}

export function BuildHome() {
  const { data, byTopic, other, me } = useHousehold()
  const modules = [...data.modules].sort((a, b) => a.position - b.position)

  // "Pick up here": something waiting for my approval first, otherwise the first untouched topic.
  const ordered = modules.flatMap((module) => topicsOf(module, data.topics).map((topic) => ({ module, topic })))
  const stateOf = (topic: Topic) => topicStatus(byTopic.get(topic.id) ?? [])
  const next =
    ordered.find(({ topic }) => {
      const open = stateOf(topic).open
      return open?.status === 'draft' && !open.approvals.some((a) => a.user_id === me.user_id)
    }) ??
    ordered.find(({ topic }) => stateOf(topic).state === 'not_started') ??
    null

  return (
    <Page>
      <div className="animate-rise">
        <p className="eyebrow">Build</p>
        <h1 className="mt-1 text-3xl sm:text-4xl">{data.household.name}</h1>
        <p className="mt-3 text-lg text-ink-soft">
          One topic at a time. Talk it through, write down what you agree, and approve it separately. Skip anything you’re not ready for.
        </p>
      </div>

      {!other ? (
        <div className="mt-6">
          <Notice tone="blue" title="You’re here on your own so far">
            You can read and draft, but nothing becomes an agreement until your co-parent has joined and approved it too.{' '}
            <Link to="/household" className="font-semibold text-blue-700 underline underline-offset-2">Invite them</Link>
          </Notice>
        </div>
      ) : null}

      {data.topics.length === 0 ? (
        <section className="mt-8">
          <h2 className="text-2xl">Bring in your documents</h2>
          <p className="mb-5 mt-2 text-ink-soft">The workshop is built from your own source documents. Start with the responsibility agreement.</p>
          <ImportDocuments />
        </section>
      ) : (
        <>
          {next ? (
            <Link to={`/build/${next.module.key}/${next.topic.key}`} className="mt-8 block">
              <Card tone="sage" className="transition-colors hover:border-sage-300">
                <p className="eyebrow text-sage-700">Pick up here</p>
                <p className="mt-1 font-serif text-xl">{next.topic.title}</p>
                <p className="text-ink-soft">{next.module.title}</p>
              </Card>
            </Link>
          ) : null}

          <ol className="mt-8 grid gap-3">
            {modules.map((module) => {
              const topics = topicsOf(module, data.topics)
              const progress = moduleProgress(topics, byTopic)
              const share = progress.total ? progress.agreed / progress.total : 0
              return (
                <li key={module.id}>
                  <Link
                    to={`/build/${module.key}`}
                    className="group flex items-center gap-4 rounded-2xl border border-line bg-raised p-5 shadow-soft transition-colors hover:border-sage-300"
                  >
                    <span className="font-serif text-2xl text-ink-faint" aria-hidden>{module.position}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-serif text-xl leading-snug">{module.title}</span>
                      <span className="mt-1 block text-[0.9375rem] text-ink-soft">
                        {progress.total === 0 ? 'Waiting for the workshop document' : progressSentence(progress)}
                      </span>
                      {progress.total > 0 ? (
                        <span className="mt-3 block h-1 overflow-hidden rounded-full bg-line" aria-hidden>
                          <span className="block h-full rounded-full bg-sage-500 transition-[width] duration-500" style={{ width: `${share * 100}%` }} />
                        </span>
                      ) : null}
                    </span>
                    <ChevronRight aria-hidden className="size-5 shrink-0 text-ink-faint transition-transform group-hover:translate-x-0.5" />
                  </Link>
                </li>
              )
            })}
          </ol>
        </>
      )}
    </Page>
  )
}
