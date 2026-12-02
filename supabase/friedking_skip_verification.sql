-- Turn OFF the website checkout verification (OTP / "Verify on WhatsApp") for ONE branch.
-- Checkout then shows the plain mobile-number field (pre-filled when the link carries ?ph=, e.g. from a blast).
-- Nothing else changes: WhatsApp-link orders, dine-in and the profile login work as before.
-- Run in the Supabase SQL Editor of the project that holds the branch.

-- 1) Falnir now:
insert into branch_settings (branch_id, key, value)
select id, 'skip_verification', '1' from branches where slug = 'falnir'
on conflict (branch_id, key) do update set value = excluded.value;

-- 2) Later, for another branch: change the slug ('pandeshwar' / 'kadri') and run the block again.
-- 3) To bring verification back for a branch:
--    update branch_settings set value = '0' where key = 'skip_verification'
--      and branch_id = (select id from branches where slug = 'falnir');
