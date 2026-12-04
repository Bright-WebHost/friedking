import type { SuperBranch, SuperOverviewResponse } from './types'

export interface BranchStat {
  branch: SuperBranch
  orders: number
  cancelled: number
  revenue: number // orders + aggregators
  aggregator: number
  expenses: number
  net: number
  aov: number // average order value, own orders only
  cancelRate: number // 0-100
  delivery: number
  pickup: number
  dinein: number
  cash: number
  upi: number
  livePending: number
  livePreparing: number
  liveReady: number
  liveTotal: number
  todayVsYesterday: { today: number; yesterday: number }
}

export function branchStat(data: SuperOverviewResponse, b: SuperBranch): BranchStat {
  const m = data.metrics.find((x) => x.branch_id === b.id)
  const l = data.live.find((x) => x.branch_id === b.id)
  const cmp = (p: string) => data.compare.find((c) => c.branch_id === b.id && c.period === p)?.revenue_paise ?? 0
  const orders = m?.orders_count ?? 0
  const cancelled = m?.cancelled_count ?? 0
  const own = m?.revenue_paise ?? 0
  const aggregator = m?.aggregator_paise ?? 0
  const expenses = m?.expenses_paise ?? 0
  const revenue = own + aggregator
  const livePending = l?.pending_count ?? 0
  const livePreparing = l?.preparing_count ?? 0
  const liveReady = l?.ready_count ?? 0
  return {
    branch: b,
    orders,
    cancelled,
    revenue,
    aggregator,
    expenses,
    net: revenue - expenses,
    aov: orders > 0 ? own / orders : 0,
    cancelRate: orders + cancelled > 0 ? (cancelled / (orders + cancelled)) * 100 : 0,
    delivery: m?.delivery_count ?? 0,
    pickup: m?.pickup_count ?? 0,
    dinein: m?.dinein_count ?? 0,
    cash: m?.cash_paise ?? 0,
    upi: m?.upi_paise ?? 0,
    livePending,
    livePreparing,
    liveReady,
    liveTotal: livePending + livePreparing + liveReady,
    todayVsYesterday: { today: cmp('today'), yesterday: cmp('yesterday') },
  }
}

export function sumStats(stats: BranchStat[]) {
  const t = {
    orders: 0, cancelled: 0, revenue: 0, aggregator: 0, expenses: 0, net: 0,
    delivery: 0, pickup: 0, dinein: 0, cash: 0, upi: 0,
    livePending: 0, livePreparing: 0, liveReady: 0, liveTotal: 0,
    ownRevenue: 0, today: 0, yesterday: 0,
  }
  for (const s of stats) {
    t.orders += s.orders
    t.cancelled += s.cancelled
    t.revenue += s.revenue
    t.aggregator += s.aggregator
    t.expenses += s.expenses
    t.delivery += s.delivery
    t.pickup += s.pickup
    t.dinein += s.dinein
    t.cash += s.cash
    t.upi += s.upi
    t.livePending += s.livePending
    t.livePreparing += s.livePreparing
    t.liveReady += s.liveReady
    t.liveTotal += s.liveTotal
    t.ownRevenue += s.revenue - s.aggregator
    t.today += s.todayVsYesterday.today
    t.yesterday += s.todayVsYesterday.yesterday
  }
  t.net = t.revenue - t.expenses
  return {
    ...t,
    aov: t.orders > 0 ? t.ownRevenue / t.orders : 0,
    cancelRate: t.orders + t.cancelled > 0 ? (t.cancelled / (t.orders + t.cancelled)) * 100 : 0,
  }
}
