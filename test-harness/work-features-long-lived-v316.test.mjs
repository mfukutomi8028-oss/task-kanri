import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const workFeatures = readFileSync('work-features-v167.js', 'utf8');
const manifest = readFileSync('release-manifest.js', 'utf8');
const responsibilities = JSON.parse(readFileSync('patch-responsibilities.json', 'utf8'));
const audit = readFileSync('docs/HISTORICAL_LONG_LIVED_OWNER_AUDITS_V514.md', 'utf8');
const browser = readFileSync('tests/work-features-long-lived-v316.spec.mjs', 'utf8');
const release = Number(manifest.match(/version:\s*["'](\d+)["']/)?.[1] || 0);

test('Ver.316 audit remains valid after later product releases', () => {
  assert.ok(release >= 278);
  assert.equal(String(responsibilities.baselineRelease), String(release));
  assert.match(audit, /Product runtime is not changed in this audit/);
});

test('Ver.316 task-dialog observer is already scoped to the canonical open attribute', () => {
  assert.match(workFeatures, /featureState\.taskDialogObserver = new MutationObserver\(\(\) => \{/);
  assert.match(workFeatures, /if \(dialog\.open \|\| dialog\.hasAttribute\('open'\)\) populateStartDateFromCurrentTask\(\)/);
  assert.match(workFeatures, /featureState\.taskDialogObserver\.observe\(dialog, \{ attributes: true, attributeFilter: \['open'\] \}\)/);
  assert.doesNotMatch(workFeatures, /taskDialogObserver\.observe\([^\n]+childList/);
  assert.doesNotMatch(workFeatures, /taskDialogObserver\.observe\([^\n]+subtree/);
});

test('Ver.316 date-boundary owner is a single recursive one-shot timeout, not polling', () => {
  assert.match(workFeatures, /function scheduleDateBoundaryRefresh\(\) \{/);
  assert.match(workFeatures, /clearTimeout\(featureState\.midnightTimer\)/);
  assert.match(workFeatures, /new Date\(now\.getFullYear\(\), now\.getMonth\(\), now\.getDate\(\) \+ 1, 0, 0, 2, 0\)/);
  assert.match(workFeatures, /featureState\.midnightTimer = setTimeout\(\(\) => \{\s*applyFutureTaskUi\(\);\s*scheduleDateBoundaryRefresh\(\);/s);
  assert.doesNotMatch(workFeatures, /setInterval\(/);
});

test('Ver.316 browser audit measures both long-lived owners without productizing a candidate', () => {
  assert.match(browser, /suppressDialogPopulate/);
  assert.match(browser, /dialogCallbacks/);
  assert.match(browser, /runMidnight/);
  assert.match(browser, /midnightSchedules/);
  assert.match(browser, /future-task-v167-hidden/);
  assert.doesNotMatch(browser, /route\.fulfill\([^)]*work-features-v167\.js[^)]*candidate/s);
});

test('Ver.316 evidence remains recorded while later cleanup priorities advance independently', () => {
  const workGroup = responsibilities.groups?.find(group => group.id === 'work-memo-and-reserved');
  assert.ok(workGroup);
  assert.match(workGroup.reason || '', /Ver\.314監査/);
  assert.match(workGroup.reason || '', /Ver\.315製品/);
  const next = responsibilities.priorityCandidates?.[0];
  assert.ok(next);
  assert.doesNotMatch(next.goal || '', /Ver\.316監査/);
  assert.ok(Number(String(next.goal || '').match(/Ver\.(\d+)/)?.[1] || 0) > 316);
});

// Exercise the actual route instrumentation and product frame owner, not a copy
// of their suppression logic. No browser, Firebase, or business data is involved.
async function coreIsolationFixtureV371() {
  let instrumented = '';
  const loader = { test() {}, expect: value => ({ toBe: expected => assert.equal(value, expected) }) };
  runInNewContext(browser.replace(/^import .*\n/, ''), loader);
  await loader.installAudit({
    addInitScript: async () => {},
    route: async (pattern, handler) => {
      if (!String(pattern).includes('work-features-v167')) return;
      await handler({
        fetch: async () => ({ text: async () => workFeatures }),
        fulfill: async ({ body }) => { instrumented = body; }
      });
    }
  });
  const start = instrumented.indexOf('  function observeCoreDom() {');
  const end = instrumented.indexOf('  function showFeatureMessage(');
  assert.ok(start >= 0 && end > start, 'product observer/clock source boundaries must exist');
  const audit = {
    today: '2026-10-01', suppressCoreReconcile: false,
    coreCallbacks: 0, coreMutationTargets: [], applyCalls: 0,
    midnightSchedules: 0, midnightFires: 0
  };
  const main = { id: 'mainContent', addEventListener() {} };
  const frames = [];
  let hidden = true;
  const context = {
    window: { __WB_WORK_LONG_LIVED_V316__: audit },
    featureState: {},
    document: { getElementById: id => id === 'mainContent' ? main : null },
    MutationObserver: class {
      constructor(callback) { this.callback = callback; }
      observe() {}
      disconnect() {}
    },
    requestAnimationFrame: callback => { frames.push(callback); return frames.length; },
    clearTimeout() {}, setTimeout: () => 1,
    createMemoNav() {}, ensureMemoView() {}, ensureStartDateField() {}, bindCoreNavigationExit() {},
    applyFutureTaskUi() { audit.applyCalls++; hidden = audit.today < '2026-10-02'; }
  };
  runInNewContext(instrumented.slice(start, end) + '\nobserveCoreDom(); scheduleDateBoundaryRefresh();', context);
  return {
    audit, context, hidden: () => hidden,
    mutate: () => context.featureState.domObserver.callback([{ target: main }]),
    frame: () => { for (const callback of frames.splice(0)) callback(0); }
  };
}

test('Ver.371 recovery reproduces a prequeued core frame escaping the old observer-only gate', async () => {
  const fixture = await coreIsolationFixtureV371();
  fixture.mutate(); // Queue a real product reconciliation before suppression.
  fixture.audit.suppressCoreReconcile = true;
  const baseline = fixture.audit.applyCalls;
  fixture.audit.today = '2026-10-02';
  fixture.mutate(); // Suppressed, but it cannot cancel the earlier frame.
  fixture.frame();
  assert.equal(fixture.audit.applyCalls, baseline + 1);
  assert.equal(fixture.hidden(), false);
  assert.equal(fixture.audit.midnightFires, 0);
});

test('Ver.371 recovery drains pending frames before the baseline and retains the one-shot clock proof', async () => {
  const callback = browser.match(/const isolatedApplyCount = await page\.evaluate\((async \(\) => \{[\s\S]*?\n  \})\);/)?.[1];
  assert.ok(callback, 'browser isolation must establish and return its baseline atomically');
  for (const prequeued of [false, true]) {
    const fixture = await coreIsolationFixtureV371();
    if (prequeued) fixture.mutate();
    const isolated = runInNewContext(`(${callback})()`, fixture.context);
    assert.equal(fixture.audit.suppressCoreReconcile, true);
    fixture.frame();
    const baseline = await isolated;
    assert.equal(baseline, prequeued ? 1 : 0);
    assert.equal(fixture.hidden(), true);
    fixture.audit.today = '2026-10-02';
    fixture.mutate();
    fixture.frame();
    assert.ok(fixture.audit.coreCallbacks > 0);
    assert.equal(fixture.audit.applyCalls, baseline);
    assert.equal(fixture.hidden(), true);
    assert.equal(fixture.audit.midnightFires, 0);
    fixture.audit.runMidnight();
    assert.equal(fixture.audit.applyCalls, baseline + 1);
    assert.equal(fixture.audit.midnightFires, 1);
    assert.equal(fixture.audit.midnightSchedules, 2);
    assert.equal(fixture.hidden(), false);
  }
});

// Ver.518: unchanged former work-features-observer-boundary-v315.test.mjs tests retained alongside their active owner.
{
const workFeatures = readFileSync('work-features-v167.js', 'utf8');
const manifest = readFileSync('release-manifest.js', 'utf8');
const responsibilities = JSON.parse(readFileSync('patch-responsibilities.json', 'utf8'));
const product = readFileSync('WORK_FEATURES_OBSERVER_BOUNDARY_PRODUCT_V315.md', 'utf8');
const browser = readFileSync('tests/work-features-observer-boundary-v315.spec.mjs', 'utf8');
const release = Number(manifest.match(/version:\s*["'](\d+)["']/)?.[1] || 0);

test('Ver.315 product remains active after later releases', () => {
  assert.ok(release >= 278);
  assert.equal(String(responsibilities.baselineRelease), String(release));
  assert.match(workFeatures, /\/\/ Ver\.315: memo-owned render mutations do not require core reconciliation\./);
  assert.match(product, /Release and responsibility baseline advance from 277 to 278/);
});

test('Ver.315 product keeps scoped observer roots and skips memo-owned-only mutation batches', () => {
  assert.match(workFeatures, /const roots = \[main, detail\]\.filter\(Boolean\)/);
  assert.match(workFeatures, /featureState\.domObserver = new MutationObserver\(mutations => \{/);
  assert.match(workFeatures, /const memoRoot = document\.getElementById\('workMemoViewV167'\)/);
  assert.match(workFeatures, /mutations\.length && mutations\.every\(mutation => mutation\.target === memoRoot \|\| memoRoot\.contains\(mutation\.target\)\)/);
  assert.match(workFeatures, /roots\.forEach\(root => featureState\.domObserver\.observe\(root, \{ childList: true, subtree: true \}\)\)/);
});

test('Ver.315/549 preserves persistence and cleanup boundaries under current shared writers', () => {
  const startWriter = readFileSync('workspace-start-date-v548.js', 'utf8');
  const memoWriter = readFileSync('workspace-memo-v539.js', 'utf8');
  assert.match(workFeatures, /roomsV2\/\$\{featureState\.roomId\}\/shared\/businessMemos/);
  assert.match(workFeatures, /roomsV2\/\$\{featureState\.roomId\}\/shared\/taskStarts/);
  assert.match(workFeatures, /WorkBoardStartDatePersistenceV548\.create\(/);
  assert.match(workFeatures, /return startDateRepository\.cleanupOrphans\(\)/);
  assert.match(startWriter, /runTransaction\(ref\(state\.db,/);
  assert.match(startWriter, /runTransaction\(startRef, current =>/);
  assert.match(startWriter, /const taskRecheck = await get\(taskRef\)/);
  assert.match(memoWriter, /runTransaction\(ref\(state\.db,/);
  assert.match(workFeatures, /cleanupOrphanStarts/);
  assert.match(product, /Firebase paths, memo and start-date transactions, canonical task persistence, and orphan cleanup are unchanged/);
});

test('Ver.315 browser regression measures product runtime rather than a semantic candidate injection', () => {
  assert.match(browser, /__WB_WORK_OBSERVER_V315_RUNS__/);
  assert.match(browser, /workMemoViewV167/);
  assert.match(browser, /mainContent/);
  assert.match(browser, /detailBody/);
  assert.match(browser, /taskStartDateV167/);
  assert.doesNotMatch(browser, /candidate\s*=/);
  assert.doesNotMatch(browser, /observerHead\s*=\s*candidate/);
});
}
