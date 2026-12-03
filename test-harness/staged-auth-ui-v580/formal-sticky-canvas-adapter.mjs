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
// The existing canvas consumes a presentation view, not canonical RTDB
// records. Keep private timestamps and unrelated stored fields out of it.
const locked=freeze({status:'locked',ownerUid:'',ownerRoom:'',notes:[]});
function panelSnapshot(board,scope,canEdit){
  if(!boardShape(board,scope)||!Array.isArray(board.stickyCanvasOrder)||
    board.stickyCanvasOrder.length!==board.stickyNotes.length||new Set(board.stickyCanvasOrder).size!==board.stickyNotes.length)return locked;
  const rank=new Map(board.stickyCanvasOrder.map((id,i)=>[id,i]));
  if(!board.stickyNotes.every(row=>rank.has(row.id)&&canEdit(row)))return locked;
  const notes=board.stickyNotes.map(row=>{
    const {revisions,formatRuns,color,layout,mobileOrder}=row.editor;
    return {id:row.id,ownerUid:scope.uid,roomId:scope.roomId,creationOrder:rank.get(row.id),
      content:{revision:revisions.content,text:row.text,...(formatRuns.length?{format:{revision:revisions.content,runs:formatRuns.map(run=>({...run}))}}:{})},
      appearance:{revision:revisions.appearance,color},layout:{revision:revisions.layout,x:layout.x,y:layout.y,width:layout.width,height:layout.height,zIndex:layout.zIndex,page:layout.page},
      mobile:{revision:revisions.mobile,order:mobileOrder},mobileMoves:Array.isArray(row.mobileMoves)?['up','down'].filter(direction=>row.mobileMoves.includes(direction)):[]};
  });
  return freeze({status:'ready',ownerUid:scope.uid,ownerRoom:scope.roomId,notes});
}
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
  const listeners=new Set();
  const alive=()=>{try{return !disposed&&isCurrent()===true;}catch{return false;}};
  function notify(listener,value){try{listener(value);}catch{/* A presentation error cannot change a confirmed write outcome. */}}
  function dispose(){
    if(disposed)return;
    disposed=true;pending=null;const current=[...listeners];listeners.clear();
    for(const listener of current)notify(listener,locked);
  }
  function readSnapshot(){
    if(!alive()){dispose();return locked;}
    try{return panelSnapshot(getBoard(),identity,canEdit);}catch{return locked;}
  }
  function refresh(){
    if(!alive()){dispose();return locked;}
    const value=readSnapshot();
    for(const listener of [...listeners]){
      if(!alive()){dispose();return locked;}
      if(listeners.has(listener))notify(listener,value);
    }
    return value;
  }
  function subscribe(listener){
    if(typeof listener!=='function')throw new TypeError('Listener required');
    if(!alive()){dispose();notify(listener,locked);return ()=>{};}
    listeners.add(listener);notify(listener,readSnapshot());
    return ()=>listeners.delete(listener);
  }
  const unavailable=()=>{dispose();return failure('unavailable');};
  function pendingState(){if(!alive()){dispose();return null;}return pending?.phase??null;}
  async function completeReadback(entry){
    let board;
    try{board=await readBoard(identity);}catch{board=null;}
    if(!alive()||pending!==entry)return unavailable();
    if(!boardShape(board,identity))return failure('readback-unavailable');
    try{if(publishBoard(board)!==true)return failure('readback-unavailable');}catch{return failure('readback-unavailable');}
    if(!alive()||pending!==entry)return unavailable();
    pending=null;refresh();return alive()?entry.outcome:unavailable();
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
      const board=getBoard();if(panelSnapshot(board,identity,canEdit).status!=='ready')return failure('unavailable');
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
  return Object.freeze({dispatch,retryPending,pendingState,readSnapshot,refresh,subscribe,dispose});
}

