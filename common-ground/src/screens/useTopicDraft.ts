import { useCallback, useEffect, useRef, useState } from 'react'
import { saveDraft } from '../data/api'
import { useHousehold } from '../data/household'
import { supabase } from '../data/supabase'
import type { AgreementVersion, DraftContent, Topic } from '../domain/types'
import type { SaveState } from '../ui/kit'

// The shared working draft for one topic, as edited on this device.
//
//  * Every change is written to local storage at once, then saved to the
//    server a moment later. A refresh or a dropped connection loses nothing.
//  * Saves name the revision they were based on. If the other person saved in
//    the meantime the server refuses, and the two versions are shown side by
//    side for a decision. Nothing is ever overwritten silently.

const SAVE_DELAY_MS = 900

export function contentOf(version: AgreementVersion): DraftContent {
  return { wording: version.wording, details: version.details ?? {}, additional_details: version.additional_details }
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, canonical(v)]),
    )
  }
  return value
}

export function sameContent(a: DraftContent, b: DraftContent): boolean {
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b))
}

interface Journal {
  baseRevision: number
  content: DraftContent
}

function readJournal(key: string): Journal | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as Journal) : null
  } catch {
    return null
  }
}

function writeJournal(key: string, journal: Journal | null) {
  try {
    if (journal) localStorage.setItem(key, JSON.stringify(journal))
    else localStorage.removeItem(key)
  } catch {
    // Storage may be unavailable (private browsing); the server save still happens.
  }
}

export interface TopicDraft {
  content: DraftContent
  /** The server's version this device's content is based on, if a draft exists yet. */
  base: AgreementVersion | null
  saveState: SaveState
  /** The other person's newer version, when both edited at once. */
  conflict: AgreementVersion | null
  /** Set briefly when the other person's changes were brought in. */
  remoteNote: string
  change(update: (current: DraftContent) => DraftContent): void
  /** Waits until everything is saved. With `create`, makes sure a draft exists even if nothing was edited. */
  flush(create?: boolean): Promise<AgreementVersion | null>
  keepMine(): Promise<void>
  keepTheirs(): void
  reportConflict(theirs: AgreementVersion): void
  retry(): void
  /** True while a conflict or a failed save stands in the way of further steps. */
  blocked(): boolean
}

