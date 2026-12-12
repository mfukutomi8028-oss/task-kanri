// Operator-only room membership provisioning. Never expose this adapter to the browser.
// Membership records are immutable in identity; change role or revoke explicitly.
const reserved=new Set(['__proto__','constructor','prototype']);
const roles=new Set(['viewer','editor','admin']);
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)
  &&[Object.prototype,null].includes(Object.getPrototypeOf(value));
const safeRoom=value=>typeof value==='string'&&value.length>0&&value.length<=60
  &&!/[.#$\/\[\]\u0000-\u001f\u007f]/.test(value)&&!reserved.has(value);
const safeUid=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value)&&!reserved.has(value);
const safeName=value=>typeof value==='string'&&value.length>0&&value.length<=12
  &&value===value.normalize('NFKC')&&!/[\s\u0000-\u001f\u007f]/.test(value);
const safeEmail=value=>typeof value==='string'&&value.length>=3&&value.length<=254
  &&value===value.trim()&&!/[\s\u0000-\u001f\u007f]/.test(value)
  &&/^[^@]+@[^@]+\.[^@]+$/.test(value);
const exact=(value,keys)=>record(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const fail=status=>({status});
function normalizeEmail(value){return value.toLowerCase();}
function readMemberships(value){
  if(value===null)return {};
  if(!record(value)||Object.keys(value).length>1000)return null;
  const names=new Set();
  for(const [uid,profile] of Object.entries(value)){
    if(!safeUid(uid)||!exact(profile,['approved','role','displayName'])
      ||typeof profile.approved!=='boolean'||!roles.has(profile.role)||!safeName(profile.displayName)
      ||names.has(profile.displayName))return null;
    names.add(profile.displayName);
  }
  return value;
}
function activeAdmins(room){
  return Object.entries(room).filter(([,profile])=>profile.approved===true&&profile.role==='admin').length;
}
function decide(roomValue,command){
  const room=readMemberships(roomValue);
  if(room===null)return fail('unavailable');
  const current=room[command.uid];
  if(command.action==='grant-access'){
    if(current){
      if(current.approved===true&&current.displayName===command.displayName&&current.role===command.role)
        return {status:'ok',changed:false,value:room};
      return fail('conflict');
    }
    if(Object.keys(room).length>=1000)return fail('limit');
    if(Object.values(room).some(profile=>profile.displayName===command.displayName))return fail('conflict');
    return {status:'ok',changed:true,value:{...room,[command.uid]:{approved:true,role:command.role,displayName:command.displayName}}};
  }
  if(!current)return fail('not-found');
  if(command.action==='change-role'){
    if(current.approved!==true)return fail('conflict');
    if(current.role===command.role)return {status:'ok',changed:false,value:room};
    if(current.role==='admin'&&activeAdmins(room)<=1)return fail('last-admin');
    return {status:'ok',changed:true,value:{...room,[command.uid]:{...current,role:command.role}}};
  }
  if(command.action==='revoke-access'){
    if(current.approved===false)return {status:'ok',changed:false,value:room};
    if(current.role==='admin'&&activeAdmins(room)<=1)return fail('last-admin');
    return {status:'ok',changed:true,value:{...room,[command.uid]:{...current,approved:false}}};
  }
  if(command.action==='reactivate-access'){
    if(current.approved===true)return {status:'ok',changed:false,value:room};
    return {status:'ok',changed:true,value:{...room,[command.uid]:{...current,approved:true}}};
  }
  return fail('invalid');
}
const mutating=new Set(['grant-access','change-role','revoke-access','reactivate-access']);
const allowed={
  'create-account':['action','email'],
  'grant-access':['action','roomId','uid','displayName','role'],
  'change-role':['action','roomId','uid','role'],
  'revoke-access':['action','roomId','uid'],
  'reactivate-access':['action','roomId','uid'],
  'inspect-access':['action','roomId','uid'],
  'list-access':['action','roomId']
};
function validCommand(command){
  if(!record(command)||!Object.hasOwn(allowed,command.action)
    ||Object.keys(command).some(key=>!allowed[command.action].includes(key)))return false;
  if(command.action==='create-account')return safeEmail(command.email);
  if(!safeRoom(command.roomId))return false;
  if(command.action==='list-access')return true;
  if(!safeUid(command.uid))return false;
  if(command.action==='grant-access')return safeName(command.displayName)&&roles.has(command.role);
  if(command.action==='change-role')return roles.has(command.role);
  return true;
}
export function createBoardAccessAdmin({lookupUserByEmail,createUser,lookupUser,readRoom,transactRoom}={}){
  if([lookupUserByEmail,createUser,lookupUser,readRoom,transactRoom].some(fn=>typeof fn!=='function'))
    throw new TypeError('Trusted board access administration adapters required');
  async function run(command,{apply=false}={}){
    if(typeof apply!=='boolean'||!validCommand(command)
      ||apply&&!mutating.has(command.action)&&command.action!=='create-account')return fail('invalid');
    try{
      if(command.action==='create-account'){
        const email=normalizeEmail(command.email);
        if(await lookupUserByEmail(email))return fail('already-exists');
        if(!apply)return {status:'ok',changed:true,applied:false,emailVerified:false};
        let user;
        try{user=await createUser({email,emailVerified:false,disabled:false});}
        catch(error){return fail(error?.code==='auth/email-already-exists'?'already-exists':'unavailable');}
        if(!user||!safeUid(user.uid)||user.emailVerified!==false||user.disabled!==false)return fail('unavailable');
        return {status:'ok',changed:true,applied:true,uid:user.uid,emailVerified:false,passwordSetupRequired:true};
      }
      if(command.action==='inspect-access'||command.action==='list-access'){
        const room=readMemberships(await readRoom({roomId:command.roomId}));
        if(room===null)return fail('unavailable');
        if(command.action==='list-access'){
          const members=Object.entries(room).map(([uid,profile])=>({uid,...profile}))
            .sort((a,b)=>a.uid.localeCompare(b.uid));
          return {status:'ok',roomId:command.roomId,members};
        }
        return Object.hasOwn(room,command.uid)
          ?{status:'ok',roomId:command.roomId,uid:command.uid,membership:room[command.uid]}
          :{status:'not-found'};
      }
      if(command.action==='grant-access'||command.action==='change-role'||command.action==='reactivate-access'){
        const user=await lookupUser(command.uid);
        // UserRecord.providerData lists linked identity providers and is not a
        // reliable indicator of email/password sign-in capability. Verify the
        // account's state here; the ID token's signInProvider and RTDB Rules
        // enforce password authentication at the actual board access boundary.
        if(user?.uid!==command.uid||user.disabled!==false||user.emailVerified!==true)return fail('forbidden');
      }
      const scope=Object.freeze({roomId:command.roomId});
      if(!apply){
        const result=decide(await readRoom(scope),command);
        return result.status==='ok'?{status:'ok',changed:result.changed,applied:false}:fail(result.status);
      }
      const tx=await transactRoom(scope,current=>decide(current,command));
      const result=tx?.decision;
      if(!result||typeof tx.committed!=='boolean'||result.status==='ok'
        &&(typeof result.changed!=='boolean'||tx.committed!==result.changed)
        ||result.status!=='ok'&&tx.committed)return fail('unavailable');
      return result.status==='ok'?{status:'ok',changed:result.changed,applied:tx.committed}:fail(result.status);
    }catch(_){return fail('unavailable');}
  }
  return Object.freeze({run});
}