// Keep the panel's original dispatch promise alive through explicit recovery.
// Its content-save session advances only when that very operation succeeds.
// The adapter remains the sole authority for writes, receipts and readback.
export function createFormalStickyCanvasService({adapter,onState=()=>{}}={}){
  if(!adapter||['dispatch','retryPending','pendingState','subscribe','refresh','readSnapshot','dispose'].some(key=>typeof adapter[key]!=='function')||typeof onState!=='function')throw new TypeError('Invalid sticky panel service');
  let closed=false,active=null,phase='idle';
  const queue=[];
  const state=()=>phase;
  function announce(next){
    phase=next;
    try{onState(next);}catch{/* Presentation feedback must not interrupt recovery. */}
  }
  function finish(entry,result){
    if(closed||active!==entry)return;
    active=null;entry.resolve(result);
    drain();
  }
  function drain(){
    if(closed||active)return;
    if(!queue.length){announce('idle');return;}
    active=queue.shift();void attempt(active,false);
  }
  async function attempt(entry,retrying){
    announce(retrying?'retrying':'saving');
    let result;
    try{result=await (retrying?adapter.retryPending():adapter.dispatch(entry.command));}
    catch{result=failure('unavailable');}
    if(closed||active!==entry)return failure('unavailable');
    const pending=adapter.pendingState();
    if(pending==='unconfirmed'||pending==='readback'){
      announce(pending);
      return failure(pending==='unconfirmed'?'unconfirmed':'readback-unavailable');
    }
    finish(entry,result);return result;
  }
  function dispatch(command){
    if(closed)return Promise.resolve(failure('unavailable'));
    // Only automatic content saves may wait behind another operation. Never
    // queue a new gesture or a move whose neighbour can change during recovery.
    if(active&&(command?.type!=='sticky.content'||queue.length>=200))return Promise.resolve(failure('busy'));
    let captured;
    try{captured=copyIntent(command);}catch{return Promise.resolve(failure('invalid-request'));}
    return new Promise(resolve=>{queue.push({command:captured,resolve});drain();});
  }
  function retryPending(){
    if(closed||!active)return Promise.resolve(failure('unavailable'));
    if(phase!=='unconfirmed'&&phase!=='readback')return Promise.resolve(failure('busy'));
    return attempt(active,true);
  }
  function dispose(){
    if(closed)return;
    closed=true;const entries=[...(active?[active]:[]),...queue];active=null;queue.length=0;
    adapter.dispose();for(const entry of entries)entry.resolve(failure('unavailable'));
    announce('disposed');
  }
  return Object.freeze({dispatch,retryPending,state,subscribe:adapter.subscribe,refresh:adapter.refresh,readSnapshot:adapter.readSnapshot,dispose});
}

// Own the isolated view's DOM and recovery controls, not its data. The actual
// Origin panel is supplied unchanged; no second canvas/editor is created.
export function mountFormalStickyCanvas({host,status,retry,adapter,createPanel,onState=()=>{}}={}){
  if(!host?.ownerDocument||!status||!retry||typeof createPanel!=='function'||typeof onState!=='function')throw new TypeError('Invalid sticky canvas mount');
  const root=host.shadowRoot??host.attachShadow({mode:'open'});
  const container=host.ownerDocument.createElement('div');root.replaceChildren(container);
  const abort=new host.ownerDocument.defaultView.AbortController();
  let closed=false,panel=null;
  const labels={idle:'自動保存：入力後に保存します。',saving:'保存・読み出し中…',unconfirmed:'保存結果は未確認です。同じ操作を再試行してください。',readback:'保存結果を確認しました。最新データの読み出しを再試行してください。',retrying:'確認・再試行中…'};
  function render(phase){
    if(closed)return;
    const recoverable=phase==='unconfirmed'||phase==='readback';
    host.inert=recoverable||phase==='retrying';
    retry.hidden=!recoverable&&phase!=='retrying';retry.disabled=!recoverable;
    retry.textContent=phase==='readback'?'読み出しを再試行':'同じ操作を再試行';
    status.textContent=labels[phase]??'';
    onState(phase);
  }
  const service=createFormalStickyCanvasService({adapter,onState:render});
  function dispose(){
    if(closed)return;
    closed=true;abort.abort();
    try{panel?.destroy();}finally{service.dispose();root.replaceChildren();host.inert=false;retry.hidden=true;retry.disabled=true;status.textContent='';}
  }
  try{
    retry.addEventListener('click',()=>void service.retryPending(),{signal:abort.signal});
    panel=createPanel({container,shadowRoot:root,service,onStatus:message=>{
      if(!closed&&service.state()==='idle')status.textContent=String(message);
    }});
    render('idle');
  }catch(error){dispose();throw error;}
  return Object.freeze({state:service.state,hasPending:()=>!closed&&(service.state()!=='idle'||Boolean(panel.hasPending())),refresh:service.refresh,dispose});
}
