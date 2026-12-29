-- 1分ごとに、時刻の来た予定があるときだけ workboard-push を呼ぶ。無い分は呼ばないので、無料枠の実行回数を使わない。
-- 期限のお知らせは時刻が人によって違うので、受け取る端末があるときだけ、5分ごとにも呼ぶ（board-push.mjs の DUE_EVERY と同じ間隔）。
-- 呼び出しに秘密の値は要らない。「時刻の来たものを送る」以外は何もせず、何も返さないため、他人が呼んでも結果は同じ。
-- workboard-push-v1.sql と関数の配置が済んでから適用する。
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('workboard-push-v1','* * * * *',$job$
  select net.http_post(
    url:='https://aocorhluftiqcygqxdeu.supabase.co/functions/v1/workboard-push',
    headers:='{"Content-Type":"application/json"}'::jsonb,
    body:='{"action":"tick"}'::jsonb,
    timeout_milliseconds:=20000)
  where exists(select 1 from public.workboard_push_jobs_v1 where send_at<=now())
    or (extract(minute from now())::int%5=0 and exists(select 1 from public.workboard_push_devices_v1))
$job$);
-- cron の実行記録は残り続けるので、毎日1回、7日より古いものを消す。
select cron.schedule('workboard-push-log-v1','17 18 * * *',$job$delete from cron.job_run_details where end_time<now()-interval '7 days'$job$);
