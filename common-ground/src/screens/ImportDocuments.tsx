import { useMemo, useRef, useState } from 'react'
import { importContent, setMySourceLabel, type ImportCounts } from '../data/api'
import { useHousehold } from '../data/household'
import { sampleContentEnabled, supabase } from '../data/supabase'
import { buildPackFromAgreement, parsePack, type ContentPack } from '../domain/pack'
import { parseResponsibilityAgreement } from '../domain/parseResponsibilityAgreement'
import { buildSamplePack } from '../domain/sample'
import { Button, Card, Choices, Disclosure, ErrorText, Notice, TextArea, useAction } from '../ui/kit'

/**
 * Brings source material into the household: the Household Responsibility
 * Agreement as text, or a prepared content pack (JSON) for the workshop and
 * principles documents. The text is stored exactly as supplied.
 */
export function ImportDocuments({ onDone }: { onDone?: () => void }) {
  const { data, me, refresh } = useHousehold()
  const [text, setText] = useState('')
  const [label, setLabel] = useState<string[]>([])
  const [result, setResult] = useState<ImportCounts | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const packInput = useRef<HTMLInputElement>(null)

  const hasAgreement = data.areas.length > 0
  const parsed = useMemo(() => (text.trim() ? parseResponsibilityAgreement(text) : null), [text])
  const needsLabel = Boolean(parsed && parsed.memberLabels.length === 2 && !me.source_label)

  const finish = async (pack: ContentPack, myLabel?: string) => {
    const counts = await importContent(supabase, data.household.id, pack)
    if (myLabel) await setMySourceLabel(supabase, myLabel)
    await refresh()
    setResult(counts)
    setText('')
    onDone?.()
  }

  const importAgreement = useAction(async () => {
    if (!parsed) return
    await finish(buildPackFromAgreement(text, parsed), needsLabel ? label[0] : undefined)
  })

  const importPack = useAction(async (file: File) => {
    let json: unknown
    try {
      json = JSON.parse(await file.text())
    } catch {
      throw new Error('That file isn’t valid JSON.')
    }
    await finish(parsePack(json))
  })

  const importSample = useAction(async () => {
    await finish(buildSamplePack(), me.source_label ? undefined : 'You')
  })

  const readFile = async (file: File | undefined) => {
    if (file) setText(await file.text())
  }

  return (
    <div className="grid gap-5">
      {result ? (
        <Notice tone="sage" title="Imported">
          {result.areasAdded > 0 ? `${result.areasAdded} responsibility areas. ` : ''}
          {result.topicsAdded} new topics
          {result.topicsUpdated ? `, ${result.topicsUpdated} refreshed` : ''}
          {result.topicsKept ? `, ${result.topicsKept} left as they are because you’ve already started on them` : ''}.
        </Notice>
      ) : null}

      {!hasAgreement ? (
        <Card>
          <h2 className="text-xl">Household Responsibility Agreement</h2>
          <p className="mt-2 text-ink-soft">
            Paste the agreement as text, or choose the file. It is kept word for word and treated as the authority on who owns what.
          </p>
          <div className="mt-4 grid gap-4">
            <TextArea
              label="Agreement text"
              minRows={5}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={'HOUSEHOLD RESPONSIBILITY AGREEMENT\n14 March 2026\n\nHOME & GARDEN\nGarden and lawn: You\n  Mowing, weeds and watering…'}
              style={{ maxHeight: '18rem', overflowY: 'auto' }}
            />
            <input ref={fileInput} type="file" accept=".txt,.md,text/plain,text/markdown" className="sr-only" onChange={(e) => void readFile(e.target.files?.[0])} aria-label="Agreement file" />
            <Button variant="quiet" className="justify-self-start" onClick={() => fileInput.current?.click()}>Choose a text file instead</Button>

            {parsed ? (
              <div className="grid gap-4 rounded-xl border border-line bg-surface p-4" data-testid="import-preview">
                <div>
                  <p className="font-semibold">{parsed.title || 'Untitled document'}{parsed.dateText ? ` · ${parsed.dateText}` : ''}</p>
                  <p className="text-ink-soft">
                    {parsed.areas.length} responsibility areas in {parsed.categories.length} categories: {parsed.counts.joint} joint,{' '}
                    {parsed.counts.member} with one owner, {parsed.counts.discuss} to discuss, {parsed.counts.outsource} outsourced.
                  </p>
                </div>
                {parsed.warnings.length ? (
                  <Notice tone="sand" title="Worth a look before importing">
                    <ul className="list-disc pl-5">{parsed.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
                  </Notice>
                ) : null}
                {needsLabel ? (
                  <Choices
                    legend={`The document names two people: ${parsed.memberLabels.map((l) => `“${l}”`).join(' and ')}. Which one is you?`}
                    hint="Your co-parent is the other. The original wording is kept either way."
                    options={parsed.memberLabels.map((l) => ({ value: l, label: `I’m “${l}”` }))}
                    value={label}
                    onChange={setLabel}
                  />
                ) : null}
                <Disclosure summary="Check the areas that were read">
                  <ul className="grid gap-1 text-[0.9375rem]">
                    {parsed.areas.map((area) => (
                      <li key={area.key} className="flex justify-between gap-3 border-b border-line py-1.5 last:border-0">
                        <span>{area.name}</span>
                        <span className="shrink-0 text-ink-soft">{area.ownerLabel}</span>
                      </li>
                    ))}
                  </ul>
                </Disclosure>
              </div>
            ) : null}

            <ErrorText>{importAgreement.error}</ErrorText>
            <Button
              variant="primary"
              busy={importAgreement.busy}
              disabled={!parsed || parsed.areas.length === 0 || (needsLabel && label.length === 0)}
              onClick={() => void importAgreement.run()}
            >
              Import agreement
            </Button>
          </div>
        </Card>
      ) : null}

      <Card>
        <h2 className="text-xl">Workshop and principles</h2>
        <p className="mt-2 text-ink-soft">
          The Family Agreement Workshop and the Shared Principles arrive as a prepared content pack (a .json file). Topics you have already
          started discussing are never overwritten.
        </p>
        <input
          ref={packInput}
          type="file"
          accept=".json,application/json"
          className="sr-only"
          aria-label="Content pack file"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) void importPack.run(file)
            e.target.value = ''
          }}
        />
        <div className="mt-4 grid gap-3">
          <ErrorText>{importPack.error}</ErrorText>
          <Button busy={importPack.busy} onClick={() => packInput.current?.click()}>Choose a content pack</Button>
        </div>
      </Card>

      {sampleContentEnabled && !hasAgreement ? (
        <Card tone="sand">
          <h2 className="text-xl">Sample content</h2>
          <p className="mt-2 text-ink-soft">A fictional household, for trying things out. Only offered in development builds.</p>
          <div className="mt-4 grid gap-3">
            <ErrorText>{importSample.error}</ErrorText>
            <Button busy={importSample.busy} onClick={() => void importSample.run()}>Use sample content</Button>
          </div>
        </Card>
      ) : null}
    </div>
  )
}
