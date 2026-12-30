import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { refusal } from './require-regression.mjs';

const pull = { number: 7, merged_at: '2026-12-30T00:00:00Z', head: { sha: 'a' } }, run = (conclusion, at = '2026-12-30T00:00:00Z', name = 'regression') => ({ name, conclusion, started_at: at });
test('検査に成功したプルリクエストだけを公開する', () => {
  assert.equal(refusal([pull], [run('success')]), '');
  assert.match(refusal([], [run('success')]), /プルリクエストを通っていない/);
  assert.match(refusal([{ ...pull, merged_at: null }], [run('success')]), /プルリクエストを通っていない/);
  assert.match(refusal([pull], []), /結果がありません/);
  assert.match(refusal([pull], [run('success', undefined, 'browser (1)')]), /結果がありません/);
  assert.match(refusal([pull], [run('failure')]), /成功していません/);
  assert.match(refusal([pull], [run(null)]), /実行中/);
});
test('やり直した検査は、新しいほうの結果で決める', () => {
  assert.equal(refusal([pull], [run('failure', '2026-12-30T00:00:00Z'), run('success', '2026-12-30T01:00:00Z')]), '');
  assert.match(refusal([pull], [run('success', '2026-12-30T00:00:00Z'), run('failure', '2026-12-30T01:00:00Z')]), /成功していません/);
});
test('公開の作業は、組み立てる前にこの確認を行う', () => {
  const workflow = readFileSync(new URL('../.github/workflows/pages.yml', import.meta.url), 'utf8');
  assert.ok(workflow.indexOf('node test-harness/require-regression.mjs') > 0 && workflow.indexOf('node test-harness/require-regression.mjs') < workflow.indexOf('Stage verified runtime artifact'));
  assert.match(workflow, /checks: read/);
});
