// 担当者の登録。重複した保存を防ぎ、共同データへ1回だけ書く。
(function installUserAddFixV155(){
  const W=window.WorkBoardWorkflowV152||window.WorkBoardWorkflowV150;
  const normalize=v=>String(v||'').normalize('NFKC').toLowerCase().replace(/\s+/g,'');
  const roomId=()=>String(W?.ROOM_ID||new URLSearchParams(location.search).get('room')||localStorage.getItem('systemTaskRoomId')||'default').replace(/[.#$/\[\]]/g,'-').slice(0,60);
  const usersKey=()=>`system-task-users:${roomId()}`;
  const colorsKey=()=>`system-task-user-colors:${roomId()}`;
  const readJson=(key,fallback)=>{try{const value=JSON.parse(localStorage.getItem(key)||'');return value??fallback}catch(_){return fallback}};
  const readUsers=()=>{const users=readJson(usersKey(),[]);return Array.isArray(users)?users.map(x=>String(x||'')).filter(Boolean):[]};
  const readColors=()=>{const colors=readJson(colorsKey(),{});return colors&&typeof colors==='object'&&!Array.isArray(colors)?colors:{}};
  const hasUser=(users,name)=>users.some(user=>normalize(user)===normalize(name));

  async function addLocalOnly(name,color){
    const users=readUsers();if(hasUser(users,name))return{ok:false,duplicate:true};
    const colors=readColors();users.push(name);colors[name]=color;
    localStorage.setItem(usersKey(),JSON.stringify(users));localStorage.setItem(colorsKey(),JSON.stringify(colors));
    return{ok:true,localOnly:true};
  }

  async function addRemote(name,color){
    const r=await W?.ensureRemote?.();
    if(!r){
      if(W?.dependencyState?.()==='local-only')return addLocalOnly(name,color);
      throw new Error('共同データへ接続できないため、ユーザーを追加できませんでした。通信状態を確認してください。');
    }
    let duplicate=false;
    const metaRef=r.ref(r.db,`roomsV2/${roomId()}/shared/meta`),now=Date.now();
    const tx=await r.runTransaction(metaRef,current=>{
      const meta=current&&typeof current==='object'?current:{};
      const users=Array.isArray(meta.users)?[...meta.users]:readUsers();
      if(hasUser(users,name)){duplicate=true;return}
      users.push(name);
      const userColors=meta.userColors&&typeof meta.userColors==='object'&&!Array.isArray(meta.userColors)?{...meta.userColors}:readColors();
      userColors[name]=color;
      const revisions=meta._revisions&&typeof meta._revisions==='object'?{...meta._revisions}:{};
      for(const field of ['users','userColors','usersUpdatedAt'])revisions[field]=Number(revisions[field]||0)+1;
      return{...meta,users,userColors,usersUpdatedAt:now,_revisions:revisions};
    },{applyLocally:false});
    if(!tx.committed){if(duplicate)return{ok:false,duplicate:true};throw new Error('ユーザー情報の保存処理を完了できませんでした。再試行してください。')}
    const verify=await r.get(metaRef),meta=verify.val()||{};
    if(!Array.isArray(meta.users)||!hasUser(meta.users,name)||String(meta.userColors?.[name]||'').toLowerCase()!==String(color).toLowerCase())throw new Error('保存結果を共同データで確認できませんでした。画面を更新して状態を確認してください。');
    return{ok:true};
  }

  // メンバー承認の画面も、同じ保存処理で担当者を追加する。
  window.WorkBoardUserRegistration=Object.freeze({add:addRemote});

})();
