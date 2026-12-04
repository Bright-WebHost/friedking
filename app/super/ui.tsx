'use client'

import { useState, type ReactNode } from 'react'
import type { SuperBranch } from './types'

export const rs = (paise: number) => `₹${Math.round(paise / 100).toLocaleString('en-IN')}`
export const rsCompact = (paise: number) => {
  const v = paise / 100
  if (v >= 10_000_000) return `₹${(v / 10_000_000).toFixed(2)}Cr`
  if (v >= 100_000) return `₹${(v / 100_000).toFixed(2)}L`
  if (v >= 10_000) return `₹${(v / 1000).toFixed(1)}k`
  return `₹${Math.round(v).toLocaleString('en-IN')}`
}
export const shortName = (name: string) => name.replace(/^Fried King\s*/i, '').trim() || name

/** Percentage change, or null when there is nothing to compare against. */
export const pct = (cur: number, prev: number): number | null => {
  if (prev === 0) return cur > 0 ? null : 0
  return ((cur - prev) / prev) * 100
}

/** Is the outlet inside its opening hours right now (IST)? Handles hours that cross midnight. */
export function isOpenNow(b: Pick<SuperBranch, 'opens_at' | 'closes_at'>): boolean | null {
  if (!b.opens_at || !b.closes_at) return null
  const toMin = (t: string) => {
    const [h, m] = t.split(':')
    return Number(h) * 60 + Number(m || 0)
  }
  const ist = new Date(Date.now() + 5.5 * 3600_000)
  const now = ist.getUTCHours() * 60 + ist.getUTCMinutes()
  const o = toMin(b.opens_at)
  const c = toMin(b.closes_at)
  if (o === c) return true
  return o < c ? now >= o && now < c : now >= o || now < c
}

export const BRANCH_COLORS = ['#ec1c23', '#f59e0b', '#2563eb', '#059669', '#7c3aed', '#db2777']

