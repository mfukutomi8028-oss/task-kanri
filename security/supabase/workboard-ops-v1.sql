-- workboard-site-v4.sql が適用済みであること。
-- 定期の作業が動いたかの記録と、毎日の自動の控え。どちらもサーバーだけが使う。
-- 定期の作業：同じ時間の枠（slot）では1回だけ動かす。呼び出しには秘密の値が無いため、続けて呼ばれても重い仕事を繰り返さない。
create table public.workboard_jobs_v1(
  job text primary key check(job in ('push','tick','site','backup')),
  slot bigint not null default 0,
  finished_at timestamptz,
  ok_at timestamptz,
  note text not null default '' check(char_length(note)<=200)
);
alter table public.workboard_jobs_v1 enable row level security;
revoke all on public.workboard_jobs_v1 from public,anon,authenticated,service_role;
grant select on public.workboard_jobs_v1 to service_role;

create function public.workboard_job_begin_v1(p_job text,p_slot bigint)
returns boolean language plpgsql volatile security definer set search_path='' as $$
begin
  if p_job is null or p_slot is null or p_slot<=0 then raise exception 'Invalid job'; end if;
  insert into public.workboard_jobs_v1 as now(job,slot) values(p_job,p_slot)
    on conflict(job) do update set slot=excluded.slot where now.slot<excluded.slot;
  return found;
end;$$;

create function public.workboard_job_end_v1(p_job text,p_ok boolean,p_note text)
returns void language plpgsql volatile security definer set search_path='' as $$
begin
  if p_job is null or p_ok is null then raise exception 'Invalid job'; end if;
  insert into public.workboard_jobs_v1 as now(job,finished_at,ok_at,note)
    values(p_job,pg_catalog.now(),case when p_ok then pg_catalog.now() end,pg_catalog.left(coalesce(p_note,''),200))
    on conflict(job) do update set finished_at=excluded.finished_at,ok_at=coalesce(excluded.ok_at,now.ok_at),note=excluded.note;
end;$$;

-- 控えの台帳。place は場所の番号か、最上位の枝の名前。company は、解約した企業の控えを一緒に消すために持つ。
create table public.workboard_backups_v1(
  day date not null,
  kind text not null check(kind in ('room','messages','branch')),
  place text not null check(char_length(place) between 1 and 60),
  company text not null default '' check(char_length(company)<=60),
  path text not null unique check(char_length(path)<=300),
  raw_bytes bigint not null check(raw_bytes>0),
  bytes bigint not null check(bytes>0),
  sha256 text not null check(sha256 ~ '^[0-9a-f]{64}$'),
  made_at timestamptz not null default now(),
  primary key(day,kind,place)
);
create index workboard_backups_v1_company on public.workboard_backups_v1(company,day);
alter table public.workboard_backups_v1 enable row level security;
revoke all on public.workboard_backups_v1 from public,anon,authenticated,service_role;
grant select,insert,update,delete on public.workboard_backups_v1 to service_role;

-- 中身の保存場所。添付とは分け、画面からは開けない。
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('workboard-backups-v1','workboard-backups-v1',false,40000000,array['application/gzip']);
create policy workboard_backups_v1_no_client_objects
  on storage.objects as restrictive for all to anon, authenticated
  using (bucket_id <> 'workboard-backups-v1')
  with check (bucket_id <> 'workboard-backups-v1');

revoke all on function public.workboard_job_begin_v1(text,bigint),public.workboard_job_end_v1(text,boolean,text) from public,anon,authenticated,service_role;
grant execute on function public.workboard_job_begin_v1(text,bigint),public.workboard_job_end_v1(text,boolean,text) to service_role;
