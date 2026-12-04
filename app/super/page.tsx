'use client'

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import ActivityTab from './ActivityTab'
import MenuTab from './MenuTab'
import OverviewTab from './OverviewTab'
import SuperControls from './SuperControls'
import TrendsTab from './TrendsTab'
import { branchStat } from './derive'
import type { SuperOverviewResponse } from './types'
import { downloadCsv, shortName } from './ui'

type TabKey = 'overview' | 'trends' | 'menu' | 'controls' | 'activity'
type RangeKey = 'today' | 'yesterday' | '7d' | '30d'

const TABS: Array<{ key: TabKey; label: string; icon: string; filters: boolean }> = [
  { key: 'overview', label: 'Overview', icon: '◉', filters: true },
  { key: 'trends', label: 'Trends', icon: '📈', filters: true },
  { key: 'menu', label: 'Menu & marketing', icon: '🍗', filters: true },
  { key: 'controls', label: 'Settings & staff', icon: '⚙', filters: false },
  { key: 'activity', label: 'Activity', icon: '🕘', filters: false },
]
const RANGES: Array<[RangeKey, string]> = [
  ['today', 'Today'],
  ['yesterday', 'Yesterday'],
  ['7d', '7 days'],
  ['30d', '30 days'],
]
const AUTO_REFRESH_MS = 60_000

