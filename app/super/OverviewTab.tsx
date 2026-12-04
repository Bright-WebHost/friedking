'use client'

import Link from 'next/link'
import { useMemo } from 'react'
import type { BranchStat } from './derive'
import { sumStats } from './derive'
import type { SuperOverviewResponse } from './types'
import {
  BRANCH_COLORS, Card, Delta, EmptyState, Kpi, StackBar, TrendChart, isOpenNow, pct, rs, rsCompact, shortName,
  type ChartPoint,
} from './ui'

const hourLabel = (h: number) => (h === 0 ? '12a' : h < 12 ? `${h}a` : h === 12 ? '12p' : `${h - 12}p`)

export default function OverviewTab({
  data, stats, visibleIds, range,
}: {
  data: SuperOverviewResponse
  stats: BranchStat[]
  visibleIds: Set<string>
  range: string
}) {
  const t = useMemo(() => sumStats(stats), [stats])

  // Short ranges read better by hour; longer ranges by day.
  const points = useMemo<ChartPoint[]>(() => {
    if (range === 'today' || range === 'yesterday') {
      const byHour = Array.from({ length: 24 }, () => ({ revenue: 0, orders: 0 }))
      for (const h of data.heatmap) {
        if (!visibleIds.has(h.branch_id)) continue
        byHour[h.hour].revenue += h.revenue_paise
        byHour[h.hour].orders += h.orders_count
      }
      const first = byHour.findIndex((h) => h.orders > 0)
      if (first === -1) return []
      const last = byHour.length - 1 - [...byHour].reverse().findIndex((h) => h.orders > 0)
      return byHour.slice(first, last + 1).map((h, i) => ({ label: hourLabel(first + i), revenue: h.revenue, orders: h.orders }))
    }
    const byDay = new Map<string, ChartPoint>()
    for (const d of data.daily) {
      if (!visibleIds.has(d.branch_id)) continue
      const cur = byDay.get(d.day) ?? { label: d.day.slice(5), revenue: 0, expenses: 0, orders: 0 }
      cur.revenue += d.revenue_paise
      cur.expenses = (cur.expenses ?? 0) + d.expenses_paise
      cur.orders = (cur.orders ?? 0) + d.orders_count
      byDay.set(d.day, cur)
    }
    return [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, v]) => v)
  }, [data, visibleIds, range])

  const spark = points.map((p) => p.revenue)
  const showDelta = range === 'today'
  const ranked = [...stats].sort((a, b) => b.revenue - a.revenue)
  const colorOf = (id: string) => BRANCH_COLORS[data.branches.findIndex((b) => b.id === id) % BRANCH_COLORS.length]

  return (
    <div className="space-y-6">
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Kpi
          label="Revenue"
          value={rs(t.revenue)}
          sub={t.aggregator > 0 ? `incl. ${rs(t.aggregator)} Zomato/Swiggy` : 'Own orders'}
          delta={showDelta ? pct(t.today, t.yesterday) : undefined}
          spark={spark}
        />
        <Kpi label="Net after expenses" value={rs(t.net)} sub={`Expenses ${rs(t.expenses)}`} tone={t.net < 0 ? 'alert' : 'default'} />
        <Kpi label="Orders" value={String(t.orders)} sub={`${t.cancelled} cancelled`} />
        <Kpi label="Avg order value" value={rs(t.aov)} sub="Own orders only" />
        <Kpi
          label="Cancel rate"
          value={`${t.cancelRate.toFixed(1)}%`}
          sub={t.cancelRate > 8 ? 'Higher than usual, check outlets' : 'Healthy'}
          tone={t.cancelRate > 8 ? 'alert' : 'default'}
        />
      </section>

      {/* Outlet cards */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-bold text-zinc-900">Outlets right now</h2>
          <span className="text-xs text-zinc-500">
            {t.liveTotal} live orders · {t.livePending} waiting for accept
          </span>
        </div>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {ranked.map((s, i) => {
            const open = isOpenNow(s.branch)
            const share = t.revenue > 0 ? (s.revenue / t.revenue) * 100 : 0
            return (
              <article
                key={s.branch.id}
                className={`rounded-2xl border bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,.04)] ${
                  s.livePending > 0 ? 'border-red-300 ring-2 ring-red-100' : 'border-zinc-200/80'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: colorOf(s.branch.id) }} />
                      <h3 className="text-base font-extrabold text-zinc-900">{shortName(s.branch.name)}</h3>
                      {i === 0 && ranked.length > 1 && s.revenue > 0 && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">TOP</span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] text-zinc-500">{s.branch.city ?? s.branch.slug}</p>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      open === null ? 'bg-zinc-100 text-zinc-500' : open ? 'bg-emerald-50 text-emerald-700' : 'bg-zinc-100 text-zinc-500'
                    }`}
                  >
                    {open === null ? 'Hours not set' : open ? '● Open' : 'Closed'}
                  </span>
                </div>

                <div className="mt-4 flex items-end justify-between">
                  <div>
                    <div className="text-2xl font-extrabold tracking-tight text-zinc-900">{rs(s.revenue)}</div>
                    <div className="text-xs text-zinc-500">
                      {s.orders} orders · AOV {rs(s.aov)}
                    </div>
                  </div>
                  {range === 'today' && <Delta value={pct(s.todayVsYesterday.today, s.todayVsYesterday.yesterday)} suffix=" vs yday" />}
                </div>

                <div className="mt-3">
                  <div className="mb-1 flex justify-between text-[11px] text-zinc-500">
                    <span>Share of revenue</span>
                    <b className="text-zinc-800">{share.toFixed(0)}%</b>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-zinc-100">
                    <div className="h-full rounded-full" style={{ width: `${share}%`, background: colorOf(s.branch.id) }} />
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                  <LiveChip label="New" value={s.livePending} hot={s.livePending > 0} />
                  <LiveChip label="Preparing" value={s.livePreparing} />
                  <LiveChip label="Ready" value={s.liveReady} />
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-zinc-100 pt-3 text-xs">
                  <span className={s.net >= 0 ? 'font-semibold text-emerald-700' : 'font-semibold text-red-600'}>
                    Net {rs(s.net)}
                  </span>
                  <span className={s.cancelRate > 8 ? 'font-semibold text-red-600' : 'text-zinc-500'}>
                    {s.cancelled} cancelled ({s.cancelRate.toFixed(0)}%)
                  </span>
                  <Link href={`/dashboard/${s.branch.slug}/orders`} className="font-semibold text-red-600 hover:underline">
                    Open →
                  </Link>
                </div>
              </article>
            )
          })}
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-3">
        <Card
          className="lg:col-span-2"
          title={range === 'today' || range === 'yesterday' ? 'Revenue by hour' : 'Revenue vs expenses by day'}
          hint="Hover the chart for exact figures."
        >
          <TrendChart points={points} />
        </Card>

        <div className="space-y-6">
          <Card title="How customers order">
            <StackBar
              parts={[
                { label: 'Delivery', value: t.delivery, color: '#2563eb' },
                { label: 'Takeaway', value: t.pickup, color: '#f59e0b' },
                { label: 'Dine-in', value: t.dinein, color: '#7c3aed' },
              ]}
            />
            <p className="mt-3 text-xs text-zinc-500">
              {t.delivery} delivery · {t.pickup} takeaway · {t.dinein} dine-in
            </p>
          </Card>
          <Card title="How they pay">
            <StackBar
              parts={[
                { label: 'UPI', value: t.upi, color: '#059669' },
                { label: 'Cash', value: t.cash, color: '#71717a' },
              ]}
            />
            <p className="mt-3 text-xs text-zinc-500">
              UPI {rsCompact(t.upi)} · Cash {rsCompact(t.cash)}
            </p>
          </Card>
        </div>
      </section>

      <Card title="Outlet leaderboard" hint="Sorted by revenue for the selected range.">
        {stats.length === 0 ? (
          <EmptyState>No outlets to show.</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-200 text-[11px] uppercase tracking-wide text-zinc-500">
                  <th className="py-2 pr-3">#</th>
                  <th className="py-2 pr-3">Outlet</th>
                  <th className="py-2 pr-3 text-right">Orders</th>
                  <th className="py-2 pr-3 text-right">AOV</th>
                  <th className="py-2 pr-3 text-right">Revenue</th>
                  <th className="py-2 pr-3 text-right">Expenses</th>
                  <th className="py-2 pr-3 text-right">Net</th>
                  <th className="py-2 text-right">Cancel</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {ranked.map((s, i) => (
                  <tr key={s.branch.id} className="hover:bg-zinc-50">
                    <td className="py-3 pr-3 text-zinc-400">{i + 1}</td>
                    <td className="py-3 pr-3 font-semibold text-zinc-900">{shortName(s.branch.name)}</td>
                    <td className="py-3 pr-3 text-right">{s.orders}</td>
                    <td className="py-3 pr-3 text-right text-zinc-600">{rs(s.aov)}</td>
                    <td className="py-3 pr-3 text-right font-semibold">{rs(s.revenue)}</td>
                    <td className="py-3 pr-3 text-right text-zinc-600">{rs(s.expenses)}</td>
                    <td className={`py-3 pr-3 text-right font-semibold ${s.net >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>{rs(s.net)}</td>
                    <td className={`py-3 text-right ${s.cancelRate > 8 ? 'font-semibold text-red-600' : 'text-zinc-600'}`}>
                      {s.cancelRate.toFixed(1)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}

function LiveChip({ label, value, hot }: { label: string; value: number; hot?: boolean }) {
  return (
    <div className={`rounded-xl px-2 py-2 ${hot ? 'bg-red-600 text-white' : 'bg-zinc-50 text-zinc-800'}`}>
      <div className="text-lg font-extrabold leading-none">{value}</div>
      <div className={`mt-1 text-[10px] font-semibold uppercase tracking-wide ${hot ? 'text-red-100' : 'text-zinc-500'}`}>{label}</div>
    </div>
  )
}
