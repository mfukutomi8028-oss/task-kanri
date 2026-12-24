// Isolated candidate composition only. No CLI deployment, database access or
// change to the existing product Rules. A message or conversation commit by
// the trusted server is bound at commit time to the same current membership,
// device binding and roster label as every direct request. Only the Admin SDK's
// scoped auth override can carry a mutation claim; it is never minted for a client.
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.getPrototypeOf(v)===Object.prototype;
const exact=(o,keys)=>record(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const room='messagingV1/$roomId/';
const access='messagingAccessV1/$roomId/$uid/.read',stop='messagingControlV1/enabled/.read';
const serverWrites=new Set([room+'control/$conversationId/.write',room+'messages/$conversationId/$messageId/.write']);
// The scoped transaction must also read the exact row that it commits.
const serverReads=new Set([room+'control/$conversationId/.read',room+'messages/$conversationId/$messageId/.read']);
const reviewed=new Set([
 access,stop,
 room+'control/$conversationId/.read',room+'control/$conversationId/.write',
 room+'messages/$conversationId/$messageId/.read',room+'messages/$conversationId/$messageId/.write',
 room+'personal/$personId/$conversationId/$epoch/preferences/.read',
 ...['favorite','muted','archived','pinned'].map(k=>room+'personal/$personId/$conversationId/$epoch/preferences/'+k+'/.write'),
 room+'personal/$personId/$conversationId/$epoch/readCursor/.read',
 room+'personal/$personId/$conversationId/$epoch/readCursor/.write',
 room+'personal/$personId/$conversationId/$epoch/bookmarks/$messageId/.read',
 room+'personal/$personId/$conversationId/$epoch/bookmarks/$messageId/.write',
 room+'confirmationReceipts/$conversationId/$messageId/$round/.read',
 room+'confirmationReceipts/$conversationId/$messageId/$round/$personId/.read',
 room+'confirmationReceipts/$conversationId/$messageId/$round/$personId/.write',
 room+'reactions/$conversationId/$messageId/.read',room+'reactions/$conversationId/$messageId/$personId/.write',
 room+'sharedPins/$conversationId/$messageId/.read',room+'sharedPins/$conversationId/$messageId/.write',
 room+'activity/$conversationId/.read',room+'recordLinks/$type/$recordId/.read'
]);
const nativeKeys=['.read','.write','boardAccessV1','rooms','boardPrivateV1'];
const messagingKeys=['messagingAccessV1','messagingV1','messagingRosterV1','messagingControlV1'];
const direct="auth != null && auth.token.email_verified === true && auth.token.firebase.sign_in_provider === 'password' && auth.token.workboardMessageMutationV1 !== true && auth.token.workboardConversationMutationV1 !== true";
const board="root.child('boardAccessV1').child($roomId).child(auth.uid)";
const binding="root.child('messagingAccessV1').child($roomId).child(auth.uid)";
const field=(node,name)=>node+".child('"+name+"')";
const value=(node,name)=>field(node,name)+'.val()';
const name=value(board,'displayName'),person=value(binding,'personId');
const roster="root.child('messagingRosterV1').child($roomId).child('people').child("+person+")";
const approvedMember=[value(board,'approved')+' === true',field(board,'displayName')+'.isString()',name+'.length > 0',name+'.length <= 12','('+['viewer','editor','admin'].map(role=>value(board,'role')+" === '"+role+"'").join(' || ')+')'].join(' && ');
const membership=direct+' && '+approvedMember;
const bound=[approvedMember,value(binding,'approved')+' === true',value(binding,'active')+' === true',value(binding,'uid')+' === auth.uid',value(binding,'roomId')+' === $roomId',field(binding,'personId')+'.isString()',person+'.matches(/^p_[0-9a-f]{32}$/)',value(binding,'displayName')+' === '+name,field(roster,'displayName')+'.isString()',value(roster,'displayName')+' === '+name].join(' && ');
const active=direct+' && '+bound;
const claim=(on,off)=>'auth.token.'+on+' === true && auth.token.'+off+' !== true';
// Every Firebase client token, custom tokens included, carries a `firebase`
// section; the Admin SDK override does not. So no browser can use this branch.
const server='auth != null && auth.token.firebase == null && ('+claim('workboardMessageMutationV1','workboardConversationMutationV1')+' || '+claim('workboardConversationMutationV1','workboardMessageMutationV1')+')';
const stopPrefix="root.child('messagingControlV1').child('enabled').val() === true && ";
// A record link is created only in the same atomic update as its new record, by
// the person creating it, from a message that they can see at that moment. It is
// immutable afterwards. Before formal login, no browser may write links at all.
const linkWrite=(()=>{
 const target=path=>"root.child('messagingV1').child($roomId)."+path;
 const conversation="newData.child('conversationId').val()",control=target("child('control').child("+conversation+')'),member=control+".child('members').child("+person+')';
 const message=target("child('messages').child("+conversation+").child(newData.child('messageId').val())");
 const created=(type,collection)=>{
  const row='newData'+'.parent()'.repeat(5)+".child('rooms').child($roomId).child('"+collection+"').child($recordId)";
  return "($type === '"+type+"' && !root.child('rooms').child($roomId).child('"+collection+"').child($recordId).exists() && "+value(row,'id')+' === $recordId && '+value(row,'createdBy')+' === '+name+')';
 };
 return ['!data.exists()',"newData.child('createdBy').val() === "+person,"newData.child('createdAt').val() === now",
  conversation+'.matches(/^(self|dm|group)_[0-9a-z_]+$/)',"newData.child('messageId').val().matches(/^msg_[0-9a-z_]+$/)",
  value(control,'status')+" === 'active'",value(member,'active')+' === true',field(member,'joinedAt')+'.isNumber()',
  value(message,'createdAt')+' > '+value(member,'joinedAt'),'!'+field(message,'deletedAt')+'.exists()',
  '('+created('task','tasks')+' || '+created('schedule','schedules')+')'].join(' && ');
})();
const denied=v=>v===false||v==='false';
function roots(input,keys){
 if(!exact(input,['rules'])||!exact(input.rules,keys)||input.rules['.read']!==false||input.rules['.write']!==false)throw Error('Unexpected candidate root; review required');
 return input.rules;
}
export function composeFormalMessagingRules(native,messaging){
 const base=roots(native,nativeKeys),source=roots(messaging,['.read','.write',...messagingKeys]);
 const accessRoot=base.boardAccessV1,byRoom=accessRoot?.$roomId,byUid=byRoom?.$uid;
 if(!exact(accessRoot,['$roomId'])||!exact(byRoom,['$uid'])||!exact(byUid,['.read','.write'])||byUid['.write']!==false||typeof byUid['.read']!=='string')throw Error('Unexpected board membership boundary');
 if(!record(base.rooms)||!record(base.boardPrivateV1)||messagingKeys.some(k=>!record(source[k])))throw Error('Missing candidate namespace');
 const result=structuredClone(native),seen=new Set();
 for(const key of messagingKeys)result.rules[key]=structuredClone(source[key]);
 function walk(node,path){
  for(const [key,rule] of Object.entries(node)){
   const full=path+'/'+key;
   if(key==='.read'||key==='.write'){
    if(denied(rule))continue;
    if(!reviewed.has(full)||typeof rule!=='string'||(full===stop?rule!=='auth != null':!rule.startsWith(stopPrefix)))throw Error('Unreviewed messaging grant: '+full);
    seen.add(full);
    const gate=full===stop?direct:full===access?membership+' && auth.uid === $uid'
     :serverWrites.has(full)?server+' && '+bound
     :serverReads.has(full)?'('+direct+' || '+server+') && '+bound:active;
    node[key]='('+gate+') && ('+rule+')';
   }else if(record(rule))walk(rule,full);
  }
 }
 for(const key of messagingKeys)walk(result.rules[key],key);
 const link=result.rules.messagingV1?.$roomId?.recordLinks?.$type?.$recordId;
 if(!exact(link,['.read','.write'])||link['.write']!==false)throw Error('Unexpected record link boundary');
 link['.write']=stopPrefix+active+' && '+linkWrite;
 link.$other={'.validate':"$other === 'conversationId' || $other === 'messageId' || $other === 'createdBy' || $other === 'createdAt'"};
 if(seen.size!==reviewed.size)throw Error('Reviewed messaging grant missing; review required');
 return result;
}
