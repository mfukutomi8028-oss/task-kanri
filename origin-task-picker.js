// Origin's single-task picker. It gives 関連タスク・前提タスク・統合先 the same searchable list as the
// 業務リンク picker of メッセージ, and shares that picker's search, filter and sort rules.
import {filterSortPickerRows,pickerPeriod,pickerRowFinished} from './workspace-messaging-reference-picker.js';

const PAGE=60;
const CSS=`
.origin-task-picker{width:min(760px,calc(100vw - 24px));max-width:none;max-height:calc(100dvh - 32px);margin:auto;padding:0;border:1px solid var(--line);border-radius:16px;background:var(--paper);color:var(--ink);box-shadow:0 24px 70px rgba(22,32,55,.28)}
.origin-task-picker::backdrop{background:rgba(18,24,38,.46)}
.origin-task-picker-body{display:grid;grid-template-rows:auto auto auto auto auto minmax(0,1fr) auto;gap:10px;max-height:calc(100dvh - 34px);padding:16px 18px;box-sizing:border-box}
.origin-task-picker-head{display:flex;align-items:center;justify-content:space-between;gap:12px}
.origin-task-picker-head h2{margin:0;font-size:17px;font-weight:800}
.origin-task-picker button{min-height:44px;padding:6px 12px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink);font-size:13px;font-weight:700}
.origin-task-picker button:hover{border-color:var(--accent)}
.origin-task-picker :is(button,input,select):focus-visible{outline:3px solid var(--accent);outline-offset:1px}
.origin-task-picker :is(input,select){box-sizing:border-box;width:100%;min-width:0;min-height:44px;padding:6px 10px;border:1px solid var(--line);border-radius:9px;background:var(--paper);color:var(--ink);font:inherit;font-size:14px}
.origin-task-picker-completion{display:flex;gap:4px;padding:3px;border:1px solid var(--line);border-radius:10px;background:var(--bg)}
.origin-task-picker-completion button{flex:1;border-color:transparent;background:transparent;color:var(--ink-soft)}
.origin-task-picker-completion button[aria-pressed=true]{border-color:var(--accent);background:var(--paper);color:var(--accent-dark)}
.origin-task-picker-filters{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px 10px}
.origin-task-picker-filters label{display:grid;gap:3px;min-width:0;color:var(--muted);font-size:12px}
.origin-task-picker-filters label[hidden]{display:none}
.origin-task-picker-count{display:flex;align-items:center;justify-content:space-between;gap:10px;color:var(--muted);font-size:12px}
.origin-task-picker-list{min-height:120px;overflow:auto;overscroll-behavior:contain;margin:0;padding:3px;border:1px solid var(--line);border-radius:10px;list-style:none;scrollbar-width:thin}
.origin-task-picker-list li+li{border-top:1px solid var(--line-soft)}
.origin-task-picker-list .origin-task-picker-choice{display:flex;align-items:center;gap:12px;width:100%;min-height:54px;padding:8px 10px;border:0;border-radius:7px;background:transparent;text-align:left}
.origin-task-picker-choice:hover{background:var(--hover)}
.origin-task-picker-choice[aria-pressed=true]{background:var(--accent-bg)}
.origin-task-picker-copy{display:grid;flex:1;gap:2px;min-width:0;overflow-wrap:anywhere}
.origin-task-picker-copy strong{font-size:14px;font-weight:700;line-height:1.4}
.origin-task-picker-copy small,.origin-task-picker-due{color:var(--muted);font-size:12px;font-weight:500}
.origin-task-picker-due{flex:none;font-variant-numeric:tabular-nums}
.origin-task-picker-empty{margin:0;padding:26px 14px;color:var(--ink-soft);font-size:13px;line-height:1.7;text-align:center}
.origin-task-picker-more{display:block;width:100%}
@media(max-width:640px){.origin-task-picker{width:calc(100vw - 12px);max-height:calc(100dvh - 12px)}.origin-task-picker-body{gap:8px;max-height:calc(100dvh - 14px);padding:12px}.origin-task-picker-filters{grid-template-columns:repeat(2,minmax(0,1fr))}.origin-task-picker-choice{flex-wrap:wrap;row-gap:2px}.origin-task-picker-copy{flex-basis:100%}}
`;
const el=(tag,cls='',text='')=>{const node=document.createElement(tag);if(cls)node.className=cls;if(text)node.textContent=text;return node;};
const button=(text,action,cls='')=>{const node=el('button',cls,text);node.type='button';node.addEventListener('click',action);return node;};

