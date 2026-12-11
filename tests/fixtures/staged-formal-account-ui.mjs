import {validInboxStateIntentV1} from '../../security/inbox-state-v1.mjs';
import {mountFormalAccountUi} from '../../test-harness/staged-auth-ui-v580/formal-ui.mjs';
import {stagedTaskDefaultStatuses,validStagedTaskTransitionStatus,validStatusSettingsList,sameStagedTaskStatus,validPersonalStatusSettingsIntent,derivePersonalStatusSettingsList} from '../../security/staged-status-settings-contract.mjs';

import {validTaskDetailEditCommandV1,validTaskCollectionEditCommandV1,taskDetailAssignmentAllowedV1} from '../../security/task-detail-fields-v1.mjs';
import {resolveTaskCollectionDraftV1,taskCollectionChangeAllowedV1} from '../../security/task-collection-fields-v1.mjs';
import {validTaskActivityCommandV1,validTaskCommentPreviewV1,projectTaskCommentThreadV1,projectTaskCommentPreviewV1,buildTaskActivityPatchV1,buildTaskCommentMutationV1,isTaskCommentMutationV1} from '../../security/task-activity-v1.mjs';
import {validDetailedTaskCreationV1,normalizedTaskCreationValuesV1} from '../../security/task-creation-fields-v1.mjs';

