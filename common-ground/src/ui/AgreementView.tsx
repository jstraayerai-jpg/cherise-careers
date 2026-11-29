import { useHousehold } from '../data/household'
import { approvalLine, detailLines } from '../domain/handbook'
import type { AgreementVersion, Topic } from '../domain/types'
import { PhotoImage } from './photos'

/** A read-only rendering of one version of an agreement: wording, structured details, photographs. */
export function AgreementView({ topic, version, showApprovals = true }: { topic: Topic; version: AgreementVersion; showApprovals?: boolean }) {
  const { data } = useHousehold()
  const lines = detailLines(topic, version, data, { skipWhatTheWordingAlreadySays: true })
  const photos = (version.details.photoIds ?? []).map((id) => data.photos.find((p) => p.id === id)).filter((p) => p !== undefined)
  return (
    <div className="grid gap-4">
      {version.wording.trim() ? <p className="agreement-text">{version.wording}</p> : <p className="text-ink-faint">No wording yet.</p>}
      {lines.length ? (
        <dl className="grid gap-2 border-t border-line pt-4 text-[0.9375rem]">
          {lines.map(([label, value], i) => (
            <div key={`${label}-${i}`} className="grid gap-0.5 sm:grid-cols-[11rem_1fr] sm:gap-3">
              <dt className="font-semibold text-ink-soft">{label}</dt>
              <dd className="whitespace-pre-wrap">{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {photos.length ? (
        <ul className="grid gap-3 sm:grid-cols-2">
          {photos.map((photo) => (
            <li key={photo.id}>
              <figure className="overflow-hidden rounded-xl border border-line">
                <PhotoImage photo={photo} className="aspect-[4/3] w-full" />
                {photo.caption.trim() ? <figcaption className="px-3 py-2 text-[0.9375rem] text-ink-soft">{photo.caption}</figcaption> : null}
              </figure>
            </li>
          ))}
        </ul>
      ) : null}
      {version.additional_details.trim() ? (
        <div className="border-t border-line pt-4">
          <p className="text-[0.9375rem] font-semibold text-ink-soft">Additional details</p>
          <p className="mt-1 whitespace-pre-wrap">{version.additional_details}</p>
        </div>
      ) : null}
      {showApprovals && (version.status === 'active' || version.status === 'superseded') ? (
        <p className="text-[0.9375rem] text-ink-faint">{approvalLine(version)}</p>
      ) : null}
    </div>
  )
}
