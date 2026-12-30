// 公開の前に、取り込んだプルリクエストの先頭で regression（画面・ログイン方式・会話の検査のまとめ）が成功しているかを確かめる。
// main へ直接入れた変更には検査の結果が無いので、公開しない。読むだけで、何も変えない。
import { pathToFileURL } from 'node:url';

/** 公開してよければ空文字、だめなら理由。 */
export function refusal(pulls, runs) {
  const pull = pulls.find(item => item.merged_at);
  if (!pull) return 'プルリクエストを通っていない変更です。';
  const checks = runs.filter(run => run.name === 'regression').sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at));
  if (!checks.length) return `検査の結果がありません（#${pull.number}）。`;
  return checks[0].conclusion === 'success' ? '' : `検査が成功していません（#${pull.number}：${checks[0].conclusion || '実行中'}）。`;
}

async function main({ GITHUB_REPOSITORY: repository, GITHUB_SHA: sha, GH_TOKEN: token, GITHUB_API_URL: api = 'https://api.github.com' }) {
  const read = async path => {
    const response = await fetch(`${api}/repos/${repository}/${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' } });
    if (!response.ok) throw new Error(`GitHub から読めませんでした（${response.status}）。`);
    return response.json();
  };
  const pulls = await read(`commits/${sha}/pulls`), pull = pulls.find(item => item.merged_at);
  const reason = refusal(pulls, pull ? (await read(`commits/${pull.head.sha}/check-runs?check_name=regression&per_page=100`)).check_runs : []);
  if (reason) throw new Error(`公開しません。${reason}急いで戻すときは、Actions の画面から手動で動かしてください。`);
  console.log(`検査の成功を確かめました（#${pull.number}）。`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.env).catch(error => { console.error(`::error::${error.message}`); process.exitCode = 1; });