export default function SuperAdminPage() {
  const [tab, setTab] = useState<TabKey>('overview')
  const [range, setRange] = useState<RangeKey>('today')
  const [branchFilter, setBranchFilter] = useState('all')
  const [data, setData] = useState<SuperOverviewResponse | null>(null)
  const [authRequired, setAuthRequired] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')
  const [navOpen, setNavOpen] = useState(false)

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [signingIn, setSigningIn] = useState(false)

  const toastTimer = useRef<number | undefined>(undefined)
  const showToast = useCallback((msg: string) => {
    setToast(msg)
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(''), 3500)
  }, [])

  // Keep the open tab in the URL hash so a refresh does not bounce back to Overview.
  useEffect(() => {
    const h = window.location.hash.slice(1) as TabKey
    if (TABS.some((t) => t.key === h)) setTab(h)
  }, [])
  const goTab = (k: TabKey) => {
    setTab(k)
    setNavOpen(false)
    window.history.replaceState(null, '', `#${k}`)
  }

  const load = useCallback(async (r: RangeKey, quiet = false) => {
    if (!quiet) setLoading(true)
    setError('')
    try {
      const res = await fetch(`/api/super/overview?range=${r}`, { cache: 'no-store' })
      if (res.status === 403) {
        setAuthRequired(true)
        setData(null)
        return
      }
      if (!res.ok) {
        const j = (await res.json().catch(() => null)) as { message?: string } | null
        throw new Error(j?.message || 'Failed to load Super Admin data')
      }
      setAuthRequired(false)
      setData((await res.json()) as SuperOverviewResponse)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load(range) }, [load, range])

  // Live pulse: refresh when any order changes (debounced), plus a slow fallback poll.
  const signedIn = data !== null
  useEffect(() => {
    if (!signedIn) return
    const supabase = createClient()
    let timer: number | undefined
    const ch = supabase
      .channel('super-orders-pulse')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => {
        window.clearTimeout(timer)
        timer = window.setTimeout(() => { void load(range, true) }, 2000)
      })
      .subscribe()
    const poll = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load(range, true)
    }, AUTO_REFRESH_MS)
    return () => {
      window.clearTimeout(timer)
      window.clearInterval(poll)
      void supabase.removeChannel(ch)
    }
  }, [signedIn, load, range])

  const signIn = async (e: FormEvent) => {
    e.preventDefault()
    setSigningIn(true)
    setError('')
    const { error: err } = await createClient().auth.signInWithPassword({ email: email.trim(), password })
    setSigningIn(false)
    if (err) {
      setError(err.message)
      return
    }
    await load(range)
  }

  const signOut = async () => {
    await createClient().auth.signOut()
    setData(null)
    setAuthRequired(true)
  }

  const stats = useMemo(() => {
    if (!data) return []
    const list = branchFilter === 'all' ? data.branches : data.branches.filter((b) => b.id === branchFilter)
    return list.map((b) => branchStat(data, b))
  }, [data, branchFilter])
  const visibleIds = useMemo(() => new Set(stats.map((s) => s.branch.id)), [stats])

  const exportCsv = () => {
    if (!data) return
    downloadCsv(`fried-king-${range}-${new Date().toISOString().slice(0, 10)}.csv`, [
      ['Outlet', 'Orders', 'Cancelled', 'Revenue (₹)', 'Zomato/Swiggy (₹)', 'Expenses (₹)', 'Net (₹)', 'AOV (₹)', 'Delivery', 'Takeaway', 'Dine-in', 'UPI (₹)', 'Cash (₹)'],
      ...stats.map((s) => [
        shortName(s.branch.name), s.orders, s.cancelled, Math.round(s.revenue / 100), Math.round(s.aggregator / 100),
        Math.round(s.expenses / 100), Math.round(s.net / 100), Math.round(s.aov / 100), s.delivery, s.pickup, s.dinein,
        Math.round(s.upi / 100), Math.round(s.cash / 100),
      ]),
    ])
  }

  if (authRequired) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-zinc-950 p-4">
        <form onSubmit={signIn} className="w-full max-w-sm space-y-4 rounded-3xl bg-white p-7 shadow-2xl">
          <div>
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-red-600 text-lg font-black text-white">FK</div>
            <h1 className="text-xl font-extrabold text-zinc-900">Super Admin</h1>
            <p className="mt-1 text-xs text-zinc-500">Sign in with your Platform Admin account.</p>
          </div>
          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
          <input type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="username"
            className="w-full rounded-xl border border-zinc-200 px-3.5 py-2.5 text-sm outline-none focus:border-red-400 focus:ring-2 focus:ring-red-100" />
          <input type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password"
            className="w-full rounded-xl border border-zinc-200 px-3.5 py-2.5 text-sm outline-none focus:border-red-400 focus:ring-2 focus:ring-red-100" />
          <button type="submit" disabled={signingIn} className="w-full rounded-xl bg-red-600 py-2.5 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-50">
            {signingIn ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </main>
    )
  }

  const current = TABS.find((t) => t.key === tab) ?? TABS[0]

  return (
    <div className="min-h-screen bg-zinc-100/70 text-zinc-900 lg:grid lg:grid-cols-[236px_1fr]">
      {toast && <div className="fixed bottom-5 right-5 z-50 rounded-xl bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white shadow-lg">{toast}</div>}

      {/* Sidebar */}
      <aside
        className={`${navOpen ? 'block' : 'hidden'} fixed inset-0 z-40 bg-zinc-950 p-4 text-zinc-300 lg:sticky lg:top-0 lg:z-10 lg:block lg:h-screen lg:overflow-y-auto`}
      >
        <div className="flex items-center gap-3 px-2 py-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-red-600 text-sm font-black text-white">FK</span>
          <div>
            <div className="text-sm font-extrabold text-white">Fried King</div>
            <div className="text-[11px] text-zinc-500">Super Admin</div>
          </div>
        </div>
        <nav className="mt-6 space-y-1">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => goTab(t.key)}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition ${
                tab === t.key ? 'bg-red-600 text-white' : 'hover:bg-zinc-900 hover:text-white'
              }`}
            >
              <span className="w-5 text-center">{t.icon}</span>
              {t.label}
            </button>
          ))}
        </nav>
        <div className="mt-8 px-3 text-[10px] font-bold uppercase tracking-wider text-zinc-600">Jump to outlet dashboard</div>
        <div className="mt-2 space-y-0.5">
          {data?.branches.map((b) => (
            <a key={b.id} href={`/dashboard/${b.slug}/orders`} className="flex items-center justify-between rounded-lg px-3 py-2 text-sm hover:bg-zinc-900 hover:text-white">
              {shortName(b.name)}
              <span className="text-zinc-600">↗</span>
            </a>
          ))}
        </div>
        <div className="mt-8 border-t border-zinc-800 px-3 pt-4 text-xs">
          <div className="font-semibold text-white">{data?.adminName ?? '—'}</div>
          <button type="button" onClick={() => void signOut()} className="mt-1 text-zinc-500 hover:text-white">Sign out</button>
        </div>
        <button type="button" onClick={() => setNavOpen(false)} className="absolute right-4 top-4 rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-semibold lg:hidden">Close</button>
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-30 border-b border-zinc-200 bg-white/90 backdrop-blur">
          <div className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
            <button type="button" onClick={() => setNavOpen(true)} className="rounded-lg border border-zinc-200 px-2.5 py-1.5 text-sm lg:hidden" aria-label="Menu">☰</button>
            <div className="mr-auto">
              <h1 className="text-lg font-extrabold tracking-tight">{current.label}</h1>
              <p className="flex items-center gap-1.5 text-xs text-zinc-500">
                <span className={`h-2 w-2 rounded-full ${error ? 'bg-red-500' : 'bg-emerald-500'}`} />
                {data ? `${data.branches.length} outlets · updated ${new Date(data.generatedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })} · live` : 'Loading…'}
              </p>
            </div>

            {current.filters && (
              <>
                <div className="flex rounded-xl bg-zinc-100 p-1">
                  {RANGES.map(([r, label]) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRange(r)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${range === r ? 'bg-white text-zinc-900 shadow-sm' : 'text-zinc-500 hover:text-zinc-800'}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {data && (
                  <select
                    value={branchFilter}
                    onChange={(e) => setBranchFilter(e.target.value)}
                    className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-semibold"
                    aria-label="Outlet"
                  >
                    <option value="all">All outlets</option>
                    {data.branches.map((b) => <option key={b.id} value={b.id}>{shortName(b.name)}</option>)}
                  </select>
                )}
                <button type="button" onClick={exportCsv} disabled={!data} className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-semibold hover:bg-zinc-50 disabled:opacity-40">
                  Export CSV
                </button>
                <button type="button" onClick={() => void load(range)} disabled={loading} className="rounded-xl bg-zinc-900 px-3 py-2 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-50">
                  {loading ? 'Refreshing…' : '↻ Refresh'}
                </button>
              </>
            )}
          </div>
        </header>

        <main className="space-y-6 px-4 py-6 sm:px-6">
          {error && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>}
          {data?.warnings.map((w, i) => (
            <div key={i} className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">⚠ {w}</div>
          ))}

          {current.filters && !data && !error && <SkeletonGrid />}
          {tab === 'overview' && data && <OverviewTab data={data} stats={stats} visibleIds={visibleIds} range={range} />}
          {tab === 'trends' && data && <TrendsTab data={data} stats={stats} visibleIds={visibleIds} />}
          {tab === 'menu' && data && <MenuTab data={data} stats={stats} visibleIds={visibleIds} />}
          {tab === 'controls' && <SuperControls onToast={showToast} />}
          {tab === 'activity' && <ActivityTab />}
        </main>
      </div>
    </div>
  )
}

function SkeletonGrid() {
  return (
    <div className="grid animate-pulse gap-4 sm:grid-cols-2 xl:grid-cols-5">
      {Array.from({ length: 5 }, (_, i) => <div key={i} className="h-28 rounded-2xl bg-zinc-200/70" />)}
    </div>
  )
}

