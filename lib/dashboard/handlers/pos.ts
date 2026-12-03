import { calcTotals, normalizePhone } from '@/lib/utils'
import { isBoss } from '@/lib/dashboard/access'
import { audit, check, emitOrderEvent, getSettings, HttpError, id, int, optStr, str, type Ctx } from '@/lib/dashboard/server'
import type { Handler } from './index'
import { lookupByPhone } from '@/lib/dashboard/customers'

export async function loadProgram(ctx: Ctx) {
  const { data } = await ctx.admin.from('loyalty_programs').select('*').eq('branch_id', ctx.branch.id).eq('is_active', true).maybeSingle()
  return data
}

export async function loadMenu(ctx: Ctx) {
  const [items, categories] = await Promise.all([
    ctx.admin.from('menu_items').select('*').eq('branch_id', ctx.branch.id).order('sort_order'),
    ctx.admin.from('menu_categories').select('id, name, sort_order, is_active, image_url').eq('branch_id', ctx.branch.id).order('sort_order'),
  ])
  return { items: check(items, 'load the menu') ?? [], categories: check(categories, 'load categories') ?? [] }
}

/** Most sold dishes (by quantity) in the last 30 days; all-time if that is too thin. */
async function popular(ctx: Ctx) {
  const rank = async (since: string | null) => {
    let q = ctx.admin.from('order_items').select('menu_item_id, quantity, orders!inner(branch_id, created_at, status)')
      .eq('orders.branch_id', ctx.branch.id).in('orders.status', ['pending', 'confirmed', 'preparing', 'ready', 'delivered'])
    if (since) q = q.gte('orders.created_at', since)
    const rows = (await q.limit(20000)).data ?? []
    const agg = new Map<string, number>()
    for (const r of rows) if (r.menu_item_id) agg.set(r.menu_item_id, (agg.get(r.menu_item_id) ?? 0) + r.quantity)
    return [...agg.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k)
  }
  let ids = await rank(new Date(Date.now() - 30 * 86400000).toISOString())
  if (ids.length < 6) ids = await rank(null)
  return ids.slice(0, 10)
}

const popularCache = new Map<string, { at: number; ids: string[] }>()
async function popularCached(ctx: Ctx) {
  const hit = popularCache.get(ctx.branch.id)
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.ids
  const ids = await popular(ctx)
  popularCache.set(ctx.branch.id, { at: Date.now(), ids })
  return ids
}

