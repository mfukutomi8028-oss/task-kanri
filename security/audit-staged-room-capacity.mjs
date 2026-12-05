// Offline, read-only operator diagnostic. Input is ONE room snapshot, never
// an entire Firebase export. No SDK, network call, or output of raw records.
import {openSync,fstatSync,readSync,closeSync,statSync} from 'node:fs';
import {assessStagedRoomCapacity} from './staged-room-capacity.mjs';

const maxInput=8388608; // Separate input-file cap allows pretty-printed JSON.
function audit(args){
 if(args.length!==1||!statSync(args[0]).isFile())return {status:'invalid-input'};
 const fd=openSync(args[0],'r');
 try{
  const stat=fstatSync(fd);
  if(!stat.isFile())return {status:'invalid-input'};
  if(stat.size>maxInput)return {status:'input-too-large'};
  const buffer=Buffer.alloc(maxInput+1);let size=0;
  while(size<buffer.length){
   const count=readSync(fd,buffer,size,buffer.length-size,null);if(!count)break;size+=count;
  }
  if(size>maxInput)return {status:'input-too-large'};
  const text=new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(0,size));
  return assessStagedRoomCapacity(JSON.parse(text));
 }finally{closeSync(fd);}
}
let result;try{result=audit(process.argv.slice(2));}catch{result={status:'invalid-input'};}
process.stdout.write(JSON.stringify(result)+'\n');
process.exitCode=result.status==='normal'?0:['warning','limit-reached'].includes(result.status)?1:2;
