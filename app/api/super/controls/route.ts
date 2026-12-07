import { NextRequest, NextResponse } from 'next/server'
import { adminForBranchSlug, authorizeSuperAdmin, belongsToProject, getSuperProjects } from '@/lib/super/auth'
import {
  normalizeWhatsAppNumbers,
  readPlatformShiftSettings,
  SUPER_SHIFT_DEFAULTS,
} from '@/lib/super/shiftReport'
import { SETTING_DEFAULTS } from '@/lib/dashboard/settings'

export const dynamic = 'force-dynamic'

const SUPER_SETTING_KEYS = [
  'auto_print',
  'undo_passcode',
  'discount_passcode',
  'day_close_time',
  'gst_percent',
  'gstin',
  'shift_report_enabled',
  'shift_report_time',
] as const

type SuperSettingKey = (typeof SUPER_SETTING_KEYS)[number]
const VALID_ROLES = new Set(['owner', 'manager', 'staff'])

const HHMM = /^([01]?\d|2[0-3]):[0-5]\d$/

/** Returns an error message, or null when the value is acceptable. */
function checkSetting(key: SuperSettingKey, value: string): string | null {
  switch (key) {
    case 'auto_print':
    case 'shift_report_enabled':
      return value === 'true' || value === 'false' ? null : `${key} must be on or off`
    case 'undo_passcode':
    case 'discount_passcode':
      return value.length >= 4 ? null : 'Passcodes need at least 4 characters'
    case 'day_close_time':
    case 'shift_report_time':
      return HHMM.test(value) ? null : 'Times must look like 23:45'
    case 'gst_percent': {
      const n = Number(value)
      return value !== '' && Number.isFinite(n) && n >= 0 && n <= 100 ? null : 'GST % must be between 0 and 100'
    }
    default:
      return null
  }
}

async function audit(
  access: NonNullable<Awaited<ReturnType<typeof authorizeSuperAdmin>>>,
  action: string,
  detail: string,
  branchId: string | null,
) {
  // actor_user_id is NOT NULL in the table, so it must always be sent.
  const { error } = await access.primary
    .from('platform_admin_audit')
    .insert({ actor_user_id: access.user.id, branch_id: branchId, action, detail })
  if (error) console.error('super audit insert failed', error.message)
}

export async function GET() {
  const access = await authorizeSuperAdmin()
  if (!access) {
    return NextResponse.json({ message: 'You are not authorised for the Super Admin dashboard.' }, { status: 403 })
  }

  const projects = getSuperProjects()
  const settled = await Promise.allSettled(
    projects.map(async (p) => {
      const [brRes, setRes, staffRes] = await Promise.all([
        p.admin.from('branches').select('id, name, slug, city, is_active').eq('is_active', true).order('name'),
        p.admin.from('branch_settings').select('branch_id, key, value').in('key', [...SUPER_SETTING_KEYS]),
        p.admin.from('staff').select('user_id, branch_id, role, name, email, is_active, created_at').order('created_at', { ascending: false }),
      ])
      if (brRes.error) throw new Error(brRes.error.message)
      if (setRes.error) throw new Error(setRes.error.message)
      if (staffRes.error) throw new Error(staffRes.error.message)
      return { kind: p.kind, branches: brRes.data ?? [], settings: setRes.data ?? [], staff: staffRes.data ?? [] }
    }),
  )

  const branches: Array<{ id: string; name: string; slug: string; city: string | null; settings: Record<SuperSettingKey, string> }> = []
  const staff: Array<{
    user_id: string
    branch_id: string | null
    branch_slug: string | null
    branch_name: string | null
    role: string
    name: string | null
    email: string | null
    is_active: boolean | null
    created_at: string
  }> = []
  const warnings: string[] = []

  for (const r of settled) {
    if (r.status === 'rejected') {
      warnings.push(r.reason instanceof Error ? r.reason.message : 'Load failed')
      continue
    }
    const { kind, branches: brs, settings: sets, staff: st } = r.value
    const validBranches = brs.filter((b) => belongsToProject(b.slug, kind))
    const byId = new Map(validBranches.map((b) => [b.id, b]))

    for (const b of validBranches) {
      const out = {} as Record<SuperSettingKey, string>
      for (const k of SUPER_SETTING_KEYS) out[k] = SETTING_DEFAULTS[k]
      for (const row of sets) {
        if (row.branch_id === b.id && row.value != null && row.key in out) {
          out[row.key as SuperSettingKey] = row.value
        }
      }
      branches.push({ id: b.id, name: b.name, slug: b.slug, city: b.city, settings: out })
    }

    for (const s of st) {
      const b = s.branch_id ? byId.get(s.branch_id) : undefined
      // Only include global owners (branch_id === null on primary) or staff belonging to active branches in this project
      if (s.branch_id && !b) continue
      if (!s.branch_id && kind !== 'primary') continue
      staff.push({
        ...s,
        branch_slug: b?.slug ?? null,
        branch_name: b?.name ?? (s.branch_id ? null : 'All Branches'),
      })
    }
  }

  let superShiftReport: Record<string, string> = { ...SUPER_SHIFT_DEFAULTS }
  try {
    superShiftReport = await readPlatformShiftSettings()
  } catch (err) {
    warnings.push(
      `Owner shift report settings unavailable (${err instanceof Error ? err.message : 'missing platform_settings table'}).`,
    )
  }

  return NextResponse.json({ branches, staff, warnings, superShiftReport })
}

