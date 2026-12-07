import { Download, Plus, Trash2, Upload } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'
import { useAi, useData, useSafeWrite, useStore, useSync, useToast } from '../data/AppData'
import { describeImport, downloadJson, importFile } from '../data/importFile'
import { loadSample, removeSample } from '../data/sampleData'
import { syncConfigured } from '../data/syncController'
import type { Board, Profile } from '../domain/types'
import { formatDate, newId, todayISODate } from '../domain/util'
import { Badge, Button, Card, Field, IconButton, Notice, Page, Section, Segmented, Sheet, TextInput } from '../ui/kit'

export function SettingsScreen() {
  const d = useData()
  const store = useStore()
  const write = useSafeWrite()
  const toast = useToast()
  const loc = useLocation()
  const { status: aiStatus, refresh } = useAi()
  const { state: sync, controller } = useSync()
  const p = d.meta.profile
  const st = d.meta.settings
  const fileRef = useRef<HTMLInputElement>(null)
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge')
  const [token, setToken] = useState(st.accessToken ?? '')
  const [breaks, setBreaks] = useState(p.homeBreaks.join(', '))
  const [board, setBoard] = useState<Board | null>(null)
  const [email, setEmail] = useState('')
  const [checking, setChecking] = useState(false)
  const hasSample = d.sources.some((s) => s.id.includes('_sample'))

  useEffect(() => {
    if (loc.hash) document.getElementById(loc.hash.slice(1))?.scrollIntoView({ block: 'start' })
  }, [loc.hash])

  const setProfile = (patch: Partial<Profile>) => write(() => store.updateProfile(patch))

  const onImport = async (file: File) => {
    if (importMode === 'replace' && !confirm('Replace: records in the file overwrite this device’s collections. Continue?')) return
    try {
      const r = await importFile(file, store, { mode: importMode })
      toast(describeImport(r), r.kind === 'error' ? 'error' : 'info')
      if (r.kind === 'text') toast('Plain text goes in Knowledge → Add source.', 'info')
    } catch (e) {
      toast(`Import failed: ${e instanceof Error ? e.message : String(e)}`, 'error')
    }
    if (fileRef.current) fileRef.current.value = ''
  }

  return (
    <Page title="Settings" back="/">
      <Section title="About you">
        <Card>
          <Field label="Name" htmlFor="name">
            <TextInput id="name" defaultValue={p.name ?? ''} onBlur={(e) => e.target.value !== (p.name ?? '') && void setProfile({ name: e.target.value || undefined })} />
          </Field>
          <Field
            label="Stance"
            hint={p.stanceHint && !p.stance ? <span className="text-warn">Unconfirmed hint: {p.stanceHint}</span> : 'Lets the briefing match lefts and rights to forehand and backhand.'}
          >
            <Segmented
              label="Stance"
              value={p.stance ?? 'unset'}
              onChange={(v) => void setProfile({ stance: v === 'unset' ? undefined : v })}
              options={[
                { value: 'regular', label: 'Regular' },
                { value: 'goofy', label: 'Goofy' },
                { value: 'unset', label: 'Not set' },
              ]}
            />
          </Field>
          <Field label="Level, in your words" htmlFor="level">
            <TextInput id="level" defaultValue={p.level ?? ''} onBlur={(e) => e.target.value !== (p.level ?? '') && void setProfile({ level: e.target.value || undefined })} />
          </Field>
          <Field label="Home breaks and pools" htmlFor="breaks" hint="Comma separated. Shown as quick picks.">
            <TextInput
              id="breaks"
              value={breaks}
              onChange={(e) => setBreaks(e.target.value)}
              onBlur={() => void setProfile({ homeBreaks: breaks.split(',').map((x) => x.trim()).filter(Boolean) })}
            />
          </Field>
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[14px] font-semibold text-ink-2">Boards</span>
              <Button size="sm" variant="ghost" onClick={() => setBoard({ id: newId('brd'), name: '' })}>
                <Plus size={16} /> Add
              </Button>
            </div>
            {p.boards.length === 0 ? (
              <p className="text-[15px] text-ink-3">No boards yet.</p>
            ) : (
              <ul className="divide-y divide-line rounded-2xl border border-line">
                {p.boards.map((b) => (
                  <li key={b.id}>
                    <button className="w-full px-4 py-3 text-left" onClick={() => setBoard(b)}>
                      <div className="font-medium">{b.name}</div>
                      <div className="text-[14px] text-ink-3">{[b.length, b.volume, b.fins].filter(Boolean).join(' · ') || 'No details'}</div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>
      </Section>

      <Section title="AI" aside={aiStatus?.configured ? <Badge tone="good">Available</Badge> : <Badge>Not available</Badge>}>
        <Card>
          <p className="text-[15px] text-ink-2">
            {aiStatus === null
              ? 'Checking…'
              : aiStatus.configured
                ? `The private endpoint is set up (${aiStatus.model}). AI structures entries, extracts items and answers questions; it never changes your map or objectives on its own.`
                : `${aiStatus.reason ?? 'Not configured.'} Everything still works offline with simpler rules.`}
          </p>
          <div className="mt-4">
            <Segmented
              label="AI mode"
              value={st.aiMode}
              onChange={(v) => void write(() => store.setDeviceSettings({ aiMode: v }))}
              options={[
                { value: 'auto', label: 'Use AI when available' },
                { value: 'offline', label: 'Offline only' },
              ]}
            />
          </div>
          {aiStatus?.tokenRequired && (
            <Field label="Access passphrase" htmlFor="token" hint="Kept on this device only. Never exported or synced.">
              <div className="mt-1 flex gap-2">
                <TextInput id="token" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} />
                <Button onClick={() => void write(() => store.setDeviceSettings({ accessToken: token || undefined }), 'Saved on this device.')}>Save</Button>
              </div>
            </Field>
          )}
          <Button
            variant="ghost"
            size="sm"
            className="mt-2"
            disabled={checking}
            onClick={async () => {
              setChecking(true)
              const s = await refresh()
              setChecking(false)
              toast(s.configured ? 'AI endpoint reachable.' : (s.reason ?? 'Not configured.'))
            }}
          >
            {checking ? 'Checking…' : 'Check again'}
          </Button>
        </Card>
      </Section>

      <Section title="Sync across devices">
        <Card>
          {!syncConfigured ? (
            <p className="text-[15px] text-ink-2">
              Not configured. Your data lives in this browser on this device. To sync, a private Supabase project is needed (see the setup notes); until then, move data
              with a backup file.
            </p>
          ) : sync.status === 'signed_out' ? (
            sync.linkSent ? (
              <Notice>Check {sync.email} for a sign-in link, and open it on this device.</Notice>
            ) : (
              <>
                <Field label="Email for sign-in link" htmlFor="email">
                  <TextInput id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                </Field>
                <Button variant="primary" disabled={!email.includes('@')} onClick={() => void controller.signIn(email)}>
                  Send link
                </Button>
              </>
            )
          ) : sync.status === 'not_configured' ? null : (
            <>
              <p className="text-[15px] text-ink-2">
                {'email' in sync && sync.email ? `Signed in as ${sync.email}. ` : ''}
                {sync.status === 'syncing' ? 'Syncing…' : sync.lastSyncAt ? `Last synced ${formatDate(sync.lastSyncAt)} ${new Date(sync.lastSyncAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}.` : 'Not synced yet.'}
              </p>
              {sync.status === 'error' && <Notice tone="error">{sync.message}</Notice>}
              <p className="mt-1 text-[13px] text-ink-3">Clips and frames stay on the device they were added on.</p>
              <div className="mt-3 flex gap-2">
                <Button onClick={() => void controller.syncNow()}>Sync now</Button>
                <Button variant="ghost" onClick={() => void controller.signOut()}>
                  Sign out
                </Button>
              </div>
            </>
          )}
        </Card>
      </Section>

      <Section title="Your data">
        <div id="data" className="scroll-mt-6" />
        <Card>
          <p className="text-[15px] text-ink-2">
            {d.sources.length} sources, {d.items.length} items, {d.sessions.length} sessions, {d.objectives.length} objectives. Stored on this device.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => downloadJson(`surflab-backup-${todayISODate()}.json`, store.exportBackup())}>
              <Download size={17} /> Export backup
            </Button>
            <Button onClick={() => fileRef.current?.click()}>
              <Upload size={17} /> Import file
            </Button>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            aria-label="Import file"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && void onImport(e.target.files[0])}
          />
          <div className="mt-4">
            <Segmented
              label="Import mode"
              value={importMode}
              onChange={setImportMode}
              options={[
                { value: 'merge', label: 'Merge (newest wins)' },
                { value: 'replace', label: 'Replace' },
              ]}
            />
          </div>
          <p className="mt-2 text-[13px] text-ink-3">Accepts SurfLab backups and packs, and surf-analyzer analysis.json files (imported as unverified AI).</p>
          <p className="mt-1 text-[13px] text-ink-3">Backups contain your notes in plain text. Keep them somewhere private. They never contain your AI passphrase or clips.</p>
        </Card>

        <Card className="mt-3">
          <div className="font-medium">Fictional sample</div>
          <p className="mt-1 text-[15px] text-ink-3">Made-up coaching and a session, for trying the app. Not anyone’s real data.</p>
          <div className="mt-3">
            {hasSample ? (
              <Button onClick={() => void write(async () => toast(`Removed ${await removeSample(store)} sample records.`))}>Remove sample</Button>
            ) : (
              <Button onClick={() => void write(() => loadSample(store), 'Sample loaded.')}>Load sample</Button>
            )}
          </div>
        </Card>

        <Card className="mt-3">
          <div className="font-medium text-danger">Erase this device</div>
          <p className="mt-1 text-[15px] text-ink-3">Deletes every record, clip and frame stored here. Export a backup first.</p>
          <Button
            variant="danger"
            className="mt-3"
            onClick={() => {
              if (prompt('Type ERASE to delete everything on this device.') !== 'ERASE') return
              void write(() => store.eraseAll(), 'Erased.')
            }}
          >
            <Trash2 size={17} /> Erase everything
          </Button>
        </Card>
      </Section>

      <Section title="What works right now">
        <Card className="p-0">
          <ul className="divide-y divide-line text-[15px]">
            {[
              ['Briefings, logging, knowledge, progress, footage tagging', 'Live on this device', 'good'],
              ['Coach and session structuring (offline rules)', 'Live on this device', 'good'],
              ['AI structuring, extraction and coach', aiStatus?.configured ? 'Live' : 'Needs a server key', aiStatus?.configured ? 'good' : 'warn'],
              ['Sync between phone and computer', syncConfigured ? 'Configured' : 'Needs Supabase', syncConfigured ? 'good' : 'warn'],
              ['Visual Intelligence Pipeline', 'Not connected', 'warn'],
            ].map(([what, state, tone]) => (
              <li key={what} className="flex items-center justify-between gap-3 px-5 py-3">
                <span>{what}</span>
                <Badge tone={tone as 'good' | 'warn'}>{state}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      </Section>

      <Sheet open={!!board} onClose={() => setBoard(null)} title="Board">
        {board && (
          <>
            <Field label="Name" htmlFor="bname">
              <TextInput id="bname" value={board.name} onChange={(e) => setBoard({ ...board, name: e.target.value })} placeholder="e.g. Blue 6'2" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Length">
                <TextInput value={board.length ?? ''} onChange={(e) => setBoard({ ...board, length: e.target.value || undefined })} />
              </Field>
              <Field label="Volume">
                <TextInput value={board.volume ?? ''} onChange={(e) => setBoard({ ...board, volume: e.target.value || undefined })} />
              </Field>
            </div>
            <Field label="Fins">
              <TextInput value={board.fins ?? ''} onChange={(e) => setBoard({ ...board, fins: e.target.value || undefined })} />
            </Field>
            <Field label="Notes">
              <TextInput value={board.notes ?? ''} onChange={(e) => setBoard({ ...board, notes: e.target.value || undefined })} />
            </Field>
            <div className="flex gap-2">
              <Button
                variant="primary"
                size="lg"
                className="flex-1"
                disabled={!board.name.trim()}
                onClick={() => {
                  const boards = p.boards.some((b) => b.id === board.id) ? p.boards.map((b) => (b.id === board.id ? board : b)) : [...p.boards, board]
                  void setProfile({ boards })
                  setBoard(null)
                }}
              >
                Save
              </Button>
              {p.boards.some((b) => b.id === board.id) && (
                <IconButton
                  label="Delete board"
                  onClick={() => {
                    void setProfile({ boards: p.boards.filter((b) => b.id !== board.id) })
                    setBoard(null)
                  }}
                >
                  <Trash2 size={20} />
                </IconButton>
              )}
            </div>
          </>
        )}
      </Sheet>
    </Page>
  )
}
