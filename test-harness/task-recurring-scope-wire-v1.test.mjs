import test from 'node:test';
import assert from 'node:assert/strict';
const mod=await import('../security/task-recurring-scope-wire-v1.mjs').catch(e=>{if(e.code!=='ERR_MODULE_NOT_FOUND'||!e.message.includes('task-recurring-scope-wire-v1.mjs'))throw e;return {};});
const review=(intent,value)=>mod.projectRecurringScopeReviewV1?.(intent,value);
const validate=(intent,value)=>mod.validRecurringScopeReviewV1?.(intent,value);
const query=(intent)=>mod.validRecurringScopeIntentV1?.(intent,false);
const write=(intent)=>mod.validRecurringScopeIntentV1?.(intent,true);
const prepare=(intent,value)=>mod.prepareRecurringScopeWriteV1?.(intent,value);
const base={kind:'recurring-delete',taskKey:'task-b',expectedRevision:2,requestId:'delete-a',scope:'one'};
const a={id:'task-a',title:'First',revision:3},b={id:'task-b',title:'Selected',revision:2},c={id:'task-c',title:'Next',revision:1};
const confirmation='a'.repeat(64);
const raw={status:'ready',scope:'one',targets:[b],mode:'middle',canApply:true,continuationMode:'keep-existing',continuationDate:'',survivorCount:2,startCount:0,scheduleCount:0,otherReferenceCount:0,confirmation,survivorProofReady:true};
const repeat={method:'monthlyDay',rule:{anchorDate:'2027-01-01',interval:1,weekdays:[5],nth:'1',weekday:5,monthDay:25,endMode:'count',count:4,endDate:'',selectedDates:[]}};
const rule={kind:'recurring-rule-update',taskKey:'task-c',expectedRevision:1,requestId:'rule-a',repeat};
test('delete review and write accept only the requested scope and server reviewed mode',()=>{
  assert.equal(query(base),true);assert.equal(write(base),false);assert.equal(query({...base,confirmation}),false);
  assert.equal(write({...base,mode:'middle',confirmation}),true);
  for(const mode of ['stop','__proto__','unknown'])assert.equal(write({...base,mode,confirmation}),false);
  assert.equal(write({...base,scope:'all',mode:'whole',confirmation}),true);
});
test('commands reject authority fields, malformed keys and non-positive revisions',()=>{
  for(const v of [{...base,uid:'alice'},{...base,mode:'middle'},{...base,taskKey:'../bad'},{...base,expectedRevision:0},{...base,requestId:'constructor'},{...base,expectedRevision:Number.MAX_SAFE_INTEGER-1}])assert.equal(query(v),false);
});
test('review exposes only exact reviewed targets and continuation information',()=>{
  const expected={status:'ready',scope:'one',targets:[b],mode:'middle',canApply:true,continuationMode:'keep-existing',continuationDate:'',survivorCount:2,startCount:0,confirmation};
  const value=review(base,raw);assert.deepEqual(value,expected);assert.equal(validate(base,value),true);assert.equal(validate(base,{...value,privateMemo:'secret'}),false);
  assert.deepEqual(prepare(base,value),{...base,mode:'middle',confirmation});
});
test('blocked, stale or contradictory deletion previews never expose a confirmation',()=>{
  for(const value of [{...raw,canApply:false},{...raw,targets:[a]},{...raw,targets:[b,b]},{...raw,targets:[{...b,revision:1}]},{...raw,scope:'all'},{...raw,mode:'stop'},{...raw,otherReferenceCount:1},{...raw,scheduleCount:1},{...raw,continuationDate:'2027-01-25'},{...raw,survivorCount:0}])assert.deepEqual(review(base,value),{status:'unreviewed'});
  assert.deepEqual(review(base,{status:'forbidden'}),{status:'forbidden'});assert.deepEqual(review(base,{status:'conflict'}),{status:'conflict'});
});
test('whole-series and suffix confirmation cannot omit or misidentify the selected occurrence',()=>{
  const all={...base,scope:'all'},whole={...raw,scope:'all',targets:[a,b,c],mode:'whole',continuationMode:'stop',survivorCount:0,startCount:1};
  assert.equal(review(all,whole).mode,'whole');assert.deepEqual(review(all,{...whole,targets:[a,c]}),{status:'unreviewed'});
  const following={...base,scope:'following'},stop={...raw,scope:'following',targets:[b,c],mode:'stop',continuationMode:'stop',survivorCount:1};
  assert.equal(review(following,stop).mode,'stop');assert.deepEqual(review(following,{...stop,targets:[c,b]}),{status:'unreviewed'});
});
test('replacement and repeated middle removal retain exact reviewed effects',()=>{
  const tail={...raw,mode:'tail',continuationMode:'replace-tail',continuationDate:'2027-02-25'};
  assert.equal(review(base,tail).continuationDate,'2027-02-25');assert.deepEqual(review(base,{...tail,continuationDate:'2027-02-30'}),{status:'unreviewed'});
  const repeated={status:'ready',scope:'one',targets:[b],mode:'repeated-middle',canApply:true,continuationMode:'keep-existing',survivorCount:2,confirmation};
  assert.equal(review(base,repeated).continuationDate,'');assert.equal(review(base,repeated).startCount,0);
});
test('condition review binds the current tail and preserves the proposed rule',()=>{
  const value={status:'ready',changeKind:'termination',affected:[a,b,c],nextDate:'2027-03-25',confirmation};
  assert.equal(query(rule),true);assert.equal(query({...rule,repeat:{...repeat,rule:{...repeat.rule,count:0}}}),false);
  assert.deepEqual(review(rule,value),value);assert.equal(validate(rule,value),true);assert.deepEqual(prepare(rule,value),{...rule,confirmation});
  assert.deepEqual(review(rule,{...value,affected:[c,b]}),{status:'unreviewed'});assert.deepEqual(review(rule,{...value,changeKind:'cadence'}),{status:'unreviewed'});
  assert.equal(write({...rule,confirmation,mode:'whole'}),false);assert.equal(prepare(rule,{...value,nextDate:'not a date'}),null);
});
