-- 毎日0時から5時50分（日本時間）まで、10分ごとに workboard-site を呼び、控えを少しずつ取る。取り終えた後の呼び出しは何もしない。
-- workboard-ops-v1.sql と関数の配置が済んでから適用する。
select cron.schedule('workboard-backup-v1','*/10 15-20 * * *',$job$
  select net.http_post(
    url:='https://aocorhluftiqcygqxdeu.supabase.co/functions/v1/workboard-site',
    headers:='{"Content-Type":"application/json"}'::jsonb,
    body:='{"action":"tick"}'::jsonb,
    timeout_milliseconds:=60000)
$job$);
