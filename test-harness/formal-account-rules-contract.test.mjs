// Structural checks only. The real RTDB engine is exercised by test:rules:v577.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const {rules}=JSON.parse(readFileSync(new URL('../security/database.rules.v577.candidate.json',import.meta.url),'utf8'));
const shared=['tasks','schedules','knowledge','businessMemos','taskStarts'];
const personal=['todos','inbox','reminders'];
const room=rules.roomsV2.$roomId;
function walk(node,path='',found=[]){
  for(const [key,value] of Object.entries(node)){
    if(key.startsWith('.'))found.push([path,key,value]);
    else {assert.ok(value&&typeof value==='object'&&!Array.isArray(value));walk(value,path+'/'+key,found);}
  }
  return found;
}
const entries=walk(rules);
const grants=entries.filter(([,kind,value])=>kind==='.read'&&value!==false);
const grantPaths=[...shared.map(k=>'/roomsV2/$roomId/shared/'+k),...personal.map(k=>'/roomsV2/$roomId/personal/$uid/'+k),'/roomsV2/$roomId/access/members/$uid'];
const formal="auth != null && auth.token.email_verified === true && auth.token.firebase.sign_in_provider === 'password' && ";
const approved="(root.child('roomsV2').child($roomId).child('internal').child('identities').child(auth.uid).child('approved').val() === true) && ";
const role="root.child('roomsV2').child($roomId).child('access').child('members').child(auth.uid).val()";
const membership="("+role+" === 'viewer' || "+role+" === 'editor' || "+role+" === 'admin')";

test('formal candidate allows reads only at the reviewed nine paths, never a parent or legacy namespace',()=>{
  assert.deepEqual(grants.map(([path])=>path).sort(),grantPaths.sort());
  assert.equal(rules['.read'],false);
  assert.deepEqual(Object.keys(rules).sort(),['.read','.write','roomsV2']);
  assert.equal(room['.read'],false);
});
test('every shared read requires verified password auth AND server approval AND room membership',()=>{
  for(const name of shared)assert.equal(room.shared[name]['.read'],formal+approved+membership,name);
});
test('every personal or role read also requires the exact owning UID',()=>{
  for(const name of personal)assert.equal(room.personal.$uid[name]['.read'],formal+approved+'auth.uid === $uid && '+membership,name);
  assert.equal(room.access.members.$uid['.read'],formal+approved+'auth.uid === $uid && '+membership);
});
test('no client write or unreviewed validation grant is introduced',()=>{
  assert.equal(rules['.write'],false);
  for(const [path,kind,value] of entries){
    assert.ok(['.read','.write'].includes(kind),path+' '+kind);
    if(kind==='.write')assert.equal(value,false,path);
  }
});
