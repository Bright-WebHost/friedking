import { NextRequest, NextResponse } from 'next/server'
import { claimSuperShiftReport, isAuthorizedWorkerRequest } from '@/lib/super/shiftReport'

export const dynamic = 'force-dynamic'

/**
 * POST /api/super/shift-report/claim
 * Polled every minute by n8n to claim & build the consolidated 4-branch shift closing receipt.
 */
export async function POST(req: NextRequest) {
  if (!isAuthorizedWorkerRequest(req)) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }

  try {
    const result = await claimSuperShiftReport()
    return NextResponse.json(result)
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Claim failed'
    console.error('[POST /api/super/shift-report/claim]', message)
    return NextResponse.json({ send: false, reason: message }, { status: 500 })
  }
}
