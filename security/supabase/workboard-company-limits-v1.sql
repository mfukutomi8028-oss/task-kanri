-- 1社が使い切っても、ほかの企業が止まらないようにする上限。追加だけの変更で、v1・v2の関数は前の版へ戻すときのために残す。
-- 先に workboard-messaging-budget-v2 と workboard-board-files-v1 が適用済みであること。適用してから、関数（messaging・files・push・site）を入れ直す。
begin;
-- 1社の1日分。全体（8,000回）の半分。1人の上限（2,500回）より多く、2人の企業が使い切ることはない。
alter table public.workboard_messaging_budget_policy_v1
  add column requests_per_company_day integer not null default 4000 check (requests_per_company_day between 1 and 12000),
  add column units_per_company_day integer not null default 300000 check (units_per_company_day between 304 and 600000);
create table public.workboard_company_request_usage_v1(
  company text primary key check(char_length(company) between 1 and 60),
  utc_day date not null,
  requests integer not null check(requests>0),
  units integer not null check(units>0)
);
alter table public.workboard_company_request_usage_v1 enable row level security;
revoke all on public.workboard_company_request_usage_v1 from public,anon,authenticated,service_role;
grant select,insert,update,delete on public.workboard_company_request_usage_v1 to service_role;

-- p_company が null のときは、全体の管理者の操作（退職処理、障害のお知らせなど）。企業が使い切っていても止めず、1人の上限だけを見る。
create function public.workboard_reserve_request_v3(p_units integer,p_person_id text,p_company text)
returns jsonb language plpgsql volatile security invoker set search_path='' as $reserve$
declare
  policy public.workboard_messaging_budget_policy_v1%rowtype;
  now_utc timestamp:=timezone('UTC',clock_timestamp());
  today date:=now_utc::date;
  retry_after integer:=greatest(1,least(3600,ceil(extract(epoch from (today+1)::timestamp-now_utc))::integer));
begin
  if p_units is null or p_units not between 1 and 304 or p_person_id is null or p_person_id !~ '^p_[0-9a-f]{32}$'
     or p_company is not null and char_length(p_company) not between 1 and 60
  then return jsonb_build_object('status','unavailable'); end if;
  select * into policy from public.workboard_messaging_budget_policy_v1 where singleton;
  if not found then return jsonb_build_object('status','unavailable'); end if;
  -- どれか1つでも上限なら、ほかの記録もまとめて取り消す。
  begin
    if p_company is not null then
      insert into public.workboard_messaging_request_usage_v1 as usage(utc_day,requests,units)
      values(today,1,p_units)
      on conflict (utc_day) do update set requests=usage.requests+1,units=usage.units+excluded.units
      where usage.requests<policy.requests_per_day and usage.units+excluded.units<=policy.units_per_day;
      if not found then raise sqlstate 'WB001'; end if;

      insert into public.workboard_company_request_usage_v1 as usage(company,utc_day,requests,units)
      values(p_company,today,1,p_units)
      on conflict (company) do update
        set utc_day=excluded.utc_day,
            requests=case when usage.utc_day<excluded.utc_day then 1 else usage.requests+1 end,
            units=case when usage.utc_day<excluded.utc_day then excluded.units else usage.units+excluded.units end
      where usage.utc_day<excluded.utc_day or (usage.utc_day=excluded.utc_day
        and usage.requests<policy.requests_per_company_day and usage.units+excluded.units<=policy.units_per_company_day);
      if not found then raise sqlstate 'WB001'; end if;
    end if;

    insert into public.workboard_messaging_actor_request_usage_v2 as usage(person_id,utc_day,requests,units)
    values(p_person_id,today,1,p_units)
    on conflict (person_id) do update
      set utc_day=excluded.utc_day,
          requests=case when usage.utc_day<excluded.utc_day then 1 else usage.requests+1 end,
          units=case when usage.utc_day<excluded.utc_day then excluded.units else usage.units+excluded.units end
    where usage.utc_day<excluded.utc_day or (usage.utc_day=excluded.utc_day
      and usage.requests<policy.requests_per_person_day and usage.units+excluded.units<=policy.units_per_person_day);
    if not found then raise sqlstate 'WB001'; end if;
  exception when sqlstate 'WB001' then
    return jsonb_build_object('status','limit','retryAfter',retry_after);
  end;
  return jsonb_build_object('status','ok');
