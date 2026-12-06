-- Per-customer limit on a menu item, optionally for one day only (launch offers).
-- Run in the Supabase SQL Editor of the project that holds the branch (Bangalore: the SECOND project, friedking-2).
-- Safe to run on both projects. Without this file the website works as before (no limits).
--
--   limit_per_customer : max quantity of this item one customer (verified phone) may order in a day. null = no limit.
--   limit_on           : the one IST date the limit applies to. null = every day.

alter table public.menu_items add column if not exists limit_per_customer int check (limit_per_customer is null or limit_per_customer > 0);
alter table public.menu_items add column if not exists limit_on date;

-- Bangalore inaugural offer: 1 per customer, today only (IST).
update public.menu_items m
   set limit_per_customer = 1,
       limit_on = (now() at time zone 'Asia/Kolkata')::date
  from public.branches b
 where b.id = m.branch_id
   and b.slug = 'bangalore'
   and m.name ilike '%INAUGURAL OFFER%';

-- Check: should list the offer item(s) with today's date.
select b.slug, m.name, m.price_paise, m.limit_per_customer, m.limit_on
  from public.menu_items m join public.branches b on b.id = m.branch_id
 where m.limit_per_customer is not null;
