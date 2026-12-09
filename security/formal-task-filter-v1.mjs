// Search only the authorized board projection; never index raw history,
// original comment bodies, private collections or device storage.
const priorities=['緊急','高','中','低'];
const completed='完了';
const normalize=value=>value.normalize('NFKC').toLowerCase().replace(/\s+/gu,'');
const label=value=>typeof value==='string'&&value.trim()&&value.length<=64?value:null;
const date=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
const dueHint=value=>value===''?'':typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)&&date(value.slice(0,10))?value.slice(0,10):null;
const sorted=values=>[...values].sort((a,b)=>a.localeCompare(b,'ja'));
export function emptyFormalTaskFilterV1(){return {query:'',status:'',assignee:'',category:'',priority:'',date:'',pinnedOnly:false};}
export function buildFormalTaskFilterV1(tasks,hints){
  if(!Array.isArray(tasks)||tasks.length>500)return null;
  const byHint=new Map(Array.isArray(hints)?hints.filter(row=>row&&typeof row.id==='string').map(row=>[row.id,row]):[]);
  const entries=[],seen=new Set(),statuses=new Set(),assignees=new Set(),categories=new Set(),ranks=new Set();
  let hasDue=false,hasPinned=false;
  for(const task of tasks){
    if(!task||typeof task.id!=='string'||!task.id||seen.has(task.id))return null;
    seen.add(task.id);
    const detail=task.details??{},hint=byHint.get(task.id);
    const status=label(task.lifecycleStatus??task.customLifecycleStatus??task.readOnlyStatus),assignee=label(detail.assignee),category=label(detail.category);
    const priority=hint?priorities[hint.priority]??null:priorities.includes(detail.priority)?detail.priority:null;
    const pin=hint?hint.pinned:detail.pinned,pinned=typeof pin==='boolean'?pin:null;
    const due=hint?dueHint(hint.due):detail.dueDate===''?'':date(detail.dueDate)?detail.dueDate:null;
    if(status)statuses.add(status);if(assignee)assignees.add(assignee);if(category)categories.add(category);if(priority)ranks.add(priority);
    if(due!==null)hasDue=true;if(pinned!==null)hasPinned=true;
    const tags=Array.isArray(task.collections?.tags)?task.collections.tags:[];
    const recent=Array.isArray(task.commentPreview?.recent)?task.commentPreview.recent:[];
    const haystack=normalize([task.title,task.description,status,assignee,category,priority,detail.requester,...tags,...recent.flatMap(comment=>[comment?.type,comment?.text])].filter(value=>typeof value==='string').join(' '));
    entries.push({id:task.id,status,assignee,category,priority,pinned,due,haystack});
  }
  return {entries,choices:{status:sorted(statuses),assignee:sorted(assignees),category:sorted(categories),priority:priorities.filter(value=>ranks.has(value)),hasStatus:statuses.size>0,hasDue,hasPinned}};
}
function validFilter(v){
  return v&&typeof v.query==='string'&&v.query.length<=200&&typeof v.status==='string'&&(['','open','done'].includes(v.status)||v.status.startsWith('status:')&&Boolean(label(v.status.slice(7))))&&['assignee','category'].every(key=>v[key]===''||Boolean(label(v[key])))&&['',...priorities].includes(v.priority)&&['','overdue','today'].includes(v.date)&&typeof v.pinnedOnly==='boolean';
}
export function filterFormalTaskIdsV1(index,filter,today){
  if(!Array.isArray(index?.entries)||!validFilter(filter)||!date(today))return null;
  const query=normalize(filter.query);
  return index.entries.filter(row=>{
    if(filter.status==='open'&&(!row.status||row.status===completed)||filter.status==='done'&&row.status!==completed||filter.status.startsWith('status:')&&row.status!==filter.status.slice(7))return false;
    if(filter.assignee&&row.assignee!==filter.assignee||filter.category&&row.category!==filter.category||filter.priority&&row.priority!==filter.priority||filter.pinnedOnly&&row.pinned!==true)return false;
    if(filter.date==='overdue'&&(!row.status||row.status===completed||!row.due||row.due>=today))return false;
    if(filter.date==='today'&&(!row.due||row.due>today))return false;
    return !query||row.haystack.includes(query);
  }).map(row=>row.id);
}
