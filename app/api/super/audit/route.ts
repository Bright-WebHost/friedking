import { NextResponse } from 'next/server'
import { authorizeSuperAdmin } from '@/lib/super/auth'

export const dynamic = 'force-dynamic'

export async function GET() {
  const access = await authorizeSuperAdmin()
  if (!access) {
    return NextResponse.json({ message: 'You are not authorised for the Super Admin dashboard.' }, { status: 403 })
  }

  const [{ data: rows, error }, { data: admins }, { data: branches }] = await Promise.all([
    access.primary
      .from('platform_admin_audit')
      .select('id, actor_user_id, branch_id, action, from_value, to_value, detail, created_at')
      .order('created_at', { ascending: false })
      .limit(100),
    access.primary.from('platform_admins').select('user_id, name'),
    access.primary.from('branches').select('id, name'),
  ])
  if (error) return NextResponse.json({ message: error.message }, { status: 500 })

  const who = new Map((admins ?? []).map((a) => [a.user_id, a.name]))
  const where = new Map((branches ?? []).map((b) => [b.id, b.name]))
  return NextResponse.json({
    entries: (rows ?? []).map((r) => ({
      id: r.id,
      action: r.action,
      detail: r.detail,
      from: r.from_value,
      to: r.to_value,
      actor: who.get(r.actor_user_id) ?? 'Unknown',
      branch: r.branch_id ? where.get(r.branch_id) ?? null : null,
      at: r.created_at,
    })),
  })
}
