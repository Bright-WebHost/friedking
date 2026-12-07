-- Fried King Super Admin: consolidated daily SHIFT CLOSING REPORT across all branches.
-- Run in the PRIMARY Supabase SQL Editor (the one holding platform_admins). Safe to re-run.
--
-- Stores Super Admin shift report settings & state in public.platform_settings:
--   super_shift_report_enabled      ('true' / 'false')
--   super_shift_report_time         (IST HH:MM, default '23:55')
--   super_shift_report_numbers      (comma/semicolon/newline-separated owner WhatsApp numbers)
--   super_shift_report_force        ('1' when "Send report now" is clicked in Super Admin)
--   super_shift_report_last_day     (YYYY-MM-DD IST)
--   super_shift_report_last_at      (ISO timestamp)
--   super_shift_report_last_sched_at(ISO timestamp)
--   super_shift_report_last_status  (status text shown in Super Admin UI)
--   super_shift_report_image        (JSON { token, data } rendered by /api/super/shift-report?t=<token>)

create table if not exists public.platform_settings (
  key        text primary key,
  value      text not null default '',
  updated_at timestamptz not null default now()
);

alter table public.platform_settings enable row level security;

-- The Next.js server uses the service-role client after checking platform_admins.
-- No client-side policy is granted for this internal table.

insert into public.platform_settings (key, value)
values
  ('super_shift_report_enabled', 'false'),
  ('super_shift_report_time', '23:55'),
  ('super_shift_report_numbers', '')
on conflict (key) do nothing;
