import {createStagedBrowserAccountSession} from '../../security/staged-browser-account-session.mjs';

// Local preview UI. The session snapshot is the only source of displayed authority.
// No protected board data is loaded here; authorization is enforced on the server.
const roles=Object.freeze({viewer:'閲覧者',editor:'編集者',admin:'管理者'});
const loginReasons=new Set(['signed-out','sign-in-failed']);
const waitReasons=new Set(['initializing','checking','signing-in']);
const notices=Object.freeze({
  'signed-out':'メールアドレスとパスワードを入力してください。',
  'sign-in-failed':'認証に失敗しました。メールアドレスとパスワードをご確認ください。',
  'email-unverified':'メールアドレスの確認が必要です。',
  'not-authorized':'利用権限を確認できません。管理者にお問い合わせください。',
  'not-authenticated':'本人確認が必要です。ログアウトしてやり直してください。',
  'logout-pending':'ログアウトは未確認です。もう一度ログアウトしてください。',
  'offline':'通信が切断されました。利用者の情報を非表示にしました。',
  'checking':'本人と利用権限を確認しています。',
  'signing-in':'本人確認を行っています。'
});
export function mountFormalAccountUi({document,window,roomId,readBoard,...adapters}={}){
  const ids=['status','authPanel','privatePanel','offlinePanel','verificationPanel','authForm','authTitle','demoAccountFields','account','formalAccountFields','formalEmail','password','passwordLabel','passwordHint','togglePassword','formalOptions','rememberAccount','requestReset','signIn','cancelSwitch','switchHint','displayName','role','writeAccess','draft','switchAccount','signOut','retry','lockedTitle','lockedDescription','lockedSignOut','sendVerification','checkVerification','verificationSignOut','formalBoardPanel','formalBoardStatus','formalBoardReload','formalTasks','formalTodos'];
  const ui=Object.fromEntries(ids.map(id=>[id,document.getElementById(id)]));
  if(ids.some(id=>!ui[id]))throw Error('Formal preview markup unavailable');
  let session, busy=false, disposed=false, snapshot={status:'locked',reason:'initializing'}, revision=0;
  let boardState=null,boardGeneration=0;
  const abort=new AbortController();
  const on=(target,event,fn)=>target.addEventListener(event,fn,{signal:abort.signal});
  function status(message,level='neutral'){ui.status.textContent=message;ui.status.dataset.level=level;}
  function mask(){ui.password.type='password';ui.togglePassword.setAttribute('aria-pressed','false');}
  function clearPassword(){ui.password.value='';mask();}
  function clearBoard(){boardGeneration++;boardState=null;ui.formalBoardPanel.hidden=true;ui.formalBoardStatus.textContent='';ui.formalTasks.replaceChildren();ui.formalTodos.replaceChildren();}
  function clearPrivate(){ui.draft.value='';clearPassword();clearBoard();}
  const sameScope=(board,scope)=>board&&['uid','roomId','role','displayName','canWriteShared'].every(key=>board[key]===scope[key]);
  function renderBoard(){
    const visible=typeof readBoard==='function'&&snapshot.status==='bound';
    ui.formalBoardPanel.hidden=!visible;
    ui.formalTasks.replaceChildren();ui.formalTodos.replaceChildren();
    ui.formalBoardStatus.textContent='';
    ui.formalBoardReload.disabled=!visible||boardState?.status==='loading';
    if(!visible)return;
    const rows=boardState?.data;
    if(!rows||!sameScope(rows,snapshot)){
      ui.formalBoardStatus.textContent=boardState?.status==='unavailable'?'\u696d\u52d9\u30c7\u30fc\u30bf\u3092\u8aad\u307f\u8fbc\u3081\u307e\u305b\u3093\u3002\u518d\u8aad\u307f\u8fbc\u307f\u3057\u3066\u304f\u3060\u3055\u3044\u3002':'\u8aad\u307f\u8fbc\u307f\u4e2d\u2026';
      return;
    }
    ui.formalBoardStatus.textContent='\u67b6\u7a7a\u30c7\u30fc\u30bf\u306e\u307f\u30fb\u95b2\u89a7\u5c02\u7528';
    function append(list,text){const li=document.createElement('li');li.textContent=text;list.append(li);}
    for(const task of rows.tasks)append(ui.formalTasks,task.title);
    for(const todo of rows.todos)append(ui.formalTodos,(todo.completed?'\u5b8c\u4e86 ':'\u672a\u5b8c\u4e86 ')+todo.text);
    if(!rows.tasks.length)append(ui.formalTasks,'\u30bf\u30b9\u30af\u306f\u3042\u308a\u307e\u305b\u3093');
    if(!rows.todos.length)append(ui.formalTodos,'ToDo\u306f\u3042\u308a\u307e\u305b\u3093');
  }
  async function loadBoard(){
    if(disposed||typeof readBoard!=='function'||snapshot.status!=='bound')return;
    const scope=snapshot,ticket=++boardGeneration;
    boardState={status:'loading'};renderBoard();
    const current=()=>!disposed&&ticket===boardGeneration&&snapshot===scope;
    try{
      const data=await readBoard(scope);
      if(!current())return;
      if(!sameScope(data,scope)||!Array.isArray(data.tasks)||!Array.isArray(data.todos)
        ||data.tasks.length>500||data.todos.length>500
        ||data.tasks.some(row=>typeof row?.title!=='string')
        ||data.todos.some(row=>typeof row?.text!=='string'||typeof row.completed!=='boolean'))throw Error('Invalid board projection');
      boardState={status:'ready',data};renderBoard();
    }catch{if(current()){boardState={status:'unavailable'};renderBoard();}}
  }
  ui.demoAccountFields.hidden=true;ui.account.disabled=true;ui.account.required=false;
  ui.formalAccountFields.hidden=false;ui.formalOptions.hidden=false;
  ui.formalEmail.disabled=false;ui.formalEmail.required=true;
  ui.rememberAccount.disabled=false;ui.rememberAccount.checked=false;ui.requestReset.disabled=false;
  ui.authForm.autocomplete='on';ui.password.autocomplete='current-password';
  ui.passwordLabel.textContent='パスワード';ui.authTitle.textContent='アカウントでログイン';ui.signIn.textContent='ログイン';
  ui.passwordHint.textContent='検証用：alice@example.invalid / Demo-Only-A!580、bob@example.invalid / Demo-Only-B!580。実際のアカウントは使用できません。';
  // The shared template's demo credentials remain visible only in the isolated preview.
  ui.switchHint.hidden=true;ui.cancelSwitch.hidden=true;
  function render(){
    const bound=snapshot.status==='bound',reason=snapshot.reason;
    const login=!bound&&loginReasons.has(reason),verify=!bound&&reason==='email-unverified';
    ui.authPanel.hidden=!login;ui.privatePanel.hidden=!bound;ui.verificationPanel.hidden=!verify;
    ui.offlinePanel.hidden=bound||login||verify||waitReasons.has(reason);
    ui.displayName.textContent=bound?snapshot.displayName:'-';
    ui.role.textContent=bound?(roles[snapshot.role]||'-'):'-';
    ui.writeAccess.textContent=bound?(snapshot.canWriteShared?'可（エミュレータ）':'不可（閲覧専用）'):'-';
    if(!bound)mask();
    ui.lockedTitle.textContent=reason==='logout-pending'?'ログアウトを再試行してください':'認証状態を確認できません';
    ui.lockedDescription.textContent=notices[reason]||'認証状態を再確認するか、ログアウトしてやり直してください。';
    ui.retry.hidden=reason==='logout-pending';ui.lockedSignOut.hidden=false;
    ui.lockedSignOut.textContent=reason==='logout-pending'?'ログアウトを再試行':'ログアウトしてやり直す';
    ui.authForm.setAttribute('aria-busy',String(busy));
    renderBoard();
    for(const id of ['formalEmail','password','togglePassword','rememberAccount','requestReset','signIn','switchAccount','signOut','retry','lockedSignOut','sendVerification','checkVerification','verificationSignOut'])ui[id].disabled=busy;
  }
  function publish(next){
    revision++;clearBoard();snapshot=next;
    if(next.status==='bound'){
      clearPassword();ui.formalEmail.value='';ui.rememberAccount.checked=false;
      status('本人確認が完了しました。','success');
    }else{
      if(next.reason==='signed-out'){clearPrivate();ui.formalEmail.value='';ui.rememberAccount.checked=false;}
      status(notices[next.reason]||'認証状態を確認できません。',waitReasons.has(next.reason)||loginReasons.has(next.reason)||next.reason==='email-unverified'?'neutral':'error');
      if(next.reason==='sign-in-failed')ui.status.dataset.level='error';
    }
    render();
    if(next.status==='bound')void loadBoard();
  }
  session=createStagedBrowserAccountSession({...adapters,clearPrivateState:clearPrivate});
  const unsubscribe=session.subscribe(publish);
  async function run(operation,ack){
    if(busy||disposed)return;
    busy=true;render();
    const before=revision;
    try{
      const result=await operation();
      if(!disposed)ack?.(result,revision===before);
    }catch{if(!disposed&&revision===before)status('処理を完了できませんでした。再試行してください。','error');}
    finally{busy=false;if(!disposed)render();}
  }
  function focusLogin(){if(!ui.authPanel.hidden)ui.formalEmail.focus();}
  function leave(switching=false){
    if(busy||disposed)return;
    if(snapshot.status==='bound'&&ui.draft.value.trim()&&!window.confirm('入力中のメモは保存されていません。破棄して操作を続けますか？'))return;
    clearPrivate();ui.formalEmail.value='';ui.rememberAccount.checked=false;
    void run(()=>session.signOut(),result=>{
      if(result.status==='signed-out'&&snapshot.reason==='signed-out'){
        status(switching?'別のアカウントでログインしてください。':'ログアウトしました。','success');
        queueMicrotask(focusLogin);
      }
    });
  }
  on(ui.authForm,'submit',event=>{
    event.preventDefault();if(busy||!loginReasons.has(snapshot.reason))return;
    if(!ui.authForm.reportValidity())return;
    const email=ui.formalEmail.value.trim(),password=ui.password.value,remember=ui.rememberAccount.checked;
    clearPassword();
    void run(()=>session.signIn({email,password,remember}),(result,unchanged)=>{
      if(unchanged&&['invalid','not-ready','unavailable','sign-out-required'].includes(result.status))status('ログインを開始できません。認証状態をご確認ください。','error');
    });
  });
  on(ui.togglePassword,'click',()=>{if(busy)return;const show=ui.password.type==='password';ui.password.type=show?'text':'password';ui.togglePassword.setAttribute('aria-pressed',String(show));});
  on(ui.formalEmail,'change',clearPassword);
  on(window,'blur',mask);
  // Before a page can enter the back-forward cache, purge its private DOM and
  // invalidate in-flight reads. Returning always requires a fresh authority check.
  on(window,'pagehide',()=>{clearPrivate();ui.formalEmail.value='';ui.rememberAccount.checked=false;session.pause();});
  on(window,'pageshow',()=>{void session.resume();});
  on(document,'visibilitychange',()=>{if(document.hidden)mask();});
  on(ui.requestReset,'click',()=>{
    if(busy||!loginReasons.has(snapshot.reason))return;
    clearPassword();if(!ui.formalEmail.reportValidity())return;
    const email=ui.formalEmail.value.trim();
    void run(()=>session.requestPasswordReset(email),(result,unchanged)=>{
      if(!unchanged||!loginReasons.has(snapshot.reason))return;
      status(result.status==='reset-requested'?'メールアドレスが登録されている場合は、再設定の案内が届きます。':'再設定を要求できませんでした。通信状態をご確認ください。',result.status==='reset-requested'?'success':'error');
    });
  });
  on(ui.sendVerification,'click',()=>{
    if(snapshot.reason!=='email-unverified')return;
    void run(()=>session.requestEmailVerification(),(result,unchanged)=>{
      if(!unchanged||snapshot.reason!=='email-unverified')return;
      status(result.status==='verification-requested'?'確認メールを要求しました。受信したリンクから確認してください。':'確認メールを要求できませんでした。','neutral');
    });
  });
  on(ui.checkVerification,'click',()=>{
    if(snapshot.reason!=='email-unverified')return;
    void run(()=>session.checkEmailVerification(),result=>{if(snapshot.reason==='email-unverified')status(result.status==='verification-checked'?'まだ確認が完了していません。':'確認状態を取得できませんでした。','neutral');});
  });
  on(ui.signOut,'click',()=>leave());on(ui.switchAccount,'click',()=>leave(true));
  on(ui.lockedSignOut,'click',()=>leave());on(ui.verificationSignOut,'click',()=>leave());
  on(ui.formalBoardReload,'click',()=>void loadBoard());
  on(ui.retry,'click',()=>void run(()=>session.refresh({force:true})));
  on(window,'beforeunload',event=>{if(snapshot.status==='bound'&&ui.draft.value.trim())event.preventDefault();});
  void session.setRoom(roomId);
  return Object.freeze({refresh:()=>session.refresh({force:true}),async dispose(){disposed=true;abort.abort();unsubscribe();clearPrivate();ui.privatePanel.hidden=true;ui.displayName.textContent='-';ui.role.textContent='-';ui.writeAccess.textContent='-';await session.dispose();}});
}
