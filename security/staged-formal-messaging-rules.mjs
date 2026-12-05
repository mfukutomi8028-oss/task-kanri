// Isolated composition only. Never combine with the permissive legacy rooms
// namespace or deploy this candidate until every runtime and migration gate passes.
const boardKeys=['roomsV2'];
const messagingKeys=['messagingAccessV1','messagingV1','messagingRosterV1','messagingControlV1'];
const boardRoom='roomsV2/$roomId/';
const msg='messagingV1/$roomId/',personal=msg+'personal/$personId/$conversationId/$epoch/';
const control=msg+'control/$conversationId/',message=msg+'messages/$conversationId/$messageId/';
const boardGrants=new Set([
  ...['tasks','schedules','knowledge','businessMemos','taskStarts'].map(k=>boardRoom+'shared/'+k+'/.read'),
  ...['todos','inbox','reminders'].map(k=>boardRoom+'personal/$uid/'+k+'/.read'),
  boardRoom+'access/members/$uid/.read'
]);
const messagingGrants=new Set([
  'messagingAccessV1/$roomId/$uid/.read','messagingControlV1/enabled/.read',
  control+'.read',control+'.write',message+'.read',message+'.write',
  personal+'preferences/.read',...['favorite','muted','archived','pinned'].map(k=>personal+'preferences/'+k+'/.write'),
  personal+'readCursor/.read',personal+'readCursor/.write',personal+'bookmarks/$messageId/.read',personal+'bookmarks/$messageId/.write',
  msg+'confirmationReceipts/$conversationId/$messageId/$round/.read',
  msg+'confirmationReceipts/$conversationId/$messageId/$round/$personId/.read',
  msg+'confirmationReceipts/$conversationId/$messageId/$round/$personId/.write',
  msg+'reactions/$conversationId/$messageId/.read',msg+'reactions/$conversationId/$messageId/$personId/.write',
  msg+'sharedPins/$conversationId/$messageId/.read',msg+'sharedPins/$conversationId/$messageId/.write',
  msg+'activity/$conversationId/.read',msg+'recordLinks/$type/$recordId/.read'
]);
const record=v=>v!==null&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype;
const denied=v=>v===false||v==='false';
function checkedRoot(source,keys){
  const rules=source?.rules;
  if(!record(source)||!record(rules)||!denied(rules['.read'])||!denied(rules['.write'])
    ||Object.keys(rules).some(k=>!['.read','.write',...keys].includes(k))||keys.some(k=>!record(rules[k])))throw Error('Unsafe Rules root');
  return structuredClone(rules);
}
const room="root.child('roomsV2').child($roomId)";
const profile=room+".child('internal').child('identities').child(auth.uid)";
const role=room+".child('access').child('members').child(auth.uid).val()";
const person=profile+".child('personId').val()";
const binding="root.child('messagingAccessV1').child($roomId).child(auth.uid)";
const browserProof="auth.token.workboardFormalAccountV1 !== true && auth.token.workboardConversationMutationV1 !== true && auth.token.workboardMessageMutationV1 !== true && auth.token.email_verified === true && auth.token.firebase.sign_in_provider === 'password'";
const notSuspended="!"+profile+".child('suspendedAt').exists() && !"+profile+".child('suspendedByUid').exists()";
const account=profile+".child('approved').val() === true && "+notSuspended+" && ("+['viewer','editor','admin'].map(r=>role+" === '"+r+"'").join(' || ')+")";
const mapped=account+" && "+profile+".child('personId').isString() && "+person+".matches(/^p_[0-9a-f]{32}$/) && "+room+".child('internal').child('messagingAccountUids').child("+person+").val() === auth.uid && "+profile+".child('displayName').isString()";
const activeBinding=binding+".child('approved').val() === true && "+binding+".child('active').val() === true && "+binding+".child('uid').val() === auth.uid && "+binding+".child('roomId').val() === $roomId && "+binding+".child('personId').val() === "+person+" && "+binding+".child('displayName').val() === "+profile+".child('displayName').val()";
function messagingGate(path){
  if(path==='messagingControlV1/enabled/.read')return 'auth != null && ('+browserProof+')';
  if(path==='messagingAccessV1/$roomId/$uid/.read')return 'auth != null && ('+browserProof+') && '+mapped;
  let proof=browserProof;
  // Server-issued scoped overrides must explicitly attest formal-account mode.
  // The legacy override remains insufficient. Exact scope is required even for
  // the original rule's ordinary member-read branch.
  if(path.startsWith(control)||path.startsWith(message)){
    const isMessage=path.startsWith(message);
    const ownMarker=isMessage?'workboardMessageMutationV1':'workboardConversationMutationV1';
    const otherMarker=isMessage?'workboardConversationMutationV1':'workboardMessageMutationV1';
    const scoped="auth.token.workboardFormalAccountV1 === true && auth.token."+ownMarker+" === true && auth.token."+otherMarker+" !== true && auth.token.roomId === $roomId && auth.token.conversationId === $conversationId && auth.token.personId === "+person+(isMessage?' && auth.token.messageId === $messageId':'');
    proof='('+browserProof+') || ('+scoped+')';
  }
  return 'auth != null && '+mapped+' && '+activeBinding+' && ('+proof+')';
}
function constrain(rules,grants,gate){
  const seen=new Set();
  function walk(node,path=''){
    if(!record(node))throw Error('Unexpected Rules node: '+path);
    for(const [key,value] of Object.entries(node)){
      const next=path?path+'/'+key:key;
      if(key==='.read'||key==='.write'){
        if(denied(value))continue;
        if(typeof value!=='string'||!value.trim()||!grants.has(next))throw Error('Unexpected Rules grant: '+next);
        seen.add(next);
        node[key]='('+gate(next)+') && ('+value+')';
      }else if(!key.startsWith('.'))walk(value,next);
      else if(!['.validate','.indexOn'].includes(key))throw Error('Unexpected Rules directive: '+next);
    }
  }
  walk(rules);
  for(const path of grants)if(!seen.has(path))throw Error('Missing reviewed Rules grant: '+path);
}
export function createFormalMessagingRulesCandidate(board,messaging){
  const boardRules=checkedRoot(board,boardKeys),messageRules=checkedRoot(messaging,messagingKeys);
  // Existing board grants already require verified password, membership and
  // approval. Add the same persisted suspension fence, not a new permission.
  constrain(boardRules,boardGrants,()=> 'auth != null && ('+browserProof+') && '+notSuspended);
  constrain(messageRules,messagingGrants,messagingGate);
  return {rules:{...boardRules,...messageRules,'.read':false,'.write':false}};
}
