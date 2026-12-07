'use client'

import { FormEvent, ReactNode, useCallback, useEffect, useMemo, useState } from 'react'
import type { BranchControls, ControlsResponse, StaffMember } from './types'
import { Card, EmptyState, shortName } from './ui'

const inputCls =
  'mt-1 w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 outline-none transition focus:border-red-400 focus:ring-2 focus:ring-red-100'

const ROLE_STYLE: Record<string, string> = {
  owner: 'bg-red-50 text-red-700',
  manager: 'bg-amber-50 text-amber-800',
  staff: 'bg-zinc-100 text-zinc-700',
}

export default function SuperControls({ onToast }: { onToast: (msg: string) => void }) {
  const [data, setData] = useState<ControlsResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [selectedSlug, setSelectedSlug] = useState('')
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)

  const [superEnabled, setSuperEnabled] = useState('false')
  const [superTime, setSuperTime] = useState('23:55')
  const [superNumbers, setSuperNumbers] = useState('')
  const [savingSuperReport, setSavingSuperReport] = useState(false)
  const [sendingSuperReport, setSendingSuperReport] = useState(false)

  const [showAdd, setShowAdd] = useState(false)
  const [newName, setNewName] = useState('')
  const [newEmail, setNewEmail] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [newRole, setNewRole] = useState('staff')
  const [newBranchId, setNewBranchId] = useState('')
  const [creating, setCreating] = useState(false)

  const [q, setQ] = useState('')
  const [roleFilter, setRoleFilter] = useState('all')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/super/controls', { cache: 'no-store' })
      if (res.ok) {
        const json = (await res.json()) as ControlsResponse
        setData(json)
        setSelectedSlug((p) => p || json.branches[0]?.slug || '')
        setNewBranchId((p) => p || json.branches[0]?.id || '')
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const active: BranchControls | undefined = data?.branches.find((b) => b.slug === selectedSlug) ?? data?.branches[0]

  // Reset the form when the outlet changes or fresh data arrives from the server.
  useEffect(() => {
    if (active) setDraft({ ...active.settings })
  }, [active?.id, data]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!data?.superShiftReport) return
    setSuperEnabled(data.superShiftReport.super_shift_report_enabled || 'false')
    setSuperTime(data.superShiftReport.super_shift_report_time || '23:55')
    setSuperNumbers(data.superShiftReport.super_shift_report_numbers || '')
  }, [data])

  const changedKeys = useMemo(
    () => (active ? Object.keys(draft).filter((k) => (draft[k] ?? '') !== (active.settings[k] ?? '')) : []),
    [draft, active],
  )
  const dirty = changedKeys.length > 0
  const set = (k: string, v: string) => setDraft((d) => ({ ...d, [k]: v }))

  const switchOutlet = (slug: string) => {
    if (dirty && !window.confirm('Discard unsaved changes for this outlet?')) return
    setSelectedSlug(slug)
  }

  const post = async (body: Record<string, unknown>) => {
    const res = await fetch('/api/super/controls', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string }
    if (!res.ok) throw new Error(json.message || 'Request failed')
    return json
  }

  const saveSettings = async (e?: FormEvent) => {
    e?.preventDefault()
    if (!active || !dirty) return
    setSaving(true)
    try {
      const values: Record<string, string> = {}
      for (const k of changedKeys) values[k] = draft[k]
      await post({ action: 'save_settings', branchId: active.id, branchSlug: active.slug, values })
      onToast(`Saved ${changedKeys.length} setting${changedKeys.length > 1 ? 's' : ''} for ${shortName(active.name)}`)
      await load()
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  const updateStaff = async (s: StaffMember, patch: { role?: string; branch_id?: string | null; is_active?: boolean }) => {
    const nextBranchId = patch.branch_id !== undefined ? patch.branch_id : s.branch_id
    const slug = data?.branches.find((b) => b.id === nextBranchId)?.slug ?? s.branch_slug ?? ''
    try {
      await post({
        action: 'update_staff',
        userId: s.user_id,
        branchSlug: slug,
        role: patch.role ?? s.role,
        branchId: nextBranchId,
        isActive: patch.is_active !== undefined ? patch.is_active : s.is_active !== false,
        staffLabel: s.name || s.email || s.user_id,
      })
      onToast(`Updated ${s.name || s.email}`)
      await load()
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed')
    }
  }

  const createStaff = async (e: FormEvent) => {
    e.preventDefault()
    const target = data?.branches.find((b) => b.id === newBranchId)
    setCreating(true)
    try {
      await post({
        action: 'create_staff',
        name: newName,
        email: newEmail,
        password: newPassword,
        role: newRole,
        branchId: newBranchId || null,
        branchSlug: target?.slug ?? data?.branches[0]?.slug ?? '',
      })
      onToast(`Created ${newRole} login for ${newEmail}`)
      setNewName(''); setNewEmail(''); setNewPassword(''); setShowAdd(false)
      await load()
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Creation failed')
    } finally {
      setCreating(false)
    }
  }

  const superReportDirty = Boolean(
    data?.superShiftReport &&
      (superEnabled !== (data.superShiftReport.super_shift_report_enabled || 'false') ||
        superTime !== (data.superShiftReport.super_shift_report_time || '23:55') ||
        superNumbers !== (data.superShiftReport.super_shift_report_numbers || '')),
  )

  const saveSuperShiftReport = async (e?: FormEvent) => {
    e?.preventDefault()
    setSavingSuperReport(true)
    try {
      await post({
        action: 'save_super_shift_report',
        enabled: superEnabled,
        time: superTime,
        numbers: superNumbers,
      })
      onToast('Saved owner shift closing receipt settings')
      await load()
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Save failed')
    } finally {
      setSavingSuperReport(false)
    }
  }

  const sendSuperShiftReportNow = async () => {
    setSendingSuperReport(true)
    try {
      if (superReportDirty) {
        await post({
          action: 'save_super_shift_report',
          enabled: superEnabled,
          time: superTime,
          numbers: superNumbers,
        })
      }
      await post({ action: 'send_super_shift_report_now' })
      onToast('All-branch shift report queued — will arrive on WhatsApp within 1 minute')
      await load()
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not queue report')
    } finally {
      setSendingSuperReport(false)
    }
  }

  const staff = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return (data?.staff ?? []).filter(
      (s) =>
        (roleFilter === 'all' || s.role === roleFilter) &&
        (!needle || `${s.name ?? ''} ${s.email ?? ''}`.toLowerCase().includes(needle)),
    )
  }, [data, q, roleFilter])

  if (loading && !data) return <div className="p-10 text-center text-sm text-zinc-500">Loading outlet settings and staff…</div>
  if (!data) return <EmptyState>Could not load controls. Refresh and try again.</EmptyState>

  return (
    <div className="space-y-6 pb-20">
      {data.warnings.map((w, i) => (
        <div key={i} className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">⚠ {w}</div>
      ))}

      <Card
        title="Owner shift closing receipt (All branches)"
        hint="Sends one combined shift closing receipt covering all active branches to the owner's WhatsApp number."
        action={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void sendSuperShiftReportNow()}
              disabled={sendingSuperReport || savingSuperReport}
              className="rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-800 hover:bg-zinc-50 disabled:opacity-50"
            >
              {sendingSuperReport ? 'Queuing…' : 'Send report now'}
            </button>
            <button
              type="button"
              onClick={() => void saveSuperShiftReport()}
              disabled={!superReportDirty || savingSuperReport}
              className="rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-40"
            >
              {savingSuperReport ? 'Saving…' : 'Save'}
            </button>
          </div>
        }
      >
        <form onSubmit={saveSuperShiftReport} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Toggle
              label="Daily all-branch receipt"
              hint="Automatically sends the combined 4-branch PNG receipt every day."
              on={superEnabled === 'true'}
              onChange={(v) => setSuperEnabled(v ? 'true' : 'false')}
            />
            <Field
              label="Send time (IST)"
              value={superTime}
              onChange={setSuperTime}
              placeholder="23:55"
              hint="HH:MM, 24 hour (IST)"
            />
            <Field
              label="Owner WhatsApp number(s)"
              value={superNumbers}
              onChange={setSuperNumbers}
              placeholder="9852225222, 9180108354"
              hint="10-digit mobile numbers, comma-separated"
            />
          </div>
          {data.superShiftReport?.super_shift_report_last_status && (
            <div className="text-xs text-zinc-500">
              Last report: <span className="font-medium text-zinc-700">{data.superShiftReport.super_shift_report_last_status}</span>
            </div>
          )}
        </form>
      </Card>

      <Card
        title="Outlet settings"
        hint="Applies to one outlet at a time. Changes are logged in Activity."
        action={
          <div className="flex flex-wrap gap-1.5">
            {data.branches.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => switchOutlet(b.slug)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                  active?.id === b.id ? 'bg-red-600 text-white' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
                }`}
              >
                {shortName(b.name)}
              </button>
            ))}
          </div>
        }
      >
        {active && (
          <form onSubmit={saveSettings} className="space-y-6">
            <Group title="Billing &amp; printing">
              <Toggle label="Auto-print on accept" hint="Prints the kitchen slip when an order is accepted." on={draft.auto_print === 'true'} onChange={(v) => set('auto_print', v ? 'true' : 'false')} />
              <Field label="GST %" value={draft.gst_percent} onChange={(v) => set('gst_percent', v)} inputMode="decimal" />
              <Field label="GSTIN" value={draft.gstin} onChange={(v) => set('gstin', v)} placeholder="29ABCDE1234F1Z5" />
              <Field label="Business day closes (IST)" value={draft.day_close_time} onChange={(v) => set('day_close_time', v)} placeholder="00:00" hint="HH:MM, 24 hour" />
            </Group>

            <Group title="Security">
              <Field label="Undo / cancel passcode" value={draft.undo_passcode} onChange={(v) => set('undo_passcode', v)} secret hint="Needed to cancel or undo an order." />
              <Field label="Discount passcode" value={draft.discount_passcode} onChange={(v) => set('discount_passcode', v)} secret hint="Needed to apply a discount in POS." />
            </Group>

            <Group title="Reports">
              <Toggle label="Daily shift report on WhatsApp" hint="Sends the closing report image to the owner." on={draft.shift_report_enabled === 'true'} onChange={(v) => set('shift_report_enabled', v ? 'true' : 'false')} />
              <Field label="Shift report time (IST)" value={draft.shift_report_time} onChange={(v) => set('shift_report_time', v)} placeholder="23:45" hint="HH:MM, 24 hour" />
            </Group>
          </form>
        )}
      </Card>

      <Card
        title="Staff &amp; roles"
        hint="Owner: everything. Manager: no Contacts, Blast or Settings. Staff: POS, Orders and Tables."
        action={
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
          >
            {showAdd ? 'Close' : '+ Add staff'}
          </button>
        }
      >
        {showAdd && (
          <form onSubmit={createStaff} className="mb-5 grid gap-3 rounded-xl bg-zinc-50 p-4 sm:grid-cols-2 lg:grid-cols-3">
            <label className="text-xs font-medium text-zinc-600">Name<input value={newName} onChange={(e) => setNewName(e.target.value)} required className={inputCls} /></label>
            <label className="text-xs font-medium text-zinc-600">Email<input type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} required className={inputCls} /></label>
            <label className="text-xs font-medium text-zinc-600">Password (6+ characters)<input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} minLength={6} required autoComplete="new-password" className={inputCls} /></label>
            <label className="text-xs font-medium text-zinc-600">Role
              <select value={newRole} onChange={(e) => setNewRole(e.target.value)} className={inputCls}>
                <option value="staff">Staff</option>
                <option value="manager">Manager</option>
                <option value="owner">Owner</option>
              </select>
            </label>
            <label className="text-xs font-medium text-zinc-600">Outlet
              <select value={newBranchId} onChange={(e) => setNewBranchId(e.target.value)} className={inputCls}>
                {data.branches.map((b) => <option key={b.id} value={b.id}>{shortName(b.name)}</option>)}
                <option value="">All outlets (global owner)</option>
              </select>
            </label>
            <div className="flex items-end">
              <button type="submit" disabled={creating} className="w-full rounded-xl bg-zinc-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-zinc-800 disabled:opacity-50">
                {creating ? 'Creating…' : 'Create login'}
              </button>
            </div>
          </form>
        )}

        <div className="mb-3 flex flex-wrap items-center gap-2">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search name or email"
            className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm outline-none focus:border-red-400 sm:w-64"
          />
          {['all', 'owner', 'manager', 'staff'].map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRoleFilter(r)}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold capitalize ${roleFilter === r ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'}`}
            >
              {r}
            </button>
          ))}
          <span className="ml-auto text-xs text-zinc-500">{staff.length} of {data.staff.length}</span>
        </div>

        {staff.length === 0 ? (
          <EmptyState>No staff match.</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-200 text-[11px] uppercase tracking-wide text-zinc-500">
                  <th className="py-2.5 pr-4">Person</th>
                  <th className="py-2.5 pr-4">Outlet</th>
                  <th className="py-2.5 pr-4">Role</th>
                  <th className="py-2.5 text-right">Access</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {staff.map((s) => {
                  const off = s.is_active === false
                  return (
                    <tr key={`${s.user_id}-${s.branch_id ?? 'all'}`} className={off ? 'opacity-60' : ''}>
                      <td className="py-3 pr-4">
                        <div className="flex items-center gap-3">
                          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-900 text-xs font-bold text-white">
                            {(s.name || s.email || '?').slice(0, 1).toUpperCase()}
                          </span>
                          <div>
                            <div className="font-semibold text-zinc-900">{s.name || '—'}</div>
                            <div className="text-xs text-zinc-500">{s.email || '—'}</div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 pr-4">
                        <select
                          value={s.branch_id ?? ''}
                          onChange={(e) => void updateStaff(s, { branch_id: e.target.value || null })}
                          className="rounded-lg border border-zinc-200 bg-white px-2 py-1.5 text-xs"
                        >
                          <option value="">All outlets</option>
                          {data.branches.map((b) => <option key={b.id} value={b.id}>{shortName(b.name)}</option>)}
                        </select>
                      </td>
                      <td className="py-3 pr-4">
                        <select
                          value={s.role}
                          onChange={(e) => void updateStaff(s, { role: e.target.value })}
                          className={`rounded-lg border-0 px-2 py-1.5 text-xs font-semibold capitalize ${ROLE_STYLE[s.role] ?? ROLE_STYLE.staff}`}
                        >
                          <option value="staff">Staff</option>
                          <option value="manager">Manager</option>
                          <option value="owner">Owner</option>
                        </select>
                      </td>
                      <td className="py-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            if (!off && !window.confirm(`Turn off ${s.name || s.email}? They will not be able to sign in.`)) return
                            void updateStaff(s, { is_active: off })
                          }}
                          className={`rounded-full px-3 py-1 text-xs font-semibold ${off ? 'bg-zinc-100 text-zinc-500 hover:bg-zinc-200' : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'}`}
                        >
                          {off ? 'Off · turn on' : 'Active'}
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {dirty && active && (
        <div className="fixed inset-x-0 bottom-4 z-40 flex justify-center px-4">
          <div className="flex items-center gap-3 rounded-2xl bg-zinc-900 px-4 py-3 text-sm text-white shadow-2xl">
            <span>
              {changedKeys.length} unsaved change{changedKeys.length > 1 ? 's' : ''} · {shortName(active.name)}
            </span>
            <button type="button" onClick={() => setDraft({ ...active.settings })} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-zinc-300 hover:bg-zinc-800">
              Discard
            </button>
            <button type="button" onClick={() => void saveSettings()} disabled={saving} className="rounded-lg bg-red-600 px-4 py-1.5 text-xs font-bold hover:bg-red-700 disabled:opacity-50">
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-zinc-400">{title}</h3>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
    </div>
  )
}

function Field({
  label, value, onChange, hint, placeholder, secret, inputMode,
}: {
  label: string
  value: string | undefined
  onChange: (v: string) => void
  hint?: string
  placeholder?: string
  secret?: boolean
  inputMode?: 'numeric' | 'decimal'
}) {
  const [show, setShow] = useState(false)
  return (
    <label className="block text-xs font-medium text-zinc-600">
      {label}
      <div className="relative">
        <input
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          inputMode={inputMode}
          type={secret && !show ? 'password' : 'text'}
          autoComplete="off"
          className={inputCls}
        />
        {secret && (
          <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-zinc-400 hover:text-zinc-700">
            {show ? 'Hide' : 'Show'}
          </button>
        )}
      </div>
      {hint && <span className="mt-1 block text-[11px] font-normal text-zinc-400">{hint}</span>}
    </label>
  )
}

function Toggle({ label, hint, on, onChange }: { label: string; hint?: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-xl border border-zinc-200 px-3.5 py-3">
      <div>
        <div className="text-sm font-semibold text-zinc-800">{label}</div>
        {hint && <div className="mt-0.5 text-[11px] text-zinc-500">{hint}</div>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        onClick={() => onChange(!on)}
        className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition ${on ? 'bg-red-600' : 'bg-zinc-300'}`}
      >
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
      </button>
    </div>
  )
}