export function useTopicDraft(topic: Topic, serverOpen: AgreementVersion | null, initial: DraftContent): TopicDraft {
  const { applyVersion, me, nameOf } = useHousehold()
  const journalKey = `cg:draft:${topic.id}:${me.user_id}`

  const [content, setContent] = useState<DraftContent>(() => (serverOpen ? contentOf(serverOpen) : initial))
  const [base, setBase] = useState<AgreementVersion | null>(serverOpen)
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const [conflict, setConflict] = useState<AgreementVersion | null>(null)
  const [remoteNote, setRemoteNote] = useState('')

  const contentRef = useRef(content)
  const baseRef = useRef(base)
  const dirtyRef = useRef(false)
  const conflictRef = useRef<AgreementVersion | null>(null)
  const inFlight = useRef<Promise<AgreementVersion | null> | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const failed = useRef(false)

  const adopt = useCallback((version: AgreementVersion) => {
    baseRef.current = version
    setBase(version)
  }, [])

  const raiseConflict = useCallback((theirs: AgreementVersion) => {
    conflictRef.current = theirs
    setConflict(theirs)
    setSaveState('idle')
  }, [])

  const save = useCallback(
    async (force = false): Promise<AgreementVersion | null> => {
      if (inFlight.current) await inFlight.current
      if (conflictRef.current) return null
      if (!dirtyRef.current && !(force && !baseRef.current)) return baseRef.current

      const sent = contentRef.current
      setSaveState('saving')
      const attempt = (async () => {
        try {
          const result = await saveDraft(supabase, topic.id, baseRef.current?.revision ?? 0, sent)
          if (result.status === 'conflict') {
            if (sameContent(contentOf(result.version), sent)) {
              // Both arrived at the same text; nothing to decide.
              adopt(result.version)
            } else {
              raiseConflict(result.version)
              return null
            }
          } else {
            adopt(result.version)
            applyVersion(result.version)
          }
          failed.current = false
          if (contentRef.current === sent) {
            dirtyRef.current = false
            writeJournal(journalKey, null)
            setSaveState('saved')
          } else {
            writeJournal(journalKey, { baseRevision: baseRef.current?.revision ?? 0, content: contentRef.current })
          }
          return baseRef.current
        } catch {
          failed.current = true
          setSaveState('error')
          return null
        } finally {
          inFlight.current = null
        }
      })()
      inFlight.current = attempt
      return attempt
    },
    [adopt, applyVersion, journalKey, raiseConflict, topic.id],
  )

  const schedule = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      timer.current = null
      void save().then(() => {
        if (dirtyRef.current && !conflictRef.current && !failed.current) schedule()
      })
    }, SAVE_DELAY_MS)
  }, [save])

  const change = useCallback(
    (update: (current: DraftContent) => DraftContent) => {
      const next = update(contentRef.current)
      contentRef.current = next
      dirtyRef.current = true
      setContent(next)
      setRemoteNote('')
      if (!conflictRef.current) setSaveState('dirty')
      writeJournal(journalKey, { baseRevision: baseRef.current?.revision ?? 0, content: next })
      if (!conflictRef.current) schedule()
    },
    [journalKey, schedule],
  )

  const flush = useCallback(
    async (create = false): Promise<AgreementVersion | null> => {
      if (timer.current) {
        clearTimeout(timer.current)
        timer.current = null
      }
      for (let attempt = 0; attempt < 4; attempt++) {
        const version = await save(create)
        if (conflictRef.current || failed.current) return null
        if (!dirtyRef.current) return version
      }
      return dirtyRef.current ? null : baseRef.current
    },
    [save],
  )

  // Recover unsaved work left behind by a refresh or a closed tab.
  useEffect(() => {
    const journal = readJournal(journalKey)
    if (!journal) return
    const serverContent = serverOpen ? contentOf(serverOpen) : initial
    // A journal written against a draft that no longer exists (it was approved,
    // set aside or declined since) has nothing left to apply to.
    if ((journal.baseRevision > 0 && !serverOpen) || sameContent(journal.content, serverContent)) {
      writeJournal(journalKey, null)
      return
    }
    contentRef.current = journal.content
    dirtyRef.current = true
    setContent(journal.content)
    if (journal.baseRevision === (serverOpen?.revision ?? 0)) {
      setSaveState('dirty')
      schedule()
    } else if (serverOpen) {
      raiseConflict(serverOpen)
    }
    // Runs once per topic: the component is keyed by topic.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Notice the other person's changes arriving through the shared data.
  useEffect(() => {
    if (!serverOpen) return
    const current = baseRef.current
    if (current && serverOpen.id === current.id && serverOpen.revision === current.revision) {
      adopt(serverOpen) // approvals may have changed
      return
    }
    if (current && serverOpen.id === current.id && serverOpen.revision < current.revision) return
    if (!dirtyRef.current) {
      adopt(serverOpen)
      contentRef.current = contentOf(serverOpen)
      setContent(contentRef.current)
      if (serverOpen.updated_by && serverOpen.updated_by !== me.user_id) {
        setRemoteNote(`${nameOf(serverOpen.updated_by)} made changes. You’re looking at the latest.`)
      }
    } else if (sameContent(contentRef.current, contentOf(serverOpen))) {
      adopt(serverOpen)
      dirtyRef.current = false
      writeJournal(journalKey, null)
      setSaveState('saved')
    } else {
      raiseConflict(serverOpen)
    }
  }, [serverOpen, adopt, raiseConflict, journalKey, me.user_id, nameOf])

  // Leaving the page: try to get the last edits to the server.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden' && dirtyRef.current) void flush()
    }
    document.addEventListener('visibilitychange', onHide)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      if (timer.current) clearTimeout(timer.current)
      if (dirtyRef.current && !conflictRef.current) void save()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const keepMine = useCallback(async () => {
    const theirs = conflictRef.current
    if (!theirs) return
    // A deliberate choice to place my text on top of theirs.
    adopt(theirs)
    conflictRef.current = null
    setConflict(null)
    dirtyRef.current = true
    await flush()
  }, [adopt, flush])

  const keepTheirs = useCallback(() => {
    const theirs = conflictRef.current
    if (!theirs) return
    adopt(theirs)
    contentRef.current = contentOf(theirs)
    setContent(contentRef.current)
    dirtyRef.current = false
    conflictRef.current = null
    setConflict(null)
    writeJournal(journalKey, null)
    setSaveState('saved')
  }, [adopt, journalKey])

  const retry = useCallback(() => {
    failed.current = false
    void flush()
  }, [flush])

  const blocked = useCallback(() => conflictRef.current !== null || failed.current, [])

  return { content, base, saveState, conflict, remoteNote, change, flush, keepMine, keepTheirs, reportConflict: raiseConflict, retry, blocked }
}
