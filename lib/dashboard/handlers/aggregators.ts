import { audit, HttpError, id, num, optStr, str, type Ctx } from '@/lib/dashboard/server'
import { isBoss } from '@/lib/dashboard/access'
import type { Handler } from './index'

const PLATFORMS = ['zomato', 'swiggy']
const DAY = /^\d{4}-\d{2}-\d{2}$/

/**
 * Zomato / Swiggy sales typed in at the POS (one row per order: platform + amount + day).
 * Reads never fail the page: until supabase/friedking_pos_aggregators_anonymous.sql is run the list is simply empty.
 */
export const aggregatorsHandler: Handler = {
  sections: ['pos', 'analytics', 'pnl'],
  async get(ctx, params) {
    const from = params.get('from') ?? ''
    const to = params.get('to') ?? ''
    let q = ctx.admin.from('aggregator_sales').select('id, platform, amount_paise, sale_date, note, created_by_name, created_at')
      .eq('branch_id', ctx.branch.id).order('created_at', { ascending: false }).limit(2000)
    if (DAY.test(from)) q = q.gte('sale_date', from)
    if (DAY.test(to)) q = q.lte('sale_date', to)
    const { data, error } = await q
    if (error) {
      console.error('[dashboard] aggregator sales:', error.message)
      return { sales: [], missing: true }
    }
    return { sales: data ?? [] }
  },
  actions: {
    async add(ctx: Ctx, b) {
      const platform = str(b.platform, 20).toLowerCase()
      if (!PLATFORMS.includes(platform)) throw new HttpError(400, 'Pick Zomato or Swiggy')
      const rupees = num(b.amount, 'amount', 0)
      const amount = Math.round(rupees * 100)
      if (amount < 100 || amount > 10_000_000) throw new HttpError(400, 'Enter the amount in rupees')
      const date = str(b.date, 10)
      if (!DAY.test(date)) throw new HttpError(400, 'Invalid date')
      // A typo year must not hide the entry from every report: only today (give or take a day) is accepted.
      const diff = Math.abs(new Date(`${date}T00:00:00Z`).getTime() - Date.now())
      if (diff > 3 * 86400000) throw new HttpError(400, 'That date is not today')
      const { data, error } = await ctx.admin.from('aggregator_sales').insert({
        branch_id: ctx.branch.id, platform, amount_paise: amount, sale_date: date, note: optStr(b.note, 120), created_by_name: ctx.staff.name,
      }).select('id').single()
      if (error) {
        console.error('[dashboard] add aggregator sale:', error.message)
        throw new HttpError(500, 'Could not save. Ask your manager to run the latest database update.')
      }
      await audit(ctx, { action: 'aggregator_sale', detail: `${platform} ₹${rupees} by ${ctx.staff.name}` })
      return { id: data.id }
    },
    async remove(ctx: Ctx, b) {
      const row = await ctx.admin.from('aggregator_sales').select('id, created_at, platform, amount_paise').eq('id', id(b.id)).eq('branch_id', ctx.branch.id).maybeSingle()
      if (!row.data) throw new HttpError(404, 'Entry not found')
      // Staff can fix a slip made in the last 12 hours; older entries are a manager's call.
      if (!isBoss(ctx.staff.role) && Date.now() - new Date(row.data.created_at).getTime() > 12 * 3600000) throw new HttpError(403, 'Only a manager can remove older entries')
      const { error } = await ctx.admin.from('aggregator_sales').delete().eq('id', row.data.id)
      if (error) throw new HttpError(500, 'Could not remove the entry')
      await audit(ctx, { action: 'aggregator_sale_removed', detail: `${row.data.platform} ₹${row.data.amount_paise / 100} by ${ctx.staff.name}` })
      return { ok: true }
    },
  },
}
