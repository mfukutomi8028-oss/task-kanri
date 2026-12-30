#!/usr/bin/env bash
set -euo pipefail
[[ "${WORKBOARD_PG_TEST:-}" == 1 ]] || exit 2
db=(psql -X --host 127.0.0.1 --port 55432 --username postgres --dbname workboard_messaging_test -v ON_ERROR_STOP=1)
"${db[@]}" <<'SQL'
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema storage;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(bucket_id text,name text,primary key(bucket_id,name));
-- Supabase本体と同じく、サーバー用の役割は保存場所の目録を読める。
grant usage on schema storage to service_role;
grant select on storage.objects to service_role;
SQL
for migration in workboard-attachments-v1 workboard-attachments-epoch-v1 workboard-attachments-claim-v1 workboard-attachment-usage-v1 workboard-board-files-v1 workboard-push-v1; do
  "${db[@]}" --single-transaction -f "security/supabase/${migration}.sql" >/dev/null
done
for migration in workboard-messaging-budget-v1 workboard-attachment-send-fence-v1 workboard-messaging-budget-v2 workboard-site-v1 workboard-site-v2 workboard-site-v3 workboard-site-v4 workboard-ops-v1 workboard-company-limits-v1; do
  "${db[@]}" -f "security/supabase/${migration}.sql" >/dev/null
done
"${db[@]}" -c 'update public.workboard_messaging_budget_policy_v1 set requests_per_day=3,sends_per_minute=2,sends_per_day=2' >/dev/null
folder=$(mktemp -d)
pids=()
for i in {1..12}; do
  "${db[@]}" -qAt -c "set role service_role; select public.workboard_reserve_messaging_request_v1(150)->>'status'" >"$folder/global-$i" &
  pids+=("$!")
  "${db[@]}" -qAt -c "set role service_role; select public.workboard_reserve_messaging_send_v1('p_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')->>'status'" >"$folder/send-$i" &
  pids+=("$!")
done
for pid in "${pids[@]}"; do wait "$pid"; done
[[ "$(awk '$0=="ok" {count++} END {print count+0}' "$folder"/global-*)" == 3 ]]
[[ "$(awk '$0=="limit" {count++} END {print count+0}' "$folder"/global-*)" == 9 ]]
[[ "$(awk '$0=="ok" {count++} END {print count+0}' "$folder"/send-*)" == 2 ]]
[[ "$(awk '$0=="limit" {count++} END {print count+0}' "$folder"/send-*)" == 10 ]]
"${db[@]}" -c 'truncate public.workboard_messaging_request_usage_v1; update public.workboard_messaging_budget_policy_v1 set requests_per_person_day=2' >/dev/null
pids=()
for i in {1..12}; do
  "${db[@]}" -qAt -c "set role service_role; select public.workboard_reserve_messaging_request_v2(150,'p_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')->>'status'" >"$folder/actor-$i" &
  pids+=("$!")
done
for pid in "${pids[@]}"; do wait "$pid"; done
[[ "$(awk '$0=="ok" {count++} END {print count+0}' "$folder"/actor-*)" == 2 ]]
[[ "$(awk '$0=="limit" {count++} END {print count+0}' "$folder"/actor-*)" == 10 ]]
[[ "$("${db[@]}" -qAt -c "set role service_role; select public.workboard_reserve_messaging_request_v2(150,'p_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb')->>'status'")" == ok ]]
"${db[@]}" -f security/supabase/workboard-attachment-maintenance-v1.sql -f - <<'SQL'
do $$
declare
  person text:='p_'||repeat('a',32);
  request_key text:='q_'||repeat('b',32);
  room_key text:='synthetic';
  conversation_key text:='self_'||person;
  message_key text:='msg_'||person||'_'||request_key;
  id uuid:='00000000-0000-4000-8000-000000000001';
  sender uuid:='00000000-0000-4000-8000-000000000002';
  maintenance uuid:='00000000-0000-4000-8000-000000000003';
