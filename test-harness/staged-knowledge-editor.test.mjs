import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const module=await import('./staged-auth-ui-v580/formal-knowledge-editor.mjs').catch(error=>{if(error.code==='ERR_MODULE_NOT_FOUND'&&error.message.includes('formal-knowledge-editor.mjs'))return {};throw error;});
const {knowledgeEditorDraft,prepareKnowledgeSubmission,knowledgeEditorOutcome}=module;
const taskKey='formalTask_'+'a'.repeat(64),scope={uid:'alice',roomId:'room-a',role:'editor',displayName:'Alice',canWriteShared:true};
const knowledgeId='formalKnowledge_'+createHash('sha256').update(JSON.stringify(['knowledge-create-key-v1',scope.roomId,scope.uid,'createA'])).digest('hex');
const values={title:'Guide',summary:'Summary',symptom:'Issue',action:'Fix',checkpoint:'Check'};
const unlinked={taskKey,taskRevision:1,knowledge:null,actions:['create']};
const linked={taskKey,taskRevision:2,knowledge:{id:knowledgeId,revision:1,values},actions:['edit','unlink']};
function draft(detail){assert.equal(typeof knowledgeEditorDraft,'function','knowledge editor draft missing');return knowledgeEditorDraft(detail);}
function prepare(detail,action,requestId,input){assert.equal(typeof prepareKnowledgeSubmission,'function','knowledge submission missing');return prepareKnowledgeSubmission(detail,action,requestId,input);}
function outcome(intent,result,retrying=false){assert.equal(typeof knowledgeEditorOutcome,'function','knowledge outcome missing');return knowledgeEditorOutcome(scope,intent,result,retrying);}
test('new draft is empty and existing content is copied independently',()=>{
 assert.deepEqual(draft(unlinked),{title:'',summary:'',symptom:'',action:'',checkpoint:''});
 const d=draft(linked);d.action='Changed';assert.equal(linked.knowledge.values.action,'Fix');assert.deepEqual(d,{...values,action:'Changed'});
});
test('create and edit prepare exact immutable commands without modifying the selected detail',()=>{
 const d=draft(unlinked);Object.assign(d,values);
 const c=prepare(unlinked,'create','createA',d);assert.deepEqual(c,{status:'ready',intent:{kind:'create',requestId:'createA',taskKey,expectedTaskRevision:1,values}});
 d.title='Later';assert.equal(c.intent.values.title,'Guide');assert.throws(()=>{c.intent.values.action='Later';},TypeError);
 const e=prepare(linked,'edit','editA',{...values,action:'Changed'});
 assert.deepEqual(e,{status:'ready',intent:{kind:'edit',requestId:'editA',taskKey,expectedTaskRevision:2,knowledgeId,expectedKnowledgeRevision:1,values:{...values,action:'Changed'}}});
 assert.equal(linked.knowledge.values.action,'Fix');
});
test('unlink prepares only the exact linked target and no draft body',()=>{
 const result=prepare(linked,'unlink','unlinkA',{...values,action:'Unsaved draft'});
 assert.deepEqual(result,{status:'ready',intent:{kind:'unlink',requestId:'unlinkA',taskKey,expectedTaskRevision:2,knowledgeId,expectedKnowledgeRevision:1}});
 assert.throws(()=>{result.intent.requestId='other';},TypeError);
});
test('submission rejects unsupported action, no-op, forged or invalid fields, and bad operation IDs',()=>{
 assert.equal(prepare(linked,'create','x',values).status,'unavailable');assert.equal(prepare(unlinked,'unlink','x',values).status,'unavailable');
 assert.equal(prepare({...linked,actions:['unlink']},'edit','x',{...values,title:'Changed'}).status,'unavailable');
 assert.equal(prepare(linked,'edit','x',values).status,'unchanged');
 for(const v of [{...values,title:''},{...values,title:' Guide'},{...values,summary:'x'.repeat(2001)},{...values,checkpoint:'x'.repeat(8193)},{...values,author:'Forged'}])assert.equal(prepare(unlinked,'create','x',v).status,'invalid');
 assert.equal(prepare(unlinked,'create','bad id',values).status,'invalid');
});
test('only exact durable acknowledgments complete the editor and wrong revisions stay uncertain',async()=>{
 const intent=prepare(unlinked,'create','createA',values).intent;
 const ack={status:'applied',taskKey,taskRevision:2,knowledgeId,knowledgeRevision:1};
 assert.equal(await outcome(intent,ack),'confirmed');assert.equal(await outcome(intent,{...ack,status:'already-applied'},true),'confirmed');
 for(const r of [{...ack,knowledgeId:'formalKnowledge_'+'f'.repeat(64)},{...ack,taskRevision:3},{...ack,private:'secret'},{...ack,knowledgeRevision:2},null])assert.equal(await outcome(intent,r),'uncertain');
});
test('definitive first-attempt denial is not mistaken for confirmation or retry success',async()=>{
 const intent=prepare(linked,'unlink','unlinkA',values).intent;
 assert.equal(await outcome(intent,{status:'conflict'}),'conflict');assert.equal(await outcome(intent,{status:'invalid-request'}),'invalid');
 for(const status of ['forbidden','unauthenticated'])assert.equal(await outcome(intent,{status},true),'authority-lost');
 assert.equal(await outcome(intent,{status:'conflict'},true),'uncertain');assert.equal(await outcome(intent,{status:'invalid-request'},true),'uncertain');
 assert.equal(await outcome(intent,{status:'indeterminate',retrySameRequestId:true}),'uncertain');
});
