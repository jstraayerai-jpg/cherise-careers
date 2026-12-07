import { Camera, ExternalLink, Plus, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { useData, useSafeWrite, useStore, useToast } from '../data/AppData'
import { notConnected } from '../data/vip'
import type { Footage, FootageMoment } from '../domain/types'
import { clip, formatDate, newId, nowISO, todayISODate } from '../domain/util'
import { Badge, Button, Card, Chip, Empty, Field, IconButton, Notice, Page, Section, Segmented, Select, Sheet, TextInput } from '../ui/kit'

export function fmtTime(t: number): string {
  const m = Math.floor(t / 60)
  const s = t - m * 60
  return `${m}:${s.toFixed(1).padStart(4, '0')}`
}

function useBlobUrl(key?: string): string | undefined {
  const store = useStore()
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!key) return
    let u: string | undefined
    let live = true
    void store.adapter.getBlob(key).then((b) => {
      if (!b || !live) return
      u = URL.createObjectURL(b)
      setUrl(u)
    })
    return () => {
      live = false
      if (u) URL.revokeObjectURL(u)
      setUrl(undefined)
    }
  }, [key, store])
  return url
}

const EVIDENCE_TEXT: Record<FootageMoment['evidence'], string> = { self_report: 'Tagged by me', coach: 'Tagged by coach', ai: 'AI · unverified' }

function Frame({ frameKey, alt, className }: { frameKey?: string; alt: string; className?: string }) {
  const url = useBlobUrl(frameKey)
  if (!url) return <div className={`flex aspect-video items-center justify-center rounded-xl bg-sand text-[13px] text-ink-3 ${className ?? ''}`}>No still</div>
  return <img src={url} alt={alt} className={`aspect-video w-full rounded-xl object-cover ${className ?? ''}`} />
}

