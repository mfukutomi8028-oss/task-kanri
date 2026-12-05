import test from 'node:test';
import assert from 'node:assert/strict';
const loaded=await import('../security/legacy-status-settings.mjs').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND'&&e.message.includes('legacy-status-settings.mjs'))return {};throw e;});
const plan=(meta,mapping)=>{assert.equal(typeof loaded.planLegacyStatusSettings,'function','missing UID status settings planner');return loaded.planLegacyStatusSettings(meta,mapping);};
const complete='\u5b8c\u4e86';
const mapping={Alice:'uidA',Bob:'uidB'};
const meta=()=>({users:['Alice','Bob'],statusesByUser:{Alice:['Waiting A',complete],Bob:['Waiting B',complete]},statuses:['Last writer',complete]});
test('exact distinct owners retain ordered lists in distinct UID candidates without assigning shared fallback',()=>{
 const source=meta(),before=structuredClone(source),result=plan(source,mapping);
 assert.deepEqual(result.byUid,{uidA:{ownerUid:'uidA',statuses:['Waiting A',complete]},uidB:{ownerUid:'uidB',statuses:['Waiting B',complete]}});
 assert.deepEqual(result.report,{result:'NO_GO',scope:'legacy-status-settings',settingsMapReviewed:true,configuredOwners:2,eligibleOwners:2,blockedOwners:0,legacyFallbackPresent:true,identityApprovalVerified:false,deviceReconciliationRequired:true});
 assert.deepEqual(source,before);result.byUid.uidA.statuses.reverse();assert.deepEqual(source,before);
 for(const secret of ['Alice','Bob','uidA','uidB','Waiting A','Last writer'])assert.equal(JSON.stringify(result.report).includes(secret),false);
});
test('global fallback and absent per-user settings never create a personal list',()=>{
 for(const source of [{users:['Alice','Bob'],statuses:['Last writer',complete]},{users:['Alice','Bob']}]){const r=plan(source,mapping);assert.deepEqual(r.byUid,{});assert.equal(r.report.configuredOwners,0);assert.equal(r.report.legacyFallbackPresent,Object.hasOwn(source,'statuses'));assert.equal(r.report.deviceReconciliationRequired,true);}
});
test('unmapped or noncanonical owner remains archived, unrelated verified owner can be planned',()=>{
 for(const key of ['Unknown','A lice','\uff21lice',' Alice ']){const s=meta();delete s.statusesByUser.Alice;s.statusesByUser[key]=['Unreviewed',complete];const r=plan(s,mapping);assert.deepEqual(r.byUid,{uidB:{ownerUid:'uidB',statuses:['Waiting B',complete]}});assert.equal(r.report.blockedOwners,1);assert.equal(r.report.settingsMapReviewed,false);}
});
test('duplicate roster and normalized owner collisions cannot bind that partition',()=>{
 for(const alias of ['Alice','A lice','\uff21lice']){const s=meta();s.users.push(alias);const ids=alias==='Alice'?mapping:{...mapping,[alias]:'uidOther'};const r=plan(s,ids);assert.deepEqual(r.byUid,{uidB:{ownerUid:'uidB',statuses:['Waiting B',complete]}});assert.equal(r.report.blockedOwners,1);}
 const key='ABCDEFGHIJKL',s={users:[key,key+'Z','Bob'],statusesByUser:{[key]:['Private',complete],Bob:['Waiting B',complete]}};
 const r=plan(s,{[key]:'uidA',[key+'Z']:'uidOther',Bob:'uidB'});assert.equal(Object.hasOwn(r.byUid,'uidA'),false);assert.equal(r.report.blockedOwners,1);
});
test('invalid lists are not repaired, merged or granted status authority',()=>{
 for(const bad of [[],['Pending'],[complete,complete],['A B','ab',complete],['\u5b8c \u4e86',complete],[' padded ',complete],['\uff21',complete],['A\nB',complete],['x'.repeat(21),complete],[1,complete],{'0':complete},[,'\u5b8c\u4e86'],['\ud800',complete],['A\u202eB',complete]]){const s=meta();s.statusesByUser.Alice=bad;const r=plan(s,mapping);assert.equal(Object.hasOwn(r.byUid,'uidA'),false,JSON.stringify(bad));assert.equal(r.report.blockedOwners,1);assert.equal(r.report.settingsMapReviewed,false);assert.deepEqual(r.byUid.uidB.statuses,['Waiting B',complete]);}
});
test('malformed maps and duplicate target UIDs never yield candidates',()=>{
 for(const s of [{statusesByUser:null},{statusesByUser:[]},{statusesByUser:'invalid'},{users:'invalid',statusesByUser:{Alice:[complete]}}]){const r=plan(s,mapping);assert.deepEqual(r.byUid,{});assert.equal(r.report.settingsMapReviewed,false);}
 for(const ids of [{Alice:'uidA',Bob:'uidA'},{Alice:'../wrong',Bob:'uidB'},null]){const r=plan(meta(),ids);assert.deepEqual(r.byUid,{});assert.equal(r.report.settingsMapReviewed,false);}
});
test('prototype-like owner or UID keys cannot create a candidate',()=>{
 const s={users:['constructor','Bob'],statusesByUser:JSON.parse('{"constructor":["\u5b8c\u4e86"],"Bob":["\u5b8c\u4e86"]}')};
 const r=plan(s,{constructor:'uidA',Bob:'uidB'});assert.deepEqual(r.byUid,{uidB:{ownerUid:'uidB',statuses:[complete]}});assert.equal(r.report.blockedOwners,1);
});
