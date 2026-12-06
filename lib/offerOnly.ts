import type { SupabaseClient } from '@supabase/supabase-js'
import { istToday } from '@/lib/itemLimits'

/**
 * "Offer-only" menu for a launch: while active, the customer website shows (and accepts) only the items whose name contains `match`.
 * Settings per branch in branch_settings (supabase/friedking_offer_only_menu.sql):
 *   offer_only_until  last IST date (inclusive), e.g. 2026-12-07. After it the full menu comes back by itself.
 *   offer_only_match  text the offer item's name contains (case-insensitive).
 *   offer_only_note   optional line shown at the top of the menu.
 */
export interface OfferOnly { match: string; note: string }

export const DEFAULT_OFFER_NOTE = 'Your coupon is applied automatically. Just add the offer below and place your order.'

export async function loadOfferOnly(db: SupabaseClient, branchId: string): Promise<OfferOnly | null> {
  const { data, error } = await db
    .from('branch_settings')
    .select('key, value')
    .eq('branch_id', branchId)
    .in('key', ['offer_only_until', 'offer_only_match', 'offer_only_note'])
  if (error || !data) return null
  const s = Object.fromEntries(data.map((r) => [r.key as string, String(r.value ?? '').trim()]))
  const until = s.offer_only_until
  const match = (s.offer_only_match ?? '').toLowerCase()
  if (!match || !/^\d{4}-\d{2}-\d{2}$/.test(until ?? '') || istToday() > until) return null
  return { match, note: s.offer_only_note || DEFAULT_OFFER_NOTE }
}

export const isOfferItem = (name: string, o: OfferOnly) => name.toLowerCase().includes(o.match)
