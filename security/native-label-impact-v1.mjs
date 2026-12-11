// Offline, read-only inventory of known label references in a supplied snapshot.
// It is not an exhaustive database scanner or an authorization to delete data.
const map=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const rows=value=>value&&typeof value==='object'?Object.values(value).filter(map):[];
const normalize=value=>typeof value==='string'?value.normalize('NFKC').toLowerCase().replace(/\s+/g,''):'';
export function inspectNativeLabelImpact({room,memberships,privateRecords,kind,label}={}){
  if(!map(room)||!['category','status','user'].includes(kind)||typeof label!=='string'||!normalize(label))throw Error('invalid-label-impact-input');
  const references={},normalizedVariants={},missingSources=[];
  if(!map(memberships))missingSources.push('memberships');
  if(!map(privateRecords))missingSources.push('privateRecords');
  const count=(key,records,select)=>{
    references[key]=0;normalizedVariants[key]=0;
    for(const item of records){
      const values=select(item);
      if(values.some(value=>value===label))references[key]++;
      if(values.some(value=>typeof value==='string'&&value!==label&&normalize(value)===normalize(label)))normalizedVariants[key]++;
    }
  };
  const tasks=rows(room.tasks),schedules=rows(room.schedules),privateRows=rows(privateRecords);
  if(kind==='category'){
    count('tasks',tasks,row=>[row.category]);count('schedules',schedules,row=>[row.category]);
    count('templates',rows(room.meta?.sharedV1?.taskTemplates??room.meta?.taskTemplates),row=>[row.category]);
  }else if(kind==='status'){
    count('tasks',tasks,row=>[row.status]);
    count('privateStatusLists',privateRows,row=>Array.isArray(row.statusSettings?.statuses)?row.statusSettings.statuses:[]);
    if(room.meta?.statusesByUser)count('legacyStatusLists',Object.values(room.meta.statusesByUser).filter(Array.isArray),list=>list);
  }else{
    const members=rows(memberships);
    count('approvedMemberships',members.filter(row=>row.approved===true),row=>[row.displayName]);
    count('inactiveMemberships',members.filter(row=>row.approved!==true),row=>[row.displayName]);
    count('taskAssignees',tasks,row=>[row.assignee]);count('taskAuthors',tasks,row=>[row.createdBy,row.updatedBy]);
    count('scheduleAssignees',schedules,row=>[row.assignee]);count('scheduleAuthors',schedules,row=>[row.createdBy,row.updatedBy]);
    count('knowledgeAuthors',rows(room.knowledge),row=>[row.author]);
    count('privateTodoOwners',privateRows.flatMap(row=>rows(row.todos)),row=>[row.owner]);
    if(room.todos)count('legacyTodoOwners',rows(room.todos),row=>[row.owner]);
  }
  // Counts intentionally omit raw identifiers/content and unknown schemas.
  // Even a zero count cannot establish completeness or exclude concurrent use.
  return {kind,references,normalizedVariants,missingSources,complete:false,writeAuthorized:false};
}
