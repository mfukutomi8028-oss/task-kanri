import test from 'node:test';
import assert from 'node:assert/strict';
const api=await import('./staged-auth-ui-v580/formal-status-settings-editor.mjs').catch(error=>{if(error.code==='ERR_MODULE_NOT_FOUND'&&error.message.includes('formal-status-settings-editor.mjs'))return {};throw error;});
const done='\u5b8c\u4e86',base=['Waiting A','Review A',done],alice={status:'bound',uid:'alice',roomId:'room-a',role:'editor',displayName:'Member',canWriteShared:true},bob={...alice,uid:'bob',role:'viewer',canWriteShared:false};
function fixture(){
 assert.equal(typeof api.createFormalStatusSettingsEditor,'function','missing settings editor');
 const views=[],commands=[];let reloads=0,ids=0,hold=null,reply=command=>({status:'applied',requestId:command.requestId});
 const editor=api.createFormalStatusSettingsEditor({publish:view=>views.push(structuredClone(view)),makeRequestId:()=>`op-${++ids}`,reload:()=>{reloads++;},writeStatusSettings:async(scope,command,current)=>{assert.equal(current(),true);commands.push({uid:scope.uid,command:structuredClone(command)});const pending=hold;if(pending)await pending.promise;return reply(command);}});
 editor.setScope(alice);editor.setRead({status:'ready',statuses:base});
 return {editor,last:()=>views.at(-1),commands,reloads:()=>reloads,reply:value=>{reply=()=>value;},success:()=>{reply=command=>({status:'applied',requestId:command.requestId});},pause:()=>{let release;const promise=new Promise(r=>release=r);hold={promise};return ()=>{hold=null;release();};}};
}
test('adding a canonical label sends exact baseline and waits for verified readback',async()=>{
 const f=fixture(),e=f.editor;e.setDraft('New label');assert.equal(f.last().canAdd,true);await e.add();
 assert.deepEqual(f.commands,[{uid:'alice',command:{kind:'add',requestId:'op-1',baseline:base,status:'New label'}}]);assert.equal(f.reloads(),1);assert.equal(f.last().phase,'confirmed');assert.deepEqual(f.last().options,[]);assert.equal(f.last().canAdd,false);
 e.setRead({status:'ready',statuses:[...base,'New label']});assert.deepEqual(f.last().options,[...base,'New label']);assert.equal(f.last().draft,'');
});
test('reorder sends exact permutation including completion without changing names',async()=>{
 const f=fixture(),e=f.editor;e.select('Review A');assert.equal(f.last().canUp,true);await e.move('up');
 assert.deepEqual(f.commands[0],{uid:'alice',command:{kind:'reorder',requestId:'op-1',baseline:base,statuses:['Review A','Waiting A',done]}});assert.deepEqual(base,['Waiting A','Review A',done]);
 e.setRead({status:'ready',statuses:['Review A','Waiting A',done]});assert.equal(f.last().selected,'Review A');assert.equal(f.last().canUp,false);
});
test('invalid, duplicate, built-in and missing-list edits cannot send commands',async()=>{
 const f=fixture(),e=f.editor;for(const name of ['',' waiting','waiting a',done,'\u5b8c \u4e86','x'.repeat(21),'\uff21']){e.setDraft(name);assert.equal(f.last().canAdd,false);await e.add();}
 await e.move('up');e.setRead({status:'missing'});await e.add();await e.move('down');assert.equal(f.last().ready,false);assert.deepEqual(f.commands,[]);
});
test('temporary recheck hides private fields and preserves draft only for same scope',()=>{
 const f=fixture(),e=f.editor;e.setDraft('Draft A');e.select('Review A');e.setScope({status:'locked',reason:'checking'});
 assert.equal(f.last().visible,false);assert.equal(f.last().draft,'');assert.deepEqual(f.last().options,[]);assert.equal(f.last().selected,'');
 e.setScope({...alice});e.setRead({status:'ready',statuses:base});assert.equal(f.last().draft,'Draft A');assert.equal(f.last().selected,'Review A');
 e.setScope(bob);e.setRead({status:'ready',statuses:['Peer',done]});assert.equal(f.last().draft,'');assert.equal(f.last().selected,'Peer');assert.deepEqual(f.last().options,['Peer',done]);
});
test('a commit acknowledgement arriving during checking is uncertain and exact manual replay is required',async()=>{
 const f=fixture(),e=f.editor,release=f.pause();e.setDraft('New label');const first=e.add();e.setScope({status:'locked',reason:'checking'});release();await first;
 assert.equal(f.last().visible,false);assert.equal(f.commands.length,1);e.setScope({...alice});e.setRead({status:'ready',statuses:[...base,'New label']});
 assert.equal(f.last().phase,'uncertain');assert.equal(f.last().canRetry,true);assert.equal(f.last().canAdd,false);f.reply({status:'already-applied',requestId:'op-1'});await e.retry();
 assert.deepEqual(f.commands,[f.commands[0],f.commands[0]]);assert.equal(f.last().phase,'confirmed');assert.equal(f.reloads(),1);
});
test('definitive first conflict reloads current list but does not automatically rebase and save',async()=>{
 const f=fixture(),e=f.editor;e.setDraft('New label');f.reply({status:'conflict'});await e.add();assert.equal(f.last().phase,'conflict');assert.equal(f.reloads(),1);assert.equal(f.commands.length,1);
 e.setRead({status:'ready',statuses:[...base,'Other']});assert.equal(f.last().draft,'New label');assert.equal(f.last().canAdd,true);f.success();await e.add();assert.deepEqual(f.commands[1].command,{kind:'add',requestId:'op-2',baseline:[...base,'Other'],status:'New label'});
});
test('malformed ACK and replay denial keep pending until exact success or explicit discard',async()=>{
 const f=fixture(),e=f.editor;e.setDraft('New label');f.reply({status:'applied',requestId:'wrong'});await e.add();assert.equal(f.last().phase,'uncertain');f.reply({status:'conflict'});await e.retry();assert.equal(f.last().phase,'uncertain');assert.deepEqual(f.commands[0],f.commands[1]);
 await e.add();assert.equal(f.commands.length,2);e.discard();assert.equal(f.last().canRetry,false);assert.equal(f.reloads(),1);assert.equal(f.last().canAdd,false);
});
test('account switch and private purge discard late response and pending command',async()=>{
 for(const clear of [e=>e.setScope(bob),e=>{e.clear();e.setScope({...alice});}]){
  const f=fixture(),e=f.editor,release=f.pause();e.setDraft('Secret A');const first=e.add();clear(e);e.setRead({status:'ready',statuses:['Current',done]});release();await first;
  assert.equal(f.last().draft,'');assert.deepEqual(f.last().options,['Current',done]);assert.equal(f.last().canRetry,false);assert.equal(f.reloads(),0);await e.retry();assert.equal(f.commands.length,1);
 }
});

