// Staged command boundary for the existing Origin sticky panel. The adapter
// never chooses a Firebase path or performs a database write. Its caller must
// provide the authenticated board projection/transport and destroy the adapter
// when that account or its authorization generation changes.
const groups=['content','appearance','layout','mobile'];
const scopeKeys=['uid','roomId','displayName','role','canWriteShared'];
const own=(value,key)=>Object.hasOwn(value,key);
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.getPrototypeOf(value)===Object.prototype;
const exact=(value,keys)=>record(value)&&Object.keys(value).length===keys.length&&keys.every(key=>own(value,key));
const key=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value)&&!['constructor','prototype','__proto__'].includes(value);
const requestKey=value=>key(value)&&value.length<=80&&/^[A-Za-z0-9]/.test(value);
const revision=value=>Number.isSafeInteger(value)&&value>=0&&value<Number.MAX_SAFE_INTEGER;
const failure=error=>({ok:false,error});
const sameScope=(board,scope)=>record(board)&&scopeKeys.every(k=>board[k]===scope[k]);
const boardShape=(board,scope)=>sameScope(board,scope)&&Array.isArray(board.stickyNotes)&&board.stickyNotes.length<=200&&
  board.stickyNotes.every(row=>record(row)&&key(row.id)&&typeof row.text==='string'&&row.text.length<=2000)&&
  new Set(board.stickyNotes.map(row=>row.id)).size===board.stickyNotes.length;
const freeze=value=>{if(value!==null&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}return value;};
const copyIntent=value=>freeze(JSON.parse(JSON.stringify(value)));
const base=['type','ownerUid','ownerRoom'];
const fields={content:['text','format'],appearance:['color'],layout:['x','y','width','height','zIndex','page']};

function translate(command,board,scope,canEdit){
  if(!record(command)||command.ownerUid!==scope.uid||command.ownerRoom!==scope.roomId)return failure('unavailable');
  const {type,id,expectedRevision,values}=command;
  if(type==='sticky.create'){
    if(!exact(command,[...base,'page'])||!Number.isInteger(command.page)||command.page<1||command.page>5)return failure('invalid-request');
    if(board.stickyNotes.length>=200)return failure('limit-reached');
    return {kind:'create',page:command.page};
  }
  if(!key(id))return failure('invalid-request');
  const row=board.stickyNotes.find(item=>item.id===id);
  if(!row||!canEdit(row)||!exact(row.editor?.revisions,groups)||!groups.every(k=>revision(row.editor.revisions[k])))return failure('conflict');
  const rev=row.editor.revisions;
  if(type==='sticky.delete'){
    if(!exact(command,[...base,'id','expectedRevisions'])||!exact(command.expectedRevisions,groups)||!groups.every(k=>revision(command.expectedRevisions[k])))return failure('invalid-request');
    if(groups.some(k=>command.expectedRevisions[k]!==rev[k]))return failure('conflict');
    return {kind:'delete',noteId:id,expectedRevisions:Object.fromEntries(groups.map(k=>[k,rev[k]]))};
  }
  if(type==='sticky.mobileMove'){
    if(!exact(command,[...base,'id','direction'])||!['up','down'].includes(command.direction))return failure('invalid-request');
    if(!Array.isArray(row.mobileMoves)||!row.mobileMoves.includes(command.direction))return failure('conflict');
    return {kind:'move',noteId:id,direction:command.direction,expectedRevision:rev.mobile,expectedLayoutRevision:rev.layout};
  }
  const field=typeof type==='string'&&type.startsWith('sticky.')?type.slice(7):'';
  if(!own(fields,field)||!exact(command,[...base,'id','expectedRevision','values'])||!revision(expectedRevision)||!record(values))return failure('invalid-request');
  const keys=Object.keys(values);
  if(!keys.length||keys.some(k=>!fields[field].includes(k)))return failure('invalid-request');
  if(field==='content'){
    if(typeof values.text!=='string'||values.text.length>2000)return failure('invalid-request');
    if(own(values,'format')&&values.format!==null&&(!exact(values.format,['text','runs'])||values.format.text!==values.text||!Array.isArray(values.format.runs)||values.format.runs.length>512))return failure('invalid-request');
  }else if(field==='appearance'){
    if(typeof values.color!=='string')return failure('invalid-request');
  }else if(keys.some(k=>!Number.isSafeInteger(values[k])))return failure('invalid-request');
  // Never rebase a gesture on a newer projection: use the revision captured
  // when the gesture/editor opened. The server checks it again atomically.
  if(expectedRevision!==rev[field])return failure('conflict');
  return {kind:'update',noteId:id,field,expectedRevision,values};
}

