// Validate a private pack before importing it:
//   PACK=private/baseline-pack.json npx vitest run scripts
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseBackup } from '../src/domain/backup'
import { checkPack } from '../src/domain/packCheck'
import { TAXONOMY } from '../src/domain/taxonomy'

const path = process.env.PACK

describe.skipIf(!path)('pack', () => {
  it(`${path} is valid`, () => {
    const parsed = parseBackup(readFileSync(path!, 'utf8'))
    if (!parsed.ok) throw new Error(parsed.error)
    expect(parsed.warnings, 'records the app would skip').toEqual([])
    const skills = new Set(TAXONOMY.flatMap((c) => c.skills.map((s) => s.id)))
    const { errors, warnings } = checkPack(parsed.backup, skills)
    if (warnings.length) console.log('Warnings:\n' + warnings.join('\n'))
    const c = parsed.backup.collections
    console.log(`Sources ${c.sources?.length ?? 0}, items ${c.items?.length ?? 0}, objectives ${c.objectives?.length ?? 0}`)
    expect(errors).toEqual([])
  })
})
