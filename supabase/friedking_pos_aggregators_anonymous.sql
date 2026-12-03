-- Fried King: POS changes (run once in the Supabase SQL Editor of each project that holds a branch). Safe to re-run.
--
-- 1) POS orders may have no customer (no WhatsApp number): they show as "ORD <number>" and never appear in Contacts.
-- 2) Zomato / Swiggy amounts typed at the POS, one row per order, counted in Analytics and P&L.

-- 1) orders.customer_id no longer required
alter table public.orders alter column customer_id drop not null;

-- 2) Zomato / Swiggy sales
create table if not exists public.aggregator_sales (
  id               uuid primary key default gen_random_uuid(),
  branch_id        uuid not null references public.branches(id) on delete cascade,
  platform         text not null check (platform in ('zomato', 'swiggy')),
  amount_paise     integer not null check (amount_paise > 0),
  sale_date        date not null,
  note             text,
  created_by_name  text,
  created_at       timestamptz not null default now()
);
create index if not exists aggregator_sales_branch_date on public.aggregator_sales (branch_id, sale_date);

-- Only the dashboard (service role) reads or writes it.
alter table public.aggregator_sales enable row level security;

-- Check: both rows should say true
select 'orders.customer_id optional' as item,
       (select is_nullable = 'YES' from information_schema.columns where table_schema = 'public' and table_name = 'orders' and column_name = 'customer_id') as ok
union all select 'aggregator_sales', to_regclass('public.aggregator_sales') is not null;