// publishBoard must be synchronous and apply the caller's full-board validation
// before replacing visible state, returning true only after acceptance. The
// adapter only validates sticky shape/scope;
// it does not implement a parallel board reader or note store.
export function createFormalStickyCanvasAdapter({scope,getBoard,writeBoard,readBoard,isCurrent,makeRequestId,canEdit,publishBoard}={}){
  if(!record(scope)||scope.status!=='bound'||!key(scope.uid)||!key(scope.roomId)||typeof scope.displayName!=='string'||!['viewer','editor','admin'].includes(scope.role)||scope.canWriteShared!==(scope.role!=='viewer')||
    [getBoard,writeBoard,readBoard,isCurrent,makeRequestId,canEdit,publishBoard].some(fn=>typeof fn!=='function'))throw new TypeError('Invalid sticky canvas adapter');
  const identity=Object.freeze({...scope});
  let disposed=false,pending=null;
  const alive=()=>{try{return !disposed&&isCurrent()===true;}catch{return false;}};
  function dispose(){disposed=true;pending=null;}
  const unavailable=()=>{dispose();return failure('unavailable');};
  function pendingState(){if(!alive()){dispose();return null;}return pending?.phase??null;}
  async function completeReadback(entry){
    let board;
    try{board=await readBoard(identity);}catch{board=null;}
    if(!alive()||pending!==entry)return unavailable();
    if(!boardShape(board,identity))return failure('readback-unavailable');
    try{if(publishBoard(board)!==true)return failure('readback-unavailable');}catch{return failure('readback-unavailable');}
    if(!alive()||pending!==entry)return unavailable();
    pending=null;return entry.outcome;
  }
  async function attempt(entry){
    if(!alive()||pending!==entry)return unavailable();
    if(entry.inFlight)return failure('busy');
    entry.inFlight=true;
    try{
      if(entry.phase==='readback')return await completeReadback(entry);
      const retrying=entry.phase==='unconfirmed';
      let result;
      try{result=await writeBoard(identity,'sticky-write',entry.intent,()=>alive()&&pending===entry);}catch{result=null;}
      if(!alive()||pending!==entry)return unavailable();
      // writeBoard is the existing authenticated transport, which checks the
      // deterministic creation ID and exact historical ACK. Never synthesize
      // a local record from the request or resurrect one after replay.
      const applied=exact(result,['status','noteId'])&&['applied','already-applied'].includes(result.status)&&key(result.noteId)&&
        (entry.intent.kind==='create'?/^formalNote_[0-9a-f]{64}$/.test(result.noteId):result.noteId===entry.intent.noteId);
      if(applied){entry.outcome={ok:true,id:result.noteId};entry.phase='readback';return await completeReadback(entry);}
      if(!retrying&&result?.status==='conflict'){
        entry.outcome=failure('conflict');entry.phase='readback';return await completeReadback(entry);
      }
      if(!retrying&&result?.status==='invalid-request'){pending=null;return failure('invalid-request');}
      entry.phase='unconfirmed';return failure('unconfirmed');
    }finally{entry.inFlight=false;}
  }
  async function dispatch(command){
    if(!alive())return unavailable();
    if(pending)return failure(pending.inFlight?'busy':pending.phase==='readback'?'readback-unavailable':'unconfirmed');
    let translated,intent;
    try{
      const board=getBoard();if(!boardShape(board,identity))return failure('unavailable');
      translated=translate(command,board,identity,canEdit);
      if(translated.ok===false)return translated;
      const requestId=makeRequestId();if(!requestKey(requestId))return failure('invalid-request');
      intent=copyIntent({...translated,requestId});
    }catch{return failure('invalid-request');}
    if(!alive())return unavailable();
    const entry={intent,phase:'sending',inFlight:false,outcome:null};pending=entry;
    return attempt(entry);
  }
  async function retryPending(){
    if(!alive())return unavailable();
    return pending?attempt(pending):failure('unavailable');
  }
  return Object.freeze({dispatch,retryPending,pendingState,dispose});
}
