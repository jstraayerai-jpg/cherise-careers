import { ArrowLeft, Check, ChevronRight } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { useHousehold } from '../data/household'
import { titleCase } from '../domain/pack'
import { describeStatus, moduleProgress, progressSentence, topicStatus, type TopicState } from '../domain/status'
import type { Topic } from '../domain/types'
import { cx, Notice, Page } from '../ui/kit'
import { topicsOf } from './BuildHome'

const DOT: Record<TopicState, string> = {
  not_started: 'border-line-strong bg-raised',
  in_discussion: 'border-blue-500 bg-blue-100',
  deferred: 'border-sand-700/40 bg-sand-100',
  declined: 'border-clay-700/40 bg-clay-100',
  agreed: 'border-sage-600 bg-sage-600 text-white',
}

export function SafetyNote() {
  return (
    <Notice tone="blue" title="Your safety comes first">
      Your safety, your privacy and your right to step away from an interaction that feels unsafe never depend on an agreement here. Please
      don’t record a personal safety plan in this shared space.
    </Notice>
  )
}

export function ModuleScreen() {
  const { moduleKey } = useParams()
  const { data, byTopic, me } = useHousehold()
  const module = data.modules.find((m) => m.key === moduleKey)
  if (!module) return <Page><p>That module doesn’t exist.</p><Link to="/build" className="text-blue-700 underline">Back to Build</Link></Page>

  const topics = topicsOf(module, data.topics)
  const progress = moduleProgress(topics, byTopic)
  const groups: { label: string; topics: Topic[] }[] = []
  for (const topic of topics) {
    const last = groups[groups.length - 1]
    if (last && last.label === topic.group_label) last.topics.push(topic)
    else groups.push({ label: topic.group_label, topics: [topic] })
  }

  return (
    <Page>
      <Link to="/build" className="no-print -ml-2 inline-flex min-h-12 items-center gap-1.5 rounded-xl px-2 font-semibold text-blue-700">
        <ArrowLeft aria-hidden className="size-5" /> Build
      </Link>
      <div className="animate-rise mt-2">
        <p className="eyebrow">Module {module.position}</p>
        <h1 className="mt-1 text-3xl">{module.title}</h1>
        {module.summary ? <p className="mt-3 text-lg text-ink-soft">{module.summary}</p> : null}
        <p className="mt-3 text-[0.9375rem] text-ink-faint">{progressSentence(progress)}</p>
      </div>

      {module.key === 'communication' ? <div className="mt-6"><SafetyNote /></div> : null}

      {topics.length === 0 ? (
        <div className="mt-8">
          <Notice tone="sand" title="Nothing here yet">
            The topics for this module come from the Family Agreement Workshop document. Once it has been imported (Household → Source
            documents), they will appear here.
          </Notice>
        </div>
      ) : (
        groups.map((group) => (
          <section key={group.label || 'all'} className="mt-8">
            {group.label ? <h2 className="eyebrow mb-3 font-sans">{titleCase(group.label)}</h2> : null}
            <ul className="overflow-hidden rounded-2xl border border-line bg-raised shadow-soft">
              {group.topics.map((topic) => {
                const status = topicStatus(byTopic.get(topic.id) ?? [])
                return (
                  <li key={topic.id} className="border-b border-line last:border-0">
                    <Link to={`/build/${module.key}/${topic.key}`} className="flex min-h-16 items-center gap-4 px-5 py-3 transition-colors hover:bg-surface">
                      <span className={cx('grid size-6 shrink-0 place-items-center rounded-full border', DOT[status.state])} aria-hidden>
                        {status.state === 'agreed' ? <Check className="size-4" strokeWidth={3} /> : null}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold leading-snug">{topic.title}</span>
                        <span className="block text-[0.9375rem] text-ink-soft">{describeStatus(status, me.user_id, data.members)}</span>
                      </span>
                      <ChevronRight aria-hidden className="size-5 shrink-0 text-ink-faint" />
                    </Link>
                  </li>
                )
              })}
            </ul>
          </section>
        ))
      )}
    </Page>
  )
}
