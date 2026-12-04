'use client'

import { useMemo } from 'react'
import type { BranchStat } from './derive'
import type { SuperOverviewResponse } from './types'
import { Card, EmptyState, rs, shortName } from './ui'

export default function MenuTab({
  data, stats, visibleIds,
}: {
  data: SuperOverviewResponse
  stats: BranchStat[]
  visibleIds: Set<string>
}) {
  // Chain-wide best sellers across the selected outlets.
  const combined = useMemo(() => {
    const m = new Map<string, { name: string; qty: number; revenue: number }>()
    for (const it of data.topItems) {
      if (!visibleIds.has(it.branch_id)) continue
      const cur = m.get(it.name) ?? { name: it.name, qty: 0, revenue: 0 }
      cur.qty += it.qty
      cur.revenue += it.revenue_paise
      m.set(it.name, cur)
    }
    return [...m.values()].sort((a, b) => b.qty - a.qty).slice(0, 12)
  }, [data, visibleIds])

  const maxQty = Math.max(1, ...combined.map((c) => c.qty))

  return (
    <div className="space-y-6">
      <Card title="Best sellers" hint="Most ordered across the selected outlets.">
        {combined.length === 0 ? (
          <EmptyState>No items ordered in this range.</EmptyState>
        ) : (
          <ol className="space-y-2.5">
            {combined.map((it, i) => (
              <li key={it.name} className="grid grid-cols-[24px_1fr_auto] items-center gap-3">
                <span className="text-xs font-bold text-zinc-400">{i + 1}</span>
                <div>
                  <div className="flex justify-between text-sm">
                    <span className="font-semibold text-zinc-900">{it.name}</span>
                    <span className="text-xs text-zinc-500">{rs(it.revenue)}</span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-zinc-100">
                    <div className="h-full rounded-full bg-red-500" style={{ width: `${(it.qty / maxQty) * 100}%` }} />
                  </div>
                </div>
                <span className="w-14 text-right text-sm font-extrabold text-zinc-900">{it.qty}×</span>
              </li>
            ))}
          </ol>
        )}
      </Card>

      <section className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
        {stats.map(({ branch: b }) => {
          const items = data.topItems.filter((i) => i.branch_id === b.id).slice(0, 8)
          return (
            <Card key={b.id} title={shortName(b.name)} hint="Top items at this outlet">
              {items.length === 0 ? (
                <EmptyState>Nothing ordered.</EmptyState>
              ) : (
                <ul className="divide-y divide-zinc-100 text-sm">
                  {items.map((it, i) => (
                    <li key={it.name} className="flex items-center justify-between gap-3 py-2">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="w-4 text-xs text-zinc-400">{i + 1}</span>
                        <span className="truncate font-medium text-zinc-800">{it.name}</span>
                      </span>
                      <span className="shrink-0 text-xs text-zinc-500">
                        <b className="text-zinc-900">{it.qty}×</b> · {rs(it.revenue_paise)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )
        })}
      </section>

      <Card title="WhatsApp blasts" hint="Messages sent this range and quota used this month.">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {stats.map(({ branch: b }) => {
            const bl = data.blasts.find((x) => x.branch_id === b.id)
            const used = bl?.month_sent ?? 0
            const limit = bl?.monthly_limit ?? 1000
            const p = Math.min(100, Math.round((used / Math.max(1, limit)) * 100))
            const sent = bl?.sent ?? 0
            const deliveredRate = sent > 0 ? Math.round(((bl?.delivered ?? 0) / sent) * 100) : null
            const readRate = sent > 0 ? Math.round(((bl?.read ?? 0) / sent) * 100) : null
            return (
              <div key={b.id} className="rounded-xl border border-zinc-200 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold">{shortName(b.name)}</span>
                  <span className={`text-xs font-semibold ${p >= 90 ? 'text-red-600' : 'text-zinc-500'}`}>
                    {used}/{limit} this month
                  </span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-zinc-100">
                  <div className={`h-full ${p >= 90 ? 'bg-red-600' : p >= 70 ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${p}%` }} />
                </div>
                <div className="mt-3 grid grid-cols-4 gap-1 text-center text-[11px] text-zinc-500">
                  <Stat label="Sent" value={sent} />
                  <Stat label="Delivered" value={deliveredRate === null ? '–' : `${deliveredRate}%`} />
                  <Stat label="Read" value={readRate === null ? '–' : `${readRate}%`} />
                  <Stat label="Failed" value={bl?.failed ?? 0} bad={(bl?.failed ?? 0) > 0} />
                </div>
              </div>
            )
          })}
        </div>
      </Card>
    </div>
  )
}

function Stat({ label, value, bad }: { label: string; value: string | number; bad?: boolean }) {
  return (
    <div>
      <div className={`text-base font-extrabold ${bad ? 'text-red-600' : 'text-zinc-900'}`}>{value}</div>
      {label}
    </div>
  )
}