test('rename sends the exact selected custom source and new label; no optimistic list change',async()=>{
 const f=fixture(),e=f.editor;e.select('Review A');e.setRenameDraft('New review');
 assert.equal(f.last().canRename,true);const release=f.pause(),operation=e.rename();
 assert.deepEqual(f.commands,[{uid:'alice',command:{kind:'rename',requestId:'op-1',baseline:base,status:'Review A',nextStatus:'New review'}}]);
 assert.deepEqual(f.last().options,base);assert.equal(f.last().canDelete,false);assert.equal(f.last().canRename,false);
 release();await operation;assert.deepEqual(f.last().options,[]);assert.equal(f.last().renameDraft,'');
 e.setRead({status:'ready',statuses:['Waiting A','New review',done]});assert.equal(f.last().selected,'New review');
});
test('delete requires confirmed exact selection and keeps mandatory completion',async()=>{
 const f=fixture(),e=f.editor;e.select('Review A');assert.equal(f.last().canDelete,true);
 await e.deleteSelected();await e.deleteSelected('Waiting A');assert.equal(f.commands.length,0);
 await e.deleteSelected('Review A');assert.deepEqual(f.commands,[{uid:'alice',command:{kind:'delete',requestId:'op-1',baseline:base,status:'Review A'}}]);
 e.setRead({status:'ready',statuses:['Waiting A',done]});assert.deepEqual(f.last().options,['Waiting A',done]);assert.equal(f.last().selected,'Waiting A');
 e.select(done);assert.equal(f.last().canDelete,false);await e.deleteSelected(done);assert.equal(f.commands.length,1);
});
test('protected names and invalid destinations never start retirement',async()=>{
 const f=fixture(),e=f.editor;const open='\u672a\u7740\u624b';e.setRead({status:'ready',statuses:[open,...base]});
 for(const name of [open,done]){e.select(name);e.setRenameDraft('Fresh');assert.equal(f.last().canRetire,false);assert.equal(f.last().canRename,false);assert.equal(f.last().canDelete,false);await e.rename();await e.deleteSelected(name);}
 e.select('Review A');for(const name of ['', 'Waiting A','review a',done,'\u5b8c \u4e86','x'.repeat(21)]){e.setRenameDraft(name);assert.equal(f.last().canRename,false);await e.rename();}
 assert.deepEqual(f.commands,[]);
});
test('rename draft follows only its exact selection and disappears on account change',()=>{
 const f=fixture(),e=f.editor;e.select('Review A');e.setRenameDraft('Private new');assert.equal(e.hasChanges(),true);
 e.setScope({status:'locked',reason:'checking'});assert.equal(f.last().renameDraft,'');assert.equal(f.last().canRetire,false);
 e.setScope({...alice});e.setRead({status:'ready',statuses:base});assert.equal(f.last().renameDraft,'Private new');
 e.select('Waiting A');assert.equal(f.last().renameDraft,'');e.setRenameDraft('Another');e.setRead({status:'ready',statuses:['Review A',done]});assert.equal(f.last().renameDraft,'');
 e.setRenameDraft('New secret');e.setScope(bob);e.setRead({status:'ready',statuses:['Review A',done]});assert.equal(f.last().renameDraft,'');assert.equal(e.hasChanges(),false);
});
test('server refusal of used status reloads without changing or automatically retrying',async()=>{
 const f=fixture(),e=f.editor;e.select('Review A');e.setRenameDraft('New review');f.reply({status:'conflict'});await e.rename();
 assert.equal(f.last().phase,'retirement-conflict');assert.equal(f.reloads(),1);assert.equal(f.commands.length,1);assert.equal(f.last().canRename,false);
 e.setRead({status:'ready',statuses:base});assert.deepEqual(f.last().options,base);assert.equal(f.last().renameDraft,'New review');
 await e.deleteSelected('Review A');assert.equal(f.last().phase,'retirement-conflict');assert.equal(f.commands.length,2);assert.equal(f.reloads(),2);
});
test('late retirement ACK after same-scope recheck requires exact manual historical replay',async()=>{
 const f=fixture(),e=f.editor;e.select('Review A');const release=f.pause(),first=e.deleteSelected('Review A');
 e.setScope({status:'locked',reason:'checking'});release();await first;assert.equal(f.last().canRetry,false);assert.deepEqual(f.last().options,[]);
 e.setScope({...alice});e.setRead({status:'ready',statuses:['Waiting A',done]});assert.equal(f.last().phase,'uncertain');assert.equal(f.last().canRetry,true);assert.equal(f.last().canDelete,false);
 f.reply({status:'already-applied',requestId:'op-1'});await e.retry();assert.deepEqual(f.commands,[f.commands[0],f.commands[0]]);assert.equal(f.last().phase,'confirmed');
});
