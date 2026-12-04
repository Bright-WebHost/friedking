'use client'

import { useMemo } from 'react'
import type { BranchStat } from './derive'
import type { SuperOverviewResponse } from './types'
import { Card, Delta, pct, rs, shortName } from './ui'

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const HOURS = Array.from({ length: 24 }, (_, i) => i)
const hourText = (h: number) => `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? ' am' : ' pm'}`

export default function TrendsTab({
  data, stats, visibleIds,
}: {
  data: SuperOverviewResponse
  stats: BranchStat[]
  visibleIds: Set<string>
}) {
  const heat = useMemo(() => {
    const grid = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => ({ orders: 0, revenue: 0 })))
    let max = 1
    for (const h of data.heatmap) {
      if (!visibleIds.has(h.branch_id)) continue
      const c = grid[h.dow]?.[h.hour]
      if (!c) continue
      c.orders += h.orders_count
      c.revenue += h.revenue_paise
      if (c.orders > max) max = c.orders
    }
    // Insights: busiest slot, busiest day, busiest hour of day.
    let best = { dow: 0, hour: 0, orders: 0 }
    const dayTotals = Array(7).fill(0) as number[]
    const hourTotals = Array(24).fill(0) as number[]
    grid.forEach((row, d) =>
      row.forEach((c, h) => {
        dayTotals[d] += c.orders
        hourTotals[h] += c.orders
        if (c.orders > best.orders) best = { dow: d, hour: h, orders: c.orders }
      }),
    )
    const topDay = dayTotals.indexOf(Math.max(...dayTotals))
    const topHour = hourTotals.indexOf(Math.max(...hourTotals))
    return { grid, max, best, topDay, topHour, hasData: best.orders > 0, dayTotals }
  }, [data, visibleIds])

  const colorFor = (orders: number) => {
    if (orders === 0) return { background: '#f4f4f5', color: '#d4d4d8' }
    const r = orders / heat.max
    // Light amber -> brand red, one hue family so it reads as intensity.
    const a = 0.18 + r * 0.82
    return { background: `rgba(236,28,35,${a.toFixed(2)})`, color: r > 0.45 ? '#fff' : '#7f1d1d' }
  }

  return (
    <div className="space-y-6">
      <Card title="Period comparison" hint="Revenue per outlet against the previous period. Independent of the range picker.">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead>
              <tr className="border-b border-zinc-200 text-[11px] uppercase tracking-wide text-zinc-500">
                <th className="py-2 pr-4">Outlet</th>
                <th className="py-2 pr-4">Today vs yesterday</th>
                <th className="py-2 pr-4">This week vs last</th>
                <th className="py-2">This month vs last</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {stats.map(({ branch: b }) => {
                const get = (p: string) => data.compare.find((c) => c.branch_id === b.id && c.period === p)?.revenue_paise ?? 0
                const cell = (cur: number, prev: number) => (
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-zinc-900">{rs(cur)}</span>
                      <Delta value={pct(cur, prev)} />
                    </div>
                    <div className="text-[11px] text-zinc-500">was {rs(prev)}</div>
                  </div>
                )
                return (
                  <tr key={b.id}>
                    <td className="py-3 pr-4 font-semibold">{shortName(b.name)}</td>
                    <td className="py-3 pr-4">{cell(get('today'), get('yesterday'))}</td>
                    <td className="py-3 pr-4">{cell(get('this_week'), get('last_week'))}</td>
                    <td className="py-3">{cell(get('this_month'), get('last_month'))}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="When customers order (IST)" hint="Orders by day of week and hour for the selected range and outlets.">
        {heat.hasData && (
          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            <Insight label="Busiest slot" value={`${DOW[heat.best.dow]} ${hourText(heat.best.hour)}`} sub={`${heat.best.orders} orders`} />
            <Insight label="Busiest day" value={DOW[heat.topDay]} sub={`${heat.dayTotals[heat.topDay]} orders`} />
            <Insight label="Peak hour overall" value={hourText(heat.topHour)} sub="across all days" />
          </div>
        )}
        <div className="overflow-x-auto">
          <div className="min-w-[680px] space-y-1">
            <div className="grid grid-cols-[40px_repeat(24,minmax(0,1fr))] gap-1 text-[10px] text-zinc-400">
              <div />
              {HOURS.map((h) => (
                <div key={h} className="text-center">{h % 3 === 0 ? h : ''}</div>
              ))}
            </div>
            {DOW.map((label, d) => (
              <div key={label} className="grid grid-cols-[40px_repeat(24,minmax(0,1fr))] items-center gap-1">
                <div className="text-xs font-medium text-zinc-600">{label}</div>
                {HOURS.map((h) => {
                  const c = heat.grid[d][h]
                  return (
                    <div
                      key={h}
                      title={`${label} ${hourText(h)}: ${c.orders} orders, ${rs(c.revenue)}`}
                      style={colorFor(c.orders)}
                      className="flex h-7 items-center justify-center rounded text-[10px] font-semibold"
                    >
                      {c.orders > 0 ? c.orders : ''}
                    </div>
                  )
                })}
              </div>
            ))}
          </div>
        </div>
        <div className="mt-4 flex items-center gap-2 text-[11px] text-zinc-500">
          Fewer
          <div className="h-2 w-32 rounded-full" style={{ background: 'linear-gradient(90deg, rgba(236,28,35,.18), rgba(236,28,35,1))' }} />
          More orders
        </div>
      </Card>
    </div>
  )
}

function Insight({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-xl bg-zinc-50 px-4 py-3">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">{label}</div>
      <div className="mt-0.5 text-lg font-extrabold text-zinc-900">{value}</div>
      <div className="text-xs text-zinc-500">{sub}</div>
    </div>
  )
}