begin
  if has_function_privilege('anon','public.workboard_reserve_messaging_request_v1(integer)','EXECUTE')
     or has_function_privilege('authenticated','public.workboard_reserve_messaging_request_v2(integer,text)','EXECUTE')
     or has_function_privilege('authenticated','public.workboard_reserve_messaging_send_v1(text)','EXECUTE')
     or has_function_privilege('authenticated','public.workboard_acquire_attachment_send_v1(text,text,text,uuid)','EXECUTE')
  then raise exception 'Unexpected client grant'; end if;
  if (select requests from public.workboard_messaging_request_usage_v1 where utc_day=timezone('UTC',now())::date) is distinct from 3
  then raise exception 'Actor denial consumed the shared request budget'; end if;
  truncate public.workboard_messaging_request_usage_v1,public.workboard_messaging_actor_request_usage_v2;
  update public.workboard_messaging_budget_policy_v1 set requests_per_day=8000,requests_per_person_day=2500;
  -- Two people, four visible tabs, 100 initial unread checks per tab, and
  -- 100 activity refreshes per person during the eight-hour pilot simulation.
  for i in 1..2 loop
    for tab in 1..2 loop
      for request in 1..240 loop
        if public.workboard_reserve_messaging_request_v2(304,'p_'||repeat(to_hex(i),32))->>'status'<>'ok'
           or public.workboard_reserve_messaging_request_v2(24,'p_'||repeat(to_hex(i),32))->>'status'<>'ok'
        then raise exception 'Visible tabs exceeded pilot budget'; end if;
      end loop;
    end loop;
    for request in 1..300 loop
      if public.workboard_reserve_messaging_request_v2(130,'p_'||repeat(to_hex(i),32))->>'status'<>'ok'
      then raise exception 'Activity refresh exceeded pilot budget'; end if;
    end loop;
  end loop;
  if (select units from public.workboard_messaging_request_usage_v1 where utc_day=timezone('UTC',now())::date) is distinct from 392880
  then raise exception 'Unexpected multi-tab work units'; end if;
  update public.workboard_messaging_send_usage_v1 set utc_day=utc_day-1,utc_minute=utc_minute-interval '1 day';
  if public.workboard_reserve_messaging_send_v1(person)->>'status'<>'ok' then raise exception 'Previous day leaked'; end if;
  insert into public.workboard_attachments_v1
    (attachment_id,room_id,conversation_id,uploader_id,membership_joined_at,request_id,request_slot,filename,mime,declared_bytes,actual_bytes,sha256,state,message_id,expires_at)
    values (id,room_key,conversation_key,person,1000,request_key,0,'demo.txt','text/plain',5,5,repeat('0',64),'attached',message_key,now()+interval '30 min');
  insert into storage.objects values ('workboard-attachments-v1',id::text);
  if public.workboard_acquire_attachment_send_v1(room_key,conversation_key,message_key,sender)->>'status'<>'ok'
  then raise exception 'Could not acquire send fence'; end if;
  if exists(select from pg_temp.workboard_list_send_fences(room_key))
    or pg_temp.workboard_release_stale_send_fence(room_key,conversation_key,message_key,sender,true,true,true)<>'missing-or-protected'
  then raise exception 'Fresh send lock must remain protected'; end if;
  update public.workboard_attachment_send_fences_v1 set acquired_at=now()-interval '15 minutes';
  if not exists(select from pg_temp.workboard_list_send_fences(room_key) f where lease_id=sender)
    or exists(select from pg_temp.workboard_list_send_fences('unrelated'))
    or pg_temp.workboard_release_stale_send_fence(room_key,conversation_key,message_key,sender,true,false,true)<>'protected'
    or pg_temp.workboard_release_stale_send_fence(room_key,conversation_key,message_key,maintenance,true,true,true)<>'missing-or-protected'
  then raise exception 'Scoping or operator confirmation did not protect old lock'; end if;
  if pg_temp.workboard_begin_claim_recovery(room_key,id,maintenance)<>'busy' then raise exception 'In-flight claim should fence maintenance'; end if;
  if pg_temp.workboard_release_stale_send_fence(room_key,conversation_key,message_key,sender,true,true,true)<>'ok'
    or not exists(select from public.workboard_attachments_v1 where attachment_id=id and state='attached')
    or not exists(select from storage.objects where name=id::text)
  then raise exception 'Could not release only the old send lock'; end if;
  if pg_temp.workboard_begin_claim_recovery(room_key,id,maintenance)<>'ok' then raise exception 'Could not acquire maintenance fence'; end if;
  if public.workboard_acquire_attachment_send_v1(room_key,conversation_key,message_key,sender)->>'status'<>'busy'
  then raise exception 'Maintenance must fence a new send'; end if;
  if pg_temp.workboard_recover_claimed_attachment(room_key,id,maintenance,'prepare',false,false)<>'protected'
  then raise exception 'Canonical absence missing'; end if;
  if pg_temp.workboard_recover_claimed_attachment(room_key,id,maintenance,'prepare',true,false)<>'ok'
  then raise exception 'Could not protect reservation'; end if;
  if pg_temp.workboard_recover_claimed_attachment(room_key,id,maintenance,'finish',true,true)<>'object-present'
  then raise exception 'Object still present'; end if;
  -- The synthetic Storage adapter removes its own catalog row after deletion.
  delete from storage.objects where name=id::text;
  if pg_temp.workboard_recover_claimed_attachment(room_key,id,maintenance,'finish',true,true)<>'ok'
  then raise exception 'Capacity release failed'; end if;
  if pg_temp.workboard_recover_claimed_attachment(room_key,id,maintenance,'finish',true,true)<>'ok'
    or not exists(select 1 from public.workboard_attachments_v1 a where a.attachment_id=id and a.declared_bytes=5 and a.state='deleted')
  then raise exception 'Audit retention failed'; end if;
