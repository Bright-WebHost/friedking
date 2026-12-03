-- Falnir: delete everything created while testing (a time window), and put stock back.
-- Use ONLY while Falnir is closed, so nothing real is created inside the window.
-- Run in the Supabase SQL Editor of the MAIN project (the one that holds Falnir, Pandeshwar and Kadri).
--
-- HOW TO USE
--   1. Before you start testing, note the time (IST). Put it in v_from below, e.g. '2026-12-03 15:30+05:30'.
--   2. Test with NO customer phone (or your own number), and do not redeem reward points.
--   3. Run STEP 1 (preview) and read the numbers. Then run STEP 2 (the delete) once.
--
-- WHAT IT DELETES (Falnir only, created at or after v_from)
--   orders + their items / events / audit / stock movements / loyalty rows, the table tabs they opened,
--   Zomato / Swiggy entries, and customers that were created in the window and have no other order.
-- WHAT IT PUTS BACK: the stock (dishes and ingredients) that the test orders used or restored.
-- NOT TOUCHED: Pandeshwar / Kadri, menu, settings, staff, tables, anything created before v_from.
-- Order numbers are not reset: the next Falnir order will skip the numbers used by the tests.

-- ============================== STEP 1: PREVIEW (changes nothing) ==============================
select o.order_number, o.created_at at time zone 'Asia/Kolkata' as created_ist, o.source, o.order_type, o.status, o.total_paise / 100 as rupees,
       c.phone, c.name
  from public.orders o
  left join public.customers c on c.id = o.customer_id
 where o.branch_id = (select id from public.branches where slug = 'falnir')
   and o.created_at >= timestamptz '2026-12-03 00:00+05:30'     -- <== same time as v_from below
 order by o.created_at;

-- ============================== STEP 2: DELETE (one block, all or nothing) ==============================
do $$
declare
  v_from     timestamptz := timestamptz '2026-12-03 00:00+05:30';   -- <== SET THIS to when testing started (IST)
  v_branch   uuid;
  v_orders   uuid[];
  v_customers uuid[];
  r record;
begin
  if v_from < now() - interval '3 days' then
    raise exception 'v_from is more than 3 days ago: check the time before deleting';
  end if;
  select id into v_branch from public.branches where slug = 'falnir';
  if v_branch is null then raise exception 'Falnir branch not found'; end if;

  select coalesce(array_agg(id), '{}') into v_orders
    from public.orders where branch_id = v_branch and created_at >= v_from;

  -- Safety: reward points are not reversed here, so stop if a test order used them.
  if exists (select 1 from public.orders where id = any(v_orders) and coalesce(loyalty_points_redeemed, 0) > 0) then
    raise exception 'A test order redeemed reward points: tell Claude, they must be given back first';
  end if;
  -- Safety: a real customer order in the window (WhatsApp / website) would be deleted too. Stop and look.
  if exists (select 1 from public.orders where id = any(v_orders) and source in ('whatsapp', 'web')) then
    raise exception 'The window contains WhatsApp or website orders, not only POS ones: check them before deleting';
  end if;

  raise notice 'Deleting % orders', cardinality(v_orders);

  -- 1) Stock: undo the net effect of every movement these orders made (sales take stock, cancels give it back).
  for r in
    select entity_type, entity_id, sum(qty_change) as net
      from public.stock_movements
     where branch_id = v_branch and order_id = any(v_orders)
     group by entity_type, entity_id
  loop
    if r.entity_type = 'menu_item' then
      update public.menu_items set stock_qty = greatest(0, stock_qty - round(r.net)::int) where id = r.entity_id and branch_id = v_branch;
    else
      update public.stock_items set quantity = greatest(0, quantity - r.net) where id = r.entity_id and branch_id = v_branch;
    end if;
  end loop;

  -- 2) Points earned on the test orders come off the customer's balance
  for r in
    select lt.account_id, sum(lt.points) as pts
      from public.loyalty_transactions lt
     where lt.order_id = any(v_orders) and lt.type = 'earn'
     group by lt.account_id
  loop
    update public.loyalty_accounts
       set points_balance = greatest(0, points_balance - r.pts), lifetime_points = greatest(0, lifetime_points - r.pts), updated_at = now()
     where id = r.account_id;
  end loop;

  -- 3) Order children, then the orders
  delete from public.loyalty_transactions where order_id = any(v_orders);
  delete from public.order_items          where order_id = any(v_orders);
  delete from public.order_events         where order_id = any(v_orders);
  delete from public.order_audit          where order_id = any(v_orders);
  delete from public.wa_pending_amend     where order_id = any(v_orders);
  delete from public.stock_movements      where order_id = any(v_orders);
  delete from public.orders               where id = any(v_orders);

  -- 4) Table tabs opened during the window that no remaining order uses
  delete from public.table_sessions ts
   where ts.branch_id = v_branch and ts.opened_at >= v_from
     and not exists (select 1 from public.orders o where o.table_session_id = ts.id);

  -- 5) Zomato / Swiggy entries typed in the window (table exists only after friedking_pos_aggregators_anonymous.sql)
  if to_regclass('public.aggregator_sales') is not null then
    execute 'delete from public.aggregator_sales where branch_id = $1 and created_at >= $2' using v_branch, v_from;
  end if;

  -- 6) Customers created in the window that now have no orders
  select coalesce(array_agg(c.id), '{}') into v_customers
    from public.customers c
   where c.branch_id = v_branch and c.created_at >= v_from
     and not exists (select 1 from public.orders o where o.customer_id = c.id);
  delete from public.loyalty_transactions
   where account_id in (select id from public.loyalty_accounts where customer_id = any(v_customers));
  delete from public.loyalty_accounts where customer_id = any(v_customers);
  delete from public.customers where id = any(v_customers);

  raise notice 'Done: % orders, % customers removed', cardinality(v_orders), cardinality(v_customers);
end $$;

-- Check: nothing from the window should be left
select count(*) as orders_left_in_window
  from public.orders
 where branch_id = (select id from public.branches where slug = 'falnir')
   and created_at >= timestamptz '2026-12-03 00:00+05:30';        -- <== same time as v_from
