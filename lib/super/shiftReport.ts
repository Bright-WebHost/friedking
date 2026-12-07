import crypto from 'node:crypto'
import type { NextRequest } from 'next/server'
import { belongsToProject, getSuperProjects } from '@/lib/super/auth'
import { createAdminClient } from '@/lib/supabase/admin'

const IST_MS = 5.5 * 3600_000
const HHMM = /^([01]?\d|2[0-3]):[0-5]\d$/

export const SUPER_SHIFT_DEFAULTS = {
  super_shift_report_enabled: 'false',
  super_shift_report_time: '23:55',
  super_shift_report_numbers: '',
  super_shift_report_last_status: '',
} as const

export type SuperShiftSettingKey = keyof typeof SUPER_SHIFT_DEFAULTS

export interface SuperShiftBranchSummary {
  name: string
  slug: string
  orders: number
  revenue: number
  cancelled: number
  cash_collected: number
  cash_pending: number
  open_new: number
  open_kitchen: number
}

export interface SuperShiftReportData {
  title: string
  label: string
  period: string
  generated: string
  branch_count: number
  revenue: number
  orders: number
  avg: number
  gst: number
  cancelled: number
  cancelled_paise: number
  discounts: number
  channels: Array<{ label: string; n: number; paise: number }>
  sources: Record<string, number>
  cash_collected: number
  cash_pending: number
  branches: SuperShiftBranchSummary[]
  top: Array<{ name: string; qty: number }>
  open_new: number
  open_kitchen: number
}

/** Verifies bearer secret for machine-to-machine n8n/cron calls. */
export function isAuthorizedWorkerRequest(req: NextRequest): boolean {
  const auth = req.headers.get('authorization') ?? ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : ''
  if (!token) return false

  const candidates = [
    process.env.SUPER_SHIFT_REPORT_SECRET,
    process.env.CRON_SECRET,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
  ].filter((v): v is string => Boolean(v))

  const tokenBuf = Buffer.from(token)
  return candidates.some((secret) => {
    const secBuf = Buffer.from(secret)
    return secBuf.length === tokenBuf.length && crypto.timingSafeEqual(secBuf, tokenBuf)
  })
}

export function normalizeWhatsAppNumbers(raw: string): string[] {
  const out = new Set<string>()
  for (const part of String(raw ?? '').split(/[,;\n]+/)) {
    const digits = part.replace(/[^0-9]/g, '')
    if (digits.length >= 10) {
      const last10 = digits.slice(-10)
      if (/^[6-9]\d{9}$/.test(last10)) out.add(`91${last10}`)
    }
  }
  return [...out]
}

export function fkRs(paise: number): string {
  return `Rs ${Math.round((paise || 0) / 100).toLocaleString('en-IN')}`
}

