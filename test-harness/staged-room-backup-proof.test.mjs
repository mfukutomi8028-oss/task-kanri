import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
const module=await import('./staged-room-backup-proof.mjs').catch(error=>{if(error.code==='ERR_MODULE_NOT_FOUND'&&error.message.includes('staged-room-backup-proof.mjs'))return {};throw error;});
const {decodeSyntheticRoomBackup,withSyntheticRoomBackup}=module;
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const source=()=>({access:{members:{alice:'editor'}},internal:{identities:{alice:{approved:true,displayName:'Synthetic editor'}}},shared:{tasks:{keep:{title:'\u65e5\u672c\u8a9e',revision:1}}},personal:{alice:{todos:{keep:{title:'Synthetic private'}}}},operations:{knowledgeWrites:{alice:{operation:{digest:'a'.repeat(64)}}},taskKnowledgeArchives:{terminal:{history:[{text:'\u4fdd\u6301'}]}}}});
const encode=room=>Buffer.from(JSON.stringify(room),'utf8');
const decode=(...args)=>{assert.equal(typeof decodeSyntheticRoomBackup,'function','missing synthetic backup decoder');return decodeSyntheticRoomBackup(...args);};
const exercise=(...args)=>{assert.equal(typeof withSyntheticRoomBackup,'function','missing synthetic backup file fixture');return withSyntheticRoomBackup(...args);};
test('raw UTF-8 JSON backup verifies expected hash and independently captured complete snapshot',()=>{
 const room=source(),bytes=encode(room),expected=hash(bytes),restored=decode(bytes,expected,room);
 assert.deepEqual(restored,room);assert.notEqual(restored,room);restored.shared.tasks.keep.title='Changed';assert.equal(room.shared.tasks.keep.title,'\u65e5\u672c\u8a9e');
});
test('changed or truncated bytes and wrong checksum never produce a restore snapshot',()=>{
 const room=source(),bytes=encode(room),expected=hash(bytes),changed=Buffer.from(bytes);changed[10]^=1;
 for(const [input,digest] of [[changed,expected],[bytes.subarray(0,-1),expected],[bytes,'0'.repeat(64)],[bytes,expected.toUpperCase()],[bytes,undefined]])assert.throws(()=>decode(input,digest,room),/Synthetic backup rejected/);
});
test('a newly computed checksum does not authorize an incomplete or altered snapshot',()=>{
 const room=source();
 for(const modify of [r=>delete r.operations,r=>delete r.operations.taskKnowledgeArchives,r=>delete r.personal,r=>r.access.members.alice='admin',r=>r.internal.identities.alice.approved=false]){
  const partial=structuredClone(room);modify(partial);const bytes=encode(partial);
  assert.throws(()=>decode(bytes,hash(bytes),room),/Synthetic backup rejected/);
 }
});
test('invalid UTF-8, malformed JSON, wrong roots and oversized input are rejected without exposing values',()=>{
 const room=source();for(const bytes of [Buffer.from([0xff,0xfe,0x7b]),Buffer.from('{"private":"synthetic"'),Buffer.from('null'),Buffer.from('[]'),Buffer.alloc(2097153,32)]){
  assert.throws(()=>decode(bytes,hash(bytes),room),{message:'Synthetic backup rejected'});
 }
 assert.throws(()=>decode(encode(room),hash(encode(room)),null),/Synthetic backup rejected/);
});
test('backup drill writes a temporary raw JSON file and removes it after success or error',async()=>{
 const room=source(),before=structuredClone(room);let path;
 await exercise(room,async(read,metadata)=>{
  path=metadata.path;assert.ok(existsSync(path));assert.equal(metadata.sha256,hash(readFileSync(path)));
  assert.deepEqual(read(),before);const copy=read();copy.shared.tasks.keep.title='Changed';assert.deepEqual(read(),before);
 });
 assert.equal(existsSync(path),false);assert.deepEqual(room,before);
 await assert.rejects(()=>exercise(room,async(read,metadata)=>{path=metadata.path;assert.deepEqual(read(),before);throw Error('Synthetic drill interrupted');}),/Synthetic drill interrupted/);
 assert.equal(existsSync(path),false);
});
