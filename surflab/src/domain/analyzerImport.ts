// Import an analysis.json produced by the earlier surf-analyzer pipeline
// (pose keyframes read by an AI model). Everything it says is AI evidence,
// unreviewed, and the surfer must confirm the clip shows them.
import { z } from 'zod'
import { matchSkills } from './text'
import type { KnowledgeItem, Skill, Source } from './types'
import { newId } from './util'

const AnalysisSchema = z
  .object({
    ride_title: z.string().optional(),
    clip_label: z.string().optional(),
    ride_summary: z.string(),
    phase_breakdown: z
      .array(z.object({ phase: z.string(), frames: z.array(z.number()).optional(), observation: z.string(), rating: z.string().optional() }).passthrough())
      .default([]),
    priority_fixes: z
      .array(
        z
          .object({
            rank: z.number().optional(),
            fix: z.string(),
            evidence: z.string().optional(),
            why_it_matters: z.string().optional(),
            cue: z.string().optional(),
            drill: z.object({ name: z.string().optional(), how: z.string().optional() }).passthrough().optional(),
          })
          .passthrough(),
      )
      .default([]),
    upper_body: z.object({ head: z.string().optional(), shoulders: z.string().optional(), arms: z.string().optional() }).partial().optional(),
    turns_note: z.string().optional(),
    data_quality_note: z.string().optional(),
    whats_working: z.array(z.string()).default([]),
    one_thing_next_session: z.string().optional(),
  })
  .passthrough()

export type AnalyzerImport = { source: Source; items: KnowledgeItem[] }

export function isAnalyzerJson(raw: unknown): boolean {
  return AnalysisSchema.safeParse(raw).success
}

export function importAnalyzerJson(
  raw: unknown,
  opts: { fileName: string; skills: Skill[]; now: string; date?: string },
): { ok: true; value: AnalyzerImport } | { ok: false; error: string } {
  const parsed = AnalysisSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: 'Not a surf-analyzer analysis.json (missing ride_summary).' }
  const a = parsed.data
  const title = a.ride_title || a.clip_label || opts.fileName.replace(/\.json$/i, '')
  const lines: string[] = [`Summary: ${a.ride_summary}`]
  for (const p of a.phase_breakdown) lines.push(`Phase ${p.phase}${p.rating ? ` (${p.rating})` : ''}: ${p.observation}`)
  for (const f of a.priority_fixes)
    lines.push(
      `Fix ${f.rank ?? ''}: ${f.fix}${f.evidence ? `\n  Evidence: ${f.evidence}` : ''}${f.why_it_matters ? `\n  Why: ${f.why_it_matters}` : ''}${f.cue ? `\n  Cue: ${f.cue}` : ''}${f.drill?.name ? `\n  Drill: ${f.drill.name}${f.drill.how ? ' — ' + f.drill.how : ''}` : ''}`,
    )
  if (a.upper_body) for (const [k, v] of Object.entries(a.upper_body)) if (v) lines.push(`Upper body, ${k}: ${v}`)
  if (a.turns_note) lines.push(`Turns: ${a.turns_note}`)
  if (a.whats_working.length) lines.push(`What's working: ${a.whats_working.join(' · ')}`)
  if (a.one_thing_next_session) lines.push(`One thing next session: ${a.one_thing_next_session}`)
  if (a.data_quality_note) lines.push(`Data quality: ${a.data_quality_note}`)
  const source: Source = {
    id: newId('src'),
    kind: 'ai_analysis',
    title: `AI ride analysis: ${title}`,
    author: 'surf-analyzer (AI)',
    authorRole: 'ai',
    date: opts.date,
    origin: `Imported from ${opts.fileName}`,
    originalText: lines.join('\n'),
    completeness: 'complete',
    missingNote: 'Confirm the clip shows you before relying on it. AI pose reads from 2D video can be wrong.',
    tags: ['ai-analysis', 'surf-analyzer'],
    createdAt: opts.now,
    updatedAt: opts.now,
  }
  const items: KnowledgeItem[] = []
  const push = (text: string, note?: string) =>
    items.push({
      id: newId('itm'),
      sourceId: source.id,
      text,
      evidence: 'ai',
      verbatim: true,
      skillIds: matchSkills(text, opts.skills).slice(0, 2).map((s) => s.id),
      review: 'unreviewed',
      extractedBy: 'import',
      note,
      createdAt: opts.now,
      updatedAt: opts.now,
    })
  for (const f of a.priority_fixes) push(f.fix, f.evidence ? `Evidence: ${f.evidence}` : undefined)
  for (const w of a.whats_working) push(w)
  return { ok: true, value: { source, items } }
}
