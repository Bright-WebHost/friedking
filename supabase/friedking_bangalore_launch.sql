-- Fried King BANGALORE LAUNCH: run this ONE file. Nothing else is needed for the launch offer.
-- Run in the Supabase SQL Editor of the SECOND project (friedking-2, the one that holds the Bangalore branch).
-- Safe to run more than once. Only Bangalore's data is changed.
--
-- What it does, for 6 and 7 Dec 2026 (IST), then everything returns to normal by itself on 8 Dec:
--   1) Adds the two columns the "1 per customer" rule needs (menu_items.limit_per_customer, limit_on).
--   2) Limits the Rs 199 "INAUGURAL OFFER" item to 1 per customer per day.
--   3) Shows ONLY that item on the customer website, with the "coupon applied automatically" note.
-- POS, the dashboard and the WhatsApp bot are not changed. Also set Dashboard > Settings > Order types to Pickup only for Bangalore.

-- 1) Columns
alter table public.menu_items add column if not exists limit_per_customer int check (limit_per_customer is null or limit_per_customer > 0);
alter table public.menu_items add column if not exists limit_on date;

-- 2) 1 per customer per day, up to and including 7 Dec
update public.menu_items m
   set limit_per_customer = 1,
       limit_on = date '2026-12-07'
  from public.branches b
 where b.id = m.branch_id
   and b.slug = 'bangalore'
   and m.name ilike '%INAUGURAL OFFER%';

-- 3) Offer-only menu until the end of 7 Dec
insert into public.branch_settings (branch_id, key, value)
select b.id, v.key, v.value
  from public.branches b
 cross join (values
   ('offer_only_until', '2026-12-07'),
   ('offer_only_match', 'inaugural offer'),
   ('offer_only_note',  'Your coupon is applied automatically. Just add the offer below and place your order.')
 ) as v(key, value)
 where b.slug = 'bangalore'
on conflict (branch_id, key) do update set value = excluded.value;

-- CHECK 1: the offer item(s). Expect exactly the Rs 199 item, limit 1, limit_on 2026-12-07, active.
select m.name, m.price_paise / 100 as rupees, m.is_active, m.limit_per_customer, m.limit_on
  from public.menu_items m join public.branches b on b.id = m.branch_id
 where b.slug = 'bangalore' and m.name ilike '%inaugural offer%';

-- CHECK 2: the three offer-only settings. Expect 3 rows.
select s.key, s.value
  from public.branch_settings s join public.branches b on b.id = s.branch_id
 where b.slug = 'bangalore' and s.key like 'offer_only_%';

-- TO SWITCH THE OFFER-ONLY MENU OFF EARLY (full menu back at once), run:
--   delete from public.branch_settings where key = 'offer_only_until'
--     and branch_id = (select id from public.branches where slug = 'bangalore');
