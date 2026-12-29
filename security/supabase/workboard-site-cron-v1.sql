-- 毎日23時50分と6時50分（日本時間）に workboard-site を呼び、無料枠の残りと人数を記録し、予約した異動を入れ替える。朝の分は、夜に失敗したときのやり直しを兼ねる。
-- 呼び出しに秘密の値は要らない。測って残すだけで何も返さず、6時間以内に続けて呼ばれても測り直さない。
-- workboard-site-v1.sql と関数の配置が済んでから適用する。pg_cron と pg_net は workboard-push-cron-v1.sql で入れてある。
select cron.schedule('workboard-site-v1','50 14,21 * * *',$job$
  select net.http_post(
    url:='https://aocorhluftiqcygqxdeu.supabase.co/functions/v1/workboard-site',
    headers:='{"Content-Type":"application/json"}'::jsonb,
    body:='{"action":"tick"}'::jsonb,
    timeout_milliseconds:=60000)
$job$);
