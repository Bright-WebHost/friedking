-- Super Admin Dashboard read-only aggregation RPCs.
-- Completely additive: does NOT alter any existing tables, policies, triggers, or branch dashboard functions.
-- Granted to service_role only (called exclusively by /api/super/* on the server).

create or replace function public.super_branch_report(
  p_since timestamptz,
  p_until timestamptz
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_since_date date := (p_since at time zone 'Asia/Kolkata')::date;
  v_until_date date := ((p_until - interval '1 millisecond') at time zone 'Asia/Kolkata')::date;
  v_month_start timestamptz := (date_trunc('month', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata');
  v_result jsonb;
begin
  with active_branches as (
    select id, name, slug, city, opens_at, closes_at
    from public.branches
    where is_active = true
    order by name
  ),
  live_orders as (
    select
      o.branch_id,
      count(*) filter (where o.status = 'pending')::int as pending_count,
      count(*) filter (where o.status in ('confirmed', 'preparing'))::int as preparing_count,
      count(*) filter (where o.status = 'ready')::int as ready_count,
      count(*) filter (where o.order_type = 'delivery')::int as live_delivery,
      count(*) filter (where o.order_type = 'pickup')::int as live_pickup,
      count(*) filter (where o.order_type = 'dine-in')::int as live_dinein
    from public.orders o
    join active_branches b on b.id = o.branch_id
    where o.status in ('pending', 'confirmed', 'preparing', 'ready')
    group by o.branch_id
  ),
  range_orders as (
    select
      o.branch_id,
      count(*) filter (where o.status <> 'cancelled')::int as orders_count,
      count(*) filter (where o.status = 'cancelled')::int as cancelled_count,
      coalesce(sum(o.total_paise) filter (where o.status <> 'cancelled'), 0)::bigint as revenue_paise,
      count(*) filter (where o.status <> 'cancelled' and o.order_type = 'delivery')::int as delivery_count,
      coalesce(sum(o.total_paise) filter (where o.status <> 'cancelled' and o.order_type = 'delivery'), 0)::bigint as delivery_paise,
      count(*) filter (where o.status <> 'cancelled' and o.order_type = 'pickup')::int as pickup_count,
      coalesce(sum(o.total_paise) filter (where o.status <> 'cancelled' and o.order_type = 'pickup'), 0)::bigint as pickup_paise,
      count(*) filter (where o.status <> 'cancelled' and o.order_type = 'dine-in')::int as dinein_count,
      coalesce(sum(o.total_paise) filter (where o.status <> 'cancelled' and o.order_type = 'dine-in'), 0)::bigint as dinein_paise,
      coalesce(sum(o.total_paise) filter (where o.status <> 'cancelled' and lower(coalesce(o.payment_method, '')) = 'cash'), 0)::bigint as cash_paise,
      coalesce(sum(o.total_paise) filter (where o.status <> 'cancelled' and lower(coalesce(o.payment_method, '')) = 'upi'), 0)::bigint as upi_paise
    from public.orders o
    join active_branches b on b.id = o.branch_id
    where o.created_at >= p_since and o.created_at < p_until
    group by o.branch_id
  ),
  range_agg as (
    select
      a.branch_id,
      coalesce(sum(a.amount_paise), 0)::bigint as aggregator_paise
    from public.aggregator_sales a
    join active_branches b on b.id = a.branch_id
    where a.sale_date >= v_since_date and a.sale_date <= v_until_date
    group by a.branch_id
  ),
  range_exp as (
    select
      e.branch_id,
      coalesce(sum(e.amount_paise), 0)::bigint as expenses_paise
    from public.expenses e
    join active_branches b on b.id = e.branch_id
    where e.expense_date >= v_since_date and e.expense_date <= v_until_date
    group by e.branch_id
  ),
  daily_orders as (
    select
      o.branch_id,
      (o.created_at at time zone 'Asia/Kolkata')::date as day,
      count(*) filter (where o.status <> 'cancelled')::int as orders_count,
      coalesce(sum(o.total_paise) filter (where o.status <> 'cancelled'), 0)::bigint as revenue_paise
    from public.orders o
    join active_branches b on b.id = o.branch_id
    where o.created_at >= p_since and o.created_at < p_until
    group by o.branch_id, 2
  ),
  daily_agg as (
    select
      a.branch_id,
      a.sale_date as day,
      coalesce(sum(a.amount_paise), 0)::bigint as aggregator_paise
    from public.aggregator_sales a
    join active_branches b on b.id = a.branch_id
    where a.sale_date >= v_since_date and a.sale_date <= v_until_date
    group by a.branch_id, a.sale_date
  ),
  daily_exp as (
    select
      e.branch_id,
      e.expense_date as day,
      coalesce(sum(e.amount_paise), 0)::bigint as expenses_paise
    from public.expenses e
    join active_branches b on b.id = e.branch_id
    where e.expense_date >= v_since_date and e.expense_date <= v_until_date
    group by e.branch_id, e.expense_date
  ),
  daily_combined as (
    select
      coalesce(d.branch_id, a.branch_id, e.branch_id) as branch_id,
      coalesce(d.day, a.day, e.day) as day,
      coalesce(d.orders_count, 0) as orders_count,
      coalesce(d.revenue_paise, 0) + coalesce(a.aggregator_paise, 0) as revenue_paise,
      coalesce(e.expenses_paise, 0) as expenses_paise
    from daily_orders d
    full outer join daily_agg a on a.branch_id = d.branch_id and a.day = d.day
    full outer join daily_exp e on e.branch_id = coalesce(d.branch_id, a.branch_id) and e.day = coalesce(d.day, a.day)
  ),
  heatmap_rows as (
    select
      o.branch_id,
      extract(dow from (o.created_at at time zone 'Asia/Kolkata'))::int as dow,
      extract(hour from (o.created_at at time zone 'Asia/Kolkata'))::int as hour,
      count(*)::int as orders_count,
      coalesce(sum(o.total_paise), 0)::bigint as revenue_paise
    from public.orders o
    join active_branches b on b.id = o.branch_id
    where o.created_at >= p_since and o.created_at < p_until
      and o.status <> 'cancelled'
    group by o.branch_id, 2, 3
  ),
  item_totals as (
    select
      o.branch_id,
      oi.name_snapshot as name,
      sum(oi.quantity)::int as qty,
      coalesce(sum(oi.line_total_paise), 0)::bigint as revenue_paise,
      row_number() over (partition by o.branch_id order by sum(oi.quantity) desc, sum(oi.line_total_paise) desc) as rn
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    join active_branches b on b.id = o.branch_id
    where o.created_at >= p_since and o.created_at < p_until
      and o.status <> 'cancelled'
    group by o.branch_id, oi.name_snapshot
  ),
  blast_range as (
    select
      m.branch_id,
      count(*)::int as total,
      count(*) filter (where m.status = 'pending')::int as pending,
      count(*) filter (where m.status = 'done')::int as sent,
      count(*) filter (where m.delivery_status = 'delivered' or m.delivered_at is not null)::int as delivered,
      count(*) filter (where m.delivery_status = 'read' or m.read_at is not null)::int as read_count,
      count(*) filter (where m.status = 'failed' or m.delivery_status = 'failed')::int as failed
    from public.outbound_messages m
    join active_branches b on b.id = m.branch_id
    where m.kind = 'blast'
      and m.created_at >= p_since and m.created_at < p_until
    group by m.branch_id
  ),
  blast_month as (
    select
      m.branch_id,
      count(*) filter (where m.status <> 'failed')::int as month_sent
    from public.outbound_messages m
    join active_branches b on b.id = m.branch_id
    where m.kind = 'blast'
      and m.created_at >= v_month_start
    group by m.branch_id
  ),
  blast_limits as (
    select branch_id, nullif(regexp_replace(value, '[^0-9]', '', 'g'), '')::int as monthly_limit
    from public.branch_settings
    where key = 'blast_monthly_limit'
  )
  select jsonb_build_object(
    'branches', coalesce((select jsonb_agg(to_jsonb(b)) from active_branches b), '[]'::jsonb),
    'live', coalesce((select jsonb_agg(to_jsonb(l)) from live_orders l), '[]'::jsonb),
    'metrics', coalesce((
      select jsonb_agg(jsonb_build_object(
        'branch_id', b.id,
        'orders_count', coalesce(r.orders_count, 0),
        'cancelled_count', coalesce(r.cancelled_count, 0),
        'revenue_paise', coalesce(r.revenue_paise, 0),
        'aggregator_paise', coalesce(a.aggregator_paise, 0),
        'expenses_paise', coalesce(e.expenses_paise, 0),
        'delivery_count', coalesce(r.delivery_count, 0),
        'delivery_paise', coalesce(r.delivery_paise, 0),
        'pickup_count', coalesce(r.pickup_count, 0),
        'pickup_paise', coalesce(r.pickup_paise, 0),
        'dinein_count', coalesce(r.dinein_count, 0),
        'dinein_paise', coalesce(r.dinein_paise, 0),
        'cash_paise', coalesce(r.cash_paise, 0),
        'upi_paise', coalesce(r.upi_paise, 0)
      ))
      from active_branches b
      left join range_orders r on r.branch_id = b.id
      left join range_agg a on a.branch_id = b.id
      left join range_exp e on e.branch_id = b.id
    ), '[]'::jsonb),
    'daily', coalesce((select jsonb_agg(to_jsonb(dc) order by dc.day) from daily_combined dc), '[]'::jsonb),
    'heatmap', coalesce((select jsonb_agg(to_jsonb(h)) from heatmap_rows h), '[]'::jsonb),
    'top_items', coalesce((select jsonb_agg(jsonb_build_object(
      'branch_id', it.branch_id,
      'name', it.name,
      'qty', it.qty,
      'revenue_paise', it.revenue_paise
    ) order by it.qty desc) from item_totals it where it.rn <= 15), '[]'::jsonb),
    'blasts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'branch_id', b.id,
        'total', coalesce(br.total, 0),
        'pending', coalesce(br.pending, 0),
        'sent', coalesce(br.sent, 0),
        'delivered', coalesce(br.delivered, 0),
        'read', coalesce(br.read_count, 0),
        'failed', coalesce(br.failed, 0),
        'month_sent', coalesce(bm.month_sent, 0),
        'monthly_limit', coalesce(bl.monthly_limit, 1000)
      ))
      from active_branches b
      left join blast_range br on br.branch_id = b.id
      left join blast_month bm on bm.branch_id = b.id
      left join blast_limits bl on bl.branch_id = b.id
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

create or replace function public.super_period_compare()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_now_ist timestamp := now() at time zone 'Asia/Kolkata';
  v_today_date date := v_now_ist::date;
  v_yesterday_date date := (v_now_ist::date - 1);
  v_week_start_date date := date_trunc('week', v_now_ist)::date;
  v_prev_week_start_date date := (date_trunc('week', v_now_ist)::date - 7);
  v_prev_week_end_date date := (date_trunc('week', v_now_ist)::date - 1);
  v_month_start_date date := date_trunc('month', v_now_ist)::date;
  v_prev_month_start_date date := (date_trunc('month', v_now_ist) - interval '1 month')::date;
  v_prev_month_end_date date := (date_trunc('month', v_now_ist)::date - 1);
  v_result jsonb;
begin
  with active_branches as (
    select id from public.branches where is_active = true
  ),
  periods(key, d_start, d_end) as (
    values
      ('today', v_today_date, v_today_date),
      ('yesterday', v_yesterday_date, v_yesterday_date),
      ('this_week', v_week_start_date, v_today_date),
      ('last_week', v_prev_week_start_date, v_prev_week_end_date),
      ('this_month', v_month_start_date, v_today_date),
      ('last_month', v_prev_month_start_date, v_prev_month_end_date)
  ),
  ord as (
    select
      p.key,
      o.branch_id,
      count(*) filter (where o.status <> 'cancelled')::int as orders_count,
      coalesce(sum(o.total_paise) filter (where o.status <> 'cancelled'), 0)::bigint as orders_paise
    from periods p
    cross join active_branches b
    left join public.orders o
      on o.branch_id = b.id
      and o.created_at >= (p.d_start::timestamp at time zone 'Asia/Kolkata')
      and o.created_at < ((p.d_end + 1)::timestamp at time zone 'Asia/Kolkata')
    group by p.key, o.branch_id
  ),
  agg as (
    select
      p.key,
      a.branch_id,
      coalesce(sum(a.amount_paise), 0)::bigint as agg_paise
    from periods p
    join public.aggregator_sales a
      on a.sale_date >= p.d_start and a.sale_date <= p.d_end
    join active_branches b on b.id = a.branch_id
    group by p.key, a.branch_id
  ),
  exp as (
    select
      p.key,
      e.branch_id,
      coalesce(sum(e.amount_paise), 0)::bigint as expenses_paise
    from periods p
    join public.expenses e
      on e.expense_date >= p.d_start and e.expense_date <= p.d_end
    join active_branches b on b.id = e.branch_id
    group by p.key, e.branch_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'period', p.key,
    'branch_id', b.id,
    'orders_count', coalesce(o.orders_count, 0),
    'revenue_paise', coalesce(o.orders_paise, 0) + coalesce(a.agg_paise, 0),
    'expenses_paise', coalesce(e.expenses_paise, 0)
  )), '[]'::jsonb)
  into v_result
  from periods p
  cross join active_branches b
  left join ord o on o.key = p.key and o.branch_id = b.id
  left join agg a on a.key = p.key and a.branch_id = b.id
  left join exp e on e.key = p.key and e.branch_id = b.id;

  return v_result;
end;
$$;

revoke all on function public.super_branch_report(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.super_branch_report(timestamptz, timestamptz) to service_role;

revoke all on function public.super_period_compare() from public, anon, authenticated;
grant execute on function public.super_period_compare() to service_role;