export function Card({
  title,
  hint,
  action,
  children,
  className = '',
}: {
  title?: string
  hint?: string
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={`rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,.04)] ${className}`}>
      {(title || action) && (
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            {title && <h2 className="text-sm font-bold text-zinc-900">{title}</h2>}
            {hint && <p className="mt-0.5 text-xs text-zinc-500">{hint}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

export function Delta({ value, suffix = '' }: { value: number | null; suffix?: string }) {
  if (value === null) return <span className="rounded-full bg-zinc-100 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-500">new</span>
  const up = value > 0.5
  const down = value < -0.5
  return (
    <span
      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
        up ? 'bg-emerald-50 text-emerald-700' : down ? 'bg-rose-50 text-rose-700' : 'bg-zinc-100 text-zinc-500'
      }`}
    >
      {up ? '▲' : down ? '▼' : '•'} {Math.abs(Math.round(value))}%{suffix}
    </span>
  )
}

/** Tile colours match the staff dashboard's Analytics tiles (dashboard.css .stat.r / .b / .o / .g / .p). */
const KPI_TONES = {
  default: { box: 'bg-white border-zinc-200/80', label: 'text-zinc-500', value: 'text-zinc-900', spark: '#ec1c23' },
  red: { box: 'bg-[#fff1f1] border-[#f5c2c6]', label: 'text-[#c0392b]', value: 'text-[#ec1c23]', spark: '#ec1c23' },
  blue: { box: 'bg-[#eaf3ff] border-[#bfd8f5]', label: 'text-[#1a5fa8]', value: 'text-[#1a5fa8]', spark: '#1a5fa8' },
  amber: { box: 'bg-[#fff6e6] border-[#f3dfb0]', label: 'text-[#9a6b00]', value: 'text-[#b8730b]', spark: '#b8730b' },
  green: { box: 'bg-[#eaf8ef] border-[#bee5cc]', label: 'text-[#1f8a4c]', value: 'text-[#1f8a4c]', spark: '#1f8a4c' },
  purple: { box: 'bg-[#f2eeff] border-[#d3c7f5]', label: 'text-[#5b3fbf]', value: 'text-[#5b3fbf]', spark: '#5b3fbf' },
} as const
export type KpiTone = keyof typeof KPI_TONES

export function Kpi({
  label,
  value,
  sub,
  delta,
  spark,
  tone = 'default',
}: {
  label: string
  value: string
  sub?: string
  delta?: number | null
  spark?: number[]
  tone?: KpiTone
}) {
  const t = KPI_TONES[tone]
  return (
    <div className={`relative overflow-hidden rounded-2xl border p-5 shadow-[0_1px_3px_rgba(16,21,28,.05)] transition hover:-translate-y-0.5 hover:shadow-[0_8px_22px_rgba(28,20,20,.09)] ${t.box}`}>
      <div className="flex items-center justify-between gap-2">
        <span className={`text-[11px] font-extrabold uppercase tracking-[1.2px] ${t.label}`}>{label}</span>
        {delta !== undefined && <Delta value={delta} />}
      </div>
      <div className={`mt-2.5 text-[32px] font-extrabold leading-none tracking-tight ${t.value}`}>{value}</div>
      {sub && <div className={`mt-2 text-xs ${t.label} opacity-80`}>{sub}</div>}
      {spark && spark.length > 1 && (
        <div className="pointer-events-none absolute right-4 top-[52px] opacity-70">
          <Spark data={spark} color={t.spark} />
        </div>
      )}
    </div>
  )
}

export function Spark({ data, width = 80, height = 28, color = '#ec1c23' }: { data: number[]; width?: number; height?: number; color?: string }) {
  const max = Math.max(...data, 1)
  const min = Math.min(...data, 0)
  const span = max - min || 1
  const pts = data.map((v, i) => `${(i / (data.length - 1)) * width},${height - 2 - ((v - min) / span) * (height - 4)}`)
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden>
      <polyline points={pts.join(' ')} fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <div className="rounded-xl border border-dashed border-zinc-200 py-8 text-center text-xs text-zinc-500">{children}</div>
}

export interface ChartPoint {
  label: string
  revenue: number
  expenses?: number
  orders?: number
}

/** Responsive SVG area chart of revenue (with an optional expenses line) and a hover read-out. */
export function TrendChart({ points, height = 220 }: { points: ChartPoint[]; height?: number }) {
  const [hover, setHover] = useState<number | null>(null)
  const W = 720
  const H = height
  const padL = 44
  const padR = 12
  const padT = 14
  const padB = 26
  const n = points.length
  if (n === 0) return <EmptyState>No data in this range.</EmptyState>

  const max = Math.max(1, ...points.map((p) => Math.max(p.revenue, p.expenses ?? 0)))
  const x = (i: number) => padL + (n === 1 ? (W - padL - padR) / 2 : (i / (n - 1)) * (W - padL - padR))
  const y = (v: number) => padT + (1 - v / max) * (H - padT - padB)
  const line = (key: 'revenue' | 'expenses') => points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${y(p[key] ?? 0)}`).join(' ')
  const area = `${line('revenue')} L${x(n - 1)},${H - padB} L${x(0)},${H - padB} Z`
  const ticks = [0, 0.5, 1]
  const labelEvery = Math.ceil(n / 10)
  const hp = hover !== null ? points[hover] : null

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" onMouseLeave={() => setHover(null)}>
        <defs>
          <linearGradient id="rev-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#ec1c23" stopOpacity=".22" />
            <stop offset="100%" stopColor="#ec1c23" stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W - padR} y1={y(max * t)} y2={y(max * t)} stroke="#e4e4e7" strokeDasharray="3 4" />
            <text x={padL - 6} y={y(max * t) + 3} textAnchor="end" fontSize="10" fill="#a1a1aa">
              {rsCompact(max * t)}
            </text>
          </g>
        ))}
        {n > 1 && <path d={area} fill="url(#rev-fill)" />}
        {n > 1 && <path d={line('revenue')} fill="none" stroke="#ec1c23" strokeWidth="2.2" strokeLinejoin="round" />}
        {n > 1 && points.some((p) => (p.expenses ?? 0) > 0) && (
          <path d={line('expenses')} fill="none" stroke="#71717a" strokeWidth="1.6" strokeDasharray="5 4" strokeLinejoin="round" />
        )}
        {points.map((p, i) => (
          <g key={i}>
            {i % labelEvery === 0 && (
              <text x={x(i)} y={H - 8} textAnchor="middle" fontSize="10" fill="#a1a1aa">
                {p.label}
              </text>
            )}
            <rect
              x={x(i) - (W - padL - padR) / Math.max(n, 1) / 2}
              y={padT}
              width={(W - padL - padR) / Math.max(n, 1)}
              height={H - padT - padB}
              fill="transparent"
              onMouseEnter={() => setHover(i)}
            />
          </g>
        ))}
        {hover !== null && hp && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={padT} y2={H - padB} stroke="#d4d4d8" />
            <circle cx={x(hover)} cy={y(hp.revenue)} r="4.5" fill="#ec1c23" stroke="#fff" strokeWidth="2" />
          </g>
        )}
        {n === 1 && <circle cx={x(0)} cy={y(points[0].revenue)} r="5" fill="#ec1c23" />}
      </svg>
      {hp && (
        <div className="pointer-events-none absolute right-2 top-0 rounded-lg bg-zinc-900 px-3 py-2 text-xs text-white shadow-lg">
          <div className="font-semibold">{hp.label}</div>
          <div>Revenue {rs(hp.revenue)}</div>
          {hp.expenses !== undefined && <div className="text-zinc-300">Expenses {rs(hp.expenses)}</div>}
          {hp.orders !== undefined && <div className="text-zinc-300">{hp.orders} orders</div>}
        </div>
      )}
    </div>
  )
}

/** Stacked horizontal bar. Segments with value 0 are dropped. */
export function StackBar({ parts }: { parts: Array<{ label: string; value: number; color: string }> }) {
  const total = parts.reduce((s, p) => s + p.value, 0)
  if (total === 0) return <div className="h-2.5 rounded-full bg-zinc-100" />
  return (
    <div>
      <div className="flex h-2.5 overflow-hidden rounded-full bg-zinc-100">
        {parts
          .filter((p) => p.value > 0)
          .map((p) => (
            <div key={p.label} title={`${p.label}: ${p.value}`} style={{ width: `${(p.value / total) * 100}%`, background: p.color }} />
          ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-zinc-600">
        {parts.map((p) => (
          <span key={p.label} className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ background: p.color }} />
            {p.label} <b className="text-zinc-900">{Math.round((p.value / total) * 100)}%</b>
          </span>
        ))}
      </div>
    </div>
  )
}

export function downloadCsv(filename: string, rows: Array<Array<string | number>>) {
  const esc = (v: string | number) => {
    const s = String(v)
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const blob = new Blob([rows.map((r) => r.map(esc).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}
