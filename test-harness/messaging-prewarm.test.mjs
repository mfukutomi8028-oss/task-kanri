import test from 'node:test';
import assert from 'node:assert/strict';
import {createOriginMessagingLauncher,connectFirebaseMessagingAuth} from '../origin-messaging-launcher.js';
const config={enabled:true,endpoint:'https://abcdefghijklmnopqrst.supabase.co/functions/v1/workboard-messaging'};
const fixture=({existing=false,hold=false}={})=>{
 let ready;const calls=[];const user={uid:'existing',getIdToken:async()=> 'synthetic-token'};
 const auth={currentUser:existing?user:null,authStateReady:()=>hold?new Promise(r=>ready=r):Promise.resolve()};
 const sdk={getAuth:()=>auth,signInAnonymously:async()=>{calls.push('sign-in');auth.currentUser=user;},onAuthStateChanged:()=>()=>{}};
 let board={roomId:'roomA',currentUser:'Alice',connectionMode:'remote-online'};
 const launcher=createOriginMessagingLauncher({readConfig:()=>config,readBoard:()=>board,async connect({restoreOnly=false}={}){calls.push(restoreOnly?'restore':'explicit');const adapter=await connectFirebaseMessagingAuth({app:{},authSdk:sdk,restoreOnly});return adapter?{auth:adapter,sdk:{}}:null;},mount(){calls.push('mount');return {dispose(){calls.push('dispose');}};}});
 return {launcher,calls,release(){ready?.();},change(){board={...board,currentUser:'Bob'};}};
};
test('warming an unregistered device does not sign in or mount',async()=>{const f=fixture();assert.equal((await f.launcher.open({restoreOnly:true})).status,'not-restored');assert.deepEqual(f.calls,['restore']);});
test('warming a restored device and opening share one connection',async()=>{const f=fixture({existing:true});assert.equal((await f.launcher.open({restoreOnly:true})).status,'opened');assert.equal((await f.launcher.open()).status,'opened');assert.deepEqual(f.calls,['restore','mount']);});
test('explicit open during a failed restoration creates the account only once',async()=>{const f=fixture();const a=f.launcher.open({restoreOnly:true}),b=f.launcher.open(),c=f.launcher.open();assert.equal((await a).status,'not-restored');assert.equal((await b).status,'opened');assert.equal((await c).status,'opened');assert.deepEqual(f.calls,['restore','explicit','sign-in','mount']);});
test('closing during restoration cannot mount or retry explicit authentication',async()=>{const f=fixture({hold:true});const a=f.launcher.open({restoreOnly:true}),b=f.launcher.open();await Promise.resolve();f.launcher.close();f.release();assert.equal((await a).status,'cancelled');assert.equal((await b).status,'cancelled');assert.deepEqual(f.calls,['restore']);});
test('changing the user during restoration cannot mount or sign in',async()=>{const f=fixture({hold:true});const a=f.launcher.open({restoreOnly:true}),b=f.launcher.open();await Promise.resolve();f.change();f.release();assert.equal((await a).status,'cancelled');assert.equal((await b).status,'cancelled');assert.deepEqual(f.calls,['restore']);});
