// A small BM25 index over everything the surfer has recorded. Used by the
// Knowledge search and to ground the coach (local and AI).
import { tokenize, splitSentences } from './text'
import type { EvidenceKind, KnowledgeItem, Objective, RecordRef, Session, Skill, Source } from './types'
import { clip } from './util'

export interface SearchDoc {
  key: string
  ref: RecordRef
  title: string
  text: string
  date?: string
  /** Who or what the text is from, for labelling. */
  author?: string
  evidence?: EvidenceKind | 'session' | 'objective' | 'source'
  /** For source chunks: the source id the chunk belongs to. */
  sourceId?: string
}

export interface SearchHit {
  doc: SearchDoc
  score: number
  snippet: string
}

export interface CorpusInput {
  sources: Source[]
  items: KnowledgeItem[]
  sessions: Session[]
  objectives: Objective[]
  skills: Skill[]
}

const CHUNK = 700

function chunkText(text: string): string[] {
  const paras = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
  const out: string[] = []
  let cur = ''
  for (const p of paras) {
    if ((cur + '\n\n' + p).length > CHUNK && cur) {
      out.push(cur)
      cur = p
    } else cur = cur ? cur + '\n\n' + p : p
  }
  if (cur) out.push(cur)
  return out.length ? out : [text]
}

function sessionText(s: Session): string {
  const parts = [s.originalText, ...s.addenda.map((a) => a.text)]
  if (s.structured) {
    const st = s.structured
    parts.push(st.summary, ...st.discoveries, ...st.hypotheses, ...st.questions, ...st.improvements)
  }
  return parts.join('\n')
}

export function buildCorpus(input: CorpusInput): SearchDoc[] {
  const skillName = new Map(input.skills.map((s) => [s.id, s.name]))
  const docs: SearchDoc[] = []
  const sourceById = new Map(input.sources.map((s) => [s.id, s]))
  for (const src of input.sources) {
    if (src.deleted) continue
    chunkText(src.originalText || src.missingNote || '').forEach((chunk, i) => {
      docs.push({
        key: `source:${src.id}:${i}`,
        ref: { type: 'source', id: src.id },
        title: src.title,
        text: chunk,
        date: src.date,
        author: src.author,
        evidence: 'source',
        sourceId: src.id,
      })
    })
  }
  for (const it of input.items) {
    if (it.deleted || it.review === 'rejected') continue
    const src = sourceById.get(it.sourceId)
    docs.push({
      key: `item:${it.id}`,
      ref: { type: 'item', id: it.id },
      title: it.skillIds.map((id) => skillName.get(id)).filter(Boolean).join(', ') || src?.title || 'Knowledge',
      text: it.text,
      date: src?.date,
      author: src?.author,
      evidence: it.evidence,
      sourceId: it.sourceId,
    })
  }
  for (const s of input.sessions) {
    if (s.deleted) continue
    docs.push({
      key: `session:${s.id}`,
      ref: { type: 'session', id: s.id },
      title: `Session ${s.date}${s.location ? ' · ' + s.location : ''}`,
      text: sessionText(s),
      date: s.date,
      author: 'Me',
      evidence: 'session',
    })
  }
  for (const o of input.objectives) {
    if (o.deleted) continue
    docs.push({
      key: `objective:${o.id}`,
      ref: { type: 'objective', id: o.id },
      title: `Objective: ${o.title}`,
      text: [o.title, o.rationale, o.looksLike, o.feelsLike, o.howToJudge, ...o.cues.map((c) => c.text)].join('\n'),
      evidence: 'objective',
    })
  }
  return docs
}

export class SearchIndex {
  private docs: SearchDoc[]
  private tf: Map<string, number>[] = []
  private df = new Map<string, number>()
  private len: number[] = []
  private avgLen = 1

  constructor(docs: SearchDoc[]) {
    this.docs = docs
    for (const d of docs) {
      const toks = tokenize(d.title + ' ' + d.text)
      const m = new Map<string, number>()
      for (const t of toks) m.set(t, (m.get(t) ?? 0) + 1)
      this.tf.push(m)
      this.len.push(toks.length)
      for (const t of m.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1)
    }
    this.avgLen = this.len.reduce((a, b) => a + b, 0) / Math.max(1, this.len.length) || 1
  }

  get size(): number {
    return this.docs.length
  }

  search(query: string, opts: { limit?: number; filter?: (d: SearchDoc) => boolean } = {}): SearchHit[] {
    const q = [...new Set(tokenize(query))]
    if (!q.length) return []
    const N = this.docs.length
    const k1 = 1.4
    const b = 0.7
    const hits: SearchHit[] = []
    this.docs.forEach((doc, i) => {
      if (opts.filter && !opts.filter(doc)) return
      let score = 0
      for (const t of q) {
        const f = this.tf[i].get(t)
        if (!f) continue
        const df = this.df.get(t) ?? 0
        const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5))
        score += (idf * f * (k1 + 1)) / (f + k1 * (1 - b + (b * this.len[i]) / this.avgLen))
      }
      // Items are distilled knowledge: favour them slightly over raw chunks.
      if (score > 0 && doc.ref.type === 'item') score *= 1.15
      if (score > 0) hits.push({ doc, score, snippet: snippet(doc.text, q) })
    })
    return hits.sort((a, b) => b.score - a.score).slice(0, opts.limit ?? 20)
  }
}

/** The sentence(s) that best match the query terms. */
export function snippet(text: string, queryTokens: string[]): string {
  const sentences = splitSentences(text)
  if (!sentences.length) return clip(text, 220)
  let best = sentences[0]
  let bestScore = -1
  for (const s of sentences) {
    const toks = new Set(tokenize(s))
    const score = queryTokens.filter((t) => toks.has(t)).length
    if (score > bestScore) {
      best = s
      bestScore = score
    }
  }
  return clip(best, 260)
}