export function installFormalUiFixture(win=window){
  const auth={currentUser:null};
  let authChanged,connectionChanged,changed,approval=true,verified=true,failLogout=false,failReset=false,held=null,provider='password';
  const calls=[],boardReads=[],writes=[],statusSettingsReads=[];let writeResult=null,writeHeld=null,nextRequest=0;
  const statusSettings={alice:{status:'ok',settings:null},bob:{status:'ok',settings:null}},statusSettingsHeld=new Map();
  const statusSettingsWrites=[],statusSettingsReceipts=new Map();let statusWriteHeld=null,statusWriteResult=null;
  const tasks=[{id:'task-a',title:'Shared task',description:'Existing task body',revision:1}];
  let taskCreationDetailsAvailable=false,inboxStateAvailable=false;
  const inboxes=Object.fromEntries(['alice','bob'].map(uid=>[uid,[{id:'event-'+uid,taskId:'task-a',title:uid==='alice'?'Alice notice':'Bob notice',read:false,revision:0,archived:false}]]));
  const commentThreads=new Map(),commentEvents=new Map();
  const todos={alice:[{id:'todo-alice',text:'Alice only',memo:'Alice memo',completed:false,revision:1}],bob:[{id:'todo-bob',text:'Bob only',memo:'Bob memo',completed:false,revision:1}]};
  const notes={alice:[{id:'note-alice',text:'<b>Alice note</b>'}],bob:[{id:'note-bob',text:'Bob note'}]};
  const schedules=[{id:'schedule-a',title:'Shared schedule',startAt:'2026-12-03T09:00',endAt:'2026-12-03T10:00'}];
  const scheduleRelationValid=command=>{
    const row=command.kind==='update'||command.kind==='delete'?schedules.find(item=>item.id===command.scheduleId):null;
    const original=row?.editor?.relatedTaskId??'';
    if(command.kind==='delete')return !original;
    if(original&&!tasks.some(task=>task.id===original))return false;
    if(!Object.hasOwn(command,'relation'))return true;
    const selected=command.relation;
    return selected&&Object.keys(selected).length===2&&Object.hasOwn(selected,'taskId')&&Object.hasOwn(selected,'expectedTaskRevision')&&
      (selected.taskId===''?selected.expectedTaskRevision===null:tasks.some(task=>task.id===selected.taskId&&task.revision===selected.expectedTaskRevision));
  };
  const scheduleReviews=[],scheduleDeletionReviews=[];let scheduleDeletionReview={status:'ok',review:{status:'eligible'}},scheduleOptions=null,scheduleReview={status:'ok',review:{status:'clear',conflicts:[]}},reviewHeld=null;
  const taskDeletionReviews=[];let taskDeletionReviewOverride=null;
  async function taskDeletionImpact(scope,intent){
    const task=tasks.find(row=>row.id===intent.taskKey);
    if(!task?.lifecycleStatus||!/^formalTask_[0-9a-f]{64}$/.test(task.id)||task.revision!==intent.expectedRevision)return {status:'conflict'};
    const related=schedules.filter(row=>row.editor?.relatedTaskId===task.id).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
    const bytes=new TextEncoder().encode(JSON.stringify([scope.uid,scope.roomId,scope.role,intent.requestId,task,related]));
    const confirmation=Array.from(new Uint8Array(await win.crypto.subtle.digest('SHA-256',bytes)),byte=>byte.toString(16).padStart(2,'0')).join('');
    return {status:'ok',review:{status:'eligible',task:{id:task.id,title:task.title,revision:task.revision},schedules:related.map(({id,title,startAt,endAt,editor})=>({id,title,startAt,endAt,revision:editor.revision})),confirmation}};
  }
  const receipts=new Map();let boardHeld=null,boardFailure=false,malformedBoard=false,malformedPrivate=false,dropAvailable=true,completedDay=null,completedDrop=true;
  const sdk={browserSessionPersistence:'session',browserLocalPersistence:'local',
    onIdTokenChanged(a,callback){authChanged=callback;return()=>{};},
    async getIdTokenResult(u){return {token:'synthetic-token',signInProvider:provider,claims:{sub:u.uid,email_verified:verified}};},
    async setPersistence(a,p){calls.push(['persistence',p]);},
    async signInWithEmailAndPassword(a,email,password){calls.push(['login',email]);if(password!=='synthetic')throw Error('bad');auth.currentUser={uid:email.startsWith('bob')?'bob':'alice',isAnonymous:false};authChanged(auth.currentUser);return {user:auth.currentUser};},
    async signOut(){calls.push(['logout']);if(failLogout)throw Error('offline');auth.currentUser=null;authChanged(null);},
    async sendPasswordResetEmail(a,email){calls.push(['reset',email]);if(failReset)throw Error('offline');},
    async sendEmailVerification(u){calls.push(['verify',u.uid]);},
    async reload(){calls.push(['reload']);verified=true;}
  };
  const view=mountFormalAccountUi({document:win.document,window:win,auth,sdk,roomId:'room-a',logoutGuard:{isPending:()=>false,markPending(){},clearPending(){}},
    async readAccess({uid,roomId}){if(held)await held.promise;return approval?{uid,roomId,approved:true,role:uid==='bob'?'viewer':'editor',displayName:'Member'}:null;},
    async readInboxFeed(scope,current){
      if(!inboxStateAvailable||!current())return {status:'unavailable'};
      const rows=inboxes[scope.uid];return {status:'ok',feed:{inbox:rows.filter(row=>!row.archived).map(({archived,...row})=>({...row})),inboxArchive:rows.filter(row=>row.archived).map(({archived,...row})=>({...row}))}};
    },
    async readBoard(scope){
      boardReads.push(scope.uid);const held=boardHeld;if(held)await held.promise;
      if(boardFailure)throw Error('board unavailable');
      const activeCount=todos[scope.uid].filter(row=>!row.completed).length;
      const completedCount=todos[scope.uid].filter(row=>row.completed&&row.completedToday===true).length;
      const completedMovable=completedDay&&completedCount>=2;
      const projected=structuredClone(todos[scope.uid]).map(row=>{if(!completedMovable)delete row.completedToday;return row;});
      return {...scope,...(taskCreationDetailsAvailable&&scope.canWriteShared?{taskCreationDetailsAvailable:true}:{}),tasks:structuredClone(tasks).map(row=>{if(!scope.canWriteShared){delete row.details;delete row.collections;if(row.commentPreview)row.commentPreview.canAppend=false;}return row;}),todos:projected,...(activeCount>=2?{todoReorderAvailable:true,...(dropAvailable?{todoDropAvailable:true}:{})}:{}),
        ...(completedMovable?{todoCompletedReorderDay:completedDay,...(completedDrop?{todoCompletedDropAvailable:true}:{})}:{}),
        schedules:structuredClone(schedules).map(row=>{if(!scope.canWriteShared)delete row.editor;return row;}),
        knowledge:[{id:'knowledge-a',title:'Shared knowledge'}],
        businessMemos:malformedBoard?null:[{id:'memo-a',title:'<b>Shared memo</b>'}],
        taskStarts:[{id:'task-a',date:'2026-12-03'},{id:'orphan',date:''}],
        stickyNotes:malformedPrivate?null:structuredClone(notes[scope.uid]).sort((a,b)=>(a.editor?.layout.page??99)-(b.editor?.layout.page??99)||(a.editor?.mobileOrder??0)-(b.editor?.mobileOrder??0)),
        ...(!malformedPrivate&&notes[scope.uid].every(row=>row.editor)?{stickyCanvasOrder:notes[scope.uid].map(row=>row.id)}:{}),
        inbox:inboxes[scope.uid].filter(row=>!row.archived).map(({archived,revision,...row})=>inboxStateAvailable?{...row,revision}:row),
        ...(inboxStateAvailable?{inboxArchive:inboxes[scope.uid].filter(row=>row.archived).map(({archived,...row})=>({...row}))}:{}),
        reminders:[{id:'task-a',at:1796263200000,note:scope.uid==='alice'?'Alice reminder':'Bob reminder'}]};
    },
    // A delayed fixture intentionally returns its captured reply even if the
    // caller is no longer current, to exercise the UI's independent fence.
    async readStatusSettings(scope){statusSettingsReads.push(scope.uid);const reply=structuredClone(statusSettings[scope.uid]);const held=statusSettingsHeld.get(scope.uid);if(held)await held.promise;return reply;},
    async writeStatusSettings(scope,intent){
      const command=structuredClone(intent),uid=scope.uid;
      statusSettingsWrites.push({uid,intent:command});
      const key=uid+':'+command.requestId,prior=statusSettingsReceipts.get(key);
      if(!approval)return {status:'forbidden'};
      if(!validPersonalStatusSettingsIntent(command))return {status:'invalid-request'};
      if(prior)return JSON.stringify(prior)===JSON.stringify(command)?{status:'already-applied',requestId:command.requestId}:{status:'conflict'};
      if(statusWriteResult)return structuredClone(statusWriteResult);
      const list=statusSettings[uid]?.settings?.statuses;
      if(!validStatusSettingsList(list)||JSON.stringify(list)!==JSON.stringify(command.baseline))return {status:'conflict'};
      const next=derivePersonalStatusSettingsList(command);
      // The fixture exercises the browser contract, not the full server scan.
      // Used/unreviewed server outcomes are injected separately by tests.
      statusSettings[uid]={status:'ok',settings:{statuses:next}};statusSettingsReceipts.set(key,command);
      const held=statusWriteHeld;if(held)await held.promise;
      return {status:'applied',requestId:command.requestId};
    },
    async readTaskMentionOptions(scope,current){return scope.canWriteShared&&current()?{status:'ok',review:{names:['Reviewer']}}:{status:'unavailable'};},
    async readTaskCommentThread(scope,query,current){
      const row=tasks.find(item=>item.id===query.taskKey),comments=commentThreads.get(query.taskKey);
      if(!row||row.revision!==query.expectedRevision)return {status:'conflict'};
      if(!current()||!comments)return {status:'unavailable'};
      const detail=projectTaskCommentThreadV1({...row,comments,history:commentEvents.get(row.id)??[]},query,scope.canWriteShared,{uid:scope.uid,owns:comment=>comment.authorUid===scope.uid});
      return detail?{status:'ok',detail}:{status:'unreviewed'};
    },
    async readScheduleOptions(scope,current){return scope.canWriteShared&&current()?{status:'ok',options:structuredClone(scheduleOptions)}:{status:'unavailable'};},
    async reviewSchedule(scope,intent,current){
      scheduleReviews.push({uid:scope.uid,intent:structuredClone(intent)});
      const held=reviewHeld;if(held)await held.promise;
      if(!scope.canWriteShared||!current())return {status:'unavailable'};
      return scheduleRelationValid(intent)?structuredClone(scheduleReview):{status:'conflict'};
    },
    async reviewScheduleDeletion(scope,intent,current){
      scheduleDeletionReviews.push({uid:scope.uid,intent:structuredClone(intent)});
      const held=reviewHeld;if(held)await held.promise;
      if(!scope.canWriteShared||!current())return {status:'unavailable'};
      const row=schedules.find(item=>item.id===intent.scheduleId);
      if(!row?.editor||row.editor.revision!==intent.expectedRevision||!scheduleRelationValid(intent))return {status:'conflict'};
      return structuredClone(scheduleDeletionReview);
    },
    async reviewTaskDeletion(scope,intent,current){
      taskDeletionReviews.push({uid:scope.uid,intent:structuredClone(intent)});
      const held=reviewHeld;if(held)await held.promise;
      if(!scope.canWriteShared||!current())return {status:'unavailable'};
      const result=taskDeletionReviewOverride?structuredClone(taskDeletionReviewOverride):await taskDeletionImpact(scope,intent);
      return current()?result:{status:'unavailable'};
    },
    makeRequestId:()=> 'fixture-'+(++nextRequest),
    async writeBoard(scope,route,intent){
      const command=structuredClone(intent);writes.push({uid:scope.uid,route,intent:command});
      const pending=writeHeld;if(pending)await pending.promise;
      if(writeResult)return {status:writeResult};
      const key=scope.uid+':'+command.requestId;
      if(receipts.has(key))return {...receipts.get(key),status:'already-applied'};
      let result;
      if(route==='inbox-write'){
        if(!inboxStateAvailable||!validInboxStateIntentV1(command))return {status:'invalid-request'};
        const row=inboxes[scope.uid].find(row=>row.id===command.inboxId);if(!row||row.revision!==command.expectedRevision)return {status:'conflict'};
        Object.assign(row,{read:command.read,archived:command.archived,revision:row.revision+1});result={status:'applied',inboxId:row.id,revision:row.revision};
      }else if(route==='task-edit'){
        if(scope.role==='viewer')return {status:'forbidden'};
        const row=tasks.find(r=>r.id===command.taskKey);if(!row||row.revision!==command.expectedRevision)return {status:'conflict'};
        if(Object.hasOwn(command,'activity')){
          if(!validTaskActivityCommandV1(command))return {status:'invalid-request'};
          const activity=command.activity;
          if(activity.kind==='checklist-set'){
            const item=row.collections?.checklist.find(value=>value.id===activity.itemId);
            if(!item||item.done===activity.done)return {status:'conflict'};
            item.done=activity.done;
          }else if(isTaskCommentMutationV1(activity)){
            const thread=commentThreads.get(row.id),history=commentEvents.get(row.id)??[];
            if(!thread)return {status:'conflict'};
            const eventId='taskActivity_'+Array.from(new Uint8Array(await win.crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([scope.uid,command.requestId])))),byte=>byte.toString(16).padStart(2,'0')).join('');
            const owner=thread.some(comment=>comment.id===activity.commentId&&comment.authorUid===scope.uid);
            const change=buildTaskCommentMutationV1({...row,comments:thread,history},activity,{uid:scope.uid,author:scope.displayName,now:1796428800000,eventId,revision:row.revision+1,owns:owner});
            if(!change)return {status:'conflict'};
            const next=[...history,change.event];commentEvents.set(row.id,next);row.commentPreview=projectTaskCommentPreviewV1({...row,revision:row.revision+1,comments:thread,history:next},true);
          }else{
            const preview=row.commentPreview;
            if(!validTaskCommentPreviewV1(preview)||!preview.canAppend)return {status:'conflict'};
            const thread=commentThreads.get(row.id);
            if(thread){
              const update=buildTaskActivityPatchV1({...row,comments:thread,history:commentEvents.get(row.id)??[]},activity,{author:scope.displayName,uid:scope.uid,now:1796428800000,commentId:'fixture-comment-'+command.requestId});
              if(!update)return {status:'conflict'};
              commentThreads.set(row.id,update.patch.comments);row.commentPreview=projectTaskCommentPreviewV1({...row,revision:row.revision+1,comments:update.patch.comments,history:commentEvents.get(row.id)??[]},true);
            }else{
              if(activity.kind==='comment-reply')return {status:'conflict'};
              const recent=[...preview.recent,{id:'fixture-comment-'+command.requestId,author:scope.displayName,type:activity.type,text:activity.text.trim(),createdAt:1796428800000}].slice(-3);
              row.commentPreview={total:preview.total+1,recent,canAppend:preview.total+1<200};
            }
          }
          row.revision++;result={status:'updated',taskKey:row.id,revision:row.revision};
        }else{
        if(Object.hasOwn(command,'details')&&(!(validTaskDetailEditCommandV1(command)||validTaskCollectionEditCommandV1(command))||!taskDetailAssignmentAllowedV1(command.details,row.details,scheduleOptions)))return {status:'invalid-request'};
        if(Object.hasOwn(command,'collections')){
          if(!taskCollectionChangeAllowedV1(command.collections,row.collections))return {status:'invalid-request'};
          const lists=resolveTaskCollectionDraftV1(command.collections,index=>'fixture-check-'+command.requestId+'-'+index);
          if(!lists)return {status:'invalid-request'};row.collections=lists;
        }
        Object.assign(row,{title:command.title,description:command.description,revision:row.revision+1,...(Object.hasOwn(command,'details')?{details:structuredClone(command.details)}:{})});result={status:'updated',taskKey:row.id,revision:row.revision};
        }
      }else if(route==='schedule-write'){
        if(!scope.canWriteShared||scope.role==='viewer')return {status:'forbidden'};
        if(!scheduleRelationValid(command))return {status:'conflict'};
        const {title,startAt,endAt,location,memo}=command;
        if(command.kind==='create'){
          const id='formalSchedule_'+Array.from(new Uint8Array(await win.crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([scope.uid,command.requestId])))),byte=>byte.toString(16).padStart(2,'0')).join('');
          schedules.push({id,title,startAt,endAt,editor:{revision:1,assignee:command.assignment?.assignee??scope.displayName,category:command.assignment?.category??'その他',location,memo,...(command.relation?.taskId?{relatedTaskId:command.relation.taskId}:{})}});
          result={status:'applied',scheduleId:id,revision:1};
        }else if(command.kind==='update'){
          const row=schedules.find(r=>r.id===command.scheduleId);
          if(!row?.editor||row.editor.revision!==command.expectedRevision)return {status:'conflict'};
          Object.assign(row,{title,startAt,endAt});Object.assign(row.editor,{location,memo,...(command.assignment??{}),revision:row.editor.revision+1});
          if(command.relation){if(command.relation.taskId)row.editor.relatedTaskId=command.relation.taskId;else delete row.editor.relatedTaskId;}
          result={status:'applied',scheduleId:row.id,revision:row.editor.revision};
        }else if(command.kind==='delete'){
          const row=schedules.find(item=>item.id===command.scheduleId);
          if(!row?.editor||row.editor.revision!==command.expectedRevision)return {status:'conflict'};
          schedules.splice(schedules.indexOf(row),1);result={status:'applied',scheduleId:row.id,revision:row.editor.revision+1};
        }else return {status:'invalid-request'};
      }else if(route==='sticky-write'){
        const rows=notes[scope.uid],row=rows.find(r=>r.id===command.noteId);
        if(command.kind==='create'){
          const id='formalNote_'+command.requestId.split('-').at(-1).padStart(64,'0');
          rows.push({id,text:'',editor:{revisions:{content:1,appearance:1,layout:1,mobile:1},formatRuns:[],color:'lemon',layout:{x:24,y:24,width:280,height:220,zIndex:1,page:command.page},mobileOrder:1024}});
          result={status:'applied',noteId:id};
        }else{
          if(!row?.editor)return {status:'conflict'};
          if(command.kind==='delete'){
            if(Object.keys(row.editor.revisions).some(k=>row.editor.revisions[k]!==command.expectedRevisions[k]))return {status:'conflict'};
            rows.splice(rows.indexOf(row),1);
          }else if(command.kind==='update'){
            if(!['content','appearance','layout'].includes(command.field))return {status:'invalid-request'};
            if(row.editor.revisions[command.field]!==command.expectedRevision)return {status:'conflict'};
            row.editor.revisions[command.field]++;
            if(command.field==='content'){row.text=command.values.text;row.editor.formatRuns=command.values.format?.runs??[];}
            else if(command.field==='appearance')row.editor.color=command.values.color;
            else {Object.assign(row.editor.layout,command.values);for(const item of rows)delete item.mobileMoves;}
          }else if(command.kind==='move'){
            if(row.editor.revisions.mobile!==command.expectedRevision||row.editor.revisions.layout!==command.expectedLayoutRevision||!row.mobileMoves?.includes(command.direction))return {status:'conflict'};
            const ordered=rows.filter(r=>r.editor&&r.editor.layout.page===row.editor.layout.page).sort((a,b)=>a.editor.mobileOrder-b.editor.mobileOrder);
            const peer=ordered[ordered.indexOf(row)+(command.direction==='up'?-1:1)];if(!peer)return {status:'conflict'};
            row.editor.mobileOrder=peer.editor.mobileOrder+(command.direction==='up'?-1:1);row.editor.revisions.mobile++;
            row.mobileMoves=[command.direction==='up'?'down':'up'];peer.mobileMoves=[command.direction];
          }else return {status:'invalid-request'};
          result={status:'applied',noteId:row.id};
        }
      }else if(route==='task-lifecycle'){
        if(scope.role==='viewer')return {status:'forbidden'};
        if(command.kind==='create-from-schedule'){
          const source=schedules.find(row=>row.id===command.scheduleId),values=command.values;
          if(!source?.editor||source.editor.relatedTaskId||source.editor.revision!==command.expectedScheduleRevision)return {status:'conflict'};
          if(!scope.canWriteShared||!scheduleOptions?.assignees?.includes(values.assignee)||!scheduleOptions?.categories?.includes(values.category))return {status:'conflict'};
          const id='formalTask_'+Array.from(new Uint8Array(await win.crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([scope.uid,command.requestId])))),byte=>byte.toString(16).padStart(2,'0')).join('');
          if(tasks.some(row=>row.id===id))return {status:'conflict'};
          tasks.push({id,title:values.title,description:values.description,revision:1,lifecycleStatus:values.status});
          source.editor={...source.editor,relatedTaskId:id,revision:source.editor.revision+1};
          result={status:'applied',taskKey:id,revision:1,scheduleId:source.id,scheduleRevision:source.editor.revision};
        }else if(command.kind==='create'&&Object.hasOwn(command,'values')){
          if(!taskCreationDetailsAvailable||!validDetailedTaskCreationV1(command))return {status:'invalid-request'};
          const values=normalizedTaskCreationValuesV1(command.values);
          if(!scheduleOptions?.assignees?.includes(values.assignee)||!scheduleOptions?.categories?.includes(values.category))return {status:'conflict'};
          const id='formalTask_'+Array.from(new Uint8Array(await win.crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([scope.uid,command.requestId])))),byte=>byte.toString(16).padStart(2,'0')).join('');
          if(tasks.some(row=>row.id===id))return {status:'conflict'};
          const {assignee,category,priority,requester,dueDate,dueTime,pinned}=values;
          tasks.push({id,title:values.title,description:values.description,revision:1,lifecycleStatus:values.status,details:{assignee,category,priority,requester,dueDate,dueTime,pinned},collections:{tags:[...values.tags],checklist:values.checklist.map((item,index)=>({id:'fixture-check-'+command.requestId+'-'+index,...item}))}});
          result={status:'applied',taskKey:id,revision:1};
        }else if(command.kind==='create'){
          const id='formalTask_'+command.requestId.split('-').at(-1).padStart(64,'0');
          const row={id,title:command.title,description:command.description,revision:1,lifecycleStatus:'未着手'};
          tasks.push(row);result={status:'applied',taskKey:id,revision:1};
        }else{
          const row=tasks.find(r=>r.id===command.taskKey);
          if(!row||!(row.lifecycleStatus||command.kind==='status'&&row.customLifecycleStatus)||row.revision!==command.expectedRevision)return {status:'conflict'};
          const revision=row.revision+1;
          if(command.kind==='delete'){
            if(!/^formalTask_[0-9a-f]{64}$/.test(row.id))return {status:'conflict'};
            const related=schedules.filter(item=>item.editor?.relatedTaskId===row.id);
            if(Object.hasOwn(command,'scheduleUnlinkApproval')){
              const impact=await taskDeletionImpact(scope,command);
              if(impact.status!=='ok'||impact.review.confirmation!==command.scheduleUnlinkApproval)return {status:'conflict'};
              for(const item of related){delete item.editor.relatedTaskId;item.editor.revision++;}
            }else if(related.length)return {status:'conflict'};
            tasks.splice(tasks.indexOf(row),1);
          }else if(command.kind==='status'){
            const previous=row.lifecycleStatus??row.customLifecycleStatus,target=command.status;
            if(!validStagedTaskTransitionStatus(target)||sameStagedTaskStatus(previous,target))return {status:'invalid-request'};
            const list=statusSettings[scope.uid]?.settings?.statuses;
            if(!stagedTaskDefaultStatuses.includes(target)&&(!validStatusSettingsList(list)||!list.includes(target)))return {status:'conflict'};
            delete row.customLifecycleStatus;delete row.lifecycleStatus;
            row[stagedTaskDefaultStatuses.includes(target)?'lifecycleStatus':'customLifecycleStatus']=target;row.revision=revision;
          }else return {status:'invalid-request'};
          result={status:'applied',taskKey:row.id,revision};
        }
      }else{
        const rows=todos[scope.uid];let row=rows.find(r=>r.id===command.todoId);
        if(command.kind==='create'){row={id:'formalTodo_'+'a'.repeat(64),text:command.text,memo:command.memo,completed:command.completed,revision:1};rows.push(row);result={status:'applied',todoId:row.id,revision:1};}
        else if(command.kind==='reorder'){
          const today=command.segment==='completed-today';
          if(today&&(!completedDay||command.day!==completedDay))return {status:'conflict'};
          const active=rows.filter(r=>today?r.completed&&r.completedToday===true:!r.completed),sourceIndex=active.findIndex(r=>r.id===command.todoId);
          if(sourceIndex<0||row.revision!==command.expectedRevision||JSON.stringify(command.baseline)!==JSON.stringify(active.map(r=>[r.id,r.revision])))return {status:'conflict'};
          if(Object.hasOwn(command,'targetId')){
            const target=active.find(r=>r.id===command.targetId);
            if(!target||target===row||typeof command.after!=='boolean')return {status:'invalid-request'};
            active.splice(sourceIndex,1);const destination=active.indexOf(target)+(command.after?1:0);
            if(destination===sourceIndex)return {status:'conflict'};
            active.splice(destination,0,row);row.revision++;
          }else{
            const next=sourceIndex+(command.direction==='up'?-1:1),target=active[next];
            if(!target||!['up','down'].includes(command.direction))return {status:'conflict'};
            active[sourceIndex]=target;active[next]=row;row.revision++;target.revision++;
          }
          todos[scope.uid]=today?[...rows.filter(r=>!r.completed),...active,...rows.filter(r=>r.completed&&!r.completedToday)]:[...active,...rows.filter(r=>r.completed)];
          result={status:'applied',todoId:row.id,revision:row.revision};
        }
        else {if(!row||row.revision!==command.expectedRevision)return {status:'conflict'};
          const revision=row.revision+1;if(command.kind==='delete')rows.splice(rows.indexOf(row),1);else Object.assign(row,{text:command.text,memo:command.memo,completed:command.completed,revision});result={status:'applied',todoId:row.id,revision};}
      }
      receipts.set(key,result);return result;
    },
    watchAccess(scope,next){changed=next;return()=>{};},watchConnection(next){connectionChanged=next;return()=>{};}
  });
  authChanged(null);connectionChanged(true);
  return {calls,boardReads,writes,view,statusSettingsReads,statusSettingsWrites,setStatusWriteResult(value){statusWriteResult=value;},pauseStatusWrite(){let release;const promise=new Promise(r=>release=r);statusWriteHeld={promise,release};},resumeStatusWrite(){statusWriteHeld?.release();statusWriteHeld=null;},setStatusSettings(uid,reply){statusSettings[uid]=reply;},pauseStatusSettings(uid){let release;const promise=new Promise(r=>release=r);statusSettingsHeld.set(uid,{promise,release});},resumeStatusSettings(uid){statusSettingsHeld.get(uid)?.release();statusSettingsHeld.delete(uid);},scheduleReviews,scheduleDeletionReviews,taskDeletionReviews,setTaskDeletionReview(v){taskDeletionReviewOverride=v;},
  seedTaskDeletionLinks(taskId,count=2){
    for(const [id,title,startAt,endAt] of [['dependent-a','Linked meeting','2026-12-04T14:30:12.345Z','2026-12-04T16:15:00.000Z'],['dependent-b','Linked inspection','2026-12-05T01:00:00.000Z','2026-12-05T02:00:00.000Z']])schedules.push({id,title,startAt,endAt,editor:{revision:4,assignee:'Member',category:'Meeting',location:'Room A',memo:'Keep memo',relatedTaskId:taskId}});
    for(let i=2;i<count;i++)schedules.push({id:'dependent-extra-'+String(i).padStart(2,'0'),title:'Linked schedule '+(i+1),startAt:'2026-12-06T01:00:00.000Z',endAt:'2026-12-06T02:00:00.000Z',editor:{revision:4,assignee:'Member',category:'Meeting',location:'Room A',memo:'Keep memo',relatedTaskId:taskId}});
  },
  changeTaskDeletionTarget(taskId){const row=tasks.find(item=>item.id===taskId);row.revision++;row.title='Changed target task';},
  changeTaskDeletionLink(){const row=schedules.find(item=>item.id==='dependent-b');row.editor.revision++;row.title='Changed inspection';},
  taskDeletionLinks(){return structuredClone(schedules.filter(item=>item.id.startsWith('dependent-')));},setScheduleDeletionReview(v){scheduleDeletionReview=v;},seedDeletableSchedule(){schedules.push({id:'formalSchedule_'+'a'.repeat(64),title:'Deletable schedule',startAt:'2026-12-31T15:00:12.345Z',endAt:'2026-12-31T16:00:12.345Z',editor:{revision:4,assignee:'Assigned colleague',category:'Meeting',location:'Room A',memo:'Original memo'}});},setScheduleOptions(v){scheduleOptions=v;},setScheduleReview(v){scheduleReview=v;},
  addInboxNotice(uid,row){const rows=inboxes[uid];const index=rows.findIndex(value=>value.id===row.id);if(index<0)rows.push(structuredClone(row));else rows[index]=structuredClone(row);},
  setInboxStateAvailable(value){inboxStateAvailable=value===true;},
  setTaskCreationDetailsAvailable(value){taskCreationDetailsAvailable=value===true;},
  setTaskCommentThread(value){const row=tasks.find(item=>item.id==='task-a');commentThreads.set(row.id,structuredClone(value));commentEvents.delete(row.id);row.commentPreview=projectTaskCommentPreviewV1({comments:value},true);},
  setTaskCommentPreview(value){const row=tasks.find(item=>item.id==='task-a');if(value===null)delete row.commentPreview;else row.commentPreview=structuredClone(value);},
  setTaskCollections(value){const row=tasks.find(item=>item.id==='task-a');if(value===null)delete row.collections;else row.collections=structuredClone(value);},
  setTaskDetails(value){const row=tasks.find(item=>item.id==='task-a');if(value===null)delete row.details;else {row.details=structuredClone(value);row.lifecycleStatus='未着手';}},
  setTaskStatusFields(fields){const row=tasks.find(item=>item.id==='task-a');delete row.readOnlyStatus;delete row.lifecycleStatus;delete row.customLifecycleStatus;Object.assign(row,fields);},
  seedRelationTasks(){tasks.push({id:'task-b',title:'Second shared task',description:'Keep',revision:7});},
  updateRelationTaskRemotely(){const row=tasks.find(task=>task.id==='task-b');row.revision++;},
  seedLinkedSchedule(){schedules.push({id:'formalSchedule_'+'b'.repeat(64),title:'Editable linked schedule',startAt:'2026-12-31T15:00:12.345Z',endAt:'2026-12-31T16:00:12.345Z',editor:{revision:4,assignee:'Assigned colleague',category:'Meeting',location:'Room A',memo:'Original memo',relatedTaskId:'task-a'}});},
  pauseScheduleReview(){let release;const promise=new Promise(r=>release=r);reviewHeld={promise,release};},resumeScheduleReview(){reviewHeld?.release();reviewHeld=null;},seedScheduleEditors(){
    schedules.push({id:'canonical-schedule',title:'Canonical schedule',startAt:'2026-12-31T15:00:12.345Z',endAt:'2026-12-31T16:00:12.345Z',editor:{revision:4,assignee:'Assigned colleague',category:'Meeting',location:'Room A',memo:'Original memo'}},
      {id:'linked-schedule',title:'Linked schedule',startAt:'2026-12-31T18:00:00.000Z',endAt:'2026-12-31T19:00:00.000Z'},
      {id:'lossy-schedule',title:' Legacy whitespace',startAt:'2026-12-31T19:00:00.000Z',endAt:'2026-12-31T20:00:00.000Z',editor:{revision:1,assignee:'Member',category:'Meeting',location:'',memo:''}});
  },updateScheduleRemotely(){const row=schedules.find(r=>r.id==='canonical-schedule');row.title='Remote schedule';row.editor.revision++;},seedStickyEditors(){
    const editor={revisions:{content:2,appearance:3,layout:4,mobile:5},formatRuns:[{start:0,end:5,flags:3,color:'blue',size:'large'}],color:'mint',layout:{x:320,y:64,width:300,height:240,zIndex:5,page:3},mobileOrder:1024};
    notes.alice=[{id:'note-alice',text:'Hello!',editor:structuredClone(editor)},{id:'old-alice',text:'Legacy note'}];
    notes.bob=[{id:'note-bob',text:'Bob note',editor:{...structuredClone(editor),formatRuns:[]}}];
  },seedCanvasNotes(){
    const editor={revisions:{content:2,appearance:3,layout:4,mobile:5},formatRuns:[],color:'mint',layout:{x:24,y:24,width:300,height:240,zIndex:5,page:1},mobileOrder:1024};
    for(const uid of ['alice','bob'])notes[uid]=[{id:'note-'+uid,text:'Canvas '+uid,editor:structuredClone(editor)}];
  },seedStickyPeers(){
    const row=notes.alice[0],peer=structuredClone(row);peer.id='peer-alice';peer.text='Peer note';peer.editor.formatRuns=[];peer.editor.mobileOrder=2048;
    row.mobileMoves=['down'];peer.mobileMoves=['up'];notes.alice.push(peer);
  },invalidStickyMoveHint(){notes.alice[0].mobileMoves=['down','invalid'];},corruptStickyEditor(){notes.alice[0].editor.formatRuns[0].end=99;},seedReorderTodos(){
    for(const uid of ['alice','bob']){
      const first=todos[uid][0];
      todos[uid]=[{...first},{id:'todo-'+uid+'-2',text:'Second '+uid,memo:'Keep',completed:false,revision:1},{id:'todo-'+uid+'-3',text:'Third '+uid,memo:'Keep',completed:false,revision:1},{id:'todo-'+uid+'-done',text:'Done '+uid,memo:'Keep',completed:true,revision:1}];
    }
  },seedCompletedTodos(){
    completedDay='2026-12-03';
    for(const uid of ['alice','bob']){
      todos[uid].splice(todos[uid].length-1,0,...['a','b','c'].map(id=>({id:'today-'+uid+'-'+id,text:'Today '+uid+' '+id,memo:'Keep',completed:true,completedToday:true,revision:1})));
    }
  },setCompletedDay(v){completedDay=v;},setCompletedDrop(v){completedDrop=v;},setDropAvailable(v){dropAvailable=v;},setWriteResult(v){writeResult=v;},pauseWrite(){let release;const promise=new Promise(r=>release=r);writeHeld={promise,release};},resumeWrite(){writeHeld?.release();writeHeld=null;},setMalformedPrivate(v){malformedPrivate=v;},setMalformedBoard(v){malformedBoard=v;},setBoardFailure(v){boardFailure=v;},pauseBoard(){let release;const promise=new Promise(r=>release=r);boardHeld={promise,release};},resumeBoard(){boardHeld?.release();boardHeld=null;},setVerified(v){verified=v;},setApproval(v){approval=v;changed?.();},setFailLogout(v){failLogout=v;},setFailReset(v){failReset=v;},disconnect(){connectionChanged(false);},
    pauseRead(){let release;const promise=new Promise(r=>release=r);held={promise,release};},resumeRead(){held?.release();held=null;},refresh(){return view.refresh();},changeUser(uid){auth.currentUser={uid,isAnonymous:false};authChanged(auth.currentUser);},setProvider(v){provider=v;}
  };
}
