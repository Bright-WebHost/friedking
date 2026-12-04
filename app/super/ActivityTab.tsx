'use client'

import { useEffect, useState } from 'react'
import { Card, EmptyState, shortName } from './ui'

interface Entry {
  id: string
  action: string
  detail: string | null
  actor: string
  branch: string | null
  at: string
}

const LABELS: Record<string, string> = {
  super_settings_update: 'Settings changed',
  super_staff_create: 'Staff added',
  super_staff_update: 'Staff changed',
}

export default function ActivityTab() {
  const [entries, setEntries] = useState<Entry[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    fetch('/api/super/audit', { cache: 'no-store' })
      .then(async (r) => {
        const j = await r.json()
        if (!r.ok) throw new Error(j.message || 'Could not load activity')
        if (alive) setEntries(j.entries)
      })
      .catch((e) => alive && setError(e instanceof Error ? e.message : 'Could not load activity'))
    return () => { alive = false }
  }, [])

  return (
    <Card title="Activity log" hint="Every change made from this Super Admin, newest first (last 100).">
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
      {!entries && !error && <p className="py-6 text-center text-xs text-zinc-500">Loading…</p>}
      {entries && entries.length === 0 && <EmptyState>No changes recorded yet.</EmptyState>}
      {entries && entries.length > 0 && (
        <ol className="relative space-y-4 border-l border-zinc-200 pl-5">
          {entries.map((e) => (
            <li key={e.id} className="relative">
              <span className="absolute -left-[25px] top-1.5 h-2 w-2 rounded-full bg-red-500 ring-4 ring-white" />
              <div className="flex flex-wrap items-center gap-x-2 text-sm">
                <b className="text-zinc-900">{LABELS[e.action] ?? e.action}</b>
                {e.branch && <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-semibold text-zinc-600">{shortName(e.branch)}</span>}
                <span className="text-xs text-zinc-400">
                  {new Date(e.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                </span>
              </div>
              {e.detail && <p className="mt-0.5 text-xs text-zinc-600">{e.detail}</p>}
              <p className="text-[11px] text-zinc-400">by {e.actor}</p>
            </li>
          ))}
        </ol>
      )}
    </Card>
  )
}
