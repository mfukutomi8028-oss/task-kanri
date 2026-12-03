import {mountFormalAccountUi} from '../../test-harness/staged-auth-ui-v580/formal-ui.mjs';

export function installFormalUiFixture(win=window){
  const auth={currentUser:null};
  let authChanged,connectionChanged,changed,approval=true,verified=true,failLogout=false,failReset=false,held=null,provider='password';
  const calls=[],boardReads=[],writes=[];let writeResult=null,writeHeld=null,nextRequest=0;
  const tasks=[{id:'task-a',title:'Shared task',description:'Existing task body',revision:1}];
  const todos={alice:[{id:'todo-alice',text:'Alice only',memo:'Alice memo',completed:false,revision:1}],bob:[{id:'todo-bob',text:'Bob only',memo:'Bob memo',completed:false,revision:1}]};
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
    async readBoard(scope){
      boardReads.push(scope.uid);const held=boardHeld;if(held)await held.promise;
      if(boardFailure)throw Error('board unavailable');
      const activeCount=todos[scope.uid].filter(row=>!row.completed).length;
      const completedCount=todos[scope.uid].filter(row=>row.completed&&row.completedToday===true).length;
      const completedMovable=completedDay&&completedCount>=2;
      const projected=structuredClone(todos[scope.uid]).map(row=>{if(!completedMovable)delete row.completedToday;return row;});
      return {...scope,tasks:structuredClone(tasks),todos:projected,...(activeCount>=2?{todoReorderAvailable:true,...(dropAvailable?{todoDropAvailable:true}:{})}:{}),
        ...(completedMovable?{todoCompletedReorderDay:completedDay,...(completedDrop?{todoCompletedDropAvailable:true}:{})}:{}),
        schedules:[{id:'schedule-a',title:'Shared schedule',startAt:'2026-12-03T09:00',endAt:'2026-12-03T10:00'}],
        knowledge:[{id:'knowledge-a',title:'Shared knowledge'}],
        businessMemos:malformedBoard?null:[{id:'memo-a',title:'<b>Shared memo</b>'}],
        taskStarts:[{id:'task-a',date:'2026-12-03'},{id:'orphan',date:''}],
        stickyNotes:malformedPrivate?null:[{id:'note-'+scope.uid,text:scope.uid==='alice'?'<b>Alice note</b>':'Bob note'}],
        inbox:[{id:'event-'+scope.uid,taskId:'task-a',title:scope.uid==='alice'?'Alice notice':'Bob notice',read:false}],
        reminders:[{id:'task-a',at:1796263200000,note:scope.uid==='alice'?'Alice reminder':'Bob reminder'}]};
    },
    makeRequestId:()=> 'fixture-'+(++nextRequest),
    async writeBoard(scope,route,intent){
      const command=structuredClone(intent);writes.push({uid:scope.uid,route,intent:command});
      const pending=writeHeld;if(pending)await pending.promise;
      if(writeResult)return {status:writeResult};
      const key=scope.uid+':'+command.requestId;
      if(receipts.has(key))return {...receipts.get(key),status:'already-applied'};
      let result;
      if(route==='task-edit'){
        if(scope.role==='viewer')return {status:'forbidden'};
        const row=tasks.find(r=>r.id===command.taskKey);if(!row||row.revision!==command.expectedRevision)return {status:'conflict'};
        Object.assign(row,{title:command.title,description:command.description,revision:row.revision+1});result={status:'updated',taskKey:row.id,revision:row.revision};
      }else if(route==='task-lifecycle'){
        if(scope.role==='viewer')return {status:'forbidden'};
        if(command.kind==='create'){
          const id='formalTask_'+command.requestId.split('-').at(-1).padStart(64,'0');
          const row={id,title:command.title,description:command.description,revision:1,lifecycleStatus:'未着手'};
          tasks.push(row);result={status:'applied',taskKey:id,revision:1};
        }else{
          const row=tasks.find(r=>r.id===command.taskKey);
          if(!row||!row.lifecycleStatus||row.revision!==command.expectedRevision)return {status:'conflict'};
          const revision=row.revision+1;
          if(command.kind==='delete'){
            if(!/^formalTask_[0-9a-f]{64}$/.test(row.id))return {status:'conflict'};
            tasks.splice(tasks.indexOf(row),1);
          }else if(command.kind==='status'&&command.status!==row.lifecycleStatus)Object.assign(row,{lifecycleStatus:command.status,revision});
          else return {status:'invalid-request'};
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
  return {calls,boardReads,writes,view,seedReorderTodos(){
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
