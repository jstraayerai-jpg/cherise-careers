import { SCENARIOS, SCENARIO_LABEL, budgetStatus, usd, type BudgetResult, type Scenario } from '../lib/budget'
import { StatusChip } from './ui'

export function BudgetBreakdown({
  scenarios,
  cap,
  capMode,
  compact = false,
}: {
  scenarios: Record<Scenario, BudgetResult>
  cap: number
  capMode: 'whole-trip' | 'cruise-only'
  compact?: boolean
}) {
  const exp = scenarios.expected
  const rows = exp.items
  return (
    <div className="overflow-x-auto rounded-2xl border border-line bg-white" data-testid="budget-breakdown">
      <table className="w-full min-w-[640px] border-collapse text-left text-[0.98rem]">
        <caption className="sr-only">Cost breakdown for all six travellers in three scenarios</caption>
        <thead>
          <tr className="border-b border-line bg-shell text-sm uppercase tracking-wide text-muted">
            <th scope="col" className="px-4 py-3 font-semibold">
              Item
            </th>
            {SCENARIOS.map((s) => (
              <th key={s} scope="col" className={`px-4 py-3 text-right font-semibold ${s === 'expected' ? 'text-navy' : ''}`}>
                {SCENARIO_LABEL[s]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {(['cruise', 'trip'] as const).map((group) => (
            <GroupRows key={group} group={group} rows={rows} scenarios={scenarios} compact={compact} />
          ))}
          <tr className="border-t border-line">
            <th scope="row" className="px-4 py-3 font-semibold">
              Contingency buffer
            </th>
            {SCENARIOS.map((s) => (
              <td key={s} className="px-4 py-3 text-right tabular">
                {usd(scenarios[s].contingency)}
              </td>
            ))}
          </tr>
          <tr className="border-t-2 border-navy bg-shell">
            <th scope="row" className="px-4 py-4 font-display text-lg font-semibold text-navy">
              Whole trip, excluding flights
            </th>
            {SCENARIOS.map((s) => (
              <td key={s} className={`px-4 py-4 text-right font-display text-lg font-semibold tabular ${s === 'expected' ? 'text-navy' : 'text-ink'}`}>
                {usd(scenarios[s].total)}
              </td>
            ))}
          </tr>
          <tr>
            <th scope="row" className="px-4 py-3 text-muted">
              Per adult (÷5)
            </th>
            {SCENARIOS.map((s) => (
              <td key={s} className="px-4 py-3 text-right text-muted tabular">
                {usd(scenarios[s].perPerson)}
              </td>
            ))}
          </tr>
          <tr>
            <th scope="row" className="px-4 py-3">
              {capMode === 'cruise-only' ? 'Left under the cap (cap applies to the cruise only)' : 'Left under the $ cap (whole trip)'}
            </th>
            {SCENARIOS.map((s) => {
              const st = budgetStatus(scenarios[s].cappedAmount, cap)
              return (
                <td key={s} className={`px-4 py-3 text-right font-semibold tabular ${st === 'within' ? 'text-good' : st === 'stretch' ? 'text-warn' : 'text-bad'}`}>
                  {scenarios[s].remaining >= 0 ? usd(scenarios[s].remaining) : `−${usd(-scenarios[s].remaining)} over`}
                </td>
              )
            })}
          </tr>
        </tbody>
      </table>
      <p className="border-t border-line px-4 py-3 text-sm text-muted">
        Cap: {usd(cap)} ({capMode === 'cruise-only' ? 'cruise only' : 'whole trip'}). Expected column uses our best estimate of each item; optimistic and conservative use the low and high end of
        every range at once, so the true figure is very likely in between.
      </p>
    </div>
  )
}

function GroupRows({
  group,
  rows,
  scenarios,
  compact,
}: {
  group: 'cruise' | 'trip'
  rows: BudgetResult['items']
  scenarios: Record<Scenario, BudgetResult>
  compact: boolean
}) {
  const mine = rows.filter((r) => r.group === group)
  const subtotal = (s: Scenario) => (group === 'cruise' ? scenarios[s].cruiseTotal : scenarios[s].tripExtras)
  return (
    <>
      <tr className="bg-cream">
        <th colSpan={4} scope="colgroup" className="px-4 pb-1 pt-4 text-xs font-bold uppercase tracking-[0.14em] text-terracotta">
          {group === 'cruise' ? 'The cruise' : 'On land'}
        </th>
      </tr>
      {mine.map((r) => (
        <tr key={r.key} className="border-t border-line/70 align-top">
          <th scope="row" className="px-4 py-3 font-normal">
            <span className="font-semibold text-ink">{r.label}</span> <StatusChip status={r.status} className="ml-1 align-middle !text-[0.72rem]" />
            {!compact && <span className="mt-1 block text-sm text-muted">{r.detail}</span>}
          </th>
          {SCENARIOS.map((s) => {
            const it = scenarios[s].items.find((i) => i.key === r.key)
            return (
              <td key={s} className={`px-4 py-3 text-right tabular ${s === 'expected' ? 'font-semibold text-navy' : ''}`}>
                {usd(it?.amount ?? 0)}
              </td>
            )
          })}
        </tr>
      ))}
      <tr className="border-t border-line">
        <th scope="row" className="px-4 py-2 text-sm font-semibold text-muted">
          {group === 'cruise' ? 'Cruise subtotal' : 'Land subtotal'}
        </th>
        {SCENARIOS.map((s) => (
          <td key={s} className="px-4 py-2 text-right text-sm font-semibold text-muted tabular">
            {usd(subtotal(s))}
          </td>
        ))}
      </tr>
    </>
  )
}