function istParts(date: Date) {
  const d = new Date(date.getTime() + IST_MS)
  const y = d.getUTCFullYear()
  const m = d.getUTCMonth()
  const day = d.getUTCDate()
  const hh = String(d.getUTCHours()).padStart(2, '0')
  const mm = String(d.getUTCMinutes()).padStart(2, '0')
  const ymd = `${y}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  const midnightUtc = new Date(Date.UTC(y, m, day) - IST_MS)
  return { ymd, hhmm: `${hh}:${mm}`, midnightUtc, istDate: d }
}

function fmtIstDate(date: Date): string {
  return date.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

function fmtIstTime(date: Date): string {
  return date.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).toUpperCase()
}

function fmtIstShort(date: Date): string {
  return `${date.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
  })} ${fmtIstTime(date)}`
}

export async function readPlatformShiftSettings(): Promise<Record<string, string>> {
  const primary = createAdminClient()
  const { data, error } = await primary
    .from('platform_settings')
    .select('key, value')
    .like('key', 'super_shift_report_%')
  if (error) throw new Error(error.message)

  const out: Record<string, string> = { ...SUPER_SHIFT_DEFAULTS }
  for (const row of data ?? []) {
    if (row.key && row.value != null) out[row.key] = row.value
  }
  return out
}

async function upsertPlatformSetting(key: string, value: string) {
  const primary = createAdminClient()
  const { error } = await primary
    .from('platform_settings')
    .upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' })
  if (error) throw new Error(error.message)
}

async function deletePlatformSetting(key: string) {
  const primary = createAdminClient()
  await primary.from('platform_settings').delete().eq('key', key)
}

interface OrderRow {
  id: string
  branch_id: string
  status: string
  order_type: string | null
  source: string | null
  total_paise: number | null
  gst_paise: number | null
  cash_collected: boolean | null
  cash_amount_paise: number | null
  discount_paise: number | null
  loyalty_discount_paise: number | null
}

export async function claimSuperShiftReport() {
  const settings = await readPlatformShiftSettings()
  const now = new Date()
  const ist = istParts(now)

  const force = settings.super_shift_report_force === '1'
  const enabled = settings.super_shift_report_enabled === 'true'
  const timeStr = HHMM.test(settings.super_shift_report_time?.trim() ?? '')
    ? settings.super_shift_report_time.trim()
    : '23:55'
  const [th, tm] = timeStr.split(':').map(Number)
  const targetHHMM = `${String(th).padStart(2, '0')}:${String(tm).padStart(2, '0')}`
  const numbers = normalizeWhatsAppNumbers(settings.super_shift_report_numbers ?? '')

  if (!force) {
    if (!enabled || numbers.length === 0) return { send: false, reason: 'off' }
    if (ist.hhmm < targetHHMM) return { send: false, reason: 'not yet' }
    if (settings.super_shift_report_last_day === ist.ymd) return { send: false, reason: 'already sent today' }
  } else if (numbers.length === 0) {
    await deletePlatformSetting('super_shift_report_force')
    await upsertPlatformSetting(
      'super_shift_report_last_status',
      'Not sent: add at least one valid owner WhatsApp number in Super Admin.',
    )
    return { send: false, reason: 'no numbers' }
  }

  const lastSchedAt = settings.super_shift_report_last_sched_at
    ? new Date(settings.super_shift_report_last_sched_at)
    : null
  const floor48h = new Date(now.getTime() - 48 * 3600_000)
  const rawFrom = !force && lastSchedAt && !Number.isNaN(lastSchedAt.getTime())
    ? lastSchedAt
    : ist.midnightUtc
  const from = rawFrom > floor48h ? rawFrom : floor48h
  const fromIso = from.toISOString()
  const nowIso = now.toISOString()

  const projects = getSuperProjects()
  const branchList: SuperShiftBranchSummary[] = []
  const itemCounts = new Map<string, number>()

  let revenue = 0
  let orders = 0
  let gst = 0
  let cancelled = 0
  let cancelledPaise = 0
  let discounts = 0
  let cashCollected = 0
  let cashPending = 0
  let openNew = 0
  let openKitchen = 0

  const channelStats: Record<'delivery' | 'pickup' | 'dine-in', { n: number; paise: number }> = {
    delivery: { n: 0, paise: 0 },
    pickup: { n: 0, paise: 0 },
    'dine-in': { n: 0, paise: 0 },
  }
  const sourceStats: Record<string, number> = {}

  for (const p of projects) {
    const { data: brRows, error: brErr } = await p.admin
      .from('branches')
      .select('id, name, slug')
      .eq('is_active', true)
      .order('name')
    if (brErr) throw new Error(`${p.kind} branches: ${brErr.message}`)

    const validBranches = (brRows ?? []).filter((b) => belongsToProject(b.slug, p.kind))
    if (validBranches.length === 0) continue

    const branchIds = validBranches.map((b) => b.id)
    const { data: ordRows, error: ordErr } = await p.admin
      .from('orders')
      .select(
        'id, branch_id, status, order_type, source, total_paise, gst_paise, cash_collected, cash_amount_paise, discount_paise, loyalty_discount_paise',
      )
      .in('branch_id', branchIds)
      .gte('created_at', fromIso)
      .lt('created_at', nowIso)
      .neq('status', 'draft')
    if (ordErr) throw new Error(`${p.kind} orders: ${ordErr.message}`)

    const allOrders = (ordRows ?? []) as OrderRow[]
    const perBranch = new Map<string, SuperShiftBranchSummary>()
    for (const b of validBranches) {
      perBranch.set(b.id, {
        name: b.name.replace(/^Fried\s+King\s+/i, '').trim() || b.name,
        slug: b.slug,
        orders: 0,
        revenue: 0,
        cancelled: 0,
        cash_collected: 0,
        cash_pending: 0,
        open_new: 0,
        open_kitchen: 0,
      })
    }

    const activeOrderIds: string[] = []
    for (const o of allOrders) {
      const bSum = perBranch.get(o.branch_id)
      if (!bSum) continue
      const total = Number(o.total_paise ?? 0)
      if (o.status === 'cancelled') {
        cancelled += 1
        cancelledPaise += total
        bSum.cancelled += 1
        continue
      }

      activeOrderIds.push(o.id)
      orders += 1
      revenue += total
      gst += Number(o.gst_paise ?? 0)
      discounts += Number(o.discount_paise ?? 0) + Number(o.loyalty_discount_paise ?? 0)

      bSum.orders += 1
      bSum.revenue += total

      if (o.cash_collected) {
        const cAmt = Number(o.cash_amount_paise ?? total)
        cashCollected += cAmt
        bSum.cash_collected += cAmt
      } else {
        cashPending += total
        bSum.cash_pending += total
      }

      if (o.status === 'pending' || o.status === 'confirmed') {
        openNew += 1
        bSum.open_new += 1
      } else if (o.status === 'preparing' || o.status === 'ready') {
        openKitchen += 1
        bSum.open_kitchen += 1
      }

      const oType = o.order_type ?? ''
      if (oType === 'delivery' || oType === 'pickup' || oType === 'dine-in') {
        channelStats[oType].n += 1
        channelStats[oType].paise += total
      }

      const src = o.source || 'web'
      sourceStats[src] = (sourceStats[src] ?? 0) + 1
    }

    for (const bSum of perBranch.values()) branchList.push(bSum)

    // Query top items for active orders in batches of 200.
    for (let i = 0; i < activeOrderIds.length; i += 200) {
      const chunk = activeOrderIds.slice(i, i + 200)
      const { data: items, error: itemErr } = await p.admin
        .from('order_items')
        .select('name_snapshot, quantity')
        .in('order_id', chunk)
      if (itemErr) throw new Error(`${p.kind} order_items: ${itemErr.message}`)
      for (const it of items ?? []) {
        const name = String(it.name_snapshot ?? '').trim()
        if (!name) continue
        itemCounts.set(name, (itemCounts.get(name) ?? 0) + Number(it.quantity ?? 0))
      }
    }
  }

  branchList.sort((a, b) => b.revenue - a.revenue || a.name.localeCompare(b.name))
  const top = [...itemCounts.entries()]
    .map(([name, qty]) => ({ name, qty }))
    .sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name))
    .slice(0, 8)

  const period = `${fmtIstShort(from)} to ${fmtIstShort(now)}`
  const label = fmtIstDate(now)
  const generated = `${label}, ${fmtIstTime(now)}`

  const reportData: SuperShiftReportData = {
    title: `All ${branchList.length} Branches`,
    label,
    period,
    generated,
    branch_count: branchList.length,
    revenue,
    orders,
    avg: orders > 0 ? Math.round(revenue / orders) : 0,
    gst,
    cancelled,
    cancelled_paise: cancelledPaise,
    discounts,
    channels: [
      { label: 'Delivery', n: channelStats.delivery.n, paise: channelStats.delivery.paise },
      { label: 'Takeaway', n: channelStats.pickup.n, paise: channelStats.pickup.paise },
      { label: 'Dine-in', n: channelStats['dine-in'].n, paise: channelStats['dine-in'].paise },
    ],
    sources: sourceStats,
    cash_collected: cashCollected,
    cash_pending: cashPending,
    branches: branchList,
    top,
    open_new: openNew,
    open_kitchen: openKitchen,
  }

  const token = crypto.randomBytes(32).toString('hex')
  await upsertPlatformSetting('super_shift_report_image', JSON.stringify({ token, data: reportData }))
  await upsertPlatformSetting('super_shift_report_last_at', nowIso)
  if (!force) {
    await upsertPlatformSetting('super_shift_report_last_sched_at', nowIso)
    await upsertPlatformSetting('super_shift_report_last_day', ist.ymd)
  }
  await deletePlatformSetting('super_shift_report_force')
  await upsertPlatformSetting('super_shift_report_last_status', `Sending... (${period})`)

  // Check whether each owner number is inside the 24h inbound reply window on primary.
  const primary = createAdminClient()
  const cutoff24h = new Date(now.getTime() - 24 * 3600_000).toISOString()
  const recipients = await Promise.all(
    numbers.map(async (phone) => {
      const last10 = phone.slice(-10)
      const { data: msg } = await primary
        .from('chat_messages')
        .select('id')
        .in('phone', [phone, `+${phone}`, last10])
        .eq('direction', 'inbound')
        .gt('created_at', cutoff24h)
        .limit(1)
      return { phone, in_window: Boolean(msg && msg.length > 0) }
    }),
  )

  const weekday = now.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long' }).toUpperCase()
  const dayShort = now.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short' })
  const dayhead = `${dayShort} ${weekday}`
  const tspan = istParts(from).ymd === ist.ymd
    ? `${fmtIstTime(from)} to ${fmtIstShort(now)}`
    : period

  const pDel = `${channelStats.delivery.n} · ${fkRs(channelStats.delivery.paise)}`
  const pTk = `${channelStats.pickup.n} · ${fkRs(channelStats.pickup.paise)}`
  const pDin = `${channelStats['dine-in'].n} · ${fkRs(channelStats['dine-in'].paise)}`
  const pSrc = `WhatsApp ${sourceStats.whatsapp ?? 0} · Website ${sourceStats.web ?? 0} · POS ${sourceStats.pos ?? 0}`

  const branchLines = branchList
    .map((b) => `• ${b.name}: ${b.orders} orders · *${fkRs(b.revenue)}*`)
    .join('\n')

  const caption =
    `📊 *Fried King - All ${branchList.length} Branches Shift Report*\n\n` +
    `*${dayhead}* ${tspan}\n\n` +
    `*Total Orders:* *${orders}*   *Total Sales:* *${fkRs(revenue)}*\n\n` +
    `${branchLines}\n\n` +
    `🛵 Delivery: ${pDel}\n🛍 Takeaway: ${pTk}\n🍽 Dine-in: ${pDin}\n\n` +
    `From: ${pSrc}\n\n` +
    `Cash collected: *${fkRs(cashCollected)}*\nYet to collect: ${fkRs(cashPending)}\nCancelled: ${cancelled}` +
    (openNew + openKitchen > 0 ? `\n\n⚠ Still open now: ${openNew} waiting, ${openKitchen} in kitchen` : '')

  return {
    send: true,
    forced: force,
    recipients,
    image_token: token,
    caption,
    template: {
      name: 'friedking_shift_report_v2',
      params: [
        `All ${branchList.length} Branches`,
        dayhead,
        tspan,
        String(orders),
        fkRs(revenue),
        pDel,
        pTk,
        pDin,
        pSrc,
        fkRs(cashCollected),
        fkRs(cashPending),
        String(cancelled),
      ],
    },
  }
}

export async function completeSuperShiftReport(status: string) {
  const stamp = fmtIstShort(new Date())
  const line = `${stamp} - ${String(status ?? '').slice(0, 400)}`
  await upsertPlatformSetting('super_shift_report_last_status', line)
}
