-- ブラウザを閉じていても届くお知らせ：端末の届け先と、予定のお知らせを送る時刻。
-- 予定の件名や場所は置かない。送る直前に、サーバーがFirebaseの予定を確かめる。
-- どの表もサーバー（service_role）だけが使い、ブラウザからは触れない。
create table public.workboard_push_keys_v1(
  singleton boolean primary key default true check(singleton),
  public_key text not null check(public_key ~ '^[A-Za-z0-9_-]{87}$'),
  private_key jsonb not null
);
create table public.workboard_push_devices_v1(
  room_id text not null check(char_length(room_id) between 1 and 60),
  device_id text not null check(device_id ~ '^[0-9a-f]{64}$'),
  uid text not null check(char_length(uid) between 1 and 128),
  endpoint text not null check(char_length(endpoint) between 1 and 1000),
  p256dh text not null check(p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth text not null check(auth ~ '^[A-Za-z0-9_-]{22}$'),
  tz_offset integer not null check(tz_offset between -840 and 840),
  updated_at timestamptz not null default now(),
  primary key(room_id,device_id)
);
create index workboard_push_devices_v1_uid on public.workboard_push_devices_v1(room_id,uid);
create table public.workboard_push_jobs_v1(
  room_id text not null check(char_length(room_id) between 1 and 60),
  item_id text not null check(char_length(item_id) between 1 and 120),
  start_at text not null check(char_length(start_at) between 1 and 40),
  send_at timestamptz not null,
  primary key(room_id,item_id)
);
create index workboard_push_jobs_v1_due on public.workboard_push_jobs_v1(send_at);
create table public.workboard_push_sent_v1(
  room_id text not null,uid text not null,event_key text not null check(char_length(event_key) between 1 and 200),
  sent_at timestamptz not null default now(),
  primary key(room_id,uid,event_key)
);
create index workboard_push_sent_v1_age on public.workboard_push_sent_v1(sent_at);

alter table public.workboard_push_keys_v1 enable row level security;
alter table public.workboard_push_devices_v1 enable row level security;
alter table public.workboard_push_jobs_v1 enable row level security;
alter table public.workboard_push_sent_v1 enable row level security;
revoke all on public.workboard_push_keys_v1,public.workboard_push_devices_v1,public.workboard_push_jobs_v1,public.workboard_push_sent_v1 from public,anon,authenticated,service_role;
grant select,insert on public.workboard_push_keys_v1 to service_role;
grant select,insert,update,delete on public.workboard_push_devices_v1,public.workboard_push_jobs_v1,public.workboard_push_sent_v1 to service_role;

-- 1人が1つのボードで使える端末は10台まで。同じ端末は、最後に登録した人のものになる。
create function public.workboard_push_save_device_v1(p_room_id text,p_device_id text,p_uid text,p_endpoint text,p_p256dh text,p_auth text,p_tz_offset integer)
returns jsonb language plpgsql volatile security invoker set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('workboard_push:'||p_room_id||':'||p_uid,0));
  if (select count(*) from public.workboard_push_devices_v1 where room_id=p_room_id and uid=p_uid and device_id<>p_device_id)>=10 then
    return jsonb_build_object('status','limit');
  end if;
  insert into public.workboard_push_devices_v1 as device(room_id,device_id,uid,endpoint,p256dh,auth,tz_offset)
  values(p_room_id,p_device_id,p_uid,p_endpoint,p_p256dh,p_auth,p_tz_offset)
  on conflict(room_id,device_id) do update set uid=excluded.uid,endpoint=excluded.endpoint,p256dh=excluded.p256dh,auth=excluded.auth,tz_offset=excluded.tz_offset,updated_at=now();
  return jsonb_build_object('status','ok');
end;$$;

-- 予定のお知らせの時刻を置く。過ぎた時刻は受け付けないので、送り終えたものがもう一度送られることはない。
create function public.workboard_push_sync_jobs_v1(p_room_id text,p_items jsonb)
returns jsonb language plpgsql volatile security invoker set search_path='' as $$
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items)>200 then return jsonb_build_object('status','invalid'); end if;
  insert into public.workboard_push_jobs_v1 as job(room_id,item_id,start_at,send_at)
  select p_room_id,item->>'id',item->>'startAt',to_timestamp((item->>'sendAt')::double precision/1000)
  from (select distinct on (value->>'id') value as item from jsonb_array_elements(p_items) order by value->>'id') as items
  where to_timestamp((item->>'sendAt')::double precision/1000) between now() and now()+interval '40 days'
  on conflict(room_id,item_id) do update set start_at=excluded.start_at,send_at=excluded.send_at
    where job.start_at<>excluded.start_at or job.send_at<>excluded.send_at;
  return jsonb_build_object('status','ok');
end;$$;

-- 時刻の来たものを取り出す。同時に動いても、1件は1回だけ渡す。10分より遅れたものは送らない。
create function public.workboard_push_claim_jobs_v1()
returns table(room_id text,item_id text,start_at text) language sql volatile security invoker set search_path='' as $$
  with due as(
    select job.room_id,job.item_id from public.workboard_push_jobs_v1 as job where job.send_at<=now() order by job.send_at limit 50 for update skip locked
  ),taken as(
    delete from public.workboard_push_jobs_v1 as job using due where job.room_id=due.room_id and job.item_id=due.item_id returning job.*
  )
  select taken.room_id,taken.item_id,taken.start_at from taken where taken.send_at>now()-interval '10 minutes';
$$;

-- 同じお知らせを1人に2回送らないための印。2日で消す。
create function public.workboard_push_mark_v1(p_room_id text,p_uid text,p_event_key text)
returns jsonb language plpgsql volatile security invoker set search_path='' as $$
begin
  delete from public.workboard_push_sent_v1 where sent_at<now()-interval '2 days';
  insert into public.workboard_push_sent_v1(room_id,uid,event_key) values(p_room_id,p_uid,p_event_key) on conflict do nothing;
  return jsonb_build_object('status',case when found then 'ok' else 'sent' end);
end;$$;

revoke all on function public.workboard_push_save_device_v1(text,text,text,text,text,text,integer),public.workboard_push_sync_jobs_v1(text,jsonb),
  public.workboard_push_claim_jobs_v1(),public.workboard_push_mark_v1(text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.workboard_push_save_device_v1(text,text,text,text,text,text,integer),public.workboard_push_sync_jobs_v1(text,jsonb),
  public.workboard_push_claim_jobs_v1(),public.workboard_push_mark_v1(text,text,text) to service_role;
