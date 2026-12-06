import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { activeLimit } from '@/lib/itemLimits'
import { isOfferItem, loadOfferOnly } from '@/lib/offerOnly'
import type { Branch, MenuCategory, MenuItem } from '@/lib/types'

export const dynamic = 'force-dynamic'

const noStore = { 'Cache-Control': 'no-store' }

/** GET /api/menu?branch=pandeshwar -> { branch, categories, items } */
export async function GET(req: NextRequest) {
  const slug = req.nextUrl.searchParams.get('branch')?.trim().toLowerCase()
  if (!slug) {
    return NextResponse.json({ message: 'branch is required' }, { status: 400, headers: noStore })
  }

  let supabase: ReturnType<typeof createAdminClient>
  try {
    supabase = createAdminClient(slug)
  } catch (e) {
    console.error('[GET /api/menu]', e instanceof Error ? e.message : e)
    return NextResponse.json({ message: 'Unable to load menu' }, { status: 500, headers: noStore })
  }

  const { data: b, error: branchErr } = await supabase
    .from('branches')
    .select('id, slug, name, address, phone, opens_at, closes_at')
    .eq('slug', slug)
    .eq('is_active', true)
    .maybeSingle()

  if (branchErr) {
    console.error('[GET /api/menu] branch:', branchErr.message)
    return NextResponse.json({ message: 'Unable to load menu' }, { status: 500, headers: noStore })
  }
  if (!b) {
    return NextResponse.json({ message: 'Branch not found' }, { status: 404, headers: noStore })
  }

  const itemQuery = (cols: string) =>
    supabase.from('menu_items').select(cols).eq('branch_id', b.id).eq('is_active', true).order('sort_order', { ascending: true })
  const baseCols = 'id, name, description, price_paise, image_url, is_veg, category_id, featured'
  const [catRes, itemRes0] = await Promise.all([
    supabase
      .from('menu_categories')
      .select('id, name')
      .eq('branch_id', b.id)
      .eq('is_active', true)
      .order('sort_order', { ascending: true }),
    itemQuery(`${baseCols}, limit_per_customer, limit_on`),
  ])
  // Before friedking_item_purchase_limit.sql is run the limit columns do not exist: read the menu without them.
  const itemRes = itemRes0.error ? await itemQuery(baseCols) : itemRes0

  if (catRes.error || itemRes.error) {
    console.error('[GET /api/menu]', catRes.error?.message ?? itemRes.error?.message)
    return NextResponse.json({ message: 'Unable to load menu' }, { status: 500, headers: noStore })
  }

  const branch: Branch = {
    id: b.id,
    slug: b.slug,
    name: b.name,
    address: b.address,
    phone: b.phone,
    opensAt: b.opens_at,
    closesAt: b.closes_at,
  }

  const offerOnly = await loadOfferOnly(supabase, b.id)
  const items: MenuItem[] = ((itemRes.data ?? []) as unknown as Array<Record<string, any>>).map((i) => ({
    id: i.id,
    name: i.name,
    description: i.description,
    pricePaise: i.price_paise,
    imageUrl: i.image_url,
    isVeg: i.is_veg,
    categoryId: i.category_id,
    featured: i.featured === true,
    ...(activeLimit(i) ? { maxPerOrder: activeLimit(i)! } : {}),
  })).filter((i) => !offerOnly || isOfferItem(i.name, offerOnly))

  // Hide categories that have no active items.
  const used = new Set(items.map((i) => i.categoryId))
  const categories: MenuCategory[] = (catRes.data ?? [])
    .filter((c) => used.has(c.id))
    .map((c) => ({ id: c.id, name: c.name }))

  // Same for every customer: cached at the edge for a minute, with stale data served while refreshing.
  return NextResponse.json({ branch, categories, items, ...(offerOnly ? { offerNote: offerOnly.note } : {}) }, { headers: { 'Cache-Control': 'public, max-age=60, s-maxage=60, stale-while-revalidate=300' } })
}