end $$;
SQL
"${db[@]}" <<'SQL'
-- タスクと文書への添付：メッセージと同じ台帳・同じ上限を使い、他のボードからは触れない。
truncate public.workboard_attachments_v1;
delete from storage.objects;
set role service_role;
do $$
declare
  person text:='p_'||repeat('c',32);
  file uuid;
  other uuid;
  seen jsonb;
begin
  if has_function_privilege('authenticated','public.workboard_attach_board_file_v1(text,uuid,text)','EXECUTE')
     or has_function_privilege('anon','public.workboard_remove_board_file_v1(text,uuid,text)','EXECUTE')
     or has_function_privilege('authenticated','public.workboard_reserve_attachment_v1(text,text,text,bigint,text,integer,text,text,bigint)','EXECUTE')
     or has_function_privilege('authenticated','public.workboard_attachment_usage_v1(text,text,text,bigint)','EXECUTE')
  then raise exception 'Unexpected client grant'; end if;
  seen:=public.workboard_reserve_attachment_v1('board-a','board_files',person,0,'q_'||repeat('1',32),0,'a.pdf','application/pdf',4000000);
  file:=(seen->>'attachmentId')::uuid;
  if seen->>'status'<>'ok' or public.workboard_remove_board_file_v1('board-a',file,'start')->>'status'<>'conflict'
  then raise exception 'An upload in progress must not be removable'; end if;
  if public.workboard_finalize_attachment_v1(file,'board-a','board_files',person,0,'q_'||repeat('1',32),0,4000000,repeat('0',64))->>'status'<>'ok'
     or public.workboard_attach_board_file_v1('board-b',file,'task:t1')->>'status'<>'conflict'
     or public.workboard_attach_board_file_v1('board-a',file,'other:t1')->>'status'<>'invalid'
     or public.workboard_attach_board_file_v1('board-a',file,'task:t1')->>'status'<>'ok'
     or public.workboard_attach_board_file_v1('board-a',file,'task:t1')->>'status'<>'ok'
     or public.workboard_attach_board_file_v1('board-a',file,'task:t2')->>'status'<>'conflict'
  then raise exception 'Attach was not scoped to one board and one target'; end if;
  -- メッセージの添付と合わせて、1人1日20MBまで。
  for i in 2..5 loop
    seen:=public.workboard_reserve_attachment_v1('board-a',case when i%2=0 then 'self_'||person else 'board_files' end,person,0,'q_'||repeat(i::text,32),0,'a.pdf','application/pdf',4000000);
    if seen->>'status'<>'ok' then raise exception 'Reservation % refused: %',i,seen; end if;
  end loop;
  if public.workboard_reserve_attachment_v1('board-a','board_files',person,0,'q_'||repeat('6',32),0,'a.pdf','application/pdf',1)->>'status'<>'daily-limit'
  then raise exception 'The daily limit must cover messages and board files together'; end if;
  seen:=public.workboard_attachment_usage_v1('board-a','board_files',person,0);
  if (seen->>'globalBytes')::bigint<>20000000 or (seen->>'conversationBytes')::bigint<>12000000 or (seen->>'dailyBytes')::bigint<>20000000
  then raise exception 'Unexpected usage %',seen; end if;
  if public.workboard_remove_board_file_v1('board-b',file,'start')->>'status'<>'missing'
     or public.workboard_remove_board_file_v1('board-a',file,'finish')->>'status'<>'conflict'
     or public.workboard_remove_board_file_v1('board-a',file,'start')->>'status'<>'ok'
     or public.workboard_attach_board_file_v1('board-a',file,'task:t1')->>'status'<>'conflict'
  then raise exception 'Removal was not fenced'; end if;
  -- メッセージの添付は、この関数では消せない。
  select attachment_id into other from public.workboard_attachments_v1 where conversation_id<>'board_files' limit 1;
  if public.workboard_remove_board_file_v1('board-a',other,'start')->>'status'<>'missing'
  then raise exception 'A message attachment must stay out of reach'; end if;