export async function POST(req: NextRequest) {
  const access = await authorizeSuperAdmin()
  if (!access) {
    return NextResponse.json({ message: 'You are not authorised for the Super Admin dashboard.' }, { status: 403 })
  }

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  if (!body || typeof body.action !== 'string') {
    return NextResponse.json({ message: 'Invalid request body' }, { status: 400 })
  }

  if (body.action === 'save_settings') {
    const branchId = String(body.branchId ?? '')
    const branchSlug = String(body.branchSlug ?? '')
    const values = (body.values ?? {}) as Record<string, unknown>
    if (!branchId || !branchSlug) return NextResponse.json({ message: 'Missing branch' }, { status: 400 })

    const admin = adminForBranchSlug(branchSlug)
    const rows = SUPER_SETTING_KEYS
      .filter((k) => k in values)
      .map((k) => ({ branch_id: branchId, key: k, value: String(values[k] ?? '').trim(), updated_at: new Date().toISOString() }))

    if (rows.length === 0) return NextResponse.json({ message: 'No valid settings supplied' }, { status: 400 })
    for (const r of rows) {
      const bad = checkSetting(r.key, r.value)
      if (bad) return NextResponse.json({ message: bad }, { status: 400 })
    }

    // Record what actually changed, not just the keys that were sent.
    const { data: before } = await admin
      .from('branch_settings')
      .select('key, value')
      .eq('branch_id', branchId)
      .in('key', rows.map((r) => r.key))
    const old = new Map((before ?? []).map((b) => [b.key as string, (b.value as string | null) ?? '']))
    const changed = rows.filter((r) => (old.get(r.key) ?? SETTING_DEFAULTS[r.key]) !== r.value)
    if (changed.length === 0) return NextResponse.json({ ok: true, unchanged: true })

    const { error } = await admin.from('branch_settings').upsert(changed, { onConflict: 'branch_id,key' })
    if (error) return NextResponse.json({ message: error.message }, { status: 500 })

    // Passcodes are secrets: log that they changed, never the values.
    const show = (k: string, v: string) => (k.endsWith('passcode') ? '•••• (changed)' : v)
    await audit(
      access,
      'super_settings_update',
      changed.map((r) => `${r.key}: ${show(r.key, old.get(r.key) ?? SETTING_DEFAULTS[r.key])} → ${show(r.key, r.value)}`).join('; '),
      branchId,
    )
    return NextResponse.json({ ok: true })
  }

  if (body.action === 'update_staff') {
    const userId = String(body.userId ?? '')
    const branchSlug = String(body.branchSlug ?? '')
    const role = String(body.role ?? '')
    const branchId = body.branchId === null ? null : String(body.branchId ?? '')
    const isActive = Boolean(body.isActive)
    if (!userId || !VALID_ROLES.has(role)) return NextResponse.json({ message: 'Invalid staff update' }, { status: 400 })

    if (userId === access.user.id && (!isActive || role !== 'owner')) {
      return NextResponse.json({ message: 'You cannot deactivate or demote your own account here.' }, { status: 400 })
    }

    const admin = adminForBranchSlug(branchSlug)
    const { error } = await admin
      .from('staff')
      .update({ role, branch_id: branchId, is_active: isActive })
      .eq('user_id', userId)
    if (error) return NextResponse.json({ message: error.message }, { status: 500 })

    await audit(
      access,
      'super_staff_update',
      `${String(body.staffLabel ?? userId)}: role ${role}, ${branchId ? 'one outlet' : 'all outlets'}, ${isActive ? 'active' : 'inactive'}`,
      branchId,
    )
    return NextResponse.json({ ok: true })
  }

  if (body.action === 'create_staff') {
    const email = String(body.email ?? '').trim().toLowerCase()
    const password = String(body.password ?? '')
    const name = String(body.name ?? '').trim()
    const role = String(body.role ?? 'staff')
    const branchId = body.branchId ? String(body.branchId) : null
    const branchSlug = String(body.branchSlug ?? '')

    if (!email || password.length < 6 || !VALID_ROLES.has(role)) {
      return NextResponse.json({ message: 'Provide valid email, 6+ char password, and role' }, { status: 400 })
    }

    const admin = adminForBranchSlug(branchSlug)
    const { data: created, error: authErr } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    })
    if (authErr || !created.user) {
      return NextResponse.json({ message: authErr?.message ?? 'Could not create auth user' }, { status: 400 })
    }

    const { error: staffErr } = await admin.from('staff').insert({
      user_id: created.user.id,
      branch_id: branchId,
      role,
      name: name || email.split('@')[0],
      email,
      is_active: true,
    })
    if (staffErr) {
      // Do not leave a login with no staff row behind.
      await admin.auth.admin.deleteUser(created.user.id)
      return NextResponse.json({ message: staffErr.message }, { status: 500 })
    }

    await audit(access, 'super_staff_create', `${email} added as ${role} (${branchId ? branchSlug : 'all outlets'})`, branchId)
    return NextResponse.json({ ok: true, userId: created.user.id })
  }

  if (body.action === 'save_super_shift_report') {
    const enabled = String(body.enabled ?? 'false')
    const time = String(body.time ?? '23:55').trim()
    const numbers = String(body.numbers ?? '').trim()

    if (enabled !== 'true' && enabled !== 'false') {
      return NextResponse.json({ message: 'Enabled must be on or off' }, { status: 400 })
    }
    if (!HHMM.test(time)) {
      return NextResponse.json({ message: 'Times must look like 23:55' }, { status: 400 })
    }
    const parsedNums = normalizeWhatsAppNumbers(numbers)
    if (enabled === 'true' && parsedNums.length === 0) {
      return NextResponse.json({ message: 'Add at least one valid 10-digit WhatsApp number' }, { status: 400 })
    }

    const nowIso = new Date().toISOString()
    const rows = [
      { key: 'super_shift_report_enabled', value: enabled, updated_at: nowIso },
      { key: 'super_shift_report_time', value: time, updated_at: nowIso },
      { key: 'super_shift_report_numbers', value: numbers, updated_at: nowIso },
    ]
    const { error } = await access.primary.from('platform_settings').upsert(rows, { onConflict: 'key' })
    if (error) return NextResponse.json({ message: error.message }, { status: 500 })

    await audit(
      access,
      'super_shift_report_update',
      `enabled=${enabled}, time=${time}, numbers=${parsedNums.length}`,
      null,
    )
    return NextResponse.json({ ok: true })
  }

  if (body.action === 'send_super_shift_report_now') {
    const { data: numRow } = await access.primary
      .from('platform_settings')
      .select('value')
      .eq('key', 'super_shift_report_numbers')
      .maybeSingle()
    const parsedNums = normalizeWhatsAppNumbers(String(numRow?.value ?? ''))
    if (parsedNums.length === 0) {
      return NextResponse.json({ message: 'Save at least one valid owner WhatsApp number first' }, { status: 400 })
    }

    const nowIso = new Date().toISOString()
    const { error } = await access.primary.from('platform_settings').upsert(
      [
        { key: 'super_shift_report_force', value: '1', updated_at: nowIso },
        { key: 'super_shift_report_last_status', value: 'Queued to send within 1 minute...', updated_at: nowIso },
      ],
      { onConflict: 'key' },
    )
    if (error) return NextResponse.json({ message: error.message }, { status: 500 })

    await audit(access, 'super_shift_report_send_now', `queued for ${parsedNums.length} number(s)`, null)
    return NextResponse.json({ ok: true })
  }

  return NextResponse.json({ message: 'Unknown action' }, { status: 400 })
}
