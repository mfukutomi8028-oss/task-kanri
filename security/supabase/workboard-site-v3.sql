-- workboard-site-v2.sql が適用済みであること。
-- 月末の人数に、社外の人の数も残す。企業の人とは別に数える。
alter table public.workboard_site_billing_v1 add column guests integer not null default 0 check(guests>=0);
