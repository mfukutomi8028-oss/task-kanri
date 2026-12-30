import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');

test('authorization rules run independently and affect final regression gate', () => {
  const workflow = read('.github/workflows/regression-checks.yml');
  const jobStart = workflow.indexOf('\n  authorization:\n');
  const firebaseStart = workflow.indexOf('\n  firebase:\n', jobStart);
  const regressionStart = workflow.indexOf('\n  regression:\n', firebaseStart);
  assert.ok(jobStart > 0 && firebaseStart > jobStart && regressionStart > firebaseStart);
  const auth = workflow.slice(jobStart, firebaseStart);
  const fb = workflow.slice(firebaseStart, regressionStart);
  for (const name of ['test:messaging:rules']) {
    assert.match(auth, new RegExp('npm run ' + name.replaceAll(':', '\\:')));
    assert.doesNotMatch(fb, new RegExp('npm run ' + name.replaceAll(':', '\\:')));
  }
  assert.match(fb, /npm run test:firebase/);
  assert.match(workflow, /needs: \[scope, protocol, browser, authorization, firebase, messaging\]/);
  assert.match(auth, /needs: scope[\s\S]*if: \$\{\{ needs\.scope\.outputs\.authorization == 'true' \}\}/);
  assert.match(workflow, /AUTHORIZATION_RESULT: \$\{\{ needs\.authorization\.result \}\}/);
  assert.match(workflow, /if \[\[ "\$required" == true && "\$actual" != success \]\]/);
  assert.match(workflow, /if \[\[ "\$required" == false && "\$actual" != skipped \]\]/);
  assert.doesNotMatch(workflow, /firebase deploy|--project task-kanri-2ad16/);
});

test('本番の許可の設定は、書かれていない場所を断る', () => {
  const { rules } = JSON.parse(read('firebase-rules.json'));
  assert.equal(rules.rooms, undefined, '旧保存場所は既定の拒否に含める');
  assert.equal(rules['.read'], false);
  assert.equal(rules['.write'], false);
});
