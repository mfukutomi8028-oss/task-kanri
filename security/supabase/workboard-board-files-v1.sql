-- タスクと文書への添付（1つの台帳をメッセージの添付と共用する）。
-- 台帳を分けないのは、全体800MB・1人1日20MBの上限を、両方の合計で確かめるため。
-- 会話の代わりに 'board_files' を入れる。どのタスク・文書に付いたかは message_id に
-- 'board:task:ID' の形で残し、保守用SQLが期限切れの送りかけとして消さないようにする。
-- 追加だけの変更。ブラウザからは、これまでどおり台帳にも保存場所にも触れない。
-- 先に workboard-attachments-v1 → epoch-v1 → claim-v1 → usage-v1 が適用済みであること。
alter table public.workboard_attachments_v1
  drop constraint workboard_attachments_v1_conversation_id_check,
  add constraint workboard_attachments_v1_conversation_id_check
    check (conversation_id ~ '^(self_p_[0-9a-f]{32}|dm_p_[0-9a-f]{32}_p_[0-9a-f]{32}|group_g_[0-9a-f]{32}|board_files)$');

-- 受け付ける宛先に 'board_files' を足すだけで、上限と予約の手順は変えない。
create or replace function public.workboard_reserve_attachment_v1(
  p_room_id text,p_conversation_id text,p_uploader_id text,p_joined_at bigint,p_request_id text,
  p_slot integer,p_filename text,p_mime text,p_bytes bigint
) returns jsonb
language plpgsql volatile security invoker
set search_path=''
as $$
declare
  v_existing public.workboard_attachments_v1%rowtype;
  v_now timestamptz;
  v_day_start timestamptz;
  v_global bigint;
  v_daily bigint;
  v_id uuid;
begin
  if p_room_id is null or char_length(p_room_id) not between 1 and 60
     or p_room_id <> btrim(p_room_id) or p_room_id ~ '[[:cntrl:]]'
     or p_conversation_id is null or p_conversation_id !~ '^(self_p_[0-9a-f]{32}|dm_p_[0-9a-f]{32}_p_[0-9a-f]{32}|group_g_[0-9a-f]{32}|board_files)$'
     or p_uploader_id is null or p_uploader_id !~ '^p_[0-9a-f]{32}$'
     or p_joined_at is null or p_joined_at not between 0 and 9007199254740991
     or p_request_id is null or p_request_id !~ '^q_[0-9a-f]{32}$'
     or p_slot is null or p_slot not between 0 and 4
     or p_filename is null or char_length(p_filename) not between 1 and 200
     or p_filename ~ '[[:cntrl:]]' or strpos(p_filename,'/')>0 or strpos(p_filename,chr(92))>0
     or p_mime is null or p_mime not in (
       'image/jpeg','image/png','image/webp','application/pdf',
       'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
       'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
       'application/vnd.openxmlformats-officedocument.presentationml.presentation',
       'text/plain','text/csv'
     )
     or p_bytes is null or p_bytes not between 1 and 5000000
  then return jsonb_build_object('status','invalid');
  end if;
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'Attachment reservation requires read committed isolation';
  end if;
  perform pg_advisory_xact_lock(20261126,7001);
  v_now:=clock_timestamp();
  v_day_start:=((v_now at time zone 'Asia/Tokyo')::date::timestamp at time zone 'Asia/Tokyo');

  select * into v_existing from public.workboard_attachments_v1
  where room_id=p_room_id and conversation_id=p_conversation_id and uploader_id=p_uploader_id
    and request_id=p_request_id and request_slot=p_slot;
  if found then
    if v_existing.membership_joined_at<>p_joined_at or v_existing.filename<>p_filename or v_existing.mime<>p_mime or v_existing.declared_bytes<>p_bytes
       or v_existing.state in ('deleting','deleted') then
      return jsonb_build_object('status','conflict');
    end if;
    if v_existing.state in ('reserved','uploaded') and v_existing.expires_at<=v_now then
      return jsonb_build_object('status','expired');
    end if;
    return jsonb_build_object('status','ok','attachmentId',v_existing.attachment_id,'state',v_existing.state);
  end if;
  -- Count all non-deleted reservations, including uncertain uploads/deletions.
  -- The later cleanup service may mark deleted only after object absence is verified.
  select coalesce(sum(declared_bytes),0) into v_global
  from public.workboard_attachments_v1 where state<>'deleted';
  if v_global+p_bytes>800000000 then
    return jsonb_build_object('status','storage-limit');
  end if;
  -- Count today's requests even after deletion, to prevent repeated reserve/delete abuse.
  select coalesce(sum(declared_bytes),0) into v_daily
  from public.workboard_attachments_v1 where uploader_id=p_uploader_id and created_at>=v_day_start;
  if v_daily+p_bytes>20000000 then
    return jsonb_build_object('status','daily-limit');
  end if;
  insert into public.workboard_attachments_v1
    (room_id,conversation_id,uploader_id,membership_joined_at,request_id,request_slot,filename,mime,declared_bytes,created_at,expires_at)
  values (p_room_id,p_conversation_id,p_uploader_id,p_joined_at,p_request_id,p_slot,p_filename,p_mime,p_bytes,v_now,v_now+interval '30 minutes')
  returning attachment_id into v_id;
  return jsonb_build_object('status','ok','attachmentId',v_id,'state','reserved');
