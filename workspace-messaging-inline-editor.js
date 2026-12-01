// A single editable surface projects the existing canonical body/refs draft.
// Only nodes created by this adapter are reference atoms; pasted or native
// markup cannot introduce a reference identity. Never serialize DOM HTML.
import {readInlineDraft,serializeInlineDraft,replaceInlineDraftRange,normalizeInlineMarks,MESSAGE_FORMAT_FLAGS,formatInlineDraftRange,patchInlineMarks} from './workspace-messaging-inline-refs.js';

// Shared projection: only codec-validated marks become finite CSS classes.
export function createInlineTextNode(doc,part){
  let marks;
  try{marks=normalizeInlineMarks(part.marks);}catch(_){/* Invalid marks remain plain text. */}
  if(!marks)return doc.createTextNode(part.text);
  const node=doc.createElement('span');node.className='om-format-run';node.textContent=part.text;
  for(const [name,bit] of Object.entries(MESSAGE_FORMAT_FLAGS))if((marks.flags||0)&bit)node.classList.add('om-format-'+name);
  for(const name of ['color','size','font'])if(marks[name])node.classList.add('om-format-'+name+'-'+marks[name]);
  return node;
}
const textPart=(text,marks)=>({type:'text',text,...(marks?{marks}:{})});
const refKey=ref=>JSON.stringify([ref.roomId,ref.type,ref.recordId]);
const lengthOf=parts=>parts.reduce((n,p)=>n+(p.type==='text'?p.text.length:1),0);
const fingerprint=payload=>JSON.stringify([payload.body,payload.refs]);
const empty=()=>({body:'',refs:[]});
const normalize=value=>String(value).replace(/\r\n?/g,'\n');
const errorText='本文または業務リンクの上限（6000文字・20件）を確認してください。入力内容は保持されています。';

