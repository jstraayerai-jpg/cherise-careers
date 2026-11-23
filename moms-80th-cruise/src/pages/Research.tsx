import { Link } from 'react-router-dom'
import { ExternalLink, SectionHeading, StatusChip, StatusLegend } from '../components/ui'
import { lines, photos, sources } from '../data'
import meta from '../data/research-meta.json'
import { CATEGORIES, DEFAULT_WEIGHTS } from '../lib/scoring'

export default function Research() {
  const official = sources.filter((s) => s.kind === 'official')
  const other = sources.filter((s) => s.kind !== 'official')
  return (
    <div className="container-page py-12 sm:py-16">
      <SectionHeading as="h1" eyebrow="Behind the numbers" title="Research, method & sources" intro={meta.intro} />

      <section className="mb-14" aria-labelledby="findings">
        <h2 id="findings" className="text-3xl">
          What the research found
        </h2>
        <ul className="mt-4 grid gap-3 md:grid-cols-2">
          {meta.keyFindings.map((f) => (
            <li key={f} className="card p-5 text-[1.02rem]">
              {f}
            </li>
          ))}
        </ul>
      </section>

      <section className="mb-14" aria-labelledby="labels">
        <h2 id="labels" className="text-3xl">
          How each fact is labelled
        </h2>
        <div className="mt-4">
          <StatusLegend />
        </div>
      </section>

      <section className="mb-14" aria-labelledby="method">
        <h2 id="method" className="text-3xl">
          How cruises are scored
        </h2>
        <ol className="mt-4 list-decimal space-y-2 pl-5 text-[1.02rem]">
          {meta.methodology.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ol>
        <div className="mt-6 overflow-x-auto rounded-2xl border border-line bg-white">
          <table className="w-full min-w-[640px] text-left text-[0.98rem]">
            <thead className="bg-shell text-sm uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Starting weight</th>
                <th className="px-4 py-3">How it’s scored</th>
              </tr>
            </thead>
            <tbody>
              {CATEGORIES.map((c) => (
                <tr key={c.key} className="border-t border-line align-top">
                  <th className="px-4 py-3 font-semibold">{c.label}</th>
                  <td className="px-4 py-3 tabular">{DEFAULT_WEIGHTS[c.key]}%</td>
                  <td className="px-4 py-3">{c.help}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-muted">
          Change the weights on <Link to="/decide">Decide Together</Link>. Hard requirements (Noah may sail, ≤ 7 nights, departs after May 15, a real sailing, budget) are applied before scoring.
        </p>
      </section>

      <section className="mb-14" aria-labelledby="lines">
        <h2 id="lines" className="text-3xl">
          Every cruise line we checked
        </h2>
        <div className="mt-4 overflow-x-auto rounded-2xl border border-line bg-white">
          <table className="w-full min-w-[900px] text-left text-[0.95rem]">
            <thead className="bg-shell text-sm uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-3">Line</th>
                <th className="px-4 py-3">Can Noah sail?</th>
                <th className="px-4 py-3">Childcare for a 17-month-old</th>
                <th className="px-4 py-3">Solo travellers</th>
                <th className="px-4 py-3">Notes</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.id} className="border-t border-line align-top">
                  <th className="px-4 py-3 font-semibold">
                    <ExternalLink href={l.officialSite}>{l.name}</ExternalLink>
                  </th>
                  <td className="px-4 py-3">
                    <span className={l.toddlerEligible ? 'font-semibold text-good' : 'font-semibold text-bad'}>{l.toddlerEligible ? 'Yes' : 'No'}</span> — {l.minimumAge.text}{' '}
                    <StatusChip status={l.minimumAge.status} />
                  </td>
                  <td className="px-4 py-3">
                    {l.childcareSummary.text} <StatusChip status={l.childcareSummary.status} />
                  </td>
                  <td className="px-4 py-3">
                    {l.solo.text} <StatusChip status={l.solo.status} />
                  </td>
                  <td className="px-4 py-3 text-muted">{l.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mb-14 grid gap-6 md:grid-cols-2" aria-label="Limits of this research">
        <div className="card p-6">
          <h2 className="text-2xl">What we could not check</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5">
            {meta.blockers.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </div>
        <div className="card p-6">
          <h2 className="text-2xl">Still open</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5">
            {meta.gaps.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </div>
      </section>

      <section className="mb-14" aria-labelledby="src">
        <h2 id="src" className="text-3xl">
          Sources ({sources.length})
        </h2>
        <div className="mt-4 grid gap-8 md:grid-cols-2">
          {[
            ['Cruise lines (official)', official],
            ['Agencies, guides & reviews', other],
          ].map(([title, list]) => (
            <div key={title as string}>
              <h3 className="text-xl">{title as string}</h3>
              <ul className="mt-3 grid gap-2 text-[0.95rem]">
                {(list as typeof sources).map((s) => (
                  <li key={s.id}>
                    <ExternalLink href={s.url}>{s.title}</ExternalLink>
                    <span className="block text-xs text-muted">
                      {s.publisher ? `${s.publisher} · ` : ''}checked {s.accessed}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="photos">
        <h2 id="photos" className="text-3xl">
          Photo credits
        </h2>
        <p className="mt-2 text-muted">All photos are from Wikimedia Commons under free licences. Ship photos are labelled with the ship they actually show.</p>
        <ul className="mt-4 grid gap-1 text-sm sm:grid-cols-2">
          {photos.map((p) => (
            <li key={p.id}>
              <ExternalLink href={p.sourceUrl}>{p.alt}</ExternalLink> — {p.author}, {p.licenseUrl ? <a href={p.licenseUrl}>{p.license}</a> : p.license}
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