end $$;
reset role;
insert into storage.objects select 'workboard-attachments-v1',attachment_id::text from public.workboard_attachments_v1 where state='deleting';
set role service_role;
do $$
declare file uuid:=(select attachment_id from public.workboard_attachments_v1 where state='deleting');
begin
  if public.workboard_remove_board_file_v1('board-a',file,'finish')->>'status'<>'object-present'
  then raise exception 'Capacity was returned while the object still exists'; end if;
end $$;
reset role;
delete from storage.objects;
set role service_role;
do $$
declare file uuid:=(select attachment_id from public.workboard_attachments_v1 where state='deleting');
begin
  if public.workboard_remove_board_file_v1('board-a',file,'finish')->>'status'<>'ok'
     or public.workboard_remove_board_file_v1('board-a',file,'finish')->>'status'<>'ok'
  then raise exception 'Removal could not be finished or repeated'; end if;
  if (public.workboard_attachment_usage_v1('board-a','board_files','p_'||repeat('c',32),0)->>'globalBytes')::bigint<>16000000
  then raise exception 'Removal did not return capacity'; end if;
end $$;
SQL
echo 'MESSAGING_POSTGRES_CONCURRENT_BUDGET_AND_RECOVERY_OK'
# 閉じていても届くお知らせ：表に触れる役割、端末の上限、時刻の来た予定を1回だけ渡すこと。
"${db[@]}" <<'SQL'
do $$
declare role_name text;table_name text;
begin
  foreach role_name in array array['anon','authenticated'] loop
    foreach table_name in array array['workboard_push_keys_v1','workboard_push_devices_v1','workboard_push_jobs_v1','workboard_push_sent_v1'] loop
      if has_table_privilege(role_name,'public.'||table_name,'select,insert,update,delete') then raise exception '% can touch %',role_name,table_name; end if;
    end loop;
    if has_function_privilege(role_name,'public.workboard_push_claim_jobs_v1()','EXECUTE') then raise exception '% can claim jobs',role_name; end if;
  end loop;
