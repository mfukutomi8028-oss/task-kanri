// サーバーの「この人は、この場所を使ってよいか」。社外の人は、決めた1つの場所だけを、期限まで使える。
import test from 'node:test';
import assert from 'node:assert/strict';
import {mayUseCompany} from '../security/board-access.mjs';

const COMPANY='b-company',PLACE=`d-${'a'.repeat(24)}`,OTHER=`d-${'b'.repeat(24)}`,login={at:Math.floor(Date.now()/1000),strong:false};
const data=change=>({companies:{},roomsV2:{[COMPANY]:{access:{guests:{guest:{place:PLACE,until:Date.now()+60000,...change}},members:{staff:{role:'viewer',name:'社員'}}}},[PLACE]:{access:{origin:{from:COMPANY,company:COMPANY}}},[OTHER]:{access:{origin:{from:COMPANY,company:COMPANY}}}}});
const reader=root=>async path=>path.split('/').reduce((node,key)=>node?.[key],root)??null;

test('社外の人は、招かれた場所だけを期限まで使える',async()=>{
  const read=reader(data());
  assert.equal(await mayUseCompany(read,PLACE,'guest',login),true);
  assert.equal(await mayUseCompany(read,OTHER,'guest',login),false);
  assert.equal(await mayUseCompany(reader(data({until:Date.now()-1})),PLACE,'guest',login),false,'期限の後');
  assert.equal(await mayUseCompany(read,PLACE,'nobody',login),false);
  assert.equal(await mayUseCompany(read,PLACE,'staff',login),true);
});
test('企業の停止と2段階認証の求めは、社外の人にも効く',async()=>{
  const stopped=data();stopped.companies[COMPANY]={paused:{at:1}};
  assert.equal(await mayUseCompany(reader(stopped),PLACE,'guest',login),false);
  const strict=data();strict.roomsV2[COMPANY].access.secondFactor=true;
  assert.equal(await mayUseCompany(reader(strict),PLACE,'guest',login),false);
  assert.equal(await mayUseCompany(reader(strict),PLACE,'guest',{...login,strong:true}),true);
});
