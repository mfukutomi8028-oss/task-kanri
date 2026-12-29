-- workboard-site-v1.sql が適用済みであること。
-- 月末の人数に、契約しているプランの名前も残す。
alter table public.workboard_site_billing_v1 add column plan text not null default '' check(char_length(plan)<=20);

-- 会話の保存期間を過ぎたメッセージに付いていた添付の行を消す。中身は、先に保存場所から消しておく。
create function public.workboard_site_forget_files_v1(p_ids uuid[])
returns jsonb language plpgsql volatile security definer set search_path='' as $$
begin
  if p_ids is null or cardinality(p_ids) not between 1 and 1000 or array_position(p_ids,null) is not null then raise exception 'Invalid files'; end if;
  delete from public.workboard_attachments_v1 where attachment_id=any(p_ids);
  return jsonb_build_object('status','ok');
end;$$;
revoke all on function public.workboard_site_forget_files_v1(uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.workboard_site_forget_files_v1(uuid[]) to service_role;
