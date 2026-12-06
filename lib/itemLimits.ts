/** Per-customer item limits (supabase/friedking_item_purchase_limit.sql). A limit with limit_on set applies up to and including that IST date. */
export function istToday(): string {
  return new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)
}

export function activeLimit(row: { limit_per_customer?: number | null; limit_on?: string | null }): number | null {
  const n = row.limit_per_customer
  if (!n || n < 1) return null
  if (row.limit_on && istToday() > row.limit_on) return null
  return n
}