end $$;
set role service_role;
insert into public.workboard_push_keys_v1(public_key,private_key) values(repeat('A',87),'{"d":"first"}');
insert into public.workboard_push_keys_v1(public_key,private_key) values(repeat('B',87),'{"d":"second"}') on conflict(singleton) do nothing;
do $$
declare result jsonb;i integer;soon bigint:=(extract(epoch from clock_timestamp())*1000)::bigint+60000;
begin
  if (select public_key from public.workboard_push_keys_v1)<>repeat('A',87) then raise exception 'push key replaced'; end if;
  for i in 1..10 loop
    result:=public.workboard_push_save_device_v1('room',lpad(to_hex(i),64,'0'),'uid','https://fcm.googleapis.com/x',repeat('A',87),repeat('B',22),540);
    if result->>'status'<>'ok' then raise exception 'device % refused',i; end if;
  end loop;
  if public.workboard_push_save_device_v1('room',repeat('f',64),'uid','https://fcm.googleapis.com/x',repeat('A',87),repeat('B',22),540)->>'status'<>'limit' then raise exception 'device limit'; end if;
  if public.workboard_push_save_device_v1('room',lpad('1',64,'0'),'uid','https://fcm.googleapis.com/y',repeat('A',87),repeat('B',22),0)->>'status'<>'ok' then raise exception 'device update'; end if;
  if public.workboard_push_save_device_v1('room',lpad('1',64,'0'),'other','https://fcm.googleapis.com/y',repeat('A',87),repeat('B',22),0)->>'status'<>'ok' then raise exception 'device owner'; end if;
  if (select uid from public.workboard_push_devices_v1 where device_id=lpad('1',64,'0'))<>'other' then raise exception 'device kept old owner'; end if;
  perform public.workboard_push_sync_jobs_v1('room',jsonb_build_array(
    jsonb_build_object('id','a','startAt','1','sendAt',soon),jsonb_build_object('id','a','startAt','1','sendAt',soon),
    jsonb_build_object('id','past','startAt','1','sendAt',soon-120000),jsonb_build_object('id','far','startAt','1','sendAt',soon+41::bigint*86400000)));
  if (select array_agg(item_id) from public.workboard_push_jobs_v1)<>array['a'] then raise exception 'jobs outside the window'; end if;
  if exists(select 1 from public.workboard_push_claim_jobs_v1()) then raise exception 'claimed early'; end if;
  if public.workboard_push_mark_v1('room','uid','k')->>'status'<>'ok' or public.workboard_push_mark_v1('room','uid','k')->>'status'<>'sent' then raise exception 'mark'; end if;
  delete from public.workboard_push_jobs_v1;
  insert into public.workboard_push_jobs_v1 select 'room','due'||n,'1',now()-interval '1 minute' from generate_series(1,40) as n;
  insert into public.workboard_push_jobs_v1 values('room','late','1',now()-interval '11 minutes');