function taskRow(task,roomId){
  const day=/^\d{4}-\d{2}-\d{2}$/.test(task.due||'')?task.due:'';
  return {ref:{roomId,type:'task',recordId:task.id},title:task.title||'',assignee:task.assignee||'',keywords:[task.category,task.status].filter(Boolean).join(' '),
    category:task.category||'',status:task.status||'',completed:task.completed===true,priority:task.priority||'',updatedAt:Number(task.updatedAt)||null,createdAt:Number(task.createdAt)||null,
    date:day?Date.parse(day+'T00:00:00+09:00'):null,rangeEnd:null,day};
}

// Resolves to the chosen task id, or null when the person closes the dialog.
export function openOriginTaskPicker({mount,title,tasks,roomId,currentUser,selectedId=''}){
  if(!mount.querySelector('#originTaskPickerStyle')){const style=el('style');style.id='originTaskPickerStyle';style.textContent=CSS;mount.append(style);}
  const rows=tasks.map(task=>taskRow(task,roomId));
  const returnFocus=mount.activeElement;
  const dialog=el('dialog','origin-task-picker'),body=el('div','origin-task-picker-body');
  dialog.setAttribute('aria-labelledby','originTaskPickerTitle');dialog.append(body);
  return new Promise(resolve=>{
    let picked=null,limit=PAGE,completion='open';
    const head=el('div','origin-task-picker-head'),heading=el('h2','',title);heading.id='originTaskPickerTitle';
    head.append(heading,button('閉じる',()=>dialog.close()));
    const search=el('input');search.type='search';search.placeholder='件名・担当者・分類で検索';search.autocomplete='off';search.setAttribute('aria-label','タスクを検索');
    const completionGroup=el('div','origin-task-picker-completion');completionGroup.setAttribute('role','group');completionGroup.setAttribute('aria-label','完了区分で絞り込む');
    const completionButtons=[['open','未完了'],['finished','完了のみ'],['all','全表示']].map(([id,label])=>{
      const node=button(label,()=>{completion=id;fillStatuses();render();});node.dataset.completion=id;completionGroup.append(node);return [id,label,node];
    });
    const filters=el('div','origin-task-picker-filters');
    const field=(name,control)=>{const label=el('label','',name);label.append(control);control.setAttribute('aria-label',name);filters.append(label);return label;};
    const select=options=>{const node=el('select');fill(node,options);node.addEventListener('change',()=>render());return node;};
    function fill(node,options){const previous=node.value;node.replaceChildren(...options.map(([value,label])=>new Option(label,value)));node.value=options.some(([value])=>value===previous)?previous:options[0][0];}
    const people=[...new Set(rows.map(row=>row.assignee).filter(Boolean))].filter(name=>name!==currentUser).sort((a,b)=>a.localeCompare(b,'ja'));
    const owner=select([['all','全員'],['self','自分'],['others','自分以外'],['unassigned','担当者なし'],...people.map(name=>['person:'+name,name])]);
    const status=select([['all','全状態']]);
    const period=select([['all','すべての期間'],['today','今日'],['week','今週'],['month','今月'],['custom','期間指定']]);
    const order=select([['updated-desc','更新が新しい順'],['updated-asc','更新が古い順'],['date-asc','期限が近い順'],['date-desc','期限が遠い順'],['priority','優先度が高い順'],['title','件名順']]);
    const from=el('input'),to=el('input');
    field('担当者',owner);field('状態',status);field('期限',period);field('並び替え',order);
    const dates=[field('開始日',from),field('終了日',to)];
    for(const input of [from,to]){input.type='date';input.addEventListener('change',()=>render());}
    const countRow=el('div','origin-task-picker-count'),count=el('span');count.setAttribute('role','status');
    countRow.append(count,button('絞り込み解除',()=>{search.value='';owner.value='all';status.value='all';period.value='all';order.value='updated-desc';from.value='';to.value='';completion='open';fillStatuses();render();}));
    const list=el('ul','origin-task-picker-list');list.setAttribute('aria-label','タスクの候補');
    body.append(head,search,completionGroup,filters,countRow,list);
    // Offer only states that can appear with the current 完了区分.
    function fillStatuses(){fill(status,[['all','全状態'],...[...new Set(rows.filter(row=>completion==='all'||pickerRowFinished(row)===(completion==='finished')).map(row=>row.status).filter(Boolean))].map(name=>[name,name])]);}
    function render(keepScroll=false){
      if(!keepScroll){limit=PAGE;list.scrollTop=0;}
      for(const label of dates)label.hidden=period.value!=='custom';
      list.replaceChildren();
      const range=period.value==='custom'?{from:from.value,to:to.value}:pickerPeriod(period.value);
      if(period.value==='custom'&&(!range.from||!range.to||range.from>range.to)){count.textContent='開始日と終了日を指定してください。';return;}
      const matches=filterSortPickerRows(rows,{query:search.value,assignee:owner.value.startsWith('person:')?owner.value.slice(7):'',
        assigneeScope:owner.value.startsWith('person:')?'all':owner.value,currentUser,status:status.value,period:range,sort:order.value});
      const finished=matches.filter(row=>pickerRowFinished(row)),totals={open:matches.length-finished.length,finished:finished.length,all:matches.length};
      for(const [id,label,node] of completionButtons){node.setAttribute('aria-pressed',String(completion===id));node.textContent=label+' '+totals[id];}
      const visible=completion==='all'?matches:completion==='finished'?finished:matches.filter(row=>!pickerRowFinished(row));
      count.textContent=visible.length+'件';
      if(!visible.length){
        const item=el('li');item.append(el('p','origin-task-picker-empty',totals.all
          ?(completion==='open'?'未完了':'完了したもの')+'には一致がありません。「全表示」にすると'+totals.all+'件あります。':'一致するタスクがありません。'));
        list.append(item);return;
      }
      for(const row of visible.slice(0,limit)){
        const item=el('li'),id=row.ref.recordId,choice=button('',()=>{picked=id;dialog.close();},'origin-task-picker-choice'),copy=el('span','origin-task-picker-copy');
        choice.dataset.taskId=id;choice.setAttribute('aria-pressed',String(id===selectedId));
        copy.append(el('strong','',row.title),el('small','',[id===selectedId?'選択中':'',row.assignee||'担当未設定',row.status,row.priority?row.priority+'優先度':'',row.category].filter(Boolean).join(' · ')));
        choice.append(copy,el('span','origin-task-picker-due',row.day?'期限 '+row.day:'期限なし'));item.append(choice);list.append(item);
      }
      if(visible.length>limit){const item=el('li');item.append(button('さらに表示（残り '+(visible.length-limit)+'件）',()=>{limit+=PAGE;render(true);},'origin-task-picker-more'));list.append(item);}
    }
    search.addEventListener('input',()=>render());
    // The editor behind this dialog also listens for Escape, Tab and draft input.
    for(const type of ['keydown','input','change','click'])dialog.addEventListener(type,event=>event.stopPropagation());
    dialog.addEventListener('click',event=>{if(event.target===dialog)dialog.close();});
    dialog.addEventListener('close',()=>{dialog.remove();if(returnFocus?.isConnected)returnFocus.focus({preventScroll:true});resolve(picked);},{once:true});
    fillStatuses();render();mount.append(dialog);dialog.showModal();search.focus();
  });
}