end;
$reserve$;

-- 添付は、全体800MBのうち1社400MBまで。どの企業の分かを台帳に持つ。列を足す前の行は、room_id（企業のルームの番号）で数える。
alter table public.workboard_attachments_v1 add column company_id text check(char_length(company_id) between 1 and 60);
create index workboard_attachments_v1_company on public.workboard_attachments_v1((coalesce(company_id,room_id)));

create function public.workboard_company_attachment_bytes_v1(p_company text)
returns bigint language sql stable security invoker set search_path='' as $$
  select coalesce(sum(declared_bytes),0)::bigint from public.workboard_attachments_v1 where coalesce(company_id,room_id)=p_company and state<>'deleted';
$$;

create function public.workboard_reserve_attachment_v2(
  p_company text,p_room_id text,p_conversation_id text,p_uploader_id text,p_joined_at bigint,p_request_id text,
  p_slot integer,p_filename text,p_mime text,p_bytes bigint
) returns jsonb language plpgsql volatile security invoker set search_path='' as $$
declare
  v_result jsonb;
begin
  if p_company is null or char_length(p_company) not between 1 and 60 then return jsonb_build_object('status','invalid'); end if;
  begin
    -- 中で同じ鍵を取るので、足し終えてから数えても、同時の送信で上限を超えない。
    v_result:=public.workboard_reserve_attachment_v1(p_room_id,p_conversation_id,p_uploader_id,p_joined_at,p_request_id,p_slot,p_filename,p_mime,p_bytes);
    if v_result->>'status'<>'ok' or v_result->>'state'<>'reserved' then return v_result; end if;
    update public.workboard_attachments_v1 set company_id=p_company where attachment_id=(v_result->>'attachmentId')::uuid;
    if public.workboard_company_attachment_bytes_v1(p_company)>400000000 then raise sqlstate 'WB002'; end if;
    return v_result;
  exception when sqlstate 'WB002' then return jsonb_build_object('status','storage-limit');
  end;
end;$$;

-- 使用量。ほかの企業が使っている量は返さず、自分の企業の分と上限だけを返す。
create function public.workboard_attachment_usage_v2(p_company text,p_room_id text,p_conversation_id text,p_person_id text,p_joined_at bigint)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  v_result jsonb:=public.workboard_attachment_usage_v1(p_room_id,p_conversation_id,p_person_id,p_joined_at);
begin
  if p_company is null or char_length(p_company) not between 1 and 60 then return jsonb_build_object('status','invalid'); end if;
  if v_result->>'status'<>'ok' then return v_result; end if;
  return v_result||jsonb_build_object('globalBytes',public.workboard_company_attachment_bytes_v1(p_company),'limitBytes',400000000,'warnBytes',300000000,'cleanupBytes',360000000);
end;$$;

revoke all on function public.workboard_reserve_request_v3(integer,text,text),public.workboard_company_attachment_bytes_v1(text),
  public.workboard_reserve_attachment_v2(text,text,text,text,bigint,text,integer,text,text,bigint),
  public.workboard_attachment_usage_v2(text,text,text,text,bigint) from public,anon,authenticated,service_role;
grant execute on function public.workboard_reserve_request_v3(integer,text,text),public.workboard_company_attachment_bytes_v1(text),
  public.workboard_reserve_attachment_v2(text,text,text,text,bigint,text,integer,text,text,bigint),
  public.workboard_attachment_usage_v2(text,text,text,text,bigint) to service_role;
commit;