end $$;
SQL
pids=()
for i in {1..8}; do "${db[@]}" -qAt -c "set role service_role; select item_id from public.workboard_push_claim_jobs_v1()" >"$folder/push-$i" & pids+=("$!"); done
for pid in "${pids[@]}"; do wait "$pid"; done
[[ "$(cat "$folder"/push-* | grep -c '^due')" == 40 && "$(cat "$folder"/push-* | sort -u | grep -c '^due')" == 40 ]]
if grep -q late "$folder"/push-*; then exit 1; fi
[[ "$("${db[@]}" -qAt -c 'select count(*) from public.workboard_push_jobs_v1')" == 0 ]]
# 管理者ボード：表に触れる役割と、解約した企業の行だけが消えること。
"${db[@]}" <<'SQL'
do $$
declare role_name text;table_name text;
begin
  foreach role_name in array array['anon','authenticated'] loop
    foreach table_name in array array['workboard_site_usage_v1','workboard_site_billing_v1','workboard_site_incidents_v1','workboard_jobs_v1','workboard_backups_v1'] loop
      if has_table_privilege(role_name,'public.'||table_name,'SELECT') then raise exception 'Unexpected grant on %',table_name; end if;
    end loop;
    if has_function_privilege(role_name,'public.workboard_site_forget_rooms_v1(text[])','EXECUTE') or has_function_privilege(role_name,'public.workboard_site_size_v1()','EXECUTE')
       or has_function_privilege(role_name,'public.workboard_site_forget_files_v1(uuid[])','EXECUTE')
       or has_function_privilege(role_name,'public.workboard_job_begin_v1(text,bigint)','EXECUTE') or has_function_privilege(role_name,'public.workboard_job_end_v1(text,boolean,text)','EXECUTE')
    then raise exception 'Unexpected client grant'; end if;
  end loop;
end $$;
truncate public.workboard_push_devices_v1,public.workboard_push_jobs_v1,public.workboard_push_sent_v1,public.workboard_attachments_v1;
set role service_role;
do $$
declare person text:='p_'||repeat('d',32);
begin
  for i in 1..2 loop
    perform public.workboard_reserve_attachment_v1('site-'||i,'board_files',person,0,'q_'||repeat(i::text,32),0,'a.pdf','application/pdf',1000);
    perform public.workboard_push_mark_v1('site-'||i,'uid','event');
  end loop;
  if (public.workboard_site_size_v1()->>'files')::bigint<>2000 or (public.workboard_site_size_v1()->>'database')::bigint<=0 then raise exception 'Unexpected size'; end if;
  perform public.workboard_site_forget_rooms_v1(array['site-1']);
  if exists(select from public.workboard_attachments_v1 where room_id='site-1') or not exists(select from public.workboard_attachments_v1 where room_id='site-2')
     or exists(select from public.workboard_push_sent_v1 where room_id='site-1') or not exists(select from public.workboard_push_sent_v1 where room_id='site-2')
  then raise exception 'Only the ended company may be forgotten'; end if;
  perform public.workboard_site_forget_files_v1(array['00000000-0000-4000-8000-0000000000ff'::uuid]);
  if not exists(select from public.workboard_attachments_v1 where room_id='site-2') then raise exception 'Only the given files may be forgotten'; end if;
  perform public.workboard_site_forget_files_v1(array(select attachment_id from public.workboard_attachments_v1 where room_id='site-2'));
  if exists(select from public.workboard_attachments_v1 where room_id='site-2') then raise exception 'The given files must be forgotten'; end if;
  -- 定期の作業は、同じ時間の枠で1回だけ。失敗しても、最後にうまくいった時刻は残る。
  if not public.workboard_job_begin_v1('tick',10) or public.workboard_job_begin_v1('tick',10) or public.workboard_job_begin_v1('tick',9) or not public.workboard_job_begin_v1('tick',11) then raise exception 'One run per slot'; end if;
  perform public.workboard_job_end_v1('backup',true,'ok');
  perform public.workboard_job_end_v1('backup',false,repeat('x',300));
  if not exists(select from public.workboard_jobs_v1 where job='backup' and ok_at is not null and char_length(note)=200) then raise exception 'The last success must stay'; end if;