export function createInlineComposer({surface,onCommit,resolveTitle,onError=()=>{}}){
  if(!surface||typeof onCommit!=='function'||typeof resolveTitle!=='function')throw new TypeError('Inline composer adapters required');
  const doc=surface.ownerDocument,controller=new AbortController(),atoms=new WeakMap(),sentinels=new WeakSet(),markedRuns=new WeakMap();
  let owner=null,roomId=null,payload=empty(),draft=readInlineDraft(payload),enabled=false,composing=false,generation=0;
  let remembered={start:0,end:0},undo=[],redo=[],typingStyle=null,compositionEdit=null;
  const listen=(target,type,fn)=>target.addEventListener(type,fn,{signal:controller.signal});
  const selection=()=>surface.getRootNode().getSelection?.()||doc.getSelection();
  const active=()=>surface.getRootNode().activeElement===surface;
  const clamp=(n,max)=>Math.min(Math.max(0,n),max);
  // Map real selection endpoints to text offsets and indivisible atoms. Native
  // IME/assistive editing may introduce div/p/br; only our own marked runs
  // may contribute formatting. External/native markup has no style authority.
  function scan(){
    const parts=[],positions=new Map();let at=0;
    function append(text,marks){if(text){parts.push(textPart(text,marks));at+=text.length;}}
    const block=node=>node.nodeType===1&&/^(DIV|P)$/.test(node.tagName)&&!atoms.has(node);
    function visit(node,inheritedMarks){
      const start=at,ref=atoms.get(node),marks=markedRuns.get(node)||inheritedMarks;
      if(ref){parts.push({type:'reference',ref});at++;positions.set(node,{start,end:at,atom:true});return;}
      if(node.nodeType===3){append(node.data,marks);positions.set(node,{start,end:at,text:true});return;}
      if(node.nodeType!==1){positions.set(node,{start,end:at});return;}
      if(node.tagName==='BR'){
        if(!sentinels.has(node)&&node.parentNode.childNodes.length!==1)append('\n',marks);
        positions.set(node,{start,end:at});return;
      }
      const edges=[at];let previous=null;
      for(const child of node.childNodes){
        if(previous&&(block(previous)||block(child)))append('\n',marks);
        edges[edges.length-1]=at;visit(child,marks);edges.push(at);previous=child;
      }
      positions.set(node,{start,end:at,edges});
    }
    visit(surface);
    const offset=(node,index)=>{
      const p=positions.get(node);
      if(p){if(p.text)return p.start+clamp(index,p.end-p.start);if(p.edges)return p.edges[clamp(index,p.edges.length-1)];return index?p.end:p.start;}
      // Browser selections may land on a title's text node. Snap to the atom.
      for(let n=node?.parentNode;n&&n!==surface;n=n.parentNode){const a=positions.get(n);if(a?.atom)return index?a.end:a.start;}
      return null;
    };
    return {parts,offset,length:at};
  }
  function readRange(view=scan()){
    const s=selection();if(!s?.anchorNode||!s.focusNode||!surface.contains(s.anchorNode)||!surface.contains(s.focusNode))return null;
    const a=view.offset(s.anchorNode,s.anchorOffset),b=view.offset(s.focusNode,s.focusOffset);
    return a===null||b===null?null:{start:Math.min(a,b),end:Math.max(a,b)};
  }
  function remember(r){
    if(typingStyle&&(r.start!==typingStyle.at||r.end!==typingStyle.at))typingStyle=null;
    remembered=r;
  }
  function range(){if(active()){const r=readRange();if(r)remember(r);}return {...remembered};}
  function focusRange(r=remembered){
    const max=lengthOf(draft.parts);r={start:clamp(r.start,max),end:clamp(r.end,max)};
    remember(r);if(!enabled||!surface.isConnected)return;
    const point=offset=>{
      let remaining=offset,i=0;
      for(const node of surface.childNodes){
        if(atoms.has(node)){if(remaining===0)return [surface,i];remaining--;if(remaining===0)return [surface,i+1];}
        else if(node.nodeType===3||markedRuns.has(node)){
          const text=node.nodeType===3?node:node.firstChild;
          if(text?.nodeType===3){if(remaining<=text.length)return [text,remaining];remaining-=text.length;}
        }
        else if(sentinels.has(node))return [surface,i];
        i++;
      }
      return [surface,surface.childNodes.length];
    };
    surface.focus({preventScroll:true});const s=selection();if(!s)return;
    const a=point(r.start),b=point(r.end);
    if(s.setBaseAndExtent)s.setBaseAndExtent(...a,...b);
    else{const selected=doc.createRange();selected.setStart(...a);selected.setEnd(...b);s.removeAllRanges();s.addRange(selected);}
    remembered=r;
  }
  function render(focus=false){
    const stamp=++generation,scope=owner,scroll=surface.scrollTop,old=new Map();
    for(const node of surface.childNodes){const ref=atoms.get(node);if(ref){const k=refKey(ref);if(!old.has(k))old.set(k,[]);old.get(k).push(node);}}
    const nodes=draft.parts.map(part=>{
      if(part.type==='text'){
        const node=createInlineTextNode(doc,part);
        if(node.nodeType===1)markedRuns.set(node,part.marks);
        return node;
      }
      const ref=part.ref,k=refKey(ref),node=old.get(k)?.shift()||doc.createElement('span');
      node.className='om-draft-inline-reference';node.contentEditable='false';
      if(!atoms.has(node))node.textContent='業務リンク';atoms.set(node,ref);
      // Reuse the atom node, not a persisted title; every render rechecks it.
      Promise.resolve().then(()=>stamp===generation&&scope===owner?resolveTitle(ref,scope):null).then(title=>{
        if(stamp!==generation||!surface.contains(node))return;
        node.textContent=typeof title==='string'&&title.trim()?title:'参照できない業務データ';
      }).catch(()=>{if(stamp===generation&&surface.contains(node))node.textContent='参照できない業務データ';});
      return node;
    });
    if(draft.parts.at(-1)?.type==='text'&&draft.parts.at(-1).text.endsWith('\n')){const br=doc.createElement('br');sentinels.add(br);nodes.push(br);}
    surface.replaceChildren(...nodes);surface.scrollTop=scroll;
    if(focus)focusRange();
  }
  const snapshot=()=>({payload,range:{...remembered}});
  function commit(next,caret,{record=true,focus=true}={}){
    if(!enabled||!owner)return false;
    const previous=snapshot(),previousDraft=draft,scope=owner;
    try{
      const projected=readInlineDraft(next);const max=lengthOf(projected.parts);
      caret={start:clamp(caret.start,max),end:clamp(caret.end,max)};
      if(fingerprint(next)===fingerprint(payload)){draft=projected;remembered=caret;render(focus);return true;}
      payload=next;draft=projected;remembered=caret;
      if(onCommit(next,scope)!==true)throw new Error('Draft unavailable');
      if(scope!==owner)return false;
      if(record){undo.push(previous);if(undo.length>100)undo.shift();redo.length=0;}
      render(focus);return true;
    }catch(_){if(scope===owner){payload=previous.payload;draft=previousDraft;remembered=previous.range;render(focus);onError(errorText);}return false;}
  }
  function selectedText(r){
    const selected=[];let at=0;
    for(const part of draft.parts){
      const end=at+(part.type==='text'?part.text.length:1);
      if(part.type==='text'&&r.start<end&&r.end>at)selected.push(part);
      at=end;
    }
    return selected;
  }
  function typingMarks(r){
    if(r.start!==r.end)return selectedText(r)[0]?.marks;
    if(typingStyle?.at===r.start)return typingStyle.marks;
    // At a boundary use the preceding unit, matching focusRange's left bias.
    let at=0;
    for(const part of draft.parts){
      const end=at+(part.type==='text'?part.text.length:1);
      if(r.start<=end)return part.type==='text'?part.marks:undefined;
      at=end;
    }
    return undefined;
  }
  function format(patch){
    if(!enabled||!owner||composing)return false;
    const r=range();
    try{
      if(r.start===r.end){
        typingStyle={at:r.start,marks:patchInlineMarks(typingMarks(r),patch)};
        focusRange(r);return true;
      }
      const next=formatInlineDraftRange(draft,{...r,patch},roomId);
      const changed=commit(next.payload,r);if(changed)typingStyle=null;
      return changed;
    }catch(_){onError(errorText);return false;}
  }
  function toggleFlag(flag){
    if(!enabled||!owner||composing||!Object.values(MESSAGE_FORMAT_FLAGS).includes(flag))return false;
    const r=range(),parts=selectedText(r);
    if(r.start!==r.end&&!parts.length)return false;
    const has=r.start===r.end?Boolean((typingMarks(r)?.flags||0)&flag):parts.every(part=>Boolean((part.marks?.flags||0)&flag));
    return format(has?{removeFlag:flag}:{flags:flag});
  }
  function insertText(value,r=range()){
    const marks=typingMarks(r),text=normalize(value);
    if(!text)return false;
    if(!replace([textPart(text,marks)],r))return false;
    typingStyle={at:remembered.start,marks};return true;
  }
  function replace(insert,r=range(),options={}){
    if(!enabled||!owner||composing)return false;
    try{const next=replaceInlineDraftRange(draft,{...r,insert},roomId);const changed=commit(next.payload,{start:next.caret,end:next.caret},options);if(changed)typingStyle=null;return changed;}
    catch(_){onError(errorText);return false;}
  }
  function sync({owner:nextOwner=null,roomId:nextRoom=null,body='',refs=[]}={}){
    const next={body,refs};const changed=owner!==nextOwner||roomId!==nextRoom;
    if(!changed&&fingerprint(next)===fingerprint(payload))return;
    owner=nextOwner;roomId=nextRoom;composing=false;compositionEdit=null;typingStyle=null;undo=[];redo=[];
    if(changed)surface.replaceChildren();
    payload=nextOwner?next:empty();draft=readInlineDraft(payload);
    const end=lengthOf(draft.parts);remembered={start:end,end};render(!changed&&active());
  }
  function setEnabled(value){
    enabled=Boolean(value);const mode=enabled?'true':'false';
    if(surface.contentEditable!==mode)surface.contentEditable=mode;
    surface.tabIndex=enabled?0:-1;surface.setAttribute('aria-disabled',String(!enabled));
    if(!enabled){typingStyle=null;compositionEdit=null;if(composing){composing=false;render(false);}}
  }
  function history(back){
    if(composing||!enabled)return false;
    const from=back?undo:redo,to=back?redo:undo;if(!from.length)return false;
    range();const previous=snapshot(),next=from.at(-1);
    if(commit(next.payload,next.range,{record:false})){typingStyle=null;from.pop();to.push(previous);return true;}return false;
  }
  // Native composition may insert text in the neighboring DOM run, whose
  // formatting need not match the explicitly selected next-input marks.
  // Rebuild only when the edit is confined to the captured range. Compare
  // reference identities as distinct units, never their resolved titles.
  function compositionPayload(view,edit){
    const units=parts=>parts.flatMap(part=>part.type==='text'?part.text.split('').map(char=>'T'+char):['R'+refKey(part.ref)]);
    const same=(a,b)=>a.length===b.length&&a.every((value,index)=>value===b[index]);
    const before=units(draft.parts),after=units(view.parts),{start,end}=edit.range;
    if(same(before,after))return payload;
    const prefix=before.slice(0,start),suffix=before.slice(end),stop=after.length-suffix.length;
    if(stop<start||!same(prefix,after.slice(0,start))||!same(suffix,after.slice(stop)))return null;
    const inserted=after.slice(start,stop);
    if(inserted.some(unit=>unit[0]!=='T'))return null;
    const text=inserted.map(unit=>unit.slice(1)).join('');
    return replaceInlineDraftRange(draft,{start,end,insert:text?[textPart(text,edit.marks)]:[]},roomId).payload;
  }
  function commitNative(edit=null){
    if(!enabled||!owner)return;
    const view=scan(),r=readRange(view)||{start:view.length,end:view.length};
    try{
      const reconstructed=edit&&compositionPayload(view,edit);
      const next=reconstructed||serializeInlineDraft({parts:view.parts,legacyRefs:draft.legacyRefs},roomId);
      const changed=commit(next,r,{focus:active()});
      if(changed&&reconstructed&&r.start===r.end)typingStyle={at:remembered.start,marks:edit.marks};
    }catch(_){render(active());onError(errorText);}
  }
  function deletionRange(r,forward){
    if(r.start!==r.end)return r;
    const units=draft.parts.map(part=>part.type==='text'?part.text:'\ufffc').join('');
    let start=r.start,end=r.end;
    if(forward&&end<units.length){end++;if(/[\uD800-\uDBFF]/.test(units[end-1])&&/[\uDC00-\uDFFF]/.test(units[end]))end++;}
    if(!forward&&start>0){start--;if(/[\uDC00-\uDFFF]/.test(units[start])&&/[\uD800-\uDBFF]/.test(units[start-1]))start--;}
    return {start,end};
  }
  listen(doc,'selectionchange',()=>{if(active()&&!composing)range();});
  listen(surface,'pointerup',range);listen(surface,'keyup',range);listen(surface,'blur',()=>{const r=readRange();if(r&&!composing)remember(r);});
  listen(surface,'compositionstart',()=>{if(enabled&&owner&&!composing){const r=range();compositionEdit={range:r,marks:typingMarks(r)};composing=true;}});
  listen(surface,'compositionend',()=>{if(composing){const edit=compositionEdit;compositionEdit=null;composing=false;commitNative(edit);}});
  listen(surface,'beforeinput',event=>{
    if(!enabled){event.preventDefault();return;}
    if(composing||event.isComposing)return;
    const type=event.inputType,r=range();
    if(type==='historyUndo'||type==='historyRedo'){event.preventDefault();history(type==='historyUndo');return;}
    if(type==='insertText'||type==='insertParagraph'||type==='insertLineBreak'){
      if(!event.cancelable)return;event.preventDefault();insertText(type==='insertText'?event.data??'':'\n',r);return;
    }
    if(type==='deleteContentBackward'||type==='deleteContentForward'||type==='deleteByCut'){
      if(!event.cancelable)return;event.preventDefault();replace([],type==='deleteByCut'?r:deletionRange(r,type==='deleteContentForward'));return;
    }
    if(type?.startsWith('format')){
      event.preventDefault();const flag={formatBold:1,formatItalic:2,formatUnderline:4,formatStrikeThrough:8}[type];
      if(flag)toggleFlag(flag);return;
    }
    if(type==='insertFromDrop'||type==='insertFromPaste')event.preventDefault();
  });
  listen(surface,'input',()=>{if(!composing)commitNative();});
  listen(surface,'paste',event=>{
    if(event.clipboardData?.files?.length)return;event.preventDefault();
    if(enabled&&!composing&&event.clipboardData)insertText(event.clipboardData.getData('text/plain'));
  });
  listen(surface,'drop',event=>{if(!event.dataTransfer?.files?.length)event.preventDefault();});
  listen(surface,'keydown',event=>{
    if(composing||event.isComposing||event.keyCode===229)return;
    if(!(event.ctrlKey||event.metaKey)||event.altKey)return;
    const key=event.key.toLowerCase();
    if(['z','y'].includes(key)){event.preventDefault();history(key==='z'&&!event.shiftKey);return;}
    const flag={b:1,i:2,u:4}[key];
    if(flag&&!event.shiftKey){event.preventDefault();toggleFlag(flag);}
  });
  return Object.freeze({sync,setEnabled,range,replace,focusRange,format,toggleFlag,insertText,undo:()=>history(true),redo:()=>history(false),isComposing:()=>composing,dispose(){controller.abort();generation++;owner=null;typingStyle=null;compositionEdit=null;undo=[];redo=[];payload=empty();draft=readInlineDraft(payload);surface.replaceChildren();}});
}