export function FootageList() {
  const d = useData()
  const store = useStore()
  const toast = useToast()
  const nav = useNavigate()
  const [adding, setAdding] = useState(false)
  const [mode, setMode] = useState<'device' | 'external'>('device')
  const [file, setFile] = useState<File | null>(null)
  const [url, setUrl] = useState('')
  const [title, setTitle] = useState('')
  const [date, setDate] = useState(todayISODate())
  const [sessionId, setSessionId] = useState('')
  const [busy, setBusy] = useState(false)
  const [vip, setVip] = useState<{ ok: boolean; reason?: string } | null>(null)
  useEffect(() => {
    void notConnected.available().then(setVip)
  }, [])
  const footage = [...d.footage].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))

  const save = async () => {
    setBusy(true)
    const now = nowISO()
    const f: Footage = {
      id: newId('ftg'),
      title: title.trim() || file?.name || 'Clip',
      date: date || undefined,
      sessionId: sessionId || undefined,
      location: d.sessions.find((s) => s.id === sessionId)?.location,
      storage: mode,
      moments: [],
      createdAt: now,
      updatedAt: now,
    }
    try {
      if (mode === 'device' && file) {
        const key = `video:${f.id}`
        await store.adapter.putBlob(key, file)
        f.blobKey = key
        f.fileName = file.name
      } else f.externalUrl = url.trim()
      await store.put('footage', f)
      setAdding(false)
      nav(`/footage/${f.id}`)
    } catch (e) {
      toast(`Could not store the clip: ${e instanceof Error ? e.message : String(e)}. The device may be short of space.`, 'error')
    }
    setBusy(false)
  }

  return (
    <Page
      title="Footage"
      kicker="Review"
      back="/progress"
      actions={
        <IconButton label="Add clip" onClick={() => setAdding(true)} className="bg-sea-deep text-white active:bg-sea">
          <Plus size={22} />
        </IconButton>
      }
    >
      <div className="mb-6">
        <Notice tone="info" title="Visual Intelligence Pipeline">
          {vip?.ok ? 'Connected.' : vip?.reason ?? 'Checking…'} Until then, tag moments yourself: they become visual evidence you can compare over time.
        </Notice>
      </div>
      {footage.length === 0 ? (
        <Empty title="No clips yet" action={<Button variant="primary" onClick={() => setAdding(true)}>Add a clip</Button>}>
          Add a clip from this phone (it stays on this device) or link to one stored elsewhere. Then mark the moments that matter.
        </Empty>
      ) : (
        <>
          <Button className="mb-4" onClick={() => nav('/footage/compare')}>
            Compare moments by skill
          </Button>
          <ul className="space-y-2">
            {footage.map((f) => (
              <li key={f.id}>
                <Link to={`/footage/${f.id}`} className="block rounded-2xl border border-line bg-white px-4 py-3.5">
                  <div className="flex justify-between gap-2">
                    <span className="font-medium">{f.title}</span>
                    <span className="shrink-0 text-[14px] text-ink-3">{formatDate(f.date)}</span>
                  </div>
                  <div className="text-[14px] text-ink-3">
                    {f.moments.length} moment{f.moments.length === 1 ? '' : 's'} · {f.storage === 'device' ? 'On this device' : 'Linked'}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}

      <Sheet open={adding} onClose={() => setAdding(false)} title="Add a clip">
        <Field label="Where is it?">
          <Segmented
            label="Clip storage"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'device', label: 'On this phone' },
              { value: 'external', label: 'A link' },
            ]}
          />
        </Field>
        {mode === 'device' ? (
          <Field label="Video" hint="Stored privately on this device only. It is never synced or uploaded.">
            <input type="file" accept="video/*" aria-label="Video file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block w-full text-[15px]" />
          </Field>
        ) : (
          <Field label="Link" hint="Drive, Dropbox, Vimeo… Frames cannot be grabbed from links; you can still tag moments by time.">
            <TextInput type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
          </Field>
        )}
        <Field label="Title" htmlFor="clip-title">
          <TextInput id="clip-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Pool rights, session 3" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date">
            <TextInput type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Session">
            <Select value={sessionId} onChange={setSessionId} options={[{ value: '', label: 'None' }, ...d.sessions.slice(0, 20).map((s) => ({ value: s.id, label: formatDate(s.date) }))]} />
          </Field>
        </div>
        <Button variant="primary" size="lg" className="w-full" disabled={busy || (mode === 'device' ? !file : !/^https?:\/\//.test(url.trim()))} onClick={() => void save()}>
          {busy ? 'Storing…' : 'Add clip'}
        </Button>
      </Sheet>
    </Page>
  )
}

export function FootageDetail() {
  const { id = '' } = useParams()
  const d = useData()
  const store = useStore()
  const write = useSafeWrite()
  const toast = useToast()
  const nav = useNavigate()
  const f = d.footage.find((x) => x.id === id)
  const videoUrl = useBlobUrl(f?.blobKey)
  const video = useRef<HTMLVideoElement>(null)
  const [marking, setMarking] = useState<{ t: number } | null>(null)
  const [m, setM] = useState({ label: '', skillId: '', objectiveId: '', note: '', evidence: 'self_report' as FootageMoment['evidence'], grab: true, t: '' })
  if (!f) return <Page title="Clip not found" back="/footage">{null}</Page>
  const moments = [...f.moments].sort((a, b) => a.t - b.t)

  const openMark = () => {
    const t = video.current?.currentTime ?? 0
    video.current?.pause()
    setM({ label: '', skillId: '', objectiveId: '', note: '', evidence: 'self_report', grab: !!f.blobKey, t: fmtTime(t) })
    setMarking({ t })
  }

  const grabFrame = async (): Promise<Blob | null> => {
    const v = video.current
    if (!v || !v.videoWidth) return null
    const c = document.createElement('canvas')
    const scale = Math.min(1, 1280 / v.videoWidth)
    c.width = Math.round(v.videoWidth * scale)
    c.height = Math.round(v.videoHeight * scale)
    c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height)
    return new Promise((res) => c.toBlob((b) => res(b), 'image/jpeg', 0.85))
  }

  const saveMoment = async () => {
    const parts = m.t.split(':').map(Number)
    const t = parts.length === 2 && parts.every((x) => !Number.isNaN(x)) ? parts[0] * 60 + parts[1] : (marking?.t ?? 0)
    const moment: FootageMoment = {
      id: newId('mom'),
      t,
      label: m.label.trim() || 'Moment',
      skillId: m.skillId || undefined,
      objectiveId: m.objectiveId || undefined,
      note: m.note.trim() || undefined,
      evidence: m.evidence,
      createdAt: nowISO(),
    }
    try {
      if (m.grab && f.blobKey) {
        const blob = await grabFrame()
        if (blob) {
          moment.frameKey = `frame:${moment.id}`
          await store.adapter.putBlob(moment.frameKey, blob)
        } else toast('Could not grab a frame here; the moment is saved without a still.')
      }
      await store.update('footage', f.id, { moments: [...f.moments, moment] })
      setMarking(null)
    } catch (e) {
      toast(`Not saved: ${e instanceof Error ? e.message : String(e)}`, 'error')
    }
  }

  return (
    <Page title={f.title} kicker={[formatDate(f.date), f.location].filter(Boolean).join(' · ')} back="/footage">
      {f.storage === 'device' ? (
        videoUrl ? (
          <video ref={video} src={videoUrl} controls playsInline preload="metadata" className="mb-3 w-full rounded-2xl bg-ink" />
        ) : (
          <Notice tone="warn">{f.blobKey ? 'Loading the clip…' : 'The clip file is not on this device.'}</Notice>
        )
      ) : (
        <a href={f.externalUrl} target="_blank" rel="noreferrer noopener" className="mb-3 flex items-center gap-2 rounded-2xl border border-line bg-white px-4 py-3 text-sea">
          <ExternalLink size={18} /> Open the clip
        </a>
      )}
      <Button variant="primary" size="lg" className="w-full" onClick={openMark}>
        <Camera size={20} /> Mark moment{f.storage === 'device' && video.current ? ` at ${fmtTime(video.current.currentTime)}` : ''}
      </Button>
      {f.sessionId && (
        <Link to={`/sessions/${f.sessionId}`} className="mt-3 block text-[15px] text-sea">
          Linked session
        </Link>
      )}

      <Section title={`Moments (${moments.length})`} className="mt-8">
        {moments.length === 0 ? (
          <p className="text-[15px] text-ink-3">Pause on a turn worth keeping and mark it. Tag the skill so you can compare it with later clips.</p>
        ) : (
          <ul className="space-y-3">
            {moments.map((mo) => (
              <li key={mo.id}>
                <Card className="p-3">
                  <button
                    className="block w-full text-left"
                    onClick={() => {
                      if (video.current) {
                        video.current.currentTime = mo.t
                        video.current.scrollIntoView({ block: 'center' })
                      }
                    }}
                  >
                    {mo.frameKey && <Frame frameKey={mo.frameKey} alt={mo.label} className="mb-2" />}
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-medium">{mo.label}</span>
                      <span className="font-mono text-[14px] text-ink-3">{fmtTime(mo.t)}</span>
                    </div>
                  </button>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[14px] text-ink-3">
                    <Badge tone={mo.evidence === 'ai' ? 'warn' : mo.evidence === 'coach' ? 'sea' : 'neutral'}>{EVIDENCE_TEXT[mo.evidence]}</Badge>
                    {mo.skillId && <Link to={`/progress/skill/${mo.skillId}`}>{d.skills.find((s) => s.id === mo.skillId)?.name}</Link>}
                  </div>
                  {mo.note && <p className="mt-1 text-[15px]">{mo.note}</p>}
                  <div className="mt-1 text-right">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        if (!confirm('Delete this moment?')) return
                        void write(async () => {
                          if (mo.frameKey) await store.adapter.deleteBlob(mo.frameKey)
                          await store.update('footage', f.id, { moments: f.moments.filter((x) => x.id !== mo.id) })
                        })
                      }}
                    >
                      Delete
                    </Button>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Button
        variant="danger"
        onClick={() => {
          if (!confirm('Delete this clip and its moments from SurfLab?')) return
          void write(async () => {
            if (f.blobKey) await store.adapter.deleteBlob(f.blobKey)
            for (const mo of f.moments) if (mo.frameKey) await store.adapter.deleteBlob(mo.frameKey)
            await store.remove('footage', f.id)
          }, 'Clip deleted.').then(() => nav('/footage'))
        }}
      >
        <Trash2 size={17} /> Delete clip
      </Button>

      <Sheet open={!!marking} onClose={() => setMarking(null)} title="Mark moment">
        <div className="grid grid-cols-[1fr_2fr] gap-3">
          <Field label="Time" htmlFor="m-time">
            <TextInput id="m-time" value={m.t} onChange={(e) => setM({ ...m, t: e.target.value })} inputMode="decimal" />
          </Field>
          <Field label="What is it?" htmlFor="m-label">
            <TextInput id="m-label" value={m.label} onChange={(e) => setM({ ...m, label: e.target.value })} placeholder="e.g. Cutback, wave 4" />
          </Field>
        </div>
        <Field label="Skill" htmlFor="m-skill">
          <Select id="m-skill" value={m.skillId} onChange={(v) => setM({ ...m, skillId: v })} options={[{ value: '', label: 'None' }, ...d.skills.map((s) => ({ value: s.id, label: s.name }))]} />
        </Field>
        <Field label="Objective" htmlFor="m-objective">
          <Select
            id="m-objective"
            value={m.objectiveId}
            onChange={(v) => setM({ ...m, objectiveId: v })}
            options={[{ value: '', label: 'None' }, ...d.objectives.filter((o) => o.status === 'active').map((o) => ({ value: o.id, label: clip(o.title, 50) }))]}
          />
        </Field>
        <Field label="What you see" htmlFor="m-note">
          <TextInput id="m-note" value={m.note} onChange={(e) => setM({ ...m, note: e.target.value })} placeholder="e.g. Leading arm drops before the rebound" />
        </Field>
        <Field label="Whose reading is it?">
          <Segmented
            label="Moment evidence"
            value={m.evidence}
            onChange={(v) => setM({ ...m, evidence: v })}
            options={[
              { value: 'self_report', label: 'Mine' },
              { value: 'coach', label: 'Coach' },
              { value: 'ai', label: 'AI' },
            ]}
          />
        </Field>
        {f.blobKey && (
          <label className="mb-5 flex min-h-12 items-center gap-3 rounded-2xl bg-sand px-4">
            <input type="checkbox" className="h-5 w-5 accent-[#123f52]" checked={m.grab} onChange={(e) => setM({ ...m, grab: e.target.checked })} />
            Keep a still of this frame
          </label>
        )}
        <Button variant="primary" size="lg" className="w-full" onClick={() => void saveMoment()}>
          Save moment
        </Button>
      </Sheet>
    </Page>
  )
}

export function FootageCompare() {
  const d = useData()
  const [params, setParams] = useSearchParams()
  const all = useMemo(
    () => d.footage.flatMap((f) => f.moments.map((m) => ({ f, m }))).sort((a, b) => (a.f.date ?? '').localeCompare(b.f.date ?? '') || a.m.t - b.m.t),
    [d.footage],
  )
  const skillIds = [...new Set(all.map((x) => x.m.skillId).filter(Boolean))] as string[]
  const skillId = params.get('skill') ?? skillIds[0]
  const list = all.filter((x) => x.m.skillId === skillId)
  const skill = d.skills.find((s) => s.id === skillId)
  return (
    <Page title="Compare" kicker={skill?.name ?? 'By skill'} back={true}>
      {skillIds.length === 0 ? (
        <Empty title="Nothing to compare yet">Tag moments with a skill in two or more clips to see them side by side, oldest first.</Empty>
      ) : (
        <>
          <div className="-mx-5 mb-5 flex gap-2 overflow-x-auto px-5 pb-1">
            {skillIds.map((id) => (
              <Chip key={id} selected={id === skillId} className="shrink-0" onClick={() => setParams({ skill: id }, { replace: true })}>
                {d.skills.find((s) => s.id === id)?.name ?? id}
              </Chip>
            ))}
          </div>
          <p className="mb-4 text-[15px] text-ink-3">Oldest first. Judge by what you can see in the frames; notes marked AI are unverified.</p>
          <ul className="grid grid-cols-2 gap-3">
            {list.map(({ f, m }) => (
              <li key={m.id}>
                <Link to={`/footage/${f.id}`} className="block">
                  <Frame frameKey={m.frameKey} alt={`${m.label}, ${formatDate(f.date)}`} />
                  <div className="mt-1 text-[14px] font-medium">{formatDate(f.date)}</div>
                  <div className="text-[13px] text-ink-3">
                    {m.label} · {fmtTime(m.t)}
                  </div>
                  {m.note && <div className="text-[13px] text-ink-2">{clip(m.note, 80)}</div>}
                  {m.evidence === 'ai' && <Badge tone="warn">AI</Badge>}
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </Page>
  )
}