end $$;
SQL
# 控えを取る呼び出しが重なっても、動くのは1つだけ。
for i in {1..8}; do "${db[@]}" -qAt -c "set role service_role; select public.workboard_job_begin_v1('push',100)" >"$folder/job-$i" & done; wait
[[ "$(cat "$folder"/job-* | grep -c '^t$')" == 1 ]]
# 1社が使い切っても、ほかの企業と全体の管理者は止まらない。1人・1社・全体のどこで止まっても、数だけが進むことはない。
"${db[@]}" -c 'truncate public.workboard_messaging_request_usage_v1,public.workboard_messaging_actor_request_usage_v2; update public.workboard_messaging_budget_policy_v1 set requests_per_day=7,requests_per_company_day=4,requests_per_person_day=3' >/dev/null
for i in {1..10}; do "${db[@]}" -qAt -c "set role service_role; select public.workboard_reserve_request_v3(1,'p_'||repeat('$((i%5))',32),'big')->>'status'" >"$folder/company-$i" & done; wait
[[ "$(cat "$folder"/company-* | grep -c '^ok$')" == 4 ]]
"${db[@]}" <<'SQL'
set role service_role;
do $$
declare
  person text:='p_'||repeat('d',32); seen jsonb;
begin
  if (select requests from public.workboard_messaging_request_usage_v1)<>4 or (select sum(requests) from public.workboard_messaging_actor_request_usage_v2)<>4 then raise exception 'A refused request must not be counted'; end if;
  for i in 1..3 loop if public.workboard_reserve_request_v3(1,person,'small')->>'status'<>'ok' then raise exception 'Another company must keep working'; end if; end loop;
  if public.workboard_reserve_request_v3(1,'p_'||repeat('e',32),'third')->>'status'<>'limit' then raise exception 'The shared budget still holds'; end if;
  if public.workboard_reserve_request_v3(1,'p_'||repeat('f',32),null)->>'status'<>'ok' then raise exception 'The operator must keep working'; end if;
  if public.workboard_reserve_request_v3(1,person,'')->>'status'<>'unavailable' then raise exception 'Unexpected company'; end if;
  -- 添付も、1社400MBまで。断った分は台帳に残さない。
  if public.workboard_reserve_attachment_v2('big','d-1','board_files',person,0,'q_'||repeat('a',32),0,'a.pdf','application/pdf',1000)->>'status'<>'ok' then raise exception 'Reservation expected'; end if;
  if not exists(select from public.workboard_attachments_v1 where room_id='d-1' and company_id='big') then raise exception 'The company must be kept'; end if;
  update public.workboard_attachments_v1 set declared_bytes=5000000 where company_id='big';
end $$;
reset role;
insert into public.workboard_attachments_v1(room_id,company_id,conversation_id,uploader_id,membership_joined_at,request_id,request_slot,filename,mime,declared_bytes,created_at,expires_at)
  select 'd-2','big','board_files','p_'||repeat('1',32),0,'q_'||lpad(to_hex(i),32,'0'),0,'a.pdf','application/pdf',5000000,now()-interval '3 days',now() from generate_series(1,79) i;
set role service_role;
do $$
declare
  person text:='p_'||repeat('e',32); other text:='p_'||repeat('f',32);
begin
  if public.workboard_company_attachment_bytes_v1('big')<>400000000 then raise exception 'Unexpected fixture'; end if;
  if public.workboard_reserve_attachment_v2('big','big','board_files',person,0,'q_'||repeat('b',32),0,'a.pdf','application/pdf',1)->>'status'<>'storage-limit' then raise exception 'One company must stop at its own limit'; end if;
  if exists(select from public.workboard_attachments_v1 where request_id='q_'||repeat('b',32)) then raise exception 'A refused file must not stay'; end if;
  if public.workboard_reserve_attachment_v2('small','small','board_files',other,0,'q_'||repeat('c',32),0,'a.pdf','application/pdf',2000)->>'status'<>'ok' then raise exception 'Another company must keep working'; end if;
  if (public.workboard_attachment_usage_v2('small','small','board_files',other,0)->>'globalBytes')::bigint<>2000 then raise exception 'Only the own company may be reported'; end if;
end $$;
SQL
echo 'SITE_POSTGRES_OK'
