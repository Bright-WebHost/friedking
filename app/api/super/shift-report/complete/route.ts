import { NextRequest, NextResponse } from 'next/server'
import { completeSuperShiftReport, isAuthorizedWorkerRequest } from '@/lib/super/shiftReport'

export const dynamic = 'force-dynamic'

/**
 * POST /api/super/shift-report/complete
 * Called by n8n after sending the owner WhatsApp message via YCloud.
 */
export async function POST(req: NextRequest) {
  if (!isAuthorizedWorkerRequest(req)) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }

  const body = (await req.json().catch(() => null)) as { status?: unknown } | null
  const status = String(body?.status ?? '').trim() || 'Sent'

  try {
    await completeSuperShiftReport(status)
    return NextResponse.json({ ok: true })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Complete failed'
    console.error('[POST /api/super/shift-report/complete]', message)
    return NextResponse.json({ message }, { status: 500 })
  }
}
