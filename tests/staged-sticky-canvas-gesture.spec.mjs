import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const source=path=>fileURLToPath(new URL('../'+path,import.meta.url));
const adapterUrl='data:text/javascript;base64,'+readFileSync(source('test-harness/staged-auth-ui-v580/formal-sticky-canvas-adapter.mjs')).toString('base64');
const card=page=>page.locator('.sticky-origin-card[data-id="z-first"]');
const ids=page=>page.locator('.sticky-origin-card').evaluateAll(rows=>rows.map(row=>row.dataset.id));
const writes=page=>page.evaluate(()=>fixture.writes);
test.beforeEach(async({page})=>{
 await page.setViewportSize({width:1600,height:1000});
 await page.setContent('<style>body{margin:0;font:14px Arial} #host{width:1450px;margin:auto;--line:#bbb;--paper:#fff;--ink:#111;--bg:#eee;--accent:#456;--on-accent:#fff;--ink-soft:#666}</style><div id="host"></div>');
 for(const file of ['note-text-format-v671.js','origin-note-editor-v671.js','origin-personal-sticky-v659.js'])await page.addScriptTag({path:source(file)});
});
async function mount(page,formal=false){
 await page.evaluate(({formal})=>{
  const host=document.getElementById('host'),root=host.attachShadow({mode:'open'}),container=document.createElement('div');root.append(container);
  const note=(id,x,rank)=>({id,ownerUid:'alice',roomId:'room-a',...(formal?{creationOrder:rank,mobileMoves:[]}:{createdAt:1000+rank}),content:{revision:1,text:id},appearance:{revision:1,color:'lemon'},layout:{revision:1,x,y:64,width:280,height:220,zIndex:1,page:1},mobile:{revision:1,order:1024}});
  let state={status:'ready',ownerUid:'alice',ownerRoom:'room-a',notes:[note('z-first',24,0),note('a-second',400,1)]};
  let sub;const writes=[],statuses=[];
  const update=next=>{state=next;sub?.(structuredClone(state));};
  const panel=WorkBoardOriginStickyPanelV659.createPanel({container,shadowRoot:root,service:{
    subscribe(listener){sub=listener;listener(structuredClone(state));return ()=>{sub=null;};},
    async dispatch(cmd){writes.push(structuredClone(cmd));const row=state.notes.find(r=>r.id===cmd.id);if(!row||row.layout.revision!==cmd.expectedRevision)return {ok:false,error:'conflict'};
      const saved={...row,layout:{...row.layout,...cmd.values,revision:row.layout.revision+1}};
      update({...state,notes:state.notes.map(r=>r.id===cmd.id?saved:r)});return {ok:true,id:cmd.id,note:saved};}
  },onStatus:s=>statuses.push(s)});
  window.fixture={writes,statuses,updateRemote(){const notes=state.notes.map(r=>r.id==='z-first'?{...r,layout:{...r.layout,x:600,revision:2}}:r);update({...state,notes});},
    lock(){update({status:'locked',ownerUid:'',ownerRoom:'',notes:[]});},destroy:()=>panel.destroy(),getState:()=>state};
 },{formal});
 await expect(page.locator('.sticky-origin-card')).toHaveCount(2);
}
async function dragStart(page,resize=false){
 const grip=card(page).locator(resize?'[data-sticky-resize]':'[data-sticky-move]');await grip.scrollIntoViewIfNeeded();const rect=await grip.boundingBox();expect(rect).not.toBeNull();
 const x=rect.x+rect.width/2,y=rect.y+rect.height/2;await page.mouse.move(x,y);await page.mouse.down();return {x,y};
}
async function gesture(page,dx,dy,{resize=false,shift=false}={}){
 const {x,y}=await dragStart(page,resize);
 if(shift)await page.keyboard.down('Shift');
 await page.mouse.move(x+dx,y+dy,{steps:4});await page.mouse.up();
 if(shift)await page.keyboard.up('Shift');
}
test('legacy sticky canvas retains creation order, pixel drag, Shift snapping and resize',async({page})=>{
 await mount(page);expect(await ids(page)).toEqual(['z-first','a-second']);
 await gesture(page,31,45);await expect.poll(()=>writes(page)).toHaveLength(1);expect((await writes(page))[0]).toMatchObject({expectedRevision:1,values:{x:55,y:109}});
 await gesture(page,37,31,{shift:true});await expect.poll(()=>writes(page)).toHaveLength(2);expect((await writes(page))[1]).toMatchObject({expectedRevision:2,values:{x:84,y:140}});
 await gesture(page,30,20,{resize:true});await expect.poll(()=>writes(page)).toHaveLength(3);expect((await writes(page))[2]).toMatchObject({expectedRevision:3,values:{width:310,height:240}});
});
test('concurrent remote layout wins while a native drag is in progress',async({page})=>{
 await mount(page);const {x,y}=await dragStart(page);await page.mouse.move(x+40,y+20,{steps:4});
 await page.evaluate(()=>fixture.updateRemote());await page.mouse.up();
 await expect(card(page)).toHaveAttribute('style',/left: 600px/);expect(await writes(page)).toEqual([]);
 expect(await page.evaluate(()=>fixture.getState().notes[0].layout.revision)).toBe(2);
});
test('formal view retains server creation rank on both canvas and index, and honors mobile movement hints',async({page})=>{
 await mount(page,true);expect(await ids(page)).toEqual(['z-first','a-second']);
 await expect(card(page).locator('[data-sticky-order="down"]')).toBeDisabled();await page.locator('[data-sticky-index-toggle]').click();
 expect(await page.locator('[data-sticky-index-select]').evaluateAll(rows=>rows.map(row=>row.dataset.stickyIndexSelect))).toEqual(['z-first','a-second']);
});
test('lost pointer capture cancels gesture and restores authoritative geometry',async({page})=>{
 await mount(page);const {x,y}=await dragStart(page);await page.mouse.move(x+40,y+20,{steps:4});
 await card(page).locator('[data-sticky-move]').evaluate(node=>{for(let id=1;id<16;id++)if(node.hasPointerCapture(id))node.releasePointerCapture(id);});
 await page.mouse.move(x+50,y+25);await page.mouse.up();
 await expect(card(page)).toHaveAttribute('style',/left: 24px/);expect(await writes(page)).toEqual([]);
});
test('revoked scope cancels native gesture and removes private cards',async({page})=>{
 await mount(page);const {x,y}=await dragStart(page);await page.mouse.move(x+40,y+20,{steps:4});
 await page.evaluate(()=>fixture.lock());await page.mouse.up();await expect(page.locator('.sticky-origin-card')).toHaveCount(0);expect(await writes(page)).toEqual([]);
});
async function mountConnected(page){
 await page.evaluate(async url=>{
   const {createFormalStickyCanvasAdapter}=await import(url);
   const scope={status:'bound',uid:'alice',roomId:'room-a',displayName:'Same',role:'viewer',canWriteShared:false};
   const note=(id,x,order)=>({id,text:id,editor:{revisions:{content:1,appearance:1,layout:1,mobile:1},formatRuns:[],color:'lemon',layout:{x,y:260,width:280,height:220,zIndex:1,page:1},mobileOrder:order},mobileMoves:[]});
   let fresh={...scope,stickyNotes:[note('z-first',24,1024),note('a-second',400,1024)],stickyCanvasOrder:['z-first','a-second']},board=structuredClone(fresh),current=true,lost=false,seq=0;
   const writes=[],receipts=new Map(),statuses=[];
   const adapter=createFormalStickyCanvasAdapter({scope,getBoard:()=>board,readBoard:async()=>structuredClone(fresh),isCurrent:()=>current,makeRequestId:()=>('gesture-'+(++seq)),canEdit:row=>Boolean(row?.editor),publishBoard:next=>{board=next;return true;},writeBoard:async(s,route,intent,stillCurrent)=>{
    if(!stillCurrent()||route!=='sticky-write'||s.uid!=='alice')return {status:'forbidden'};
    writes.push(structuredClone(intent));let result=receipts.get(intent.requestId);
    if(result)return {status:'already-applied',noteId:result.noteId};
    const row=fresh.stickyNotes.find(r=>r.id===intent.noteId),field=intent.field;
    if(!row||row.editor.revisions[field]!==intent.expectedRevision)return {status:'conflict'};
    if(field==='layout')Object.assign(row.editor.layout,intent.values);
    else if(field==='content'){row.text=intent.values.text;row.editor.formatRuns=intent.values.format?.runs??[];}
    else return {status:'invalid-request'};
    row.editor.revisions[field]++;result={status:'applied',noteId:row.id};receipts.set(intent.requestId,result);
    return lost?{status:'indeterminate',retrySameRequestId:true}:result;
   }});
   const host=document.getElementById('host'),root=host.attachShadow({mode:'open'}),container=document.createElement('div');root.append(container);
   const panel=WorkBoardOriginStickyPanelV659.createPanel({container,shadowRoot:root,service:adapter,onStatus:s=>statuses.push(s)});
   window.fixture={adapter,writes,statuses,loss:v=>{lost=v;},read:()=>fresh,lock:()=>{current=false;adapter.refresh();},destroy:()=>{panel.destroy();adapter.dispose();}};
 },adapterUrl);
 await expect(page.locator('.sticky-origin-card')).toHaveCount(2);
}
test('real panel and formal adapter keep scroll and retry identical native drag after lost receipt',async({page})=>{
 await mountConnected(page);const stage=page.locator('.sticky-origin-stage');await stage.evaluate(node=>node.scrollTop=160);
 await expect.poll(()=>stage.evaluate(node=>node.scrollTop)).toBe(160);
 await page.evaluate(()=>fixture.loss(true));await gesture(page,31,45);
 await expect.poll(()=>page.evaluate(()=>fixture.adapter.pendingState())).toBe('unconfirmed');
 expect(await writes(page)).toEqual([{kind:'update',noteId:'z-first',field:'layout',expectedRevision:1,values:{x:55,y:305},requestId:'gesture-1'}]);
 await expect(card(page)).toHaveAttribute('style',/left: 24px/);
 await page.evaluate(()=>fixture.loss(false));expect(await page.evaluate(()=>fixture.adapter.retryPending())).toEqual({ok:true,id:'z-first'});
 await expect(card(page)).toHaveAttribute('style',/left: 55px/);
 const commands=await writes(page);expect(commands[0]).toEqual(commands[1]);expect(await page.evaluate(()=>fixture.read().stickyNotes[0].editor.revisions.layout)).toBe(2);
 expect(await stage.evaluate(node=>node.scrollTop)).toBe(160);
 await gesture(page,30,20,{resize:true});await expect.poll(()=>writes(page)).toHaveLength(3);expect((await writes(page))[2].values).toEqual({width:310,height:240});
 await page.evaluate(()=>fixture.lock());await expect(page.locator('.sticky-origin-card')).toHaveCount(0);
});
test('real panel auto-save passes exact content group revision through formal adapter',async({page})=>{
 await mountConnected(page);const surface=card(page).locator('[data-sticky-text]');await surface.fill('Edited directly');
 await expect.poll(()=>writes(page)).toHaveLength(1);
 expect(await writes(page)).toEqual([{kind:'update',noteId:'z-first',field:'content',expectedRevision:1,values:{text:'Edited directly'},requestId:'gesture-1'}]);
 expect(await page.evaluate(()=>fixture.read().stickyNotes[0].editor.layout.x)).toBe(24);await expect(surface).toHaveText('Edited directly');
});
