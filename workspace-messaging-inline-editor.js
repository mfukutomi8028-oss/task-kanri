// A single editable surface projects the existing canonical body/refs draft.
// Only nodes created by this adapter are reference atoms; pasted or native
// markup cannot introduce a reference identity. Never serialize DOM HTML.
import {readInlineDraft,serializeInlineDraft,replaceInlineDraftRange,normalizeInlineMarks,MESSAGE_FORMAT_FLAGS,formatInlineDraftRange,patchInlineMarks,MESSAGE_FORMAT_COLORS,MESSAGE_FORMAT_SIZES,MESSAGE_FORMAT_FONTS,editInlineDraftLines,continueInlineDraftList,inlineDraftLineState} from './workspace-messaging-inline-refs.js';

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
  const formatObservers=new Set();let lastFormatState="";
  const graphemes=typeof Intl.Segmenter==='function'?new Intl.Segmenter(undefined,{granularity:'grapheme'}):null;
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
    remembered=r;notifyFormat();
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
    if(focus)focusRange();notifyFormat();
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
  function formatState(){
    const r=remembered,marks=r.start===r.end?[typingMarks(r)]:selectedText(r).map(part=>part.marks);
    const ready=Boolean(enabled&&owner&&!composing),flags={},values={};
    for(const flag of Object.values(MESSAGE_FORMAT_FLAGS)){
      const count=marks.filter(mark=>Boolean((mark?.flags||0)&flag)).length;
      flags[flag]=count===0?'false':count===marks.length?'true':'mixed';
    }
    for(const key of ['font','size','color']){
      const first=marks[0]?.[key]||'';
      values[key]=marks.every(mark=>(mark?.[key]||'')===first)?first:'mixed';
    }
    return {ready,canApply:ready&&marks.length>0,flags,values,lines:inlineDraftLineState(draft,r),canUndo:ready&&undo.length>0,canRedo:ready&&redo.length>0};
  }
  function notifyFormat(){
    if(!formatObservers.size)return;
    const state=formatState(),fingerprint=JSON.stringify(state);
    if(fingerprint===lastFormatState)return;lastFormatState=fingerprint;
    for(const listener of formatObservers)listener(state);
  }
  function subscribeFormat(listener){
    formatObservers.add(listener);listener(formatState());
    return ()=>formatObservers.delete(listener);
  }
  function format(patch){
    if(!enabled||!owner||composing)return false;
    const r=range();
    try{
      if(r.start===r.end){
        typingStyle={at:r.start,marks:patchInlineMarks(typingMarks(r),patch)};
        focusRange(r);notifyFormat();return true;
      }
      const next=formatInlineDraftRange(draft,{...r,patch},roomId);
      const changed=commit(next.payload,r);if(changed)typingStyle=null;notifyFormat();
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
    typingStyle={at:remembered.start,marks};notifyFormat();return true;
  }
  function lineCommand(command){
    if(!enabled||!owner||composing)return false;
    const r=range(),marks=typingMarks(r);
    try{
      const next=editInlineDraftLines(draft,{...r,command},roomId),changed=commit(next.payload,next.range);
      if(changed)typingStyle=r.start===r.end?{at:remembered.start,marks}:null;
      notifyFormat();return changed;
    }catch(_){onError(errorText);return false;}
  }
  function insertParagraph(r=range()){
    if(!enabled||!owner||composing)return false;
    const marks=typingMarks(r);
    try{
      const next=continueInlineDraftList(draft,r,roomId,marks);
      if(!next)return insertText('\n',r);
      const changed=commit(next.payload,next.range);
      if(changed)typingStyle={at:remembered.start,marks};
      notifyFormat();return changed;
    }catch(_){onError(errorText);return false;}
  }
  function replace(insert,r=range(),options={}){
    if(!enabled||!owner||composing)return false;
    try{const next=replaceInlineDraftRange(draft,{...r,insert},roomId);const changed=commit(next.payload,{start:next.caret,end:next.caret},options);if(changed)typingStyle=null;notifyFormat();return changed;}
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
    if(!enabled){typingStyle=null;compositionEdit=null;if(composing){composing=false;render(false);}}notifyFormat();
  }
  function history(back){
    if(composing||!enabled)return false;
    const from=back?undo:redo,to=back?redo:undo;if(!from.length)return false;
    range();const previous=snapshot(),next=from.at(-1);
    if(commit(next.payload,next.range,{record:false})){typingStyle=null;from.pop();to.push(previous);notifyFormat();return true;}return false;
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
      if(changed&&reconstructed&&r.start===r.end)typingStyle={at:remembered.start,marks:edit.marks};notifyFormat();
    }catch(_){render(active());onError(errorText);}
  }
  function deletionRange(r,forward){
    if(r.start!==r.end)return r;
    // Segment contiguous text runs together; references are always indivisible
    // and must never merge with adjacent combining characters or emoji.
    if(graphemes){
      const target=forward?r.start:r.start-1;
      let at=0,chunk='';
      function match(){
        if(target<at||target>=at+chunk.length)return null;
        const segment=graphemes.segment(chunk).containing(target-at);
        return segment?{start:at+segment.index,end:at+segment.index+segment.segment.length}:null;
      }
      for(const part of draft.parts){
        if(part.type==='text'){chunk+=part.text;continue;}
        const found=match();if(found)return found;
        at+=chunk.length;chunk='';if(target===at)return {start:at,end:at+1};at++;
      }
      const found=match();if(found)return found;
    }
    const units=draft.parts.map(part=>part.type==='text'?part.text:'\ufffc').join('');
    let start=r.start,end=r.end;
    if(forward&&end<units.length){end++;if(/[\uD800-\uDBFF]/.test(units[end-1])&&/[\uDC00-\uDFFF]/.test(units[end]))end++;}
    if(!forward&&start>0){start--;if(/[\uDC00-\uDFFF]/.test(units[start])&&/[\uD800-\uDBFF]/.test(units[start-1]))start--;}
    return {start,end};
  }
  listen(doc,'selectionchange',()=>{if(active()&&!composing)range();});
  listen(surface,'pointerup',range);listen(surface,'keyup',range);listen(surface,'blur',()=>{const r=readRange();if(r&&!composing)remember(r);});
  listen(surface,'compositionstart',()=>{if(enabled&&owner&&!composing){const r=range();compositionEdit={range:r,marks:typingMarks(r)};composing=true;notifyFormat();}});
  listen(surface,'compositionend',()=>{if(composing){const edit=compositionEdit;compositionEdit=null;composing=false;commitNative(edit);notifyFormat();}});
  listen(surface,'beforeinput',event=>{
    if(!enabled){event.preventDefault();return;}
    if(composing||event.isComposing)return;
    const type=event.inputType,r=range();
    if(type==='historyUndo'||type==='historyRedo'){event.preventDefault();history(type==='historyUndo');return;}
    if(type==='insertText'||type==='insertParagraph'||type==='insertLineBreak'){
      if(!event.cancelable)return;event.preventDefault();
      if(type==='insertParagraph')insertParagraph(r);else insertText(type==='insertText'?event.data??'':'\n',r);return;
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
  return Object.freeze({sync,setEnabled,range,replace,focusRange,format,toggleFlag,insertText,lineCommand,undo:()=>history(true),redo:()=>history(false),subscribeFormat,isComposing:()=>composing,dispose(){controller.abort();generation++;owner=null;typingStyle=null;compositionEdit=null;undo=[];redo=[];formatObservers.clear();payload=empty();draft=readInlineDraft(payload);surface.replaceChildren();}});
}

// Compact disclosure, not a second editor. Native controls retain keyboard
// access; the editor remembers the range while a control has focus.
export function mountInlineFormatControls({editor,toggle,panel}){
  if(!editor||!toggle||!panel)throw new TypeError('Format controls require editor, toggle and panel');
  const doc=panel.ownerDocument,controller=new AbortController(),signal=controller.signal;
  const listen=(target,type,fn)=>target.addEventListener(type,fn,{signal});
  const setOpen=open=>{panel.hidden=!open;toggle.setAttribute('aria-expanded',String(open));};
  panel.setAttribute('role','group');panel.setAttribute('aria-label','文字書式');
  toggle.setAttribute('aria-controls',panel.id);setOpen(false);
  const makeButton=(label,caption,action)=>{
    const button=doc.createElement('button');button.type='button';button.className='om-format-control';
    button.textContent=caption;button.title=label;button.setAttribute('aria-label',label);
    listen(button,'mousedown',event=>{if(event.button===0)event.preventDefault();});
    listen(button,'click',()=>action());panel.append(button);return button;
  };
  const undo=makeButton('元に戻す','↶',editor.undo),redo=makeButton('やり直す','↷',editor.redo),flagButtons=[];
  for(const [name,flag,label,caption] of [['bold',1,'太字','B'],['italic',2,'斜体','I'],['underline',4,'下線','U'],['strike',8,'取り消し線','S']]){
    const button=makeButton(label,caption,()=>editor.toggleFlag(flag));button.dataset.formatFlag=name;button.setAttribute('aria-pressed','false');flagButtons.push({flag,button});
  }
  const fields=[];
  function makeSelect(key,label,allowed,labels,standard){
    const select=doc.createElement('select');select.className='om-format-select';select.dataset.formatField=key;
    select.title=label;select.setAttribute('aria-label',label);
    for(const [value,text] of [['',standard],...allowed.map((value,i)=>[value,labels[i]]),['mixed','混在']]){
      const option=doc.createElement('option');option.value=value;option.textContent=text;option.disabled=value==='mixed';select.append(option);
    }
    listen(select,'change',()=>{if(select.value!=='mixed')editor.format({[key]:select.value||null});});
    panel.append(select);fields.push({key,select});
  }
  makeSelect('font','フォント',MESSAGE_FORMAT_FONTS,['ゴシック','明朝','等幅'],'フォント：標準');
  makeSelect('size','文字サイズ',MESSAGE_FORMAT_SIZES,['11 px','16 px','18 px','20 px','24 px','28 px'],'サイズ：標準');
  makeSelect('color','文字色',MESSAGE_FORMAT_COLORS,['赤','青','緑','紫','橙'],'文字色：標準');
  const listButtons=[];
  for(const [command,label,caption] of [['number','番号付きリスト','1.'],['bullet','箇条書き','・'],['indent','字下げ','⇥'],['outdent','字下げ解除','⇤']]){
    const button=makeButton(label,caption,()=>editor.lineCommand(command));
    if(command==='number'||command==='bullet')button.setAttribute('aria-pressed','false');
    listButtons.push({command,button});
  }
  // A small local palette, stored as Unicode text. Native keyboard input
  // remains available for any other emoji, with no network or image provider.
  const emoji=doc.createElement('select');emoji.className='om-format-select';emoji.title='絵文字';emoji.setAttribute('aria-label','絵文字');
  for(const [value,label] of [['','絵文字'],['😀','😀 笑顔'],['😊','😊 微笑み'],['👍','👍 了解'],['🙏','🙏 お願い'],['✅','✅ 完了'],['⚠️','⚠️ 注意'],['❗','❗ 重要'],['❓','❓ 確認'],['📌','📌 メモ'],['📅','📅 予定'],['📎','📎 添付'],['💻','💻 PC'],['☎️','☎️ 電話'],['🔧','🔧 作業'],['💡','💡 アイデア'],['🎉','🎉 お祝い']]){
    const option=doc.createElement('option');option.value=value;option.textContent=label;emoji.append(option);
  }
  listen(emoji,'change',()=>{const value=emoji.value;emoji.value='';if(value)editor.insertText(value);});panel.append(emoji);
  const clear=makeButton('書式解除','書式解除',()=>editor.format({clear:true}));
  clear.classList.add('om-format-clear');
  listen(toggle,'mousedown',event=>{if(event.button===0)event.preventDefault();});
  listen(toggle,'click',()=>setOpen(panel.hidden));
  const stop=editor.subscribeFormat(state=>{
    toggle.disabled=!state.ready;undo.disabled=!state.canUndo;redo.disabled=!state.canRedo;clear.disabled=!state.canApply;
    for(const {flag,button} of flagButtons){button.disabled=!state.canApply;button.setAttribute('aria-pressed',state.flags[flag]);}
    for(const {key,select} of fields){select.disabled=!state.canApply;select.value=state.values[key];}
    for(const {command,button} of listButtons){
      button.disabled=!state.ready||(command==='outdent'&&!state.lines.outdent);
      if(command==='number'||command==='bullet')button.setAttribute('aria-pressed',state.lines[command]);
    }
    emoji.disabled=!state.ready;
  });
  return Object.freeze({close:()=>setOpen(false),dispose(){stop();controller.abort();panel.replaceChildren();setOpen(false);}});
}
