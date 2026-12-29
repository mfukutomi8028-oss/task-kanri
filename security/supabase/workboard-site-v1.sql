-- 管理者ボード用：無料枠の1日ごとの記録、月末の人数、解約した企業の後片付け。
-- どの表もサーバー（service_role）だけが使い、ブラウザからは触れない。
-- workboard-push-v1.sql までが適用済みであること。
create table public.workboard_site_usage_v1(
  day date primary key,
  firebase_bytes bigint check(firebase_bytes>=0),
  firebase_sent bigint check(firebase_sent>=0),
  firebase_connections integer check(firebase_connections>=0),
  database_bytes bigint not null check(database_bytes>=0),
  file_bytes bigint not null check(file_bytes>=0),
  measured_at timestamptz not null default now()
);
-- 同じ月の行は毎日上書きする。最後の値が、その月の月末の人数になる。解約して消した企業の分も、請求の控えとして残す。
create table public.workboard_site_billing_v1(
  month text not null check(month ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
  company_id text not null check(char_length(company_id) between 1 and 60),
  measured_on date not null,
  name text not null check(char_length(name)<=40),
  people integer not null check(people>=0),seat_limit integer not null check(seat_limit>=0),
  departments integer not null check(departments>=0),department_limit integer not null check(department_limit>=0),
  state text not null check(state in ('active','trial','closing','paused')),
  primary key(month,company_id)
);
alter table public.workboard_site_usage_v1 enable row level security;
alter table public.workboard_site_billing_v1 enable row level security;
revoke all on public.workboard_site_usage_v1,public.workboard_site_billing_v1 from public,anon,authenticated,service_role;
grant select,insert,update on public.workboard_site_usage_v1,public.workboard_site_billing_v1 to service_role;

-- データベース全体の大きさと、添付の合計。
create function public.workboard_site_size_v1()
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('database',pg_catalog.pg_database_size(pg_catalog.current_database()),
    'files',(select coalesce(sum(coalesce(actual_bytes,declared_bytes)),0) from public.workboard_attachments_v1 where state<>'deleted'));
$$;

-- 解約した企業の場所に残る行を消す。添付の中身は、先に保存場所から消しておく。
create function public.workboard_site_forget_rooms_v1(p_rooms text[])
returns jsonb language plpgsql volatile security definer set search_path='' as $$
begin
  if p_rooms is null or cardinality(p_rooms) not between 1 and 1000 or array_position(p_rooms,null) is not null then raise exception 'Invalid rooms'; end if;
  delete from public.workboard_attachments_v1 where room_id=any(p_rooms);
  delete from public.workboard_attachment_send_fences_v1 where room_id=any(p_rooms);
  delete from public.workboard_push_devices_v1 where room_id=any(p_rooms);
  delete from public.workboard_push_jobs_v1 where room_id=any(p_rooms);
  delete from public.workboard_push_sent_v1 where room_id=any(p_rooms);
  return jsonb_build_object('status','ok');
end;$$;
revoke all on function public.workboard_site_size_v1(),public.workboard_site_forget_rooms_v1(text[]) from public,anon,authenticated,service_role;
grant execute on function public.workboard_site_size_v1(),public.workboard_site_forget_rooms_v1(text[]) to service_role;
