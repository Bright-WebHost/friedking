import { NextRequest, NextResponse } from 'next/server'
import { authorizeSuperAdmin, belongsToProject, getSuperProjects } from '@/lib/super/auth'

export const dynamic = 'force-dynamic'

const IST_OFFSET_MS = 5.5 * 3600_000

function istRange(range: string): { since: string; until: string } {
  const nowIst = new Date(Date.now() + IST_OFFSET_MS)
  const y = nowIst.getUTCFullYear()
  const m = nowIst.getUTCMonth()
  const d = nowIst.getUTCDate()
  const todayStart = Date.UTC(y, m, d) - IST_OFFSET_MS
  const tomorrowStart = todayStart + 86_400_000

  if (range === 'yesterday') {
    return {
      since: new Date(todayStart - 86_400_000).toISOString(),
      until: new Date(todayStart).toISOString(),
    }
  }
  if (range === '7d') {
    return {
      since: new Date(todayStart - 6 * 86_400_000).toISOString(),
      until: new Date(tomorrowStart).toISOString(),
    }
  }
  if (range === '30d') {
    return {
      since: new Date(todayStart - 29 * 86_400_000).toISOString(),
      until: new Date(tomorrowStart).toISOString(),
    }
  }
  return {
    since: new Date(todayStart).toISOString(),
    until: new Date(tomorrowStart).toISOString(),
  }
}

interface BranchRow {
  id: string
  name: string
  slug: string
  city: string | null
  opens_at: string | null
  closes_at: string | null
}

interface ReportPayload {
  branches?: BranchRow[]
  live?: Array<Record<string, unknown> & { branch_id: string }>
  metrics?: Array<Record<string, unknown> & { branch_id: string }>
  daily?: Array<Record<string, unknown> & { branch_id: string }>
  heatmap?: Array<Record<string, unknown> & { branch_id: string }>
  top_items?: Array<Record<string, unknown> & { branch_id: string }>
  blasts?: Array<Record<string, unknown> & { branch_id: string }>
}

export async function GET(req: NextRequest) {
  const access = await authorizeSuperAdmin()
  if (!access) {
    return NextResponse.json({ message: 'You are not authorised for the Super Admin dashboard.' }, { status: 403 })
  }

  const range = req.nextUrl.searchParams.get('range') || 'today'
  const { since, until } = istRange(range)
  const projects = getSuperProjects()

  const settled = await Promise.allSettled(
    projects.map(async (p) => {
      const [rep, cmp] = await Promise.all([
        p.admin.rpc('super_branch_report', { p_since: since, p_until: until }),
        p.admin.rpc('super_period_compare'),
      ])
      if (rep.error) throw new Error(`${p.kind} report: ${rep.error.message}`)
      if (cmp.error) throw new Error(`${p.kind} compare: ${cmp.error.message}`)
      return {
        kind: p.kind,
        report: (rep.data ?? {}) as ReportPayload,
        compare: (cmp.data ?? []) as Array<Record<string, unknown> & { branch_id: string }>,
      }
    }),
  )

  const warnings: string[] = []
  const branches: Array<BranchRow & { project: 'primary' | 'secondary' }> = []
  const live: Array<Record<string, unknown>> = []
  const metrics: Array<Record<string, unknown>> = []
  const daily: Array<Record<string, unknown>> = []
  const heatmap: Array<Record<string, unknown>> = []
  const topItems: Array<Record<string, unknown>> = []
  const blasts: Array<Record<string, unknown>> = []
  const compare: Array<Record<string, unknown>> = []

  for (const r of settled) {
    if (r.status === 'rejected') {
      warnings.push(r.reason instanceof Error ? r.reason.message : 'Project query failed')
      continue
    }
    const { kind, report, compare: cmp } = r.value
    const validBranches = (report.branches ?? []).filter((b) => belongsToProject(b.slug, kind))
    const validIds = new Set(validBranches.map((b) => b.id))

    for (const b of validBranches) branches.push({ ...b, project: kind })
    for (const row of report.live ?? []) if (validIds.has(row.branch_id)) live.push(row)
    for (const row of report.metrics ?? []) if (validIds.has(row.branch_id)) metrics.push(row)
    for (const row of report.daily ?? []) if (validIds.has(row.branch_id)) daily.push(row)
    for (const row of report.heatmap ?? []) if (validIds.has(row.branch_id)) heatmap.push(row)
    for (const row of report.top_items ?? []) if (validIds.has(row.branch_id)) topItems.push(row)
    for (const row of report.blasts ?? []) if (validIds.has(row.branch_id)) blasts.push(row)
    for (const row of cmp) if (validIds.has(row.branch_id)) compare.push(row)
  }

  return NextResponse.json({
    adminName: access.name,
    range,
    since,
    until,
    generatedAt: new Date().toISOString(),
    warnings,
    branches,
    live,
    metrics,
    daily,
    heatmap,
    topItems,
    blasts,
    compare,
  })
}