export const posHandler: Handler = {
  sections: ['pos'],
  async get(ctx, params) {
    // Phone box type-ahead: ?lookup=<digits> -> up to 6 saved contacts whose number contains them (3+ digits).
    if (params.has('lookup')) return { hits: await lookupByPhone(ctx, params.get('lookup') ?? '') }
    // Customers are not sent here any more: the phone box asks `lookup` as staff type (fast at any number of contacts).
    const [menu, program, popularIds] = await Promise.all([loadMenu(ctx), loadProgram(ctx), popularCached(ctx)])
    return { ...menu, program, popularIds }
  },
  actions: {
    async create(ctx, b) {
      // A retry of the same order (slow network, lost answer) returns the first one instead of creating a second.
      const clientKey = /^[0-9a-f-]{36}$/i.test(String(b.idempotencyKey ?? '')) ? `pos-${b.idempotencyKey}` : `pos-${crypto.randomUUID()}`
      const already = async () => {
        const { data } = await ctx.admin.from('orders').select('id, order_number, total_paise').eq('branch_id', ctx.branch.id).eq('idempotency_key', clientKey).maybeSingle()
        return data ? { orderId: data.id as string, orderNumber: data.order_number as number, totalPaise: data.total_paise as number } : null
      }
      if (b.idempotencyKey) { const first = await already(); if (first) return first }

      // The number is optional: without one the order is "ORD <number>", no contact is saved and nothing is sent on WhatsApp.
      const rawPhone = str(b.phone, 20)
      const phone = rawPhone ? normalizePhone(rawPhone) : null
      if (rawPhone && !phone) throw new HttpError(400, 'Enter a valid WhatsApp number, or leave it empty')
      const name = str(b.name, 80)
      const type = b.orderType as 'pickup' | 'delivery' | 'dine-in'
      if (!['pickup', 'delivery', 'dine-in'].includes(type)) throw new HttpError(400, 'Pick takeaway, delivery or dine-in')
      const address = str(b.address, 400)
      const pincode = str(b.pincode, 6)
      const tableNumber = type === 'dine-in' ? int(b.tableNumber, 'table number', 1, 999) : null
      // Takeaway and delivery are paid before the order is placed (Cash or UPI). For dine-in it is optional: a round that is
      // paid now is saved as paid; otherwise the tab is paid when the table is closed.
      const payment = String(b.paymentMethod ?? '')
      const hasPayment = payment === 'cash' || payment === 'upi'
      if (type !== 'dine-in' && !hasPayment) throw new HttpError(400, 'Choose Cash or UPI before placing the order')
      const payNow = hasPayment
      const paymentMethod: 'cash' | 'upi' = payment === 'upi' ? 'upi' : 'cash'
      if (type === 'delivery' && !address) throw new HttpError(400, 'Delivery needs an address')
      if (!Array.isArray(b.lines) || !b.lines.length) throw new HttpError(400, 'Add at least one dish')

      const qty = new Map<string, number>()
      const notes = new Map<string, string>()
      for (const l of b.lines as Array<{ itemId?: string; quantity?: number; notes?: string }>) {
        const itemId = id(l.itemId, 'dish')
        qty.set(itemId, (qty.get(itemId) ?? 0) + int(l.quantity, 'quantity', 1, 50))
        if (l.notes) notes.set(itemId, str(l.notes, 200))
      }
      const dbItems = check(await ctx.admin.from('menu_items').select('id, name, price_paise, is_active')
        .eq('branch_id', ctx.branch.id).in('id', [...qty.keys()]), 'load dishes') ?? []
      if (dbItems.length !== qty.size) throw new HttpError(409, 'Some dishes are no longer on the menu')
      const off = dbItems.find((i) => !i.is_active)
      if (off) throw new HttpError(409, `${off.name} is marked sold out`)
      const lines = dbItems.map((i) => ({ id: i.id, name: i.name, pricePaise: i.price_paise, quantity: qty.get(i.id)! }))
      const totals = calcTotals(lines)

      // Staff discount (managers and owners only).
      const discountPct = b.discountPct === undefined || b.discountPct === null || b.discountPct === ''
        ? null : int(b.discountPct, 'discount percentage', 0, 100)
      const discountPaise = discountPct === null
        ? (b.discountPaise ? int(b.discountPaise, 'discount', 0, totals.totalPaise) : 0)
        : Math.round(totals.totalPaise * discountPct / 100)
      if (discountPaise && !isBoss(ctx.staff.role)) throw new HttpError(403, 'Only a manager can give a discount')
      if (discountPaise) {
        const settings = await getSettings(ctx)
        if (String(b.discountPasscode ?? '') !== settings.discount_passcode) throw new HttpError(403, 'Wrong discount passcode')
      }
      const discountReason = discountPaise ? optStr(b.discountReason, 120) : null

      // Customer (only when a number was given, so anonymous orders never reach the Contacts page)
      let customerId: string | null = null
      if (phone) {
        const { data: existing } = await ctx.admin.from('customers').select('id, name').eq('branch_id', ctx.branch.id).eq('phone', phone).maybeSingle()
        customerId = (existing?.id as string | undefined) ?? null
        if (!customerId) {
          customerId = check(await ctx.admin.from('customers').insert({ branch_id: ctx.branch.id, phone, name: name || null, source: 'pos' }).select('id').single(), 'save the customer').id
        } else if (name && !existing?.name) {
          await ctx.admin.from('customers').update({ name }).eq('id', customerId)
        }
      }

      // Loyalty redemption (capped by the program's max % per order).
      let redeemPoints = b.redeemPoints && customerId ? int(b.redeemPoints, 'points', 0, 1_000_000) : 0
      let loyaltyDiscountPaise = 0
      if (redeemPoints) {
        const program = await loadProgram(ctx)
        if (!program) throw new HttpError(400, 'No loyalty program is active')
        const maxPaise = Math.floor((totals.totalPaise - discountPaise) * program.max_redeem_pct_per_order / 100)
        redeemPoints = Math.min(redeemPoints, Math.floor(maxPaise / program.redemption_paise_per_point))
        loyaltyDiscountPaise = redeemPoints * program.redemption_paise_per_point
      }

      // Dine-in: attach to the open tab for that table, or open one.
      let sessionId: string | null = null
      let tableHasPreviousRounds = false
      if (type === 'dine-in') {
        const table = check(await ctx.admin.from('restaurant_tables').select('id').eq('branch_id', ctx.branch.id)
          .eq('table_number', tableNumber).eq('is_active', true).maybeSingle(), 'load the table')
        if (!table) throw new HttpError(404, `Table ${tableNumber} does not exist. Add it on the Tables page.`)
        const open = check(await ctx.admin.from('table_sessions').select('id, customer_name, phone').eq('table_id', table.id).eq('status', 'open').maybeSingle(), 'load the table tab')
        if (open) {
          sessionId = open.id
          const { count } = await ctx.admin.from('orders').select('id', { count: 'exact', head: true }).eq('table_session_id', open.id)
          tableHasPreviousRounds = (count ?? 0) > 0
          if (!open.phone || !open.customer_name) {
            await ctx.admin.from('table_sessions').update({ phone: open.phone ?? phone, customer_name: open.customer_name ?? (name || null) }).eq('id', open.id)
          }
        } else {
          sessionId = check(await ctx.admin.from('table_sessions').insert({
            branch_id: ctx.branch.id, table_id: table.id, status: 'open', opened_by: ctx.staff.userId,
            opened_by_name: ctx.staff.name, customer_name: name || null, phone,
          }).select('id').single(), 'open the table').id
        }
      }

      const now = new Date().toISOString()
      const total = Math.max(0, Math.round((totals.totalPaise - discountPaise - loyaltyDiscountPaise) / 100) * 100)
      const inserted = await ctx.admin.from('orders').insert({
        branch_id: ctx.branch.id, customer_id: customerId, status: 'preparing', source: 'pos',
        subtotal_paise: totals.subtotalPaise, gst_paise: totals.gstPaise, total_paise: total,
        discount_paise: discountPaise, discount_reason: discountReason,
        loyalty_points_redeemed: redeemPoints, loyalty_discount_paise: loyaltyDiscountPaise,
        order_type: type, payment_method: paymentMethod, delivery_address: type === 'delivery' ? address : null,
        delivery_pincode: type === 'delivery' ? pincode || null : null,
        table_session_id: sessionId, table_number: tableNumber,
        accepted_at: now, accepted_by: ctx.staff.name, taken_by: ctx.staff.name,
        // A name typed without a number is kept on the order itself.
        special_instructions: !phone && name ? `Customer: ${name}` : null,
        ...(payNow ? { cash_collected: true, cash_amount_paise: total, cash_collected_at: now, payment_taken_by: ctx.staff.name } : {}),
        idempotency_key: clientKey,
      }).select('id, order_number').single()
      if (inserted.error?.code === '23505') { const first = await already(); if (first) return first }
      const order = check(inserted, 'create the order')

      const itemsRes = await ctx.admin.from('order_items').insert(lines.map((l) => ({
        order_id: order.id, menu_item_id: l.id, name_snapshot: l.name, unit_price_paise: l.pricePaise,
        quantity: l.quantity, line_total_paise: l.pricePaise * l.quantity, notes: notes.get(l.id) ?? null,
      })))
      if (itemsRes.error) {
        // Never leave an empty "preparing" order on the kitchen board.
        console.error('[dashboard] POS order items:', itemsRes.error.message)
        await ctx.admin.from('orders').delete().eq('id', order.id)
        throw new HttpError(500, 'Could not save the order items. Nothing was placed, please try again.')
      }

      if (redeemPoints) {
        const { data: r } = await ctx.admin.rpc('fk_loyalty_redeem', { p_customer_id: customerId, p_points: redeemPoints, p_order_id: order.id, p_note: `POS order #${order.order_number}`, p_staff: ctx.staff.name })
        if (!r?.ok) {
          // Points could not be taken: charge the full amount instead of giving a free discount.
          await ctx.admin.from('orders').update({ loyalty_points_redeemed: 0, loyalty_discount_paise: 0, total_paise: total + loyaltyDiscountPaise, ...(payNow ? { cash_amount_paise: total + loyaltyDiscountPaise } : {}) }).eq('id', order.id)
        }
      }

      // Stock and the table's running total do not depend on each other: ask for both at once.
      const [stockRes, tableRes] = await Promise.all([
        ctx.admin.rpc('fk_order_stock', { p_order_id: order.id, p_sign: -1, p_staff: ctx.staff.name }),
        sessionId ? ctx.admin.from('orders').select('total_paise').eq('table_session_id', sessionId).neq('status', 'cancelled') : Promise.resolve(null),
      ])
      if (stockRes.error) console.error('[dashboard] POS stock', stockRes.error.message)
      let tableRunningTotalPaise: number | null = null
      if (tableRes) {
        if (tableRes.error) console.error('[dashboard] POS table total', tableRes.error.message)
        else tableRunningTotalPaise = (tableRes.data ?? []).reduce((sum, row) => sum + Number(row.total_paise ?? 0), 0)
      }

      // The audit line is independent of the outbox events, so it runs alongside them. The two events stay in order (created, then accepted).
      const auditing = audit(ctx, { orderId: order.id, orderNumber: order.order_number, action: 'pos_order', to: 'preparing', detail: `${type}${tableNumber ? ` · table ${tableNumber}` : ''} · by ${ctx.staff.name}` })
      // Nobody to message without a number, so an anonymous order writes no outbox event.
      if (phone) {
        await emitOrderEvent(ctx, order.id, 'order_created', {
          orderNumber: order.order_number, branchName: ctx.branch.name, customerName: name || null, customerPhone: phone,
          orderType: type, paymentMethod, deliveryAddress: type === 'delivery' ? address : null,
          specialInstructions: null, source: 'pos', tableNumber,
          items: lines.map((l) => ({ name: l.name, quantity: l.quantity, unitPricePaise: l.pricePaise })),
          subtotalPaise: totals.subtotalPaise, gstPaise: totals.gstPaise, totalPaise: total,
          ...(sessionId && tableHasPreviousRounds ? { customerNotification: { kind: 'table_round_added', windowOnly: true, tableNumber, roundTotalPaise: total, tableRunningTotalPaise } } : {}),
        })
        await emitOrderEvent(ctx, order.id, 'order_status_changed', {
          orderNumber: order.order_number,
          status: 'preparing',
          previousStatus: 'pending',
          orderType: type,
          // Later rounds of a table tab get the "round added" message above instead of a second receipt.
          customerNotification: { kind: 'accepted', receipt: !(sessionId && tableHasPreviousRounds), windowOnly: true },
        })
      }
      await auditing
      return { orderId: order.id, orderNumber: order.order_number, totalPaise: total }
    },
  },
}
