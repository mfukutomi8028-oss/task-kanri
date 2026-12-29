-- workboard-site-v3.sql が適用済みであること。
-- 稼働状況のページ（status.html）に出す、不具合や作業の知らせ。Firebaseが止まっていても読めるよう、こちらに置く。
-- だれでも読めるのは workboard-site を通した表示用の値だけで、表そのものはサーバーだけが使う。
create table public.workboard_site_incidents_v1(
  id uuid primary key,
  title text not null check(char_length(title) between 1 and 60),
  body text not null check(char_length(body) between 1 and 500),
  state text not null check(state in ('checking','fixing','done')),
  started_at timestamptz not null,
  updated_at timestamptz not null
);
alter table public.workboard_site_incidents_v1 enable row level security;
revoke all on public.workboard_site_incidents_v1 from public,anon,authenticated,service_role;
grant select,insert,update on public.workboard_site_incidents_v1 to service_role;