end;
$$;

create or replace function public.workboard_attachment_usage_v1(p_room_id text,p_conversation_id text,p_person_id text,p_joined_at bigint)
returns jsonb
language plpgsql stable security invoker
set search_path=''
as $$
declare
  v_day_start timestamptz:=((clock_timestamp() at time zone 'Asia/Tokyo')::date::timestamp at time zone 'Asia/Tokyo');
  v_global bigint;
  v_person bigint;
  v_conversation bigint;
  v_daily bigint;
begin
  if p_room_id is null or char_length(p_room_id) not between 1 and 60 or p_room_id<>btrim(p_room_id) or p_room_id ~ '[[:cntrl:]]'
     or p_conversation_id is null or p_conversation_id !~ '^(self_p_[0-9a-f]{32}|dm_p_[0-9a-f]{32}_p_[0-9a-f]{32}|group_g_[0-9a-f]{32}|board_files)$'
     or p_person_id is null or p_person_id !~ '^p_[0-9a-f]{32}$'
     or p_joined_at is null or p_joined_at<0 or p_joined_at>253402300799999
  then return jsonb_build_object('status','invalid');
  end if;
  select coalesce(sum(declared_bytes) filter (where state<>'deleted'),0),
         coalesce(sum(declared_bytes) filter (where state<>'deleted' and uploader_id=p_person_id),0),
         coalesce(sum(declared_bytes) filter (where state<>'deleted' and room_id=p_room_id and conversation_id=p_conversation_id and created_at>=to_timestamp(p_joined_at/1000.0)),0),
         coalesce(sum(declared_bytes) filter (where uploader_id=p_person_id and created_at>=v_day_start),0)
    into v_global,v_person,v_conversation,v_daily
  from public.workboard_attachments_v1;
  return jsonb_build_object('status','ok','globalBytes',v_global,'personBytes',v_person,'conversationBytes',v_conversation,
    'dailyBytes',v_daily,'limitBytes',800000000,'warnBytes',600000000,'cleanupBytes',720000000,'dailyLimitBytes',20000000);
end;
$$;

-- 送り終えて一覧へ載せたファイルに、付け先を記録する。何度呼んでも同じ結果になる。
create function public.workboard_attach_board_file_v1(p_room_id text,p_attachment_id uuid,p_target text)
returns jsonb language plpgsql volatile security invoker set search_path='' as $attach$
declare
  v_row public.workboard_attachments_v1%rowtype;
begin
  if p_room_id is null or p_attachment_id is null or p_target is null or p_target !~ '^(task|document):[^[:cntrl:]/]{1,120}$'
  then return jsonb_build_object('status','invalid'); end if;
  select * into v_row from public.workboard_attachments_v1
  where attachment_id=p_attachment_id and room_id=p_room_id and conversation_id='board_files' for update;
  if not found then return jsonb_build_object('status','conflict'); end if;
  if v_row.state='attached' and v_row.message_id='board:'||p_target then return jsonb_build_object('status','ok'); end if;
  if v_row.state<>'ready' then return jsonb_build_object('status','conflict'); end if;
  update public.workboard_attachments_v1 set state='attached',message_id='board:'||p_target where attachment_id=p_attachment_id;
  return jsonb_build_object('status','ok');
end;
$attach$;

-- 消すときは、先に台帳を「消している途中」にし、実物が無くなったことを確かめてから容量を返す。
-- 途中で通信が切れても、もう一度呼べば続きから終えられる。
create function public.workboard_remove_board_file_v1(p_room_id text,p_attachment_id uuid,p_stage text)
returns jsonb language plpgsql volatile security invoker set search_path='' as $remove$
declare
  v_row public.workboard_attachments_v1%rowtype;
begin
  if p_room_id is null or p_attachment_id is null or p_stage is null or p_stage not in ('start','finish')
  then return jsonb_build_object('status','invalid'); end if;
  select * into v_row from public.workboard_attachments_v1
  where attachment_id=p_attachment_id and room_id=p_room_id and conversation_id='board_files' for update;
  if not found then return jsonb_build_object('status','missing'); end if;
  if v_row.state='deleted' then return jsonb_build_object('status','ok'); end if;
  if p_stage='start' then
    if v_row.state not in ('ready','attached','deleting') then return jsonb_build_object('status','conflict'); end if;
    update public.workboard_attachments_v1 set state='deleting' where attachment_id=p_attachment_id;
    return jsonb_build_object('status','ok');
  end if;
  if v_row.state<>'deleting' then return jsonb_build_object('status','conflict'); end if;
  if exists(select 1 from storage.objects where bucket_id='workboard-attachments-v1' and name=p_attachment_id::text)
  then return jsonb_build_object('status','object-present'); end if;
  update public.workboard_attachments_v1 set state='deleted' where attachment_id=p_attachment_id;
  return jsonb_build_object('status','ok');
end;
$remove$;

revoke all on function public.workboard_attach_board_file_v1(text,uuid,text) from public,anon,authenticated,service_role;
revoke all on function public.workboard_remove_board_file_v1(text,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.workboard_attach_board_file_v1(text,uuid,text) to service_role;
grant execute on function public.workboard_remove_board_file_v1(text,uuid,text) to service_role;
