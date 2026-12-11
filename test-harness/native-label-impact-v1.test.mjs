import test from 'node:test';
import assert from 'node:assert/strict';
import * as impact from '../security/native-label-impact-v1.mjs';
const room={tasks:{t1:{category:'Web/HP',status:'Hold',assignee:'Alice',createdBy:'Bob'},t2:{category:'web/hp',status:'Done',assignee:'Bob',updatedBy:'Alice'},t3:{category:'PC',status:'Hold',assignee:'Alice',description:'Web/HP Bob'}},schedules:{s1:{category:'Web/HP',assignee:'Alice'}},knowledge:{k1:{author:'Alice'}},meta:{sharedV1:{taskTemplates:{t_a:{category:'Web/HP'},t_b:{category:'PC'}}}}};
const memberships={a:{displayName:'Alice',approved:true},b:{displayName:'Bob',approved:false}};
const privateRecords={a:{statusSettings:{statuses:['Hold','Done']},todos:{t1:{owner:'Alice'}}},b:{statusSettings:{statuses:['Hold','Open']}}};
const run=(kind,label)=>impact.inspectNativeLabelImpact({room,memberships,privateRecords,kind,label});
test('category inventory includes tasks, schedules, templates and normalized near-matches without reading text bodies',()=>{
  const result=run('category','Web/HP');assert.deepEqual(result.references,{tasks:1,schedules:1,templates:1});assert.deepEqual(result.normalizedVariants,{tasks:1,schedules:0,templates:0});assert.equal(result.writeAuthorized,false);assert.equal(result.complete,false);
});
test('status inventory includes all supplied private settings and shared tasks',()=>{
  const result=run('status','Hold');assert.deepEqual(result.references,{tasks:2,privateStatusLists:2});assert.equal(result.writeAuthorized,false);assert.equal(result.complete,false);
});
test('roster inventory distinguishes approved accounts from historical task and other author references',()=>{
  const result=run('user','Alice');assert.deepEqual(result.references,{approvedMemberships:1,inactiveMemberships:0,taskAssignees:2,taskAuthors:1,scheduleAssignees:1,scheduleAuthors:0,knowledgeAuthors:1,privateTodoOwners:1});assert.equal(result.writeAuthorized,false);assert.equal(result.complete,false);
});
test('legacy template arrays can be audited and missing snapshots are explicit',()=>{
  const result=impact.inspectNativeLabelImpact({room:{meta:{taskTemplates:[{category:'Web/HP'}]}},kind:'category',label:'Web/HP'});assert.equal(result.references.templates,1);assert.ok(result.missingSources.includes('memberships'));assert.ok(result.missingSources.includes('privateRecords'));assert.equal(result.writeAuthorized,false);
});
