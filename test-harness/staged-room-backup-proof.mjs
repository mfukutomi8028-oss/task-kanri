// Test-only: a drill using the existing raw JSON + SHA-256 backup format.
// Never accepts a live room path or connects to a database. The independent
// baseline is the known synthetic source, not a claim of backup authenticity.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {record} from '../security/staged-personal-write-scope.mjs';
import {scanStagedRoom} from '../security/staged-room-capacity.mjs';

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const validRoom=room=>record(room)&&scanStagedRoom(room).status==='ok';
export function decodeSyntheticRoomBackup(bytes,expectedSha256,baseline){
 try{
  if(!Buffer.isBuffer(bytes)||bytes.length>2097152||typeof expectedSha256!=='string'||!(/^[0-9a-f]{64}$/).test(expectedSha256)||digest(bytes)!==expectedSha256||!validRoom(baseline))throw Error();
  const restored=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  if(!validRoom(restored)||!isDeepStrictEqual(restored,baseline))throw Error();
  return restored;
 }catch{throw Error('Synthetic backup rejected');}
}
export async function withSyntheticRoomBackup(room,exercise){
 if(!validRoom(room)||typeof exercise!=='function')throw Error('Synthetic backup rejected');
 const baseline=structuredClone(room),bytes=Buffer.from(JSON.stringify(baseline),'utf8'),sha256=digest(bytes);
 const dir=mkdtempSync(join(tmpdir(),'origin-synthetic-restore-')),path=join(dir,'room.json');
 try{
  writeFileSync(path,bytes,{flag:'wx',mode:0o600});
  const read=()=>decodeSyntheticRoomBackup(readFileSync(path),sha256,baseline);
  read(); // Verify file and original before the caller can simulate data loss.
  return await exercise(read,Object.freeze({path,sha256}));
 }finally{rmSync(dir,{recursive:true,force:true});}
}
