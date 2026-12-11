import {createFormalScheduleDisplayV1} from './formal-schedule-display.mjs';
import {formalTaskLayoutKeyV1,readFormalTaskLayoutV1,setFormalTaskLayoutV1,reviewLegacyTaskLayoutV1,importLegacyTaskLayoutV1,groupFormalTaskLayoutV1,formalTimelinePeriodV1,shiftFormalTimelineV1,groupFormalTaskTimelineV1,formalTimelineKeyV1,readFormalTimelineV1,setFormalTimelineV1} from '../../security/formal-task-layout-v1.mjs';
import {formalThemeGroupsV1,formalThemeKeyV1,readFormalThemeV1,setFormalThemeV1,formalThemeAttributeV1} from '../../security/formal-theme-v1.mjs';
import {emptyFormalTaskFilterV1,buildFormalTaskFilterV1,filterFormalTaskIdsV1} from '../../security/formal-task-filter-v1.mjs';
import {formalTaskSortKeyV1,readFormalTaskSortV1,setFormalTaskSortV1,reviewLegacyTaskSortV1,importLegacyTaskSortV1,validTaskSortBoardV1,sortFormalTasksV1} from '../../security/formal-task-sort-v1.mjs';
import {formalTaskFavoriteKeyV1,readFormalTaskFavoriteV1,setFormalTaskFavoriteV1,formalFavoriteImportMaxBytesV1,reviewFormalFavoriteImportV1,applyFormalFavoriteImportV1} from '../../security/formal-task-favorites-v1.mjs';
import {taskMergeSelectionV1,taskMergeQueryV1,prepareReviewedTaskMergeV1} from '../../security/task-merge-board-v1.mjs';
import {validTaskMergeReviewV1,taskMergeAckV1} from '../../security/task-merge-wire-v1.mjs';
import {validTaskFollowupIntentV1,taskFollowupDraftV1,taskFollowupAckV1} from '../../security/task-followup-wire-v1.mjs';
import {validTaskLinkBoardV1,taskLinkBoardIndexV1,taskLinkCompletionV1,taskLinkCandidatesV1,taskLinkTargetV1} from '../../security/task-link-board-v1.mjs';
import {validTaskLinkIntentV1,taskLinkAckV1} from '../../security/task-link-wire-v1.mjs';
import {createFormalPersonalReminderRuntimeV1,executeFormalReminderCleanupV1} from './formal-personal-reminder-runtime-v1.mjs';
import {validPersonalReminderBoardV1,personalReminderTargetV1,validPersonalReminderIntentV1,personalReminderAckV1} from '../../security/personal-reminder-wire-v1.mjs';
import {scheduleUtcToJapanInput,scheduleJapanInputToUtc} from './formal-schedule-time.mjs';
import {validTaskArchiveIntentV1,validTaskArchiveBoardV1,taskArchiveAckV1} from '../../security/task-archive-wire-v1.mjs';
import {validRecurringBoardHintsV1,validRecurringTaskEditorHintV1,recurringTaskEditorStatusRowV1} from '../../security/task-recurring-editor-model-v1.mjs';
import {validRecurringScopeIntentV1,prepareRecurringScopeWriteV1} from '../../security/task-recurring-scope-wire-v1.mjs';
import {validRecurringTaskStatusIntentV1} from '../../security/task-recurring-status-wire-v1.mjs';
import {createTaskRecurrenceFieldsV1} from './formal-task-recurrence-fields-v1.mjs';
import {partitionTaskReservationsV1} from '../../security/task-reservation-view-v1.mjs';
import {validTaskBulkIntentV1,taskBulkAckV1,taskBulkMaxItemsV1} from '../../security/task-bulk-wire-v1.mjs';
import {validTaskDuplicateIntentV1,taskDuplicateValuesV1} from '../../security/task-duplicate-wire-v1.mjs';
import {validTaskTemplatesV1,validTaskTemplateIntentV1,taskTemplateDraftV1} from '../../security/task-template-wire-v1.mjs';
import {memoCategoriesV1,memoColorsV1,validBusinessMemoProjectionV1,validBusinessMemoIntentV1,prepareMemoEditorValuesV1,equalMemoV1} from '../../security/business-memo-wire-v1.mjs';
import {validBoardConfigV1,validBoardConfigIntentV1} from '../../security/board-config-wire-v1.mjs';
import {isScheduleBatchV1,parseScheduleBatchDatesV1,scheduleBatchAckV1} from '../../security/schedule-batch-wire-v1.mjs';
import {createStagedBrowserAccountSession} from '../../security/staged-browser-account-session.mjs';
import {taskStates,lifecycleReady,statusTransitionReady,currentTaskStatus,taskTransitionOptions,canSelectTaskTransition,validTaskStatusFields,taskLabel} from './formal-task-status-label.mjs';
import {createFormalStatusSettingsReader} from './formal-status-settings-reader.mjs';
import {createFormalStatusSettingsEditor} from './formal-status-settings-editor.mjs';
import {createFormalSharedStatusRetirement} from './formal-shared-status-retirement.mjs';
import '../../note-text-format-v671.js';
import '../../origin-note-editor-v671.js';
import '../../origin-personal-sticky-v659.js';
import {createFormalStickyCanvasAdapter,mountFormalStickyCanvas} from './formal-sticky-canvas-adapter.mjs';
import {createKnowledgeFields,knowledgeEditorDraft,prepareKnowledgeSubmission,knowledgeEditorOutcome} from './formal-knowledge-editor.mjs';
import {createScheduleFields,scheduleEditorDraft,prepareScheduleSubmission,mayRequestScheduleDelete,prepareScheduleDeletion,prepareTaskDeletion,bindMixedTaskReview,createTaskDeletionDialog,scheduleTaskCreationSeed,prepareScheduleTaskCreation,createScheduleTaskFields} from './formal-schedule-editor.mjs';

// Local preview UI. The session snapshot is the only source of displayed authority.
// Only the bounded, server-authorized preview projection is rendered here.
const roles=Object.freeze({viewer:'閲覧者',editor:'編集者',admin:'管理者'});
const loginReasons=new Set(['signed-out','sign-in-failed']);
const waitReasons=new Set(['initializing','checking','signing-in']);
const notices=Object.freeze({
  'signed-out':'メールアドレスとパスワードを入力してください。',
  'sign-in-failed':'認証に失敗しました。メールアドレスとパスワードをご確認ください。',
  'email-unverified':'メールアドレスの確認が必要です。',
  'not-authorized':'利用権限を確認できません。管理者にお問い合わせください。',
  'not-authenticated':'本人確認が必要です。ログアウトしてやり直してください。',
  'logout-pending':'ログアウトは未確認です。もう一度ログアウトしてください。',
  'offline':'通信が切断されました。利用者の情報を非表示にしました。',
  'checking':'本人と利用権限を確認しています。',
  'signing-in':'本人確認を行っています。'
});
// Keep rendering, validation and cleanup tied to the same reviewed lists.
const titled=row=>typeof row?.title==='string';
const revisioned=row=>Number.isSafeInteger(row?.revision)&&row.revision>=0&&row.revision<Number.MAX_SAFE_INTEGER;
const detail=(value,max)=>typeof value==='string'&&value.length<=max;
const stickyCodec=globalThis.WorkBoardNoteTextFormatV671;
const stickyRich=globalThis.WorkBoardOriginNoteEditorV671;
const stickyPanel=globalThis.WorkBoardOriginStickyPanelV659;
const stickyColors=Object.freeze({ivory:'アイボリー',lemon:'レモン',peach:'ピーチ',mint:'ミント',sky:'スカイ',lavender:'ラベンダー'});
const stickyGroups=['content','appearance','layout','mobile'];
const stickyLayoutInputs=Object.freeze({x:['formalStickyX',0,1400],y:['formalStickyY',0,900],width:['formalStickyWidth',220,760],height:['formalStickyHeight',160,720],page:['formalStickyPage',1,5]});
const exact=(value,keys)=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const bounded=(value,min,max)=>Number.isSafeInteger(value)&&value>=min&&value<=max;
// Invalid optional metadata never enables an edit; retain the existing text-only row.
function editableSticky(row){
  const e=row?.editor,l=e?.layout;
  if(!stickyCodec||typeof row?.id!=='string'||! /^[A-Za-z0-9_-]{1,128}$/.test(row.id)||['constructor','prototype','__proto__'].includes(row.id)||!detail(row.text,2000)||
    !exact(e,['revisions','formatRuns','color','layout','mobileOrder'])||!exact(e.revisions,stickyGroups)||!stickyGroups.every(k=>bounded(e.revisions[k],0,Number.MAX_SAFE_INTEGER-2))||
    !Object.hasOwn(stickyColors,e.color)||!exact(l,['x','y','width','height','zIndex','page'])||!bounded(l.x,0,1400)||!bounded(l.y,0,900)||!bounded(l.width,220,760)||!bounded(l.height,160,720)||!bounded(l.zIndex,-1000000000,1000000000)||!bounded(l.page,1,5)||!bounded(e.mobileOrder,0,1000000000)||!Array.isArray(e.formatRuns)||e.formatRuns.length>512)return false;
  const clean=stickyCodec.read(row.text,{text:row.text,runs:e.formatRuns});
  return clean.length===e.formatRuns.length&&clean.every((run,i)=>exact(e.formatRuns[i],Object.keys(run))&&Object.keys(run).every(k=>run[k]===e.formatRuns[i][k]));
}
// The trusted service calculates mobile move eligibility with the full same-page collection.
function stickyDirections(row){
  const moves=row?.mobileMoves;
  return editableSticky(row)&&Array.isArray(moves)&&moves.length<=2&&new Set(moves).size===moves.length&&moves.every(v=>v==='up'||v==='down')?moves:[];
}
// A staged key is only a UI filter; the server must verify its creation
// receipt and dependencies in the current room transaction before deletion.
const mayRequestTaskDelete=row=>lifecycleReady(row)&&/^formalTask_[0-9a-f]{64}$/.test(row.id);
const reminderTime=new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',dateStyle:'medium',timeStyle:'short'});
const collections=Object.freeze([
  {key:'tasks',id:'formalTasks',valid:row=>titled(row)&&revisioned(row)&&detail(row.description,2000)&&validTaskStatusFields(row),empty:'タスクはありません',label:taskLabel},
  {key:'schedules',id:'formalSchedules',valid:row=>titled(row)&&typeof row.startAt==='string'&&typeof row.endAt==='string',empty:'予定はありません',label:row=>row.title+' / '+row.startAt+' - '+row.endAt},
  {key:'knowledge',id:'formalKnowledge',valid:titled,empty:'ナレッジはありません',label:row=>row.title},
  {key:'businessMemos',id:'formalBusinessMemos',valid:row=>titled(row)&&(exact(row,['id','title'])||validBusinessMemoProjectionV1(row)),empty:'業務メモはありません',label:row=>row.title},
  {key:'taskStarts',id:'formalTaskStarts',valid:row=>typeof row?.date==='string',empty:'開始日情報はありません',label:(row,taskTitles)=>(taskTitles.get(row.id)??'関連タスク未確認')+' / '+(row.date||'未設定')},
  {key:'todos',id:'formalTodos',valid:row=>typeof row?.text==='string'&&typeof row.completed==='boolean'&&revisioned(row)&&detail(row.memo,1000),empty:'ToDoはありません',label:row=>(row.completed?'完了 ':'未完了 ')+row.text},
  {key:'stickyNotes',id:'formalStickyNotes',valid:row=>typeof row?.text==='string'&&row.text.length<=2000,empty:'付箋はありません',limit:200,label:row=>row.text||'空の付箋'},
  {key:'inbox',id:'formalInbox',valid:row=>titled(row)&&typeof row.taskId==='string'&&typeof row.read==='boolean',empty:'通知はありません',label:row=>(row.read?'既読 ':'未読 ')+row.title},
  {key:'reminders',id:'formalReminders',valid:row=>Number.isSafeInteger(row?.at)&&row.at>0&&Number.isFinite(new Date(row.at).getTime())&&typeof row.note==='string',empty:'リマインダーはありません',label:(row,taskTitles)=>(taskTitles.get(row.id)??'関連タスク未確認')+' / '+reminderTime.format(row.at)+' JST'+(row.note?' / '+row.note:'')}
]);
import {createTaskDetailFields,prepareTaskDetailEdit} from './formal-task-detail-editor-v1.mjs';
import {validTaskDetailFieldsV1} from '../../security/task-detail-fields-v1.mjs';
import {validTaskCollectionsV1,snapshotTaskCollectionDraftV1} from '../../security/task-collection-fields-v1.mjs';
import {taskCommentTypesV1,validTaskCommentPreviewV1,prepareTaskActivityV1,taskCommentPageSizeV1,validTaskCommentThreadV1} from '../../security/task-activity-v1.mjs';
import {validTaskMentionOptionsV1,parseTaskMentionNamesV1} from '../../security/task-mention-wire-v1.mjs';
import {validInboxStateIntentV1,validInboxStateRowV1,validInboxFeedV1,reconcileInboxFeedV1} from '../../security/inbox-state-v1.mjs';
import {prepareDetailedTaskCreationV1,validTodoPromotionIntentV1,validTodoPromotionSourceV1,todoPromotionAckV1} from '../../security/task-creation-fields-v1.mjs';

export function mountFormalAccountUi({document,window,roomId,readBoard,readInboxFeed,writeBoard,readStatusSettings,writeStatusSettings,readScheduleOptions,reviewSchedule,reviewScheduleDeletion,reviewTaskDeletion,reviewTaskMerge,reviewTaskDeletionV2,writeReviewedTaskDeletionV2,readKnowledgeDetail,writeKnowledge,readTaskCommentThread,readTaskMentionOptions,reviewSharedStatusRetirement,writeSharedStatusRetirement,enableTaskStartEdit=false,enableScheduleBatch=false,enableBusinessMemo=false,enableBoardConfig=false,enableTaskTemplates=false,enableTaskDuplicate=false,enableTaskBulk=false,enableTaskReservationView=false,enableTaskRecurrence=false,enableTodoPromotion=false,enableTaskArchive=false,enablePersonalReminders=false,enableTaskLinks=false,enableTaskMerge=false,enableTaskFavorites=false,enableLegacyFavoriteImport=false,enableTaskSort=false,enableTaskFilters=false,enableFormalTheme=false,enableTaskLayout=false,enableScheduleDisplay=false,reviewRecurringScope,writeReviewedRecurringScope,mountMessaging,makeRequestId=()=>window.crypto.randomUUID(),...adapters}={}){
  const ids=['status','authPanel','privatePanel','offlinePanel','verificationPanel','authForm','authTitle','demoAccountFields','account','formalAccountFields','formalEmail','password','passwordLabel','passwordHint','togglePassword','formalOptions','rememberAccount','requestReset','signIn','cancelSwitch','switchHint','displayName','role','writeAccess','draft','switchAccount','signOut','retry','lockedTitle','lockedDescription','lockedSignOut','sendVerification','checkVerification','verificationSignOut','formalBoardPanel','formalBoardStatus','formalBoardReload','formalInboxSummary','formalInboxRefresh','formalInboxRefreshStatus','formalInboxArchiveSection','formalInboxArchiveSummary','formalInboxArchive','formalStatusSettingsPanel','formalStatusSettingsNotice','formalStatusSettingsList','formalStatusSettingsReload','formalStatusSettingsEditor','formalStatusSettingsControls','formalStatusSettingsName','formalStatusSettingsAdd','formalStatusSettingsSelect','formalStatusSettingsUp','formalStatusSettingsDown','formalStatusSettingsRenameName','formalStatusSettingsRename','formalStatusSettingsDelete','formalStatusSettingsReplacement','formalStatusSettingsWriteNotice','formalSharedStatusNotice','formalSharedStatusRetry','formalSharedStatusDiscard','formalStatusSettingsRetry','formalStatusSettingsDiscard','formalStickyCanvasOpen','formalStickyCanvasRegion','formalStickyCanvasHost','formalStickyCanvasClose','formalStickyCanvasRetry','formalStickyCanvasStatus','formalEditor','formalTaskActions','formalTaskSelect','formalTaskEdit','formalTaskAdd','formalTaskStatus','formalKnowledgeOpen','formalKnowledgeFields','formalScheduleActions','formalScheduleSelect','formalScheduleEdit','formalScheduleAdd','formalScheduleTaskAdd','formalScheduleTaskFields','formalTaskDetailFields','formalScheduleFields','formalScheduleStart','formalScheduleEnd','formalScheduleLocation','formalScheduleAssignee','formalScheduleCategory','formalScheduleSummary','formalScheduleAssigneeLabel','formalScheduleAssigneeChoice','formalScheduleCategoryLabel','formalScheduleCategoryChoice','formalScheduleRelationLabel','formalScheduleRelation','formalTodoSelect','formalTodoEdit','formalTodoAdd','formalTodoMoveUp','formalTodoMoveDown','formalTodoDragHint','formalStickySelect','formalStickyAdd','formalStickyEdit','formalStickyAppearance','formalStickyLayout','formalStickyMoveUp','formalStickyMoveDown','formalStickyLayoutFields','formalStickyX','formalStickyY','formalStickyWidth','formalStickyHeight','formalStickyPageLabel','formalStickyPage','formalStickyColorLabel','formalStickyColor','formalEditStatus','formalEditForm','formalEditHeading','formalEditTextLabel','formalEditText','formalEditDetailLabel','formalEditDetail','formalEditTaskStateLabel','formalEditTaskState','formalTaskCommentTypeLabel','formalTaskCommentType','formalTaskMentionFields','formalTaskMentionLoad','formalTaskMentionSelect','formalTaskMentionAdd','formalTaskMentionStatus','formalEditCompletedLabel','formalEditCompleted','formalEditSave','formalEditDelete','formalEditCancel',...collections.map(list=>list.id)];
  if(enableScheduleDisplay===true)ids.push('formalScheduleDisplayControls','formalScheduleDisplayRange','formalScheduleDisplayMode','formalScheduleDisplayAnchor','formalScheduleDisplayPrevious','formalScheduleDisplayNext','formalScheduleDisplayToday','formalScheduleDisplayPeriod','formalScheduleDisplayStatus','formalScheduleSearch','formalScheduleFilterAssignee','formalScheduleFilterCategory','formalScheduleFilterReset','formalScheduleFilterStatus');
  if(enableScheduleBatch===true)ids.push('formalScheduleCopy','formalScheduleBatchFields','formalScheduleBatchDates');
  if(enableBusinessMemo===true)ids.push('formalMemoActions','formalMemoSelect','formalMemoAdd','formalMemoEdit','formalMemoFields','formalMemoCategory','formalMemoTags','formalMemoColor','formalMemoPinned');
  if(enableBoardConfig===true)ids.push('formalConfigActions','formalConfigOpen','formalConfigFields','formalConfigSummary','formalConfigAction','formalConfigName','formalConfigChoices','formalConfigNewNameLabel','formalConfigNewName','formalConfigColorLabel','formalConfigColor','formalConfigDirectionLabel','formalConfigDirection');
  if(enableTaskDuplicate===true)ids.push('formalTaskDuplicate');
  if(enableFormalTheme===true)ids.push('formalThemeControls','formalThemeSelect','formalThemeStatus');
  if(enableTaskLayout===true)ids.push('formalTaskLayoutControls','formalTaskLayoutSelect','formalTaskLayoutImport','formalTaskLayoutStatus','formalTimelineControls','formalTimelineRange','formalTimelineStart','formalTimelinePrevious','formalTimelineToday','formalTimelineNext','formalTimelinePeriod','formalTimelineStatus');
  if(enableTaskFavorites===true)ids.push('formalTaskFavoriteControls','formalTaskFavoriteOnly','formalTaskFavoriteStatus');
  const favoriteImportEnabled=enableTaskFavorites===true&&enableLegacyFavoriteImport===true;
  if(favoriteImportEnabled)ids.push('formalFavoriteImport','formalFavoriteImportFile','formalFavoriteImportStatus','formalFavoriteImportCandidates','formalFavoriteImportAll','formalFavoriteImportConfirm','formalFavoriteImportCancel');
  if(enableTaskSort===true)ids.push('formalTaskSortControls','formalTaskSort','formalTaskSortImport','formalTaskSortStatus');
  if(enableTaskFilters===true)ids.push('formalTaskFilterControls','formalTaskSearch','formalTaskFilterAdvanced','formalTaskFilterStatus','formalTaskFilterAssignee','formalTaskFilterCategory','formalTaskFilterPriority','formalTaskFilterDate','formalTaskFilterPinned','formalTaskFilterReset','formalTaskFilterSummary');
  if(enableTodoPromotion===true)ids.push('formalTodoPromote');
  if(enableTaskArchive===true)ids.push('formalTaskArchive','formalTaskArchiveSection','formalTaskArchiveSummary','formalArchivedTasks');
  if(enableTaskLinks===true)ids.push('formalTaskLinksSection','formalTaskLinksNotice','formalTaskLinksBody','formalTaskLinkSource','formalTaskLinkCompletion','formalTaskPrerequisites','formalTaskRelations','formalTaskLinkActions','formalTaskLinkKind','formalTaskLinkPeer','formalTaskLinkAdd','formalTaskFollowup','formalTaskCompletionNotice');
  if(enableTaskMerge===true)ids.push('formalTaskMergeActions','formalTaskMergeTarget','formalTaskMergeOpen','formalTaskMergeNotice','formalTaskMergeReview','formalTaskMergeDestination','formalTaskMergeEffects');
  if(enablePersonalReminders===true)ids.push('formalReminderControls','formalReminderTaskSelect','formalReminderSet','formalReminderClear','formalReminderFields','formalReminderAt','formalReminderNote','formalReminderTodaySection','formalReminderTodaySummary','formalReminderToday','formalReminderNotificationPermission','formalReminderNotificationStatus');
  if(enableTaskReservationView===true)ids.push('formalReservedTaskSection','formalReservedTasks');
  if(enableTaskRecurrence===true)ids.push('formalTaskRecurring','formalTaskRecurringActions','formalTaskRecurringMode','formalTaskRecurringScopeLabel','formalTaskRecurringScope','formalTaskRecurringReview','formalTaskRecurringReviewSummary','formalTaskRecurringReviewRows','formalTaskRecurrenceFields');
  if(enableTaskBulk===true)ids.push('formalTaskBulkOpen','formalTaskBulkFields','formalTaskBulkStatus','formalTaskBulkRows','formalTaskBulkSummary');
  if(enableTaskTemplates===true)ids.push('formalTemplateActions','formalTemplateSelect','formalTemplateApply','formalTemplateAdd','formalTemplateEdit','formalTemplateFields','formalTemplateName','formalTemplatePriority','formalTemplateCategory','formalTemplateCategoryChoices','formalTemplateTags','formalTemplateChecklist');
  const ui=Object.fromEntries(ids.map(id=>[id,document.getElementById(id)]));
  if(ids.some(id=>!ui[id]))throw Error('Formal preview markup unavailable');
  if(enableFormalTheme===true){
    ui.formalThemeSelect.replaceChildren();
    for(const group of formalThemeGroupsV1){
      const section=document.createElement('optgroup');section.label=group.label;
      for(const theme of group.themes){const option=document.createElement('option');option.value=theme.id;option.textContent=theme.label;section.append(option);}
      ui.formalThemeSelect.append(section);
    }
    ui.formalThemeSelect.value='default';
  }
  for(const [value,label] of Object.entries(stickyColors)){const option=document.createElement('option');option.value=value;option.textContent=label;ui.formalStickyColor.append(option);}
  if(enableBusinessMemo===true){
    for(const [select,items] of [[ui.formalMemoCategory,memoCategoriesV1.map(value=>[value,value])],[ui.formalMemoColor,memoColorsV1.map(value=>[value,stickyColors[value]])]]){
      for(const [value,label] of items){const option=document.createElement('option');option.value=value;option.textContent=label;select.append(option);}
    }
  }
  const scheduleFields=createScheduleFields({group:ui.formalScheduleFields,title:ui.formalEditText,start:ui.formalScheduleStart,end:ui.formalScheduleEnd,location:ui.formalScheduleLocation,memo:ui.formalEditDetail,assignee:ui.formalScheduleAssignee,category:ui.formalScheduleCategory,summaryGroup:ui.formalScheduleSummary,assigneeLabel:ui.formalScheduleAssigneeLabel,assigneeSelect:ui.formalScheduleAssigneeChoice,categoryLabel:ui.formalScheduleCategoryLabel,categorySelect:ui.formalScheduleCategoryChoice,relationLabel:ui.formalScheduleRelationLabel,relationSelect:ui.formalScheduleRelation});
  const taskFields=createScheduleTaskFields({group:ui.formalScheduleTaskFields,title:ui.formalEditText,description:ui.formalEditDetail});
  const taskDetailFields=createTaskDetailFields({group:ui.formalTaskDetailFields});
  const recurrenceFields=enableTaskRecurrence===true?createTaskRecurrenceFieldsV1(ui.formalTaskRecurrenceFields,document):null;
  for(const type of taskCommentTypesV1){const option=document.createElement('option');option.value=type;option.textContent=type;ui.formalTaskCommentType.append(option);}
  const taskDeletionDialog=createTaskDeletionDialog(document);
  const knowledgeFields=createKnowledgeFields({group:ui.formalKnowledgeFields,document});
  let session, busy=false, disposed=false, snapshot={status:'locked',reason:'initializing'}, revision=0;
  let boardState=null,boardGeneration=0,editor=null,todoSelection='',todoDrag=null,stickySelection='',scheduleSelection='',richEditor=null,canvasSession=null,selectionScope=null;
  let ownStatusOptions=null,inboxFlight=null,messagingHost=null;
  let favoriteOnly=false,sortObserved=null,taskFilter=emptyFormalTaskFilterV1(),taskFilterIndex=null,favoriteImportReview=null,themeObserved=null,layoutObserved=null,timelineObserved=null;
  let taskLinkSelection='',mergeSelectionSource='';const taskLinkIndexes=new WeakMap();
  let reminderRuntime=null,reminderSyncQueued=false,reminderNotification=null,reminderPermissionPending=false;
  const abort=new AbortController();
  const on=(target,event,fn)=>target.addEventListener(event,fn,{signal:abort.signal});
  const scheduleDisplay=enableScheduleDisplay===true?createFormalScheduleDisplayV1({document,window,ui,on,getContext:()=>taskDisplayReady()?{scope:snapshot,board:boardState,blocked:busy||!!editor||!!canvasSession,canWrite:typeof writeBoard==='function'}:null,getStorage:devicePreferenceStorage,
    canEditRow:row=>Boolean(scheduleEditorDraft(row)),openAction:action=>{if(action.kind==='edit')void openSchedule(action.id);else if(action.kind==='create')void openSchedule(null,false,action.seed);}}):null;
  function status(message,level='neutral'){ui.status.textContent=message;ui.status.dataset.level=level;}
  function mask(){ui.password.type='password';ui.togglePassword.setAttribute('aria-pressed','false');}
  function clearPassword(){ui.password.value='';mask();}
  const taskLists=()=>[ui.formalTasks,...(enableTaskReservationView===true?[ui.formalReservedTasks]:[]),...(enableTaskArchive===true?[ui.formalArchivedTasks]:[])];
  const archiveEntry=(rows,id)=>enableTaskArchive===true?rows?.taskArchives?.find(item=>item.id===id):undefined;
  const isMergedTask=(rows,id)=>{const info=archiveEntry(rows,id);return Boolean(info?.duplicateTargetId||info?.archive?.reason==='duplicate');};
  const activeTaskRows=rows=>rows?.tasks?.filter(row=>!archiveEntry(rows,row.id))??[];
  const archiveReady=rows=>enableTaskArchive===true&&snapshot.canWriteShared===true&&Array.isArray(rows?.taskArchives)&&rows.taskCreationDetailsAvailable===true;
  const archiveCompleted=row=>[row?.lifecycleStatus,row?.readOnlyStatus,row?.recurrenceEditor?.status].includes('完了');
  const archiveMarkerMatches=(a,b)=>a===null||b===null?a===b:a.archivedAt===b.archivedAt&&a.archivedBy===b.archivedBy&&a.reason===b.reason;
  function archiveCurrent(entry,rows){
    const row=rows?.tasks?.find(item=>item.id===entry.id),info=archiveEntry(rows,entry.id);
    return archiveReady(rows)&&row?.revision===entry.revision&&!info?.duplicateTargetId&&(entry.restore?Boolean(info?.archive)&&info.archive.reason!=='duplicate'&&archiveMarkerMatches(info.archive,entry.expectedArchive):!info&&archiveCompleted(row));
  }
  function findTaskCard(id){
    const card=taskLists().flatMap(taskCardsInList).find(card=>card.dataset.formalTaskId===id);
    // Linked record navigation must not be blocked by a personal display filter.
    if((enableTaskFavorites===true||enableTaskFilters===true)&&card?.hidden)resetTaskDisplayFilters('対象タスクを表示するため絞り込みを解除しました。');
    return card;
  }
  const displayTaskLists=()=>[ui.formalTasks,...(enableTaskReservationView===true?[ui.formalReservedTasks]:[])];
  const taskCardsInList=list=>Array.from(list.querySelectorAll('[data-formal-task-id]'));
  const displayTaskCards=()=>displayTaskLists().flatMap(taskCardsInList);
  // Sort the existing task-card owners, not the status-column wrappers.
  const taskSortLists=()=>displayTaskLists().flatMap(list=>list===ui.formalTasks&&['board','timeline'].includes(list.dataset.formalLayout)?[...list.querySelectorAll('[data-formal-task-column]')]:[list]);
  function taskDisplayReady(){
    return !disposed&&snapshot.status==='bound'&&boardState?.status==='ready'&&sameScope(boardState.data,snapshot);
  }
  function favoriteScopeReady(){return enableTaskFavorites===true&&taskDisplayReady();}
  const taskFilterFields={status:'formalTaskFilterStatus',assignee:'formalTaskFilterAssignee',category:'formalTaskFilterCategory',priority:'formalTaskFilterPriority',date:'formalTaskFilterDate'};
  function hideTaskFilters(reset=false){
    taskFilterIndex=null;
    if(reset)taskFilter=emptyFormalTaskFilterV1();
    if(enableTaskFilters!==true)return;
    ui.formalTaskFilterControls.hidden=true;
    ui.formalTaskSearch.value='';ui.formalTaskSearch.disabled=true;
    for(const id of Object.values(taskFilterFields)){ui[id].replaceChildren();ui[id].disabled=true;}
    ui.formalTaskFilterPinned.checked=false;ui.formalTaskFilterPinned.disabled=true;
    ui.formalTaskFilterReset.disabled=true;ui.formalTaskFilterSummary.textContent='';
    if(reset)ui.formalTaskFilterAdvanced.open=false;
  }
  function filterOptions(key,options,anyLabel){
    const select=ui[taskFilterFields[key]],selected=taskFilter[key],choices=[['',anyLabel],...options];
    // Retain a same-scope selection through refresh, even when its last
    // matching task has disappeared. Never silently widen a filter.
    if(selected&&!choices.some(([value])=>value===selected))choices.push([selected,'以前の選択（現在は該当なし）']);
    select.replaceChildren();
    for(const [value,label] of choices){const option=document.createElement('option');option.value=value;option.textContent=label;select.append(option);}
    select.value=selected;select.disabled=choices.length<2;
  }
  function renderTaskFilters(){
    if(enableTaskFilters!==true||!taskDisplayReady()){hideTaskFilters();return;}
    const ids=new Set(displayTaskCards().map(card=>card.dataset.formalTaskId)),rows=boardState.data;
    taskFilterIndex=buildFormalTaskFilterV1(rows.tasks.filter(row=>ids.has(row.id)),rows.taskSortHints);
    if(!taskFilterIndex){hideTaskFilters();return;}
    const choices=taskFilterIndex.choices;
    ui.formalTaskFilterControls.hidden=false;ui.formalTaskSearch.value=taskFilter.query;ui.formalTaskSearch.disabled=false;
    const statuses=choices.hasStatus?[['open','未完了のみ'],['done','完了のみ'],...choices.status.filter(value=>value!=='完了').map(value=>['status:'+value,value])]:[];
    filterOptions('status',statuses,'すべての状態');
    for(const [key,any] of [['assignee','すべての担当者'],['category','すべての分類'],['priority','すべての優先度']])filterOptions(key,choices[key].map(value=>[value,value]),any);
    filterOptions('date',choices.hasDue?[['overdue','期限超過'],['today','本日まで']]:[],'すべての期限');
    ui.formalTaskFilterPinned.checked=taskFilter.pinnedOnly;ui.formalTaskFilterPinned.disabled=!choices.hasPinned&&!taskFilter.pinnedOnly;
    ui.formalTaskFilterReset.disabled=false;
  }
  // One visibility owner for every personal display filter. Sorting merely
  // reorders these nodes; neither operation changes the authorized task set.
  function renderTaskVisibility(message=''){
    if((enableTaskFilters!==true&&enableTaskFavorites!==true)||!taskDisplayReady())return;
    const cards=displayTaskCards(),filterActive=enableTaskFilters===true&&taskFilterIndex!==null;
    const today=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
    const matches=filterActive?filterFormalTaskIdsV1(taskFilterIndex,taskFilter,today):null;
    const allowed=new Set(matches??[]);
    let shown=0;
    for(const card of cards){
      const star=card.querySelector('[data-formal-task-favorite]');
      const passesFavorite=!favoriteOnly||star?.getAttribute('aria-pressed')==='true';
      card.hidden=!(passesFavorite&&(!filterActive||allowed.has(card.dataset.formalTaskId)));
      if(!card.hidden)shown++;
    }
    syncTaskLayoutGroupCounts();
    if(filterActive)ui.formalTaskFilterSummary.textContent=(message?message+' ':'')+(matches===null?'絞り込み条件を確認できません。条件を解除してください。':shown+'件 / '+cards.length+'件'+(shown===0&&cards.length?'（該当するタスクはありません）':''));
  }
  function resetTaskDisplayFilters(message=''){
    favoriteOnly=false;taskFilter=emptyFormalTaskFilterV1();
    renderTaskFilters();renderTaskFavorites(enableTaskFilters===true?'':message);renderTaskVisibility(message);
  }
  function readTaskFilterControls(){
    if(enableTaskFilters!==true||!taskDisplayReady()||!taskFilterIndex)return;
    taskFilter={query:ui.formalTaskSearch.value,pinnedOnly:ui.formalTaskFilterPinned.checked,...Object.fromEntries(Object.entries(taskFilterFields).map(([key,id])=>[key,ui[id].value]))};
    renderTaskVisibility();
  }
  function devicePreferenceStorage(){try{return window.localStorage;}catch{return null;}}
  function clearFormalTheme(){
    if(enableFormalTheme!==true)return;
    themeObserved=null;document.documentElement.removeAttribute('data-formal-theme');
    ui.formalThemeControls.hidden=true;ui.formalThemeControls.open=false;ui.formalThemeSelect.value='default';ui.formalThemeSelect.disabled=true;ui.formalThemeStatus.textContent='';
  }
  function renderFormalTheme(message=''){
    if(enableFormalTheme!==true)return;
    if(disposed||busy||snapshot.status!=='bound'){clearFormalTheme();return;}
    const current=readFormalThemeV1(devicePreferenceStorage(),snapshot),attribute=formalThemeAttributeV1(snapshot,current);
    themeObserved=current.status==='ok'?{scope:snapshot,stored:current.stored}:null;
    if(attribute)document.documentElement.setAttribute('data-formal-theme',attribute);
    else document.documentElement.removeAttribute('data-formal-theme');
    ui.formalThemeControls.hidden=false;ui.formalThemeSelect.value=current.theme??'default';ui.formalThemeSelect.disabled=!themeObserved;
    ui.formalThemeStatus.textContent=(message?message+' ':'')+(themeObserved?'':'設定を読み込めないため標準の配色を表示しています。');
  }
  const taskTimelineToday=()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10);
  const taskTimelineWeekday=new Intl.DateTimeFormat('ja-JP',{weekday:'short',timeZone:'UTC'});
  function hideTaskLayout(){
    if(enableTaskLayout!==true)return;
    layoutObserved=null;timelineObserved=null;delete ui.formalTasks.dataset.formalLayout;delete ui.formalTasks.dataset.formalTimelineWindow;
    document.documentElement.removeAttribute('data-formal-task-layout');
    ui.formalTaskLayoutControls.hidden=true;ui.formalTaskLayoutSelect.disabled=true;ui.formalTaskLayoutSelect.value='list';
    ui.formalTaskLayoutImport.hidden=true;ui.formalTaskLayoutImport.disabled=true;ui.formalTaskLayoutStatus.textContent='';
    ui.formalTimelineControls.hidden=true;ui.formalTimelineRange.value='14';ui.formalTimelineStart.value='';
    ui.formalTimelinePeriod.textContent='';ui.formalTimelineStatus.textContent='';
    for(const control of [ui.formalTimelineRange,ui.formalTimelineStart,ui.formalTimelinePrevious,ui.formalTimelineToday,ui.formalTimelineNext])control.disabled=true;
  }
  function taskLayoutControlsReady(){
    return enableTaskLayout===true&&taskDisplayReady()&&!busy&&!editor&&!canvasSession&&layoutObserved?.scope===snapshot&&layoutObserved.board===boardState;
  }
  function taskTimelineControlsReady(){
    return taskLayoutControlsReady()&&ui.formalTaskLayoutSelect.value==='timeline'&&timelineObserved?.scope===snapshot&&timelineObserved.board===boardState;
  }
  function syncTaskLayoutControls(){
    if(enableTaskLayout!==true)return;
    const ready=taskLayoutControlsReady(),timelineReady=taskTimelineControlsReady();
    ui.formalTaskLayoutSelect.disabled=!ready;
    ui.formalTaskLayoutImport.disabled=!ready||layoutObserved?.stored!==null;
    ui.formalTimelineRange.disabled=!timelineReady;ui.formalTimelineStart.disabled=!timelineReady;ui.formalTimelineToday.disabled=!timelineReady;
    ui.formalTimelinePrevious.disabled=!timelineReady||!shiftFormalTimelineV1(timelineObserved?.period,-1);
    ui.formalTimelineNext.disabled=!timelineReady||!shiftFormalTimelineV1(timelineObserved?.period,1);
  }
  function syncTaskLayoutGroupCounts(){
    if(enableTaskLayout!==true||!['board','timeline'].includes(ui.formalTasks.dataset.formalLayout))return;
    for(const group of ui.formalTasks.children){
      const column=group.querySelector('[data-formal-task-column]'),count=group.querySelector('[data-formal-task-column-count]');
      if(!column||!count)continue;
      const cards=taskCardsInList(column),visible=cards.filter(card=>!card.hidden).length;
      count.textContent=visible+' / '+cards.length+'件';group.hidden=visible===0;
    }
  }
  function renderTaskLayout(message='',periodMessage=''){
    if(enableTaskLayout!==true)return;
    if(!taskDisplayReady()){hideTaskLayout();return;}
    const rows=boardState.data,storage=devicePreferenceStorage(),current=readFormalTaskLayoutV1(storage,snapshot);
    const list=ui.formalTasks,cards=taskCardsInList(list),mode=current.mode??'list',today=taskTimelineToday();
    const timeline=mode==='timeline'?readFormalTimelineV1(storage,snapshot,today):null;
    const period=mode==='timeline'?formalTimelinePeriodV1(timeline?.range??'14',timeline?.start??today):null;
    const windowKey=period?period.range+':'+period.start:'';
    layoutObserved=current.status==='ok'?{scope:snapshot,board:boardState,stored:current.stored}:null;
    timelineObserved=timeline?.status==='ok'&&period?{scope:snapshot,board:boardState,stored:timeline.stored,period}:null;
    ui.formalTaskLayoutControls.hidden=false;ui.formalTaskLayoutSelect.value=mode;
    ui.formalTaskLayoutImport.hidden=!layoutObserved||layoutObserved.stored!==null;
    ui.formalTimelineControls.hidden=mode!=='timeline';
    ui.formalTimelineRange.value=period?.range??'14';ui.formalTimelineStart.value=period?.start??'';
    ui.formalTimelinePeriod.textContent=period?period.start+' ～ '+period.end:'';
    ui.formalTimelineStatus.textContent=mode==='timeline'?(periodMessage?periodMessage+' ':'')+(!timelineObserved?'表示期間を保存できないため標準の14日間を表示しています。':'')+(!Array.isArray(rows.taskSortHints)?'期限情報を取得できないため期限未確認に表示しています。':'期限日ごとに表示し、期間外・期限なしも残します。'):'';
    let unavailable=false;
    const regroup=mode!==list.dataset.formalLayout||mode==='timeline'&&list.dataset.formalTimelineWindow!==windowKey;
    if(regroup){
      const ids=cards.map(card=>card.dataset.formalTaskId);
      const plan=mode==='board'?groupFormalTaskLayoutV1(rows.tasks,ids):mode==='timeline'?groupFormalTaskTimelineV1(rows.tasks,ids,rows.taskSortHints,period):null;
      const top=list.scrollTop,left=list.scrollLeft,focused=document.activeElement,restore=list.contains(focused);
      if(['board','timeline'].includes(mode)&&plan&&plan.length){
        const byId=new Map(cards.map(card=>[card.dataset.formalTaskId,card])),fragment=document.createDocumentFragment();
        for(const group of plan){
          const lane=document.createElement('li'),heading=document.createElement('div'),title=document.createElement('h5'),count=document.createElement('span'),column=document.createElement('ul');
          lane.className='formal-task-lane';heading.className='formal-task-lane-heading';
          title.textContent=group.date?group.date+'（'+taskTimelineWeekday.format(new Date(group.date+'T00:00:00Z'))+'）':group.label;
          if(group.date){lane.dataset.formalTimelineDate=group.date;if(group.date===today){lane.dataset.formalTimelineToday='true';title.textContent+=' 今日';}}
          count.className='hint';count.dataset.formalTaskColumnCount='';
          column.dataset.formalTaskColumn='';column.className='formal-task-column';column.setAttribute('aria-label',title.textContent);
          heading.append(title,count);lane.append(heading,column);
          for(const id of group.ids)column.append(byId.get(id));
          fragment.append(lane);
        }
        list.replaceChildren(fragment);list.dataset.formalLayout=mode;
        if(mode==='timeline')list.dataset.formalTimelineWindow=windowKey;else delete list.dataset.formalTimelineWindow;
        document.documentElement.setAttribute('data-formal-task-layout',mode);
      }else{
        // Retain the same card nodes and restore projection order, including
        // on an invalid grouping plan. Never lose out-of-window records.
        if(cards.length&&['board','timeline'].includes(list.dataset.formalLayout)){
          const order=new Map(rows.tasks.map((row,i)=>[row.id,i]));
          list.replaceChildren(...cards.sort((a,b)=>(order.get(a.dataset.formalTaskId)??0)-(order.get(b.dataset.formalTaskId)??0)));
        }
        list.dataset.formalLayout='list';delete list.dataset.formalTimelineWindow;document.documentElement.removeAttribute('data-formal-task-layout');
        unavailable=['board','timeline'].includes(mode)&&plan===null;
      }
      if(restore&&focused.isConnected)focused.focus({preventScroll:true});
      list.scrollTop=top;list.scrollLeft=left;
    }
    // Refresh today's marker after midnight even when a saved period is unchanged.
    if(list.dataset.formalLayout==='timeline')for(const lane of list.children){
      const date=lane.dataset.formalTimelineDate;if(!date)continue;
      const title=lane.querySelector('h5'),column=lane.querySelector('[data-formal-task-column]');
      if(date===today)lane.dataset.formalTimelineToday='true';else delete lane.dataset.formalTimelineToday;
      const label=date+'（'+taskTimelineWeekday.format(new Date(date+'T00:00:00Z'))+'）'+(date===today?' 今日':'');
      if(title&&title.textContent!==label){title.textContent=label;column?.setAttribute('aria-label',label);}
    }
    syncTaskLayoutGroupCounts();syncTaskLayoutControls();
    ui.formalTaskLayoutStatus.textContent=(message?message+' ':'')+(!layoutObserved?'設定を読み込めないため一覧を表示しています。':unavailable?'表示情報を確認できないため一覧を表示しています。':mode==='board'?'状態別に表示します。状態変更は既存の編集操作から行います。':mode==='timeline'?'期限日順のタイムラインです。開始日・期限の変更は既存の編集操作から行います。':'一覧で表示します。');
  }
  function saveTaskTimelinePeriod(range,start){
    if(!taskTimelineControlsReady())return;
    const result=setFormalTimelineV1(devicePreferenceStorage(),snapshot,taskTimelineToday(),timelineObserved.stored,range,start);
    renderTaskLayout('',result.status==='ok'?'':result.status==='conflict'?'別の画面で表示期間が変更されました。':result.status==='invalid'?'表示期間の日付を確認してください。':'表示期間の保存を確認できませんでした。');renderTaskSort();
  }
  function taskSortReady(){
    return enableTaskSort===true&&!disposed&&snapshot.status==='bound'&&boardState?.status==='ready'&&sameScope(boardState.data,snapshot)&&Array.isArray(boardState.data.taskSortHints)&&validTaskSortBoardV1(boardState.data);
  }
  function hideTaskSort(){
    if(enableTaskSort!==true)return;
    sortObserved=null;ui.formalTaskSortControls.hidden=true;ui.formalTaskSort.value='smart';ui.formalTaskSort.disabled=true;ui.formalTaskSortImport.hidden=true;ui.formalTaskSortImport.disabled=true;ui.formalTaskSortStatus.textContent='';
  }
  function renderTaskSort(message=''){
    if(!taskSortReady()){hideTaskSort();return;}
    const rows=boardState.data,current=readFormalTaskSortV1(devicePreferenceStorage(),snapshot);
    sortObserved=current.status==='ok'?current:null;
    ui.formalTaskSortControls.hidden=false;ui.formalTaskSort.value=current.mode??'smart';ui.formalTaskSort.disabled=!sortObserved;
    ui.formalTaskSortImport.hidden=!sortObserved||sortObserved.stored!==null;ui.formalTaskSortImport.disabled=ui.formalTaskSortImport.hidden;
    const today=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
    const sorted=sortFormalTasksV1(rows.tasks,rows.taskSortHints,current.mode??'smart',today),order=new Map(sorted.map((row,i)=>[row.id,i]));
    // Move only existing list nodes. Keep favorite visibility, editor state,
    // individual card event ownership and the list's scroll position intact.
    for(const list of taskSortLists()){
      const before=Array.from(list.children);if(before.some(card=>!order.has(card.dataset.formalTaskId)))continue;
      const after=[...before].sort((a,b)=>order.get(a.dataset.formalTaskId)-order.get(b.dataset.formalTaskId));
      if(after.every((card,i)=>card===before[i]))continue;
      const top=list.scrollTop,focused=document.activeElement,restore=list.contains(focused);
      for(const card of after)list.append(card);
      if(restore&&focused.isConnected)focused.focus({preventScroll:true});
      list.scrollTop=top;
    }
    ui.formalTaskSortStatus.textContent=(message?message+' ':'')+(sortObserved?'この端末・ルーム・利用者ごとの表示順です。':'設定を読み込めないためおすすめ順を表示しています。');
  }
  // Import only an explicit, separately reconciled file. The current board
  // generation owns the transient preview; nothing is sent to a server.
  function resetFavoriteImport(message=''){
    favoriteImportReview=null;
    if(!favoriteImportEnabled)return;
    ui.formalFavoriteImportFile.value='';
    ui.formalFavoriteImportCandidates.replaceChildren();
    ui.formalFavoriteImportAll.disabled=true;ui.formalFavoriteImportConfirm.disabled=true;
    ui.formalFavoriteImportCancel.disabled=true;
    ui.formalFavoriteImportStatus.textContent=message;
  }
  function favoriteImportCurrent(entry){
    return favoriteImportEnabled&&favoriteScopeReady()&&favoriteImportReview===entry&&entry.scope===snapshot&&entry.board===boardState;
  }
  function favoriteImportTaskIds(){
    const authorized=new Set(boardState.data.tasks.map(row=>row.id));
    return displayTaskCards().map(card=>card.dataset.formalTaskId).filter(id=>authorized.has(id));
  }
  function favoriteImportBoxes(){
    return [...ui.formalFavoriteImportCandidates.querySelectorAll('input[type="checkbox"]')];
  }
  function syncFavoriteImportConfirm(){
    const entry=favoriteImportReview;
    ui.formalFavoriteImportConfirm.disabled=!entry||!favoriteImportCurrent(entry)||!favoriteImportBoxes().some(box=>box.checked);
  }
  async function readFavoriteImportFile(){
    const file=ui.formalFavoriteImportFile.files?.[0];
    resetFavoriteImport();
    if(!file||!favoriteScopeReady())return;
    if(file.size>formalFavoriteImportMaxBytesV1||file.size===0){ui.formalFavoriteImportStatus.textContent='移行用JSONのサイズを確認してください（最大512KiB）。';return;}
    const entry={scope:snapshot,board:boardState,raw:null,candidates:[]};
    favoriteImportReview=entry;ui.formalFavoriteImportCancel.disabled=false;ui.formalFavoriteImportStatus.textContent='移行用JSONを確認しています…';
    let raw;
    try{raw=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());}
    catch{if(favoriteImportCurrent(entry))resetFavoriteImport('UTF-8の移行用JSONを読み込めませんでした。');return;}
    if(!favoriteImportCurrent(entry))return;
    const review=reviewFormalFavoriteImportV1(devicePreferenceStorage(),entry.scope,favoriteImportTaskIds(),raw);
    if(review.status!=='ready'){resetFavoriteImport('現在のアカウント・ルーム向けの正しい移行用JSONではありません。');return;}
    entry.raw=raw;entry.candidates=Object.freeze(review.candidates);
    const titles=new Map(boardState.data.tasks.map(row=>[row.id,row.title]));
    for(const id of entry.candidates){
      const li=document.createElement('li'),label=document.createElement('label'),box=document.createElement('input');
      box.type='checkbox';box.value=id;label.append(box,document.createTextNode(' '+(titles.get(id)||'名称未設定')));li.append(label);ui.formalFavoriteImportCandidates.append(li);
    }
    ui.formalFavoriteImportStatus.textContent='追加候補 '+review.candidates.length+'件 / 登録済み '+review.existingCount+'件 / 設定確認不可 '+review.unavailableCount+'件 / 対象外 '+review.missingCount+'件。追加したいタスクを選択してください。';
    ui.formalFavoriteImportAll.disabled=!entry.candidates.length;syncFavoriteImportConfirm();
  }
  function confirmFavoriteImport(){
    const entry=favoriteImportReview;
    if(!entry||!favoriteImportCurrent(entry)||typeof entry.raw!=='string')return;
    const selected=favoriteImportBoxes().filter(box=>box.checked).map(box=>box.value);
    if(!selected.length||selected.some(id=>!entry.candidates.includes(id)))return;
    const result=applyFormalFavoriteImportV1(devicePreferenceStorage(),entry.scope,favoriteImportTaskIds(),entry.raw,selected);
    const message=result.status==='applied'?'お気に入り '+result.addedCount+'件を追加しました。':result.status==='incomplete'?'追加を確認できたのは '+result.addedCount+'件です。途中で停止しました。現在の設定を確認してからファイルを再選択してください。':'設定または対象タスクが変わったため追加しませんでした。ファイルを再選択してください。';
    resetFavoriteImport(message);renderTaskFavorites();
  }
  function hideTaskFavorites(reset=false){
    resetFavoriteImport();
    if(favoriteImportEnabled){ui.formalFavoriteImport.hidden=true;ui.formalFavoriteImport.open=false;}
    if(enableTaskFavorites!==true)return;
    if(reset)favoriteOnly=false;
    ui.formalTaskFavoriteControls.hidden=true;
    ui.formalTaskFavoriteOnly.checked=false;ui.formalTaskFavoriteOnly.disabled=true;
    ui.formalTaskFavoriteStatus.textContent='';
  }
  function renderTaskFavorites(message=''){
    if(!favoriteScopeReady()){hideTaskFavorites();renderTaskVisibility();return;}
    const storage=devicePreferenceStorage(),cards=displayTaskCards(),allowed=new Set(boardState.data.tasks.map(row=>row.id));
    let count=0,unavailable=false;
    const states=cards.map(card=>{
      const id=card.dataset.formalTaskId,state=allowed.has(id)?readFormalTaskFavoriteV1(storage,snapshot,id):{status:'invalid'};
      if(state.status==='ok'&&state.favorite)count++;
      if(state.status!=='ok')unavailable=true;
      return {card,state};
    });
    // Never hide unknown preferences or imply the stored value is false.
    if(unavailable)favoriteOnly=false;
    for(const {card,state} of states){
      const button=card.querySelector('[data-formal-task-favorite]');
      if(button){
        button.disabled=state.status!=='ok';button.setAttribute('aria-pressed',String(state.favorite===true));
        button.textContent=state.favorite?'★ お気に入り':'☆ お気に入り';
        button.setAttribute('aria-label',state.favorite?'お気に入りを解除':'お気に入りに追加');
      }
    }
    if(favoriteImportEnabled)ui.formalFavoriteImport.hidden=false;
    ui.formalTaskFavoriteControls.hidden=false;ui.formalTaskFavoriteOnly.disabled=unavailable||!cards.length;ui.formalTaskFavoriteOnly.checked=favoriteOnly;
    ui.formalTaskFavoriteStatus.textContent=(message?message+' ':'')+(unavailable?'一部の設定を読み込めないためお気に入りの絞り込みを解除しています。':favoriteOnly&&count===0?'お気に入りに登録したタスクはありません。':'お気に入り '+count+'件 / '+cards.length+'件');
    renderTaskVisibility();
  }
  function appendTaskFavorite(card,row){
    if(enableTaskFavorites!==true)return;
    const button=document.createElement('button');button.type='button';button.className='text-button';button.dataset.formalTaskFavorite=row.id;button.setAttribute('aria-pressed','false');button.disabled=true;button.textContent='☆ お気に入り';card.append(button);
  }
  function clearBoardLists(){if(enableTaskArchive===true){ui.formalArchivedTasks.replaceChildren();ui.formalTaskArchiveSection.hidden=true;ui.formalTaskArchiveSummary.textContent='完了タスクのアーカイブ';}if(enableTaskReservationView===true){ui.formalReservedTasks.replaceChildren();ui.formalReservedTaskSection.hidden=true;}clearTodoDrag();for(const list of collections)ui[list.id].replaceChildren();ui.formalInboxSummary.textContent='';ui.formalInboxRefresh.hidden=true;ui.formalInboxRefresh.disabled=true;ui.formalInboxRefreshStatus.textContent='';ui.formalInboxArchive.replaceChildren();ui.formalInboxArchiveSummary.textContent='アーカイブ';ui.formalInboxArchiveSection.hidden=true;}
  // The canonical editor owns its transient DOM and undo history. Destroy it
  // before clearing the backing field or changing accounts.
  function destroyRichEditor(){
    const current=richEditor;richEditor=null;
    if(current){current.listeners.abort();current.view.destroy();}
  }
  function clearEditor(){recurrenceFields?.clear();if(enablePersonalReminders===true){ui.formalReminderAt.value='';ui.formalReminderNote.value='';}if(enableTaskTemplates===true){for(const id of ['formalTemplateName','formalTemplateCategory','formalTemplateTags','formalTemplateChecklist'])ui[id].value='';ui.formalTemplatePriority.value='中';ui.formalTemplateCategoryChoices.replaceChildren();}if(enableBoardConfig===true){ui.formalConfigSummary.textContent='';ui.formalConfigChoices.replaceChildren();ui.formalConfigAction.value='add-user';ui.formalConfigName.value='';ui.formalConfigNewName.value='';ui.formalConfigColor.value='#7c5cff';ui.formalConfigDirection.value='up';}if(enableBusinessMemo===true){ui.formalMemoCategory.value=memoCategoriesV1[0];ui.formalMemoTags.value='';ui.formalMemoColor.value='ivory';ui.formalMemoPinned.checked=false;}if(enableScheduleBatch===true)ui.formalScheduleBatchDates.value='';taskDeletionDialog.cancel();destroyRichEditor();scheduleFields.clear();taskFields.clear();taskDetailFields.clear();knowledgeFields.clear();ui.formalTaskCommentType.value=taskCommentTypesV1[0];editor=null;ui.formalEditText.value='';ui.formalEditDetail.value='';ui.formalEditCompleted.checked=false;ui.formalEditTaskState.value='';for(const [id] of Object.values(stickyLayoutInputs))ui[id].value=id==='formalStickyPage'?'1':'';ui.formalStickyColor.value='lemon';ui.formalEditHeading.textContent='';ui.formalEditStatus.textContent='';ui.formalEditForm.hidden=true;renderEditor();}
  function clearBoard(keepCanvas=false,keepSelections=false){scheduleDisplay?.clear();hideTaskLayout();hideTaskFilters(true);hideTaskSort();hideTaskFavorites(true);reminderRuntime?.suspend();dismissReminderNotification();if(!keepCanvas)disposeCanvas();boardGeneration++;boardState=null;inboxFlight=null;if(!keepSelections){todoSelection='';stickySelection='';scheduleSelection='';taskLinkSelection='';if(enableTaskLinks===true)ui.formalTaskLinkKind.value='prerequisite';selectionScope=null;}clearTaskLinkPanel();ui.formalBoardPanel.hidden=true;ui.formalBoardStatus.textContent='';clearBoardLists();if(enablePersonalReminders===true){ui.formalReminderControls.hidden=true;ui.formalReminderTaskSelect.replaceChildren();ui.formalReminderTaskSelect.disabled=true;ui.formalReminderSet.disabled=true;ui.formalReminderClear.disabled=true;}if(enableTaskArchive===true)ui.formalTaskArchiveSection.open=false;ui.formalInboxArchiveSection.open=false;ui.formalTaskSelect.replaceChildren();ui.formalScheduleSelect.replaceChildren();ui.formalTodoSelect.replaceChildren();ui.formalStickySelect.replaceChildren();if(enableBusinessMemo===true)ui.formalMemoSelect.replaceChildren();if(enableTaskTemplates===true)ui.formalTemplateSelect.replaceChildren();}
  // Only the generation-fenced settings reader supplies optional destinations.
  // A hidden/loading/failed read immediately removes private choices from DOM.
  function syncStatusOptions(entry=null){
    const values=entry?taskTransitionOptions(entry.statusRow,ownStatusOptions):taskStates;
    const select=ui.formalEditTaskState;
    if(select.options.length!==values.length||values.some((value,i)=>select.options[i].value!==value)){
      select.replaceChildren();
      for(const value of values){const option=document.createElement('option');option.value=value;option.textContent=value;select.append(option);}
    }
    select.value=entry?.statusDraft??'';
  }
  function validStatusSelection(entry){
    const row=boardState?.data?.tasks.find(item=>item.id===entry.id);
    const source=entry.type==='task-recurring'?recurringTaskEditorStatusRowV1(row):row;
    return statusTransitionReady(source)&&row.revision===entry.revision&&currentTaskStatus(source)===entry.originalState&&
      canSelectTaskTransition(source,ui.formalEditTaskState.value,ownStatusOptions)&&
      (ui.formalEditTaskState.value!=='完了'||!taskCompletionIssue(boardState.data,entry.id));
  }
  // Keep the committed list and form drafts separate. The existing scoped
  // reader alone supplies choices; a mutation ACK triggers a fresh read.
  let statusSettingsView=null;
  const statusSettingsEditor=createFormalStatusSettingsEditor({writeStatusSettings,makeRequestId,reload:()=>void loadStatusSettings(),refreshAuthority:()=>void session.refresh({force:true}),publish(view){
    statusSettingsView=view;
    scheduleReminderSync();
    const {formalStatusSettingsEditor:panel,formalStatusSettingsControls:controls,formalStatusSettingsName:name,formalStatusSettingsSelect:select,formalStatusSettingsAdd:add,formalStatusSettingsUp:up,formalStatusSettingsDown:down,formalStatusSettingsRenameName:renameName,formalStatusSettingsRename:rename,formalStatusSettingsDelete:remove,formalStatusSettingsWriteNotice:notice,formalStatusSettingsRetry:retry,formalStatusSettingsDiscard:discard}=ui;
    panel.hidden=!view.visible;
    controls.hidden=!view.ready;
    panel.setAttribute('aria-busy',String(view.phase==='saving'));
    if(name.value!==view.draft)name.value=view.draft;
    if(renameName.value!==view.renameDraft)renameName.value=view.renameDraft;
    if(select.options.length!==view.options.length||view.options.some((value,i)=>select.options[i].value!==value)){
      select.replaceChildren();
      for(const value of view.options){const option=document.createElement('option');option.value=value;option.textContent=value;select.append(option);}
    }
    if(select.value!==view.selected)select.value=view.selected;
    const sharedBusy=sharedStatusRetirement.isBusy();
    const sharedAvailable=typeof reviewSharedStatusRetirement==='function'&&typeof writeSharedStatusRetirement==='function'&&snapshot.status==='bound'&&snapshot.canWriteShared===true&&['editor','admin'].includes(snapshot.role);
    name.disabled=select.disabled=!view.canEdit||sharedBusy;
    add.disabled=!view.canAdd||sharedBusy;up.disabled=!view.canUp||sharedBusy;down.disabled=!view.canDown||sharedBusy;
    const replacement=ui.formalStatusSettingsReplacement.value;
    const replacementValid=Array.isArray(ownStatusOptions)&&ownStatusOptions.includes(replacement)&&replacement!==view.selected&&replacement!=='完了';
    renameName.disabled=!view.canRetire||sharedBusy;rename.disabled=!view.canRename||sharedBusy;remove.disabled=!view.canDelete||(sharedAvailable&&!replacementValid)||sharedBusy;
    sharedStatusRetirement.select(view.selected);
    retry.hidden=retry.disabled=!view.canRetry;discard.hidden=discard.disabled=!view.canDiscard;
    notice.textContent=({idle:'',saving:'設定を保存しています…',confirmed:'保存を確認しました。',conflict:'設定が変更されたか、入力が拒否されました。最新の一覧を確認してから操作してください。','retirement-conflict':'名称変更・削除は保存されませんでした。共有タスク等で使用中、影響を確認できない、または設定が変更された可能性があります。最新の一覧を確認してください。',uncertain:'保存結果は未確認です。同じ操作IDで再試行するか、操作を破棄して一覧をご確認ください。',discarded:'操作を破棄しました。保存済みの可能性があるため最新の一覧をご確認ください。'})[view.phase];
  }});
  const sharedStatusRetirement=createFormalSharedStatusRetirement({
    review:reviewSharedStatusRetirement,write:writeSharedStatusRetirement,makeRequestId,
    reload:()=>{void loadStatusSettings();void loadBoard();},
    refreshAuthority:()=>void session.refresh({force:true}),
    publish(view){
      scheduleReminderSync();
      const select=ui.formalStatusSettingsReplacement,options=view.replacementOptions??[];
      if(select.options.length!==options.length||options.some((value,i)=>select.options[i]?.value!==value)){
        select.replaceChildren();
        for(const value of options){const option=document.createElement('option');option.value=value;option.textContent=value;select.append(option);}
      }
      if(select.value!==view.replacement)select.value=view.replacement;
      const busy=Boolean(view.busy),settings=statusSettingsView;
      select.disabled=!view.ready||!options.length||busy||!settings?.canRetire;
      if(settings){
        ui.formalStatusSettingsName.disabled=busy||!settings.canEdit;
        ui.formalStatusSettingsSelect.disabled=busy||!settings.canEdit;
        ui.formalStatusSettingsAdd.disabled=busy||!settings.canAdd;
        ui.formalStatusSettingsUp.disabled=busy||!settings.canUp;
        ui.formalStatusSettingsDown.disabled=busy||!settings.canDown;
        ui.formalStatusSettingsRenameName.disabled=busy||!settings.canRetire;
        ui.formalStatusSettingsRename.disabled=busy||!settings.canRename;
        const sharedAvailable=typeof reviewSharedStatusRetirement==='function'&&typeof writeSharedStatusRetirement==='function'&&snapshot.status==='bound'&&snapshot.canWriteShared===true&&['editor','admin'].includes(snapshot.role);
        ui.formalStatusSettingsDelete.disabled=busy||!settings.canDelete||(sharedAvailable&&!view.canDelete);
      }
      ui.formalSharedStatusRetry.hidden=ui.formalSharedStatusRetry.disabled=!view.canRetry;
      ui.formalSharedStatusDiscard.hidden=ui.formalSharedStatusDiscard.disabled=!view.canDiscard;
      ui.formalSharedStatusNotice.textContent=({
        idle:'',reviewing:'共有タスクでの使用状況を確認しています…',
        reviewed:'変更内容を確認してください。',
        saving:'共有タスクと自分のステータス設定を更新しています…',
        confirmed:'共有タスクと自分のステータス設定の更新を確認しました。',
        'not-in-use':'共有タスクでは使用されていません。自分の設定のみ変更します。',
        cancelled:'確認を取り消しました。変更していません。',
        conflict:'他の操作と競合しました。最新の一覧を読み込んでください。',
        forbidden:'共有データを変更する権限がありません。',
        unauthenticated:'本人確認が必要です。再ログインしてください。',
        'invalid-request':'変更内容を確認してください。',
        unreviewed:'影響範囲を安全に確認できません。変更していません。',
        'over-limit':'対象タスクが上限を超えています。変更していません。',
        unavailable:'使用状況または保存結果を確認できません。',
        uncertain:'保存結果は未確認です。同じ操作で再試行するか、最新の一覧を確認してください。',
        discarded:'未確認の操作を破棄しました。保存済みの可能性があるため一覧を再確認してください。'
      })[view.phase]??'';
    }
  });
  // Settings read failure does not clear the shared board or default choices.
  const statusSettingsReader=createFormalStatusSettingsReader({readStatusSettings,publish(state){
    ownStatusOptions=state.status==='ready'?Object.freeze([...state.statuses]):null;
    sharedStatusRetirement.setStatuses(ownStatusOptions);
    if(state.status==='hidden')syncStatusOptions();
    ui.formalStatusSettingsList.replaceChildren();
    ui.formalStatusSettingsPanel.hidden=state.status==='hidden';
    ui.formalStatusSettingsReload.disabled=state.status==='hidden'||state.status==='loading';
    ui.formalStatusSettingsNotice.textContent=({hidden:'',loading:'読み込み中…',ready:typeof writeStatusSettings==='function'?'移行済みの設定（追加・並べ替え・使用中のタスクも含む名称変更・削除）':'移行済みの設定（参照のみ）',missing:'移行済みの設定は未登録です。',unavailable:'設定を取得できません。再読み込みしてください。'})[state.status];
    if(state.status==='ready')for(const label of state.statuses){
      const item=document.createElement('li');item.textContent=label;ui.formalStatusSettingsList.append(item);
    }
    statusSettingsEditor.setRead(state);
    if(state.status!=='hidden'&&['task-status','task-bulk'].includes(editor?.type))renderEditor();
  }});
  function loadStatusSettings(){
    const scope=snapshot;
    return statusSettingsReader.load(scope,()=>!disposed&&snapshot===scope);
  }
  function disposeMessaging(){
    const host=messagingHost;messagingHost=null;
    try{host?.dispose();}catch{/* Other protected state must still be cleared. */}
  }
  function purgeMessaging(){try{messagingHost?.purge();}catch{disposeMessaging();}}
  function clearPrivate(){clearFormalTheme();reminderRuntime?.reset();dismissReminderNotification();purgeMessaging();ui.draft.value='';clearPassword();statusSettingsEditor.clear();statusSettingsReader.clear();sharedStatusRetirement.clear();clearBoard();clearEditor();}
  const sameScope=(board,scope)=>board&&['uid','roomId','role','displayName','canWriteShared'].every(key=>board[key]===scope[key]);
  const writableScope=()=>snapshot.status==='bound'&&typeof writeBoard==='function'&&!busy&&!canvasSession;
  const validInboxProjection=data=>Array.isArray(data.inbox)&&(!Object.hasOwn(data,'inboxArchive')?data.inbox.every(row=>!Object.hasOwn(row,'revision')):Array.isArray(data.inboxArchive)&&data.inboxArchive.length<=500&&data.inboxArchive.every(validInboxStateRowV1)&&data.inbox.every(row=>!Object.hasOwn(row,'revision')||validInboxStateRowV1(row))&&new Set([...data.inbox,...data.inboxArchive].map(row=>row.id)).size===data.inbox.length+data.inboxArchive.length);
  const validBoardProjection=(data,scope)=>sameScope(data,scope)&&(!(Object.hasOwn(data,'personalReminderTaskIds')||Object.hasOwn(data,'personalReminderCompletedTaskIds')||data.reminders?.some(row=>Object.hasOwn(row,'updatedAt')))||validPersonalReminderBoardV1(data))&&validRecurringBoardHintsV1(data,scope)&&validTaskArchiveBoardV1(data)&&validTaskLinkBoardV1(data)&&validTaskSortBoardV1(data)&&(Object.hasOwn(data,'taskArchives')===(enableTaskArchive===true))&&(!enableTaskReservationView||!!partitionTaskReservationsV1(data.tasks,data.taskStarts,Date.now()))&&validInboxProjection(data)&&(!Object.hasOwn(data,'taskTemplates')||scope.canWriteShared&&validTaskTemplatesV1(data.taskTemplates))&&(!Object.hasOwn(data,'boardConfig')||scope.role==='admin'&&scope.canWriteShared&&validBoardConfigV1(data.boardConfig))&&(!Object.hasOwn(data,'businessMemoWriteAvailable')||scope.canWriteShared&&data.businessMemoWriteAvailable===true)&&(!Object.hasOwn(data,'taskCreationDetailsAvailable')||scope.canWriteShared&&data.taskCreationDetailsAvailable===true)&&collections.every(({key,valid,limit=500})=>
    Array.isArray(data[key])&&data[key].length<=limit&&data[key].every(row=>typeof row?.id==='string'&&valid(row)&&
      (key!=='tasks'||(!Object.hasOwn(row,'details')||scope.canWriteShared&&statusTransitionReady(row)&&validTaskDetailFieldsV1(row.details))&&(!Object.hasOwn(row,'collections')||Object.hasOwn(row,'details')&&validTaskCollectionsV1(row.collections))&&(!Object.hasOwn(row,'commentPreview')||statusTransitionReady(row)&&validTaskCommentPreviewV1(row.commentPreview)&&(scope.canWriteShared||!row.commentPreview.canAppend)))));
  function canvasReady(rows){
    return !!stickyPanel&&Array.isArray(rows?.stickyNotes)&&Array.isArray(rows.stickyCanvasOrder)&&
      rows.stickyCanvasOrder.length===rows.stickyNotes.length&&new Set(rows.stickyCanvasOrder).size===rows.stickyNotes.length&&
      rows.stickyNotes.every(row=>editableSticky(row)&&rows.stickyCanvasOrder.includes(row.id));
  }
  function renderCanvasControls(){
    const entry=canvasSession,bound=snapshot.status==='bound',ready=bound&&sameScope(boardState?.data,snapshot);
    ui.formalStickyCanvasOpen.hidden=!!entry;
    ui.formalStickyCanvasOpen.disabled=!ready||!writableScope()||!!editor||!canvasReady(boardState?.data);
    ui.formalStickyCanvasRegion.hidden=!entry||!bound;
    ui.formalStickyCanvasHost.hidden=!entry||!ready;
    ui.formalStickyCanvasClose.disabled=!entry||!bound||entry.view?.state()!=='idle';
    ui.formalStickyNotes.hidden=!!entry;
    ui.formalBoardReload.disabled=!bound||boardState?.status==='loading'||Boolean(entry&&ready);
  }
  function disposeCanvas(){
    const entry=canvasSession;canvasSession=null;
    try{entry?.view?.dispose();}catch{/* Cleanup must still remove private DOM. */}
    ui.formalStickyCanvasHost.shadowRoot?.replaceChildren();
    ui.formalStickyCanvasRegion.hidden=true;ui.formalStickyCanvasHost.hidden=true;
    ui.formalStickyCanvasHost.inert=false;ui.formalStickyCanvasRetry.hidden=true;ui.formalStickyCanvasRetry.disabled=true;
    ui.formalStickyCanvasStatus.textContent='';
  }
  function openCanvas(){
    const data=boardState?.data;
    if(!writableScope()||editor||!sameScope(data,snapshot)||!canvasReady(data))return;
    const entry={scope:snapshot,data,view:null};canvasSession=entry;
    // The session clears private state on UID/room/role loss. During a
    // same-account checking transition keep the draft in memory, hidden.
    // Fence actual transport and every readback to a verified generation.
    const alive=()=>!disposed&&canvasSession===entry&&(snapshot.status==='bound'?sameScope(entry.scope,snapshot):snapshot.reason==='checking');
    const authorized=()=>alive()&&snapshot.status==='bound';
    const adapter=createFormalStickyCanvasAdapter({
      scope:entry.scope,getBoard:()=>entry.data,isCurrent:alive,makeRequestId,canEdit:editableSticky,
      writeBoard:async(_scope,route,intent,current)=>{
        const verified=snapshot;
        if(!authorized())return null;
        const permitted=()=>authorized()&&snapshot===verified&&current();
        const result=await writeBoard(verified,route,intent,permitted);
        return permitted()?result:null;
      },
      readBoard:async()=>{
        const verified=snapshot;if(!authorized())return null;
        const fresh=await readBoard(verified,()=>authorized()&&snapshot===verified);
        return authorized()&&snapshot===verified?fresh:null;
      },
      publishBoard:fresh=>{
        if(!authorized()||!validBoardProjection(fresh,snapshot))return false;
        boardGeneration++;entry.data=fresh;boardState={status:'ready',data:fresh};renderBoard();return true;
      }
    });
    try{
      entry.view=mountFormalStickyCanvas({host:ui.formalStickyCanvasHost,status:ui.formalStickyCanvasStatus,retry:ui.formalStickyCanvasRetry,
        adapter,createPanel:stickyPanel.createPanel,onState:()=>{if(canvasSession===entry)renderCanvasControls();}});
      renderBoard();
    }catch{
      adapter.dispose();disposeCanvas();renderBoard();ui.formalBoardStatus.textContent='個人付箋ボードを表示できません。一覧の操作をご利用ください。';
    }
  }
  function closeCanvas(){
    const entry=canvasSession;
    if(!entry||snapshot.status!=='bound'||entry.view?.state()!=='idle')return;
    if(entry.view.hasPending()&&!window.confirm('未保存の付箋の変更を破棄して一覧に戻りますか？'))return;
    disposeCanvas();renderBoard();void loadBoard();
  }
  // The server alone identifies the current Japan day and eligible rows.
  // Keep completed-today and active commands disjoint, including retries.
  function todoSegments(rows){
    if(!Array.isArray(rows?.todos))return [];
    const segments=[];
    if(rows.todoReorderAvailable===true)segments.push({items:rows.todos.filter(row=>!row.completed),extra:{},drop:rows.todoDropAvailable===true});
    if(typeof rows.todoCompletedReorderDay==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(rows.todoCompletedReorderDay))
      segments.push({items:rows.todos.filter(row=>row.completed&&row.completedToday===true),extra:{segment:'completed-today',day:rows.todoCompletedReorderDay},drop:rows.todoCompletedDropAvailable===true});
    return segments.filter(segment=>segment.items.length>=2);
  }
  const segmentFor=(rows,id)=>todoSegments(rows).find(segment=>segment.items.some(row=>row.id===id));
  // These are UI hints, not write authority. The trusted transaction checks
  // the exact segment/day, ordered baseline, ownership and revisions.
  const draggableSegments=()=>writableScope()&&!editor&&sameScope(boardState?.data,snapshot)?todoSegments(boardState.data).filter(segment=>segment.drop):[];
  const canDragTodo=id=>draggableSegments().some(segment=>segment.items.some(row=>row.id===id));
  const todoRows=()=>Array.from(ui.formalTodos.querySelectorAll('[data-formal-todo-id]'));
  function clearDropMarkers(){for(const row of todoRows())row.removeAttribute('data-formal-todo-drop');}
  function clearTodoDrag(){todoDrag=null;clearDropMarkers();}
  function renderTodoDrag(){
    const allowed=new Set(draggableSegments().flatMap(segment=>segment.items.map(row=>row.id)));
    ui.formalTodoDragHint.hidden=allowed.size===0;
    if(todoDrag&&!allowed.has(todoDrag.id))clearTodoDrag();
    for(const row of todoRows())row.draggable=allowed.has(row.dataset.formalTodoId);
  }
  const mixedDeleteAvailable=entry=>!disposed&&editor===entry&&writableScope()&&snapshot.canWriteShared&&sameScope(entry.scope,snapshot)&&sameScope(boardState?.data,snapshot)&&boardState.data.knowledgePreviewAvailable===true&&typeof reviewTaskDeletionV2==='function'&&typeof writeReviewedTaskDeletionV2==='function';
  function activityTarget(entry,rows){
    const row=rows?.tasks.find(item=>item.id===entry.id);
    if(!statusTransitionReady(row))return null;
    return (entry.activityKind==='checklist-set'?validTaskCollectionsV1(row.collections):validTaskCommentPreviewV1(row.commentPreview))?row:null;
  }
  function renderTaskActivityControls(enabled){
    for(const list of taskLists())for(const control of list.querySelectorAll('[data-task-activity-action]'))control.disabled=!enabled;
  }
  function renderTaskMentionPicker(show,active){
    const group=ui.formalTaskMentionFields,select=ui.formalTaskMentionSelect;
    const current=Boolean(show&&active&&editor?.mentionSnapshot===snapshot);
    const names=current&&validTaskMentionOptionsV1(editor.mentionOptions)?editor.mentionOptions.names:[];
    const previous=select.value;
    select.replaceChildren();
    for(const name of names){
      const option=document.createElement('option');option.value=name;option.textContent=name;select.append(option);
    }
    if(names.includes(previous))select.value=previous;
    group.hidden=!show;group.disabled=!active;
    ui.formalTaskMentionLoad.disabled=!active||Boolean(current&&editor.mentionLoading);
    select.disabled=!active||!names.length;ui.formalTaskMentionAdd.disabled=select.disabled;
    ui.formalTaskMentionStatus.textContent=current?editor.mentionStatus??'':'';
  }
  async function loadTaskMentionOptions(){
    const entry=editor,generation=snapshot;
    if(typeof readTaskMentionOptions!=='function'||entry?.type!=='task-activity'||!['comment-add','comment-reply'].includes(entry.activityKind)||entry.state!=='editing'||!writableScope()||!snapshot.canWriteShared||!currentScopeForEditor(entry,generation))return;
    const ticket=Symbol('mention-options');
    entry.mentionSnapshot=generation;entry.mentionRequest=ticket;entry.mentionLoading=true;entry.mentionOptions=null;entry.mentionStatus='通知先を取得しています…';renderEditor();
    const current=()=>currentScopeForEditor(entry,generation)&&entry.mentionRequest===ticket&&entry.state==='editing'&&snapshot.canWriteShared&&boardState.data.tasks.some(row=>row.id===entry.id&&row.revision===entry.revision);
    let result;try{result=await readTaskMentionOptions(generation,current);}catch{result=null;}
    if(disposed||editor!==entry||entry.mentionRequest!==ticket)return;
    entry.mentionLoading=false;
    if(!current()){entry.mentionOptions=null;entry.mentionStatus='';renderEditor();return;}
    if(result?.status==='ok'&&validTaskMentionOptionsV1(result.review)){
      entry.mentionOptions=structuredClone(result.review);entry.mentionStatus=entry.mentionOptions.names.length?'通知先を選択して追加してください。':'選択できる通知先はありません。';
    }else entry.mentionStatus='通知先を確認できません。再度取得してください。';
    renderEditor();
    if(['unauthenticated','forbidden'].includes(result?.status))void session.refresh({force:true});
  }
  function insertTaskMention(){
    const entry=editor,field=ui.formalEditDetail,name=ui.formalTaskMentionSelect.value;
    if(entry?.type!=='task-activity'||!['comment-add','comment-reply'].includes(entry.activityKind)||entry.state!=='editing'||entry.mentionSnapshot!==snapshot||!writableScope()||!snapshot.canWriteShared||!currentScopeForEditor(entry,snapshot)||!validTaskMentionOptionsV1(entry.mentionOptions)||!entry.mentionOptions.names.includes(name))return;
    const start=field.selectionStart??field.value.length,end=field.selectionEnd??start;
    const token=(start>0&&!/\s/u.test(field.value[start-1])?' ':'')+'@{'+name+'} ';
    const next=field.value.slice(0,start)+token+field.value.slice(end);
    if(parseTaskMentionNamesV1(next)===null){entry.mentionStatus='本文2000文字、通知先20人以内で入力してください。';renderEditor();return;}
    field.setRangeText(token,start,end,'end');field.focus();field.dispatchEvent(new window.Event('input',{bubbles:true}));
    entry.mentionStatus='通知先を本文へ追加しました。';ui.formalTaskMentionStatus.textContent=entry.mentionStatus;
  }
  function inboxTarget(entry,rows){
    if(!Array.isArray(rows?.inboxArchive))return null;
    const active=rows.inbox.find(row=>row.id===entry.id),archived=rows.inboxArchive.find(row=>row.id===entry.id);
    if(active&&archived)return null;
    const row=active??archived;
    return validInboxStateRowV1(row)?{row,archived:Boolean(archived)}:null;
  }
  function renderInboxControls(enabled){
    ui.formalInboxRefresh.disabled=!inboxRefreshReady()||!!inboxFlight;
    for(const list of [ui.formalInbox,ui.formalInboxArchive]){
      for(const button of list.querySelectorAll('[data-inbox-write]'))button.disabled=!enabled;
      for(const button of list.querySelectorAll('[data-inbox-navigate]'))button.disabled=!enabled||!boardState?.data?.tasks.some(task=>task.id===button.dataset.inboxNavigate);
    }
  }
  // Personal reminder controls are independent of shared edit authority.
  const reminderAvailable=rows=>enablePersonalReminders===true&&Array.isArray(rows?.personalReminderTaskIds);
  function reminderContext(){
    const board=boardState?.data;
    if(disposed||snapshot.status!=='bound'||boardState?.status!=='ready'||!sameScope(board,snapshot)||!reminderAvailable(board))return null;
    return {scope:snapshot,board,canWork:writableScope()&&!editor&&!todoDrag&&!ui.draft.value.trim()&&!statusSettingsEditor.hasChanges()&&!sharedStatusRetirement.hasPending()&&!messagingHost?.hasDrafts()};
  }
  function dismissReminderNotification(){
    try{reminderNotification?.close();}catch{/* Native notifications are optional. */}
    reminderNotification=null;
  }
  function renderReminderNotificationPermission(available){
    const native=window.Notification,permission=native?.permission;
    const button=ui.formalReminderNotificationPermission;
    const supported=typeof native==='function'&&typeof native.requestPermission==='function';
    button.hidden=!available||!supported||permission!=='default';
    button.disabled=button.hidden||reminderPermissionPending;
    ui.formalReminderNotificationStatus.textContent=!available?'':!supported?'この端末では画面内の通知を使用します。':permission==='granted'?'端末通知は許可済みです。業務名やメモは端末通知に表示しません。':permission==='denied'?'端末通知は許可されていません。画面内で確認できます。':'端末通知は任意です。業務名やメモは表示しません。';
  }
  function renderReminderDay(plan){
    ui.formalReminderTodaySection.hidden=!plan;
    const list=ui.formalReminderToday;
    list.replaceChildren();
    const summary=plan?'今日・期限超過 '+plan.today.length+'件 / 確認時刻到来 '+plan.due.length+'件':'';
    if(ui.formalReminderTodaySummary.textContent!==summary)ui.formalReminderTodaySummary.textContent=summary;
    if(plan){
      for(const row of plan.today.slice(0,6)){
        const li=document.createElement('li');
        li.textContent=(row.due?'確認時刻到来 / ':'')+row.title+' / '+reminderTime.format(row.at)+(row.note?' / '+row.note:'');
        list.append(li);
      }
      if(!plan.today.length||plan.today.length>6){
        const li=document.createElement('li');li.textContent=plan.today.length?'ほか '+(plan.today.length-6)+'件（下の一覧で確認）':'今日の確認予定はありません';list.append(li);
      }
    }
    renderReminderNotificationPermission(Boolean(plan));
  }
  function scheduleReminderSync(){
    if(!reminderRuntime||reminderSyncQueued)return;
    reminderSyncQueued=true;queueMicrotask(()=>{
      reminderSyncQueued=false;
      if(!disposed)reminderRuntime.sync();
    });
  }
  if(enablePersonalReminders===true){
    reminderRuntime=createFormalPersonalReminderRuntimeV1({
      now:()=>Date.now(),setTimer:(fn,delay)=>window.setTimeout(fn,delay),clearTimer:id=>window.clearTimeout(id),
      getContext:reminderContext,onView:renderReminderDay,
      onDue:items=>{
        if(!reminderContext()||!items.length||window.Notification?.permission!=='granted')return;
        dismissReminderNotification();
        // A lock-screen notification must never contain a task name, memo or identity.
        try{reminderNotification=new window.Notification('業務管理ボード',{body:'確認リマインダーの時刻です。ログイン済みの画面で確認してください。'});}catch{/* In-app summary remains available. */}
      },
      onWake:()=>{if(reminderContext()?.canWork)void loadBoard();},
      onCleanup:(items,ctx,claim)=>{
        const isCurrent=()=>{
          const latest=reminderContext();
          return Boolean(latest&&latest.scope===ctx.scope&&latest.board===ctx.board&&latest.canWork);
        };
        return executeFormalReminderCleanupV1({items,ctx,claim,isCurrent,makeRequestId,writeBoard,
          onReconcile:()=>loadBoard(),onAuthorityLoss:()=>session.refresh({force:true})});
      }
    });
  }
  const reminderCurrent=(entry,rows)=>{
    const target=personalReminderTargetV1(rows,entry.id,entry.clear);
    return target!==null&&JSON.stringify(target.expected)===JSON.stringify(entry.expected);
  };
  function renderPersonalReminderControls(ready,rows){
    if(enablePersonalReminders!==true)return;
    const available=Boolean(ready&&reminderAvailable(rows));
    ui.formalReminderControls.hidden=!available;
    const select=ui.formalReminderTaskSelect,previous=select.value;
    select.replaceChildren();
    if(available){
      const ids=new Set([...rows.personalReminderTaskIds,...rows.reminders.map(row=>row.id)]);
      const labels=new Map(rows.tasks.map(row=>[row.id,row.title]));
      const existing=new Set(rows.reminders.map(row=>row.id));
      for(const id of ids){
        const option=document.createElement('option');option.value=id;
        option.textContent=(labels.get(id)??'関連タスク未確認')+(existing.has(id)?'（設定済み）':'');
        select.append(option);
      }
      if(ids.has(previous))select.value=previous;
    }
    select.disabled=!available||!!editor||!select.options.length;
    ui.formalReminderSet.disabled=select.disabled||!personalReminderTargetV1(rows,select.value,false);
    ui.formalReminderClear.disabled=select.disabled||!personalReminderTargetV1(rows,select.value,true);
  }
  function reminderInputAt(ms){
    try{return scheduleUtcToJapanInput(new Date(ms).toISOString())??'';}catch{return '';}
  }
  function openPersonalReminder(clear){
    const rows=boardState?.data,id=ui.formalReminderTaskSelect.value;
    if(!writableScope()||editor||!sameScope(rows,snapshot)||!reminderAvailable(rows))return;
    const target=personalReminderTargetV1(rows,id,clear);
    if(!target)return;
    editor={scope:snapshot,type:'personal-reminder',route:'reminder-write',id,clear,expected:target.expected,state:'editing',pending:null};
    ui.formalEditHeading.textContent=clear?'確認済み・リマインダーを解除':'個人用リマインダーを設定';
    ui.formalEditTextLabel.textContent='対象タスク';
    ui.formalEditText.value=rows.tasks.find(row=>row.id===id)?.title??'関連タスク未確認';
    ui.formalEditDetail.value='';
    ui.formalReminderAt.value=clear?'':reminderInputAt(target.expected?.at??Date.now()+1800000);
    ui.formalReminderNote.value=clear?'':target.expected?.note??'';
    ui.formalEditStatus.textContent=clear?'このリマインダーだけを解除します。共有タスクの状態は変更しません。':'自分だけの確認日時とメモを保存します。';
    renderEditor();(clear?ui.formalEditSave:ui.formalReminderAt).focus();
  }
  async function savePersonalReminder(entry,remove){
    if(remove||!writableScope()||!sameScope(entry.scope,snapshot)||!sameScope(boardState?.data,snapshot)||!reminderAvailable(boardState.data)||!['editing','uncertain'].includes(entry.state))return;
    const retrying=entry.state==='uncertain';
    if(!retrying){
      if(!reminderCurrent(entry,boardState.data))return;
      let requestId;try{requestId=makeRequestId();}catch{return;}
      const utc=entry.clear?null:scheduleJapanInputToUtc(ui.formalReminderAt.value);
      const at=utc===null?NaN:Date.parse(utc);
      const command={kind:entry.clear?'reminder-clear':'reminder-set',requestId,taskKey:entry.id,expected:entry.expected,...(entry.clear?{}:{at,note:ui.formalReminderNote.value.trim()})};
      if(!validPersonalReminderIntentV1(command)||!entry.clear&&at<=Date.now()+30000){
        ui.formalEditStatus.textContent='現在より後の確認日時（30秒超）と120文字以内のメモを入力してください。';return;
      }
      entry.pending=Object.freeze(command);
    }
    if(!entry.pending)return;
    const generation=snapshot,current=()=>!disposed&&editor===entry&&snapshot===generation&&sameScope(boardState?.data,generation)&&reminderAvailable(boardState.data);
    entry.state='saving';ui.formalEditStatus.textContent=entry.clear?'解除しています…':'保存しています…';renderEditor();
    let result;try{result=await writeBoard(generation,'reminder-write',entry.pending,current);}catch{result=null;}
    if(disposed||editor!==entry)return;
    if(!current())result=null;
    if(personalReminderAckV1(entry.pending,result)){
      const message=entry.clear?'リマインダーの解除を確認しました。':'リマインダーの保存を確認しました。';
      clearEditor();ui.formalEditStatus.textContent=message;void loadBoard();return;
    }
    if(!retrying&&['conflict','invalid-request'].includes(result?.status)){
      entry.state='conflict';entry.pending=null;ui.formalEditStatus.textContent='更新が競合したか、日時・タスクの状態が変わりました。閉じて最新の内容をご確認ください。';void loadBoard();
    }else{
      entry.state='uncertain';ui.formalEditStatus.textContent='保存結果は未確認です。同じ操作IDで再試行するか、最新の一覧を確認してください。';
      if(['forbidden','unauthenticated'].includes(result?.status))void session.refresh({force:true});
    }
    renderEditor();
  }
  function openInboxState(id,read,archived){
    if(!writableScope()||editor||!sameScope(boardState?.data,snapshot))return;
    const target=inboxTarget({id},boardState.data);
    if(!target||target.row.read===read&&target.archived===archived)return;
    editor={scope:snapshot,type:'inbox-state',route:'inbox-write',id,revision:target.row.revision,state:'editing',pending:null,inboxDesired:{read,archived}};
    ui.formalEditText.maxLength=120;ui.formalEditText.value=target.row.title;ui.formalEditTextLabel.textContent='対象通知';
    ui.formalEditDetail.value='';ui.formalEditHeading.textContent=archived!==target.archived?(archived?'通知をアーカイブ':'通知を一覧に戻す'):(read?'既読にする':'未読に戻す');
    ui.formalEditStatus.textContent='';renderEditor();void saveEditor();
  }
  // Shared relation display, candidate selection and confirmation reuse the
  // current authenticated board and ordinary editor owner.
  function linkIndex(rows){
    if(enableTaskLinks!==true||!rows||!Array.isArray(rows.taskLinks))return null;
    if(!taskLinkIndexes.has(rows))taskLinkIndexes.set(rows,taskLinkBoardIndexV1(rows));
    return taskLinkIndexes.get(rows);
  }
  function taskCompletionIssue(rows,id){
    if(enableTaskLinks!==true)return '';
    const index=linkIndex(rows),state=taskLinkCompletionV1(index,id);
    if(!state)return '前提タスクを確認できないため完了に変更できません。最新の一覧を再読み込みしてください。';
    if(!state.blockers.length)return '';
    const names=state.blockers.slice(0,3).map(key=>index.tasks.get(key).title||'名称未設定');
    return '未完了の前提タスク：'+names.join('、')+(state.blockers.length>3?' ほか'+(state.blockers.length-3)+'件':'')+'。先に完了してください。';
  }
  function clearTaskLinkPanel(){
    clearTaskMergeControls();
    if(enableTaskLinks!==true)return;
    ui.formalTaskLinksSection.hidden=true;ui.formalTaskLinksBody.hidden=true;ui.formalTaskLinkActions.hidden=true;
    ui.formalTaskLinksNotice.textContent='';ui.formalTaskLinkCompletion.textContent='';
    ui.formalTaskPrerequisites.replaceChildren();ui.formalTaskRelations.replaceChildren();
    ui.formalTaskLinkSource.replaceChildren();ui.formalTaskLinkPeer.replaceChildren();
    for(const id of ['formalTaskLinkSource','formalTaskLinkPeer','formalTaskLinkKind','formalTaskLinkAdd','formalTaskFollowup'])ui[id].disabled=true;
    ui.formalTaskCompletionNotice.hidden=true;ui.formalTaskCompletionNotice.textContent='';
  }
  function linkOptions(select,items,selected){
    if(select.options.length!==items.length||items.some((row,i)=>select.options[i].value!==row.id||select.options[i].textContent!==row.title)){
      select.replaceChildren();for(const row of items){const option=document.createElement('option');option.value=row.id;option.textContent=row.title;select.append(option);}
    }
    if(items.some(row=>row.id===selected))select.value=selected;
  }
  function renderTaskLinks(ready,rows){
    if(enableTaskLinks!==true)return;
    if(disposed||snapshot.status!=='bound'||boardState?.status!=='ready'||!sameScope(rows,snapshot)||canvasSession){clearTaskLinkPanel();return;}
    const index=linkIndex(rows);
    ui.formalTaskLinksSection.hidden=false;ui.formalTaskLinksNotice.textContent=index?(snapshot.canWriteShared?'':'閲覧専用'):'前提・関連タスクの情報を確認できません。再読み込みしてください。';
    ui.formalTaskLinksBody.hidden=!index;
    if(!index){ui.formalTaskLinkSource.replaceChildren();ui.formalTaskLinkPeer.replaceChildren();ui.formalTaskPrerequisites.replaceChildren();ui.formalTaskRelations.replaceChildren();ui.formalTaskLinkCompletion.textContent='';ui.formalTaskLinkActions.hidden=true;for(const id of ['formalTaskLinkSource','formalTaskLinkPeer','formalTaskLinkKind','formalTaskLinkAdd','formalTaskFollowup'])ui[id].disabled=true;return;}
    const sourceRows=rows.tasks.map(row=>({id:row.id,title:row.title}));
    if(!index.rows.has(taskLinkSelection))taskLinkSelection=sourceRows[0]?.id??'';
    linkOptions(ui.formalTaskLinkSource,sourceRows,taskLinkSelection);
    ui.formalTaskLinkSource.disabled=Boolean(editor)||!sourceRows.length;
    const id=taskLinkSelection,source=index.rows.get(id),completion=taskLinkCompletionV1(index,id),merged=isMergedTask(rows,id);
    const canWrite=Boolean(index&&ready&&snapshot.canWriteShared&&!editor&&!merged);
    if(merged)ui.formalTaskLinksNotice.textContent='重複統合済みタスク（閲覧専用）';
    ui.formalTaskLinkCompletion.textContent=!source?'対象タスクがありません':completion.blockers.length?taskCompletionIssue(rows,id):'未完了の前提タスクはありません。'+(completion.missing.length?' 削除済みの前提タスク '+completion.missing.length+'件は完了制限の対象外です。':'');
    function renderPeers(list,kind,peers){
      list.replaceChildren();
      for(const peer of peers){
        const li=document.createElement('li'),label=document.createElement('span'),other=index.rows.get(peer.taskKey),task=index.tasks.get(peer.taskKey);
        label.textContent=(task?.title??'削除済みのタスク')+(other?(other.completed?' / 完了':' / 未完了'):' / 削除済み')+(kind==='related'&&peer.forward!==peer.reverse?' / 片方向の記録':'');li.append(label);
        if(task&&task.id!==id){const jump=document.createElement('button');jump.type='button';jump.className='text-button';jump.textContent='関係を見る';jump.dataset.formalLinkNavigate=task.id;jump.disabled=Boolean(editor);li.append(jump);}
        if(snapshot.canWriteShared&&!merged){const remove=document.createElement('button');remove.type='button';remove.className='text-button';remove.textContent='解除';remove.dataset.formalLinkRemove=peer.taskKey;remove.dataset.formalLinkKind=kind;remove.disabled=!canWrite;li.append(remove);}
        list.append(li);
      }
      if(!peers.length){const li=document.createElement('li');li.textContent='設定なし';list.append(li);}
    }
    renderPeers(ui.formalTaskPrerequisites,'prerequisite',source?.prerequisites??[]);
    renderPeers(ui.formalTaskRelations,'related',source?.related??[]);
    const kind=ui.formalTaskLinkKind.value;
    const candidates=taskLinkCandidatesV1(index,id,kind).map(peer=>({id:peer,title:index.tasks.get(peer).title}));
    linkOptions(ui.formalTaskLinkPeer,candidates,ui.formalTaskLinkPeer.value);
    ui.formalTaskLinkActions.hidden=!snapshot.canWriteShared||merged;
    ui.formalTaskLinkKind.disabled=!canWrite||!source;
    ui.formalTaskLinkPeer.disabled=!canWrite||!candidates.length;
    ui.formalTaskLinkAdd.disabled=ui.formalTaskLinkPeer.disabled;
    ui.formalTaskFollowup.disabled=!canWrite||!followupAvailable(rows)||rows.tasks.length>=500||!followupCurrent({id,revision:index.tasks.get(id)?.revision},rows);
  }
  function followupAvailable(rows){
    return enableTaskLinks===true&&snapshot.canWriteShared===true&&rows?.taskCreationDetailsAvailable===true&&Boolean(linkIndex(rows));
  }
  function followupCurrent(source,rows){
    if(!source||!followupAvailable(rows)||isMergedTask(rows,source.id))return false;
    const index=linkIndex(rows),row=index.tasks.get(source.id);
    return row?.revision===source.revision&&index.rows.get(source.id)?.canBeRelated===true&&Boolean(taskFollowupDraftV1(row,snapshot.displayName));
  }
  function appendTaskLinkSummary(card,row,index){
    if(!index?.rows.has(row.id))return;
    const info=index.rows.get(row.id),state=taskLinkCompletionV1(index,row.id);
    if(info.prerequisites.length||info.related.length){
      const summary=document.createElement('span');summary.className='hint';
      summary.textContent=' / 前提 '+info.prerequisites.length+'件'+(state.blockers.length?'（未完了 '+state.blockers.length+'件）':'')+' / 関連 '+info.related.length+'件';card.append(summary);
    }
    const button=document.createElement('button');button.type='button';button.className='text-button';button.textContent='前提・関連';button.dataset.formalLinkInspect=row.id;card.append(button);
  }
  function inspectTaskLinks(id,focus=false){
    if(editor||!linkIndex(boardState?.data)?.rows.has(id)||!sameScope(boardState?.data,snapshot))return;
    taskLinkSelection=id;renderEditor();
    if(focus){ui.formalTaskLinksSection.scrollIntoView?.({block:'nearest'});ui.formalTaskLinkSource.focus();}
  }
  function linkOperationCurrent(entry,rows){
    if(isMergedTask(rows,entry.id))return false;
    const target=taskLinkTargetV1(linkIndex(rows),entry.id,entry.peer,entry.linkKind,entry.linked);
    return Boolean(target&&target.expectedRevision===entry.target.expectedRevision&&target.expected.forward===entry.target.expected.forward&&target.expected.reverse===entry.target.expected.reverse);
  }
  function openTaskLinkOperation(kind,peer,linked){
    const rows=boardState?.data,id=taskLinkSelection,index=linkIndex(rows);
    if(!writableScope()||editor||!snapshot.canWriteShared||!sameScope(rows,snapshot)||!index||isMergedTask(rows,id))return;
    const target=taskLinkTargetV1(index,id,peer,kind,linked);if(!target)return;
    editor={scope:snapshot,type:'task-link-operation',route:'task-link-write',id,peer,linkKind:kind,linked,target,state:'editing',pending:null};
    ui.formalEditHeading.textContent=(kind==='prerequisite'?'前提タスク':'関連タスク')+(linked?'を追加・修復':'の関係を解除');
    ui.formalEditTextLabel.textContent='対象タスク';ui.formalEditText.value=index.tasks.get(id).title;ui.formalEditDetail.value='';
    ui.formalEditStatus.textContent='相手：'+(index.tasks.get(peer)?.title??'削除済みのタスク')+'。'+(kind==='prerequisite'?'前提タスクの完了条件を変更します。':'双方向の関連付けだけを変更します。')+'タスクの本文や状態は変更しません。';
    renderEditor();ui.formalEditSave.focus();
  }
  async function saveTaskLinkOperation(entry,remove){
    if(remove||!writableScope()||!snapshot.canWriteShared||!sameScope(entry.scope,snapshot)||!sameScope(boardState?.data,snapshot)||!linkIndex(boardState.data)||!['editing','uncertain'].includes(entry.state))return;
    const retrying=entry.state==='uncertain';
    if(!retrying){
      if(!linkOperationCurrent(entry,boardState.data))return;
      let requestId;try{requestId=makeRequestId();}catch{return;}
      const command={kind:entry.linkKind,requestId,taskKey:entry.id,peerKey:entry.peer,expectedRevision:entry.target.expectedRevision,expected:entry.target.expected,linked:entry.linked};
      if(!validTaskLinkIntentV1(command))return;
      entry.pending=Object.freeze(command);
    }
    if(!entry.pending)return;
    const generation=snapshot,current=()=>!disposed&&editor===entry&&snapshot===generation&&generation.status==='bound'&&generation.canWriteShared&&sameScope(boardState?.data,generation)&&Boolean(linkIndex(boardState.data));
    entry.state='saving';ui.formalEditStatus.textContent='関連付けを保存しています…';renderEditor();
    let result;try{result=await writeBoard(generation,'task-link-write',entry.pending,current);}catch{result=null;}
    if(disposed||editor!==entry)return;
    if(!current())result=null;
    if(taskLinkAckV1(entry.pending,result)){clearEditor();ui.formalEditStatus.textContent='関係の変更を確認しました。';void loadBoard();return;}
    if(!retrying&&['conflict','invalid-request'].includes(result?.status)){
      entry.state='conflict';entry.pending=null;ui.formalEditStatus.textContent='他の端末で変更されたか、循環する関係です。閉じて最新の内容をご確認ください。';void loadBoard();
    }else{
      entry.state='uncertain';ui.formalEditStatus.textContent='保存結果は未確認です。同じ操作IDで再試行するか、最新の一覧を確認してください。';
      if(['forbidden','unauthenticated'].includes(result?.status))void session.refresh({force:true});
    }
    renderEditor();
  }
  // Two-step merge review, with no separate task cache or optimistic write.
  function mergeAvailable(rows){
    return enableTaskMerge===true&&enableTaskLinks===true&&archiveReady(rows)&&Boolean(linkIndex(rows))&&typeof reviewTaskMerge==='function';
  }
  function clearTaskMergeControls(){
    if(enableTaskMerge!==true)return;
    mergeSelectionSource='';ui.formalTaskMergeActions.hidden=true;ui.formalTaskMergeTarget.replaceChildren();ui.formalTaskMergeTarget.disabled=true;ui.formalTaskMergeOpen.disabled=true;ui.formalTaskMergeNotice.textContent='';
    ui.formalTaskMergeReview.hidden=true;ui.formalTaskMergeDestination.textContent='';ui.formalTaskMergeEffects.replaceChildren();
  }
  function renderTaskMergeControls(ready,rows){
    if(enableTaskMerge!==true)return;
    if(!ready||!sameScope(rows,snapshot)||!mergeAvailable(rows)||ui.formalTaskLinksBody.hidden){clearTaskMergeControls();return;}
    const id=taskLinkSelection,selection=taskMergeSelectionV1(rows,id,snapshot),select=ui.formalTaskMergeTarget;
    const previous=mergeSelectionSource===id?select.value:'';mergeSelectionSource=id;
    ui.formalTaskMergeActions.hidden=false;
    const titles=linkIndex(rows).tasks;
    linkOptions(select,[{id:'',title:'統合先を選択'},...selection.candidates.map(peer=>({id:peer,title:titles.get(peer).title}))],selection.candidates.includes(previous)?previous:'');
    const messages={'archived':'アーカイブ済み・重複統合済みのタスクは統合元にできません。','unsupported-task':'通常の編集可能なタスクのみ統合できます。','duplicate-target':'別の重複タスクの統合先になっています。','dependency':'前提タスクの関係を解除してから統合してください。','related':'削除済み・重複統合済みの関連先を整理してください。','no-target':'統合先の候補がありません。','unavailable':'統合に必要な情報を確認できません。'};
    ui.formalTaskMergeNotice.textContent=messages[selection.issue]??'';
    select.disabled=Boolean(editor)||Boolean(selection.issue);
    ui.formalTaskMergeOpen.disabled=select.disabled||!selection.candidates.includes(select.value);
  }
  function mergeReviewCurrent(entry,rows){
    if(!mergeAvailable(rows)||entry.reviewedBoard!==boardState||entry.reviewScope!==snapshot)return false;
    const current=taskMergeQueryV1(rows,entry.query.taskKey,entry.query.targetKey,snapshot);
    return Boolean(current&&current.expectedRevision===entry.query.expectedRevision&&current.expectedTargetRevision===entry.query.expectedTargetRevision);
  }
  function renderTaskMergeReview(entry,ready,rows){
    if(enableTaskMerge!==true)return;
    const show=Boolean(entry&&ready&&sameScope(rows,snapshot)&&mergeAvailable(rows)&&['reviewing','reviewed','saving','uncertain'].includes(entry.state));
    ui.formalTaskMergeReview.hidden=!show;ui.formalTaskMergeDestination.textContent='';ui.formalTaskMergeEffects.replaceChildren();
    if(!show)return;
    const target=rows.tasks.find(row=>row.id===entry.query.targetKey);
    ui.formalTaskMergeDestination.textContent='統合先（残すタスク）：'+(target?.title??'最新の一覧で確認してください');
    if(!validTaskMergeReviewV1(entry.query,entry.reviewed))return;
    const review=entry.reviewed;
    for(const text of ['説明：'+(review.addsDescription?'追記する':'追加なし'),'タグ：'+review.addedTags+'件追加','チェックリスト：'+review.addedChecklist+'件追加','コメント：'+review.addedComments+'件追加','関連タスク：'+review.movedRelations+'件引き継ぎ']){
      const item=document.createElement('li');item.textContent=text;ui.formalTaskMergeEffects.append(item);
    }
  }
  async function openTaskMerge(){
    const rows=boardState?.data;
    if(!writableScope()||editor||!sameScope(rows,snapshot)||!mergeAvailable(rows))return;
    const query=taskMergeQueryV1(rows,taskLinkSelection,ui.formalTaskMergeTarget.value,snapshot);
    if(!query)return;
    const entry={scope:snapshot,type:'task-merge-operation',route:'task-merge-write',id:query.taskKey,query:Object.freeze(query),state:'reviewing',pending:null,reviewed:null,reviewedBoard:boardState,reviewScope:snapshot};
    editor=entry;ui.formalEditHeading.textContent='重複タスクの統合';ui.formalEditTextLabel.textContent='統合元（完了・保管するタスク）';ui.formalEditText.value=rows.tasks.find(row=>row.id===query.taskKey).title;ui.formalEditDetail.value='';
    ui.formalEditStatus.textContent='引き継ぎ内容を確認しています…';renderEditor();
    const current=()=>!disposed&&editor===entry&&entry.state==='reviewing'&&writableScope()&&sameScope(boardState?.data,snapshot)&&mergeReviewCurrent(entry,boardState.data);
    let result;try{result=await reviewTaskMerge(entry.reviewScope,entry.query,current);}catch{result=null;}
    if(!current())return;
    if(result?.status==='ok'&&validTaskMergeReviewV1(entry.query,result.review)){
      entry.reviewed=Object.freeze({...result.review});entry.state='reviewed';
      ui.formalEditStatus.textContent='統合元と統合先、引き継ぎ内容を確認して実行してください。';renderEditor();ui.formalEditCancel.focus();return;
    }
    entry.state='conflict';ui.formalEditStatus.textContent=result?.status==='unreviewed'?'安全に統合できる内容を確認できません。前提関係、繰り返し設定、未対応の旧形式コメント・同じIDの競合や引き継ぎ件数を確認してください。':'最新の統合内容を確認できません。閉じて再読み込みしてください。';
    if(['forbidden','unauthenticated'].includes(result?.status))void session.refresh({force:true});
    renderEditor();
  }
  async function saveTaskMerge(entry,remove){
    if(remove||!writableScope()||!sameScope(entry.scope,snapshot)||!sameScope(boardState?.data,snapshot)||!mergeAvailable(boardState.data)||!['reviewed','uncertain'].includes(entry.state))return;
    const retrying=entry.state==='uncertain';
    if(!retrying){
      if(!mergeReviewCurrent(entry,boardState.data))return;
      let requestId;try{requestId=makeRequestId();}catch{return;}
      entry.pending=prepareReviewedTaskMergeV1(boardState.data,snapshot,entry.query,entry.reviewed,requestId);
    }
    if(!entry.pending)return;
    const generation=snapshot,attemptBoard=boardState,current=()=>!disposed&&editor===entry&&snapshot===generation&&boardState===attemptBoard&&sameScope(boardState?.data,generation)&&mergeAvailable(boardState.data);
    entry.state='saving';ui.formalEditStatus.textContent='統合しています…';renderEditor();
    let result;try{result=await writeBoard(generation,'task-merge-write',entry.pending,current);}catch{result=null;}
    if(disposed||editor!==entry)return;
    if(!current())result=null;
    if(taskMergeAckV1(entry.pending,result)){
      taskLinkSelection=entry.query.targetKey;clearEditor();ui.formalEditStatus.textContent='統合を確認しました。統合元はアーカイブに保管されています。';void loadBoard();return;
    }
    if(!retrying&&['conflict','invalid-request'].includes(result?.status)){
      entry.state='conflict';entry.pending=null;entry.reviewed=null;ui.formalEditStatus.textContent='確認後にデータが変更されたか、統合を安全に実行できません。閉じて最新の内容をご確認ください。';void loadBoard();
    }else{
      entry.state='uncertain';ui.formalEditStatus.textContent='統合結果は未確認です。同じ操作IDで再試行するか、最新の一覧を確認してください。別の操作として再統合しないでください。';
      if(['forbidden','unauthenticated'].includes(result?.status))void session.refresh({force:true});
    }
    renderEditor();
  }
  let bulkFieldsOwner=null;
  const bulkOptions=()=>taskTransitionOptions({lifecycleStatus:taskStates[0]},ownStatusOptions);
  function bulkCommand(entry,rows,requestId='check'){
    if(!rows||!bulkOptions().includes(entry.bulkStatus))return null;
    const selected=entry.bulkRows.filter(row=>entry.bulkIds.has(row.taskKey));
    if(selected.length!==entry.bulkIds.size)return null;
    const items=selected.map(({taskKey,expectedRevision,expectedStatus})=>Object.freeze({taskKey,expectedRevision,expectedStatus}));
    if(items.some(item=>!activeTaskRows(rows).some(row=>row.id===item.taskKey&&row.revision===item.expectedRevision&&currentTaskStatus(row)===item.expectedStatus)))return null;
    if(entry.bulkStatus==='完了'&&items.some(item=>item.expectedStatus!=='完了'&&taskCompletionIssue(rows,item.taskKey)))return null;
    const intent={kind:'bulk-status',requestId,status:entry.bulkStatus,items:Object.freeze(items)};
    return validTaskBulkIntentV1(intent)?Object.freeze(intent):null;
  }
  function renderBulkFields(entry,ready,editing,rows){
    if(enableTaskBulk!==true)return;
    const show=Boolean(entry?.type==='task-bulk'&&ready);
    ui.formalTaskBulkFields.hidden=!show;ui.formalTaskBulkFields.disabled=!show||!editing;
    if(!show){
      bulkFieldsOwner=null;ui.formalTaskBulkRows.replaceChildren();ui.formalTaskBulkStatus.replaceChildren();ui.formalTaskBulkSummary.textContent='';return;
    }
    if(bulkFieldsOwner!==entry){
      bulkFieldsOwner=entry;ui.formalTaskBulkRows.replaceChildren();
      for(const row of entry.bulkRows){
        const label=document.createElement('label'),checkbox=document.createElement('input');
        checkbox.type='checkbox';checkbox.value=row.taskKey;checkbox.checked=entry.bulkIds.has(row.taskKey);
        label.className='editor-check';label.append(checkbox,document.createTextNode(' '+row.title+' / '+row.expectedStatus));ui.formalTaskBulkRows.append(label);
      }
    }
    const values=bulkOptions(),select=ui.formalTaskBulkStatus;
    if(select.options.length!==values.length||values.some((value,i)=>select.options[i].value!==value)){
      select.replaceChildren();
      for(const value of values){const option=document.createElement('option');option.value=value;option.textContent=value;select.append(option);}
    }
    select.value=entry.bulkStatus;
    for(const checkbox of ui.formalTaskBulkRows.querySelectorAll('input[type="checkbox"]'))checkbox.disabled=!editing||!checkbox.checked&&entry.bulkIds.size>=taskBulkMaxItemsV1;
    const cmd=bulkCommand(entry,rows),selected=entry.bulkIds.size,changed=entry.bulkRows.filter(row=>entry.bulkIds.has(row.taskKey)&&row.expectedStatus!==entry.bulkStatus).length;
    const blocked=entry.bulkStatus==='完了'?entry.bulkRows.filter(row=>entry.bulkIds.has(row.taskKey)&&row.expectedStatus!=='完了'&&taskCompletionIssue(rows,row.taskKey)):[];
    ui.formalTaskBulkSummary.textContent=selected+'件選択 / '+changed+'件変更（最大'+taskBulkMaxItemsV1+'件）'+(blocked.length?'。'+blocked.length+'件は前提タスクの確認・完了が必要です。':editing&&selected&&!cmd?'。変更先・選択内容をご確認ください。更新された場合は開き直してください。':'');
  }
  const recurrenceAvailable=rows=>enableTaskRecurrence===true&&snapshot.canWriteShared===true&&rows?.taskRecurrenceAvailable===true&&typeof reviewRecurringScope==='function'&&typeof writeReviewedRecurringScope==='function';
  const recurringTarget=(entry,rows)=>rows?.tasks.find(row=>row.id===entry.id&&row.revision===entry.revision&&validRecurringTaskEditorHintV1(row.recurrenceEditor)&&JSON.stringify(row.recurrenceEditor)===JSON.stringify(entry.hint));
  const recurringScopeLabels=Object.freeze({one:'これだけ',following:'これ以降',all:'すべて'});
  function renderRecurringActions(entry,ready,editing){
    if(!recurrenceFields)return;
    const show=Boolean(entry?.type==='task-recurring'&&ready);
    const fields=ui.formalTaskRecurringActions,mode=ui.formalTaskRecurringMode,scope=ui.formalTaskRecurringScope;
    fields.hidden=!show;fields.disabled=!show||!editing;
    mode.replaceChildren();scope.replaceChildren();
    ui.formalTaskRecurringReviewRows.replaceChildren();ui.formalTaskRecurringReviewSummary.textContent='';
    ui.formalTaskRecurringReview.hidden=true;
    if(!show){ui.formalTaskRecurringScopeLabel.hidden=true;scope.hidden=true;scope.disabled=true;return;}
    function addOption(select,value,label){const option=document.createElement('option');option.value=value;option.textContent=label;select.append(option);}
    addOption(mode,'status','完了・状態変更');
    if(entry.hint.deleteScopes.length)addOption(mode,'delete','削除');
    if(entry.hint.canEditRule)addOption(mode,'rule','繰り返し条件変更');
    mode.value=entry.recurringMode;
    const deletion=entry.recurringMode==='delete';
    ui.formalTaskRecurringScopeLabel.hidden=!deletion;scope.hidden=!deletion;scope.disabled=!deletion||!editing;
    if(deletion){for(const value of entry.hint.deleteScopes)addOption(scope,value,recurringScopeLabels[value]);scope.value=entry.deleteScope;}
    if(entry.reviewed&&['reviewed','saving','uncertain'].includes(entry.state)){
      const v=entry.reviewed,rows=deletion?v.targets:v.affected;
      ui.formalTaskRecurringReview.hidden=false;
      ui.formalTaskRecurringReviewSummary.textContent=deletion?
        rows.length+'件を削除 / 残存 '+v.survivorCount+'件'+(v.startCount?' / 開始日設定 '+v.startCount+'件も削除':'')+
        (v.continuationDate?' / 次回生成日 '+v.continuationDate:v.continuationMode==='stop'||v.continuationMode==='exhausted'?' / 次回生成なし':' / 既存の後続タスクを維持'):
        rows.length+'件の条件を更新 / '+(v.changeKind==='termination'?'終了条件変更':'周期変更')+' / '+(v.nextDate?'次回 '+v.nextDate:'次回生成なし');
      for(const row of rows){const li=document.createElement('li');li.textContent=row.title;ui.formalTaskRecurringReviewRows.append(li);}
    }
  }
  const todoPromotionAvailable=rows=>enableTodoPromotion===true&&snapshot.canWriteShared===true&&rows?.taskCreationDetailsAvailable===true;
  const todoPromotionCurrent=(source,rows)=>todoPromotionAvailable(rows)&&!!source&&rows.todos.some(row=>row.id===source.id&&row.revision===source.revision&&validTodoPromotionSourceV1(row));
  function renderEditor(){
    scheduleReminderSync();
    const enabled=writableScope(),rows=boardState?.data,ready=enabled&&sameScope(rows,snapshot);
    const recurringAvailable=Boolean(ready&&recurrenceAvailable(rows));
    if(ready&&editor?.type==='task-merge-operation'&&['reviewing','reviewed'].includes(editor.state)&&!mergeReviewCurrent(editor,rows)){editor.state='conflict';editor.reviewed=null;editor.pending=null;ui.formalEditStatus.textContent='統合の確認内容が更新されました。閉じて確認し直してください。';}
    if(ready&&editor?.type==='task-link-operation'&&editor.state==='editing'&&(!snapshot.canWriteShared||!linkOperationCurrent(editor,rows))){editor.state='conflict';ui.formalEditStatus.textContent='対象の関係またはタスクが変更されました。閉じて選び直してください。';}
    if(ready&&editor?.type==='personal-reminder'&&editor.state==='editing'&&(!reminderAvailable(rows)||!reminderCurrent(editor,rows))){editor.state='conflict';ui.formalEditStatus.textContent='リマインダーまたは対象タスクが更新されました。閉じて最新の内容をご確認ください。';}
    if(ready&&editor?.type==='task-archive-operation'&&editor.state==='editing'&&!archiveCurrent(editor,rows)){
      editor.state='conflict';ui.formalEditStatus.textContent='タスクまたはアーカイブ状態が更新されました。閉じて最新の内容をご確認ください。';
    }
    if(ready&&editor?.type==='task-recurring'){
      if(!recurringAvailable){const uncertain=['saving','uncertain'].includes(editor.state);clearEditor();ui.formalEditStatus.textContent=uncertain?'操作結果は未確認です。最新の一覧をご確認ください。':'繰り返し操作を利用できません。';return;}
      if(['editing','reviewed'].includes(editor.state)&&(!recurringTarget(editor,rows)||editor.state==='reviewed'&&(editor.attemptScope!==snapshot||editor.reviewedBoard!==boardState))){
        editor.state='conflict';editor.reviewed=null;editor.pending=null;ui.formalEditStatus.textContent='繰り返しタスクまたは確認内容が更新されました。閉じて最新の内容をご確認ください。';
      }
    }
    if(ready&&editor?.followupSource){
      if(!followupAvailable(rows)){
        const uncertain=['saving','uncertain'].includes(editor.state);clearEditor();ui.formalEditStatus.textContent=uncertain?'フォローアップの保存結果は未確認です。最新の一覧をご確認ください。':'関連付けを安全に確認できません。閉じて再読み込みしてください。';return;
      }
      if(editor.state==='editing'&&!followupCurrent(editor.followupSource,rows)){
        editor.state='conflict';ui.formalEditStatus.textContent='元タスクが変更されました。閉じて最新の内容をご確認ください。';
      }
    }
    if(ready&&editor?.type==='task-create-detailed'&&editor.recurrenceAllowed&&recurrenceFields?.enabled()&&!recurringAvailable){
      const uncertain=['saving','uncertain'].includes(editor.state);clearEditor();ui.formalEditStatus.textContent=uncertain?'作成結果は未確認です。最新の一覧をご確認ください。':'繰り返し設定の利用可否が変わりました。閉じて再作成してください。';return;
    }
    const templatesAvailable=Boolean(enableTaskTemplates===true&&ready&&snapshot.canWriteShared&&rows.taskCreationDetailsAvailable===true&&validTaskTemplatesV1(rows.taskTemplates)),templateAdmin=templatesAvailable&&snapshot.role==='admin';
    if(ready&&editor?.type==='task-template'){
      if(!templateAdmin){const uncertain=['saving','uncertain'].includes(editor.state);clearEditor();ui.formalEditStatus.textContent=uncertain?'テンプレートの保存結果は未確認です。':'テンプレートを管理できません。';return;}
      if(editor.state==='editing'&&rows.taskTemplates.revision!==editor.revision){editor.state='conflict';ui.formalEditStatus.textContent='テンプレートが更新されました。閉じて開き直してください。';}
    }
    const configAvailable=Boolean(enableBoardConfig===true&&ready&&snapshot.role==='admin'&&snapshot.canWriteShared&&validBoardConfigV1(rows.boardConfig));
    if(ready&&editor?.type==='board-config'){
      if(!configAvailable){const uncertain=['saving','uncertain'].includes(editor.state);clearEditor();ui.formalEditStatus.textContent=uncertain?'設定の保存結果は未確認です。':'管理者設定を利用できません。';return;}
      if(editor.state==='editing'&&rows.boardConfig.revision!==editor.revision){editor.state='conflict';ui.formalEditStatus.textContent='担当者・分類設定が更新されました。閉じて開き直してください。';}
    }
    if(enableBoardConfig===true){ui.formalConfigActions.hidden=!configAvailable;ui.formalConfigOpen.disabled=!configAvailable||!!editor;}
    const memoAvailable=Boolean(enableBusinessMemo===true&&ready&&snapshot.canWriteShared&&rows.businessMemoWriteAvailable===true&&stickyRich&&stickyCodec);
    if(ready&&editor?.type==='business-memo'){
      if(!memoAvailable){const uncertain=['saving','uncertain'].includes(editor.state);clearEditor();ui.formalEditStatus.textContent=uncertain?'保存結果は未確認です。最新の一覧をご確認ください。':'業務メモの編集権限を確認できません。';return;}
      if(editor.id&&editor.state==='editing'&&rows.businessMemos.find(row=>row.id===editor.id)?.revision!==editor.revision){editor.state='conflict';ui.formalEditStatus.textContent='業務メモが更新されました。閉じて最新の内容を確認してください。';}
    }
    const knowledgeAvailable=Boolean(ready&&snapshot.canWriteShared&&rows.knowledgePreviewAvailable===true&&typeof readKnowledgeDetail==='function'&&typeof writeKnowledge==='function');
    // A revoked capability is not a transient board reload: purge the draft.
    if(ready&&editor?.type==='knowledge'&&!knowledgeAvailable){clearEditor();return;}
    if(ready&&editor?.mixedReviewLease&&!mixedDeleteAvailable(editor)){
      const uncertain=['saving','uncertain'].includes(editor.state);
      clearEditor();ui.formalEditStatus.textContent=uncertain?'削除結果は未確認です。最新の一覧をご確認ください。':'ナレッジ削除の確認機能を利用できません。削除していません。';return;
    }
    if(ready&&editor?.type==='task-bulk'&&(!snapshot.canWriteShared||rows.taskCreationDetailsAvailable!==true)){
      clearEditor();ui.formalEditStatus.textContent='一括操作を利用できません。最新の一覧をご確認ください。';return;
    }
    if(ready&&editor?.type==='task-duplicate'){
      if(!snapshot.canWriteShared||rows.taskCreationDetailsAvailable!==true){clearEditor();ui.formalEditStatus.textContent='複製結果を確認できません。最新の一覧をご確認ください。';return;}
      if(editor.state==='editing'&&!rows.tasks.some(row=>row.id===editor.source.taskKey&&row.revision===editor.source.expectedRevision&&taskDuplicateValuesV1(row))){editor.state='conflict';ui.formalEditStatus.textContent='元タスクが更新されました。閉じて選び直してください。';}
    }
    if(ready&&editor?.type==='task-create-detailed'&&rows.taskCreationDetailsAvailable!==true){
      const uncertain=['saving','uncertain'].includes(editor.state);
      clearEditor();ui.formalEditStatus.textContent=uncertain?'作成結果は未確認です。最新のタスクをご確認ください。':'詳細作成を利用できなくなりました。最新の一覧をご確認ください。';return;
    }
    if(ready&&editor?.detailRow){
      const latest=rows.tasks.find(row=>row.id===editor.id);
      if(!latest?.details||Object.hasOwn(editor.detailRow,'collections')&&!validTaskCollectionsV1(latest.collections)){
        const uncertain=['saving','uncertain'].includes(editor.state);
        clearEditor();ui.formalEditStatus.textContent=uncertain?'保存結果は未確認です。最新のタスクをご確認ください。':'タスク詳細を編集できなくなりました。最新の一覧をご確認ください。';return;
      }
      if(editor.state==='editing'&&latest.revision!==editor.revision){
        editor.state='conflict';ui.formalEditStatus.textContent='タスクが更新されました。閉じて最新の内容から編集してください。';
      }
    }
    if(ready&&editor?.type==='inbox-state'){
      const target=inboxTarget(editor,rows);
      if(!target){const uncertain=['saving','uncertain'].includes(editor.state);clearEditor();ui.formalEditStatus.textContent=uncertain?'通知操作の結果を確認できません。最新の一覧をご確認ください。':'通知を利用できなくなりました。';return;}
      if(editor.state==='editing'&&target.row.revision!==editor.revision){editor.state='conflict';ui.formalEditStatus.textContent='通知が更新されました。閉じて最新の一覧をご確認ください。';}
    }
    if(ready&&editor?.type==='task-activity'){
      const latest=activityTarget(editor,rows);
      if(!latest){
        const uncertain=['saving','uncertain'].includes(editor.state);
        clearEditor();ui.formalEditStatus.textContent=uncertain?'操作結果は未確認です。最新のタスクをご確認ください。':'タスクの操作を利用できなくなりました。';return;
      }
      if(editor.state==='editing'&&(latest.revision!==editor.revision||(['comment-add','comment-reply'].includes(editor.activityKind)&&!latest.commentPreview.canAppend))){
        editor.state='conflict';ui.formalEditStatus.textContent='タスクが更新されたか、操作を利用できません。閉じて最新の内容をご確認ください。';
      }
    }
    const open=enabled&&editor&&sameScope(editor.scope,snapshot);
    const knowledgeEdit=Boolean(open&&editor.type==='knowledge');
    if(knowledgeEdit&&ready&&editor.state==='editing'&&editor.detail&&rows.tasks.find(row=>row.id===editor.id)?.revision!==editor.detail.taskRevision){
      editor.state='conflict';editor.pending=null;ui.formalEditStatus.textContent='関連タスクが更新されました。閉じて最新のナレッジを開き直してください。';
    }
    ui.formalEditor.hidden=!!canvasSession||typeof writeBoard!=='function'||snapshot.status!=='bound';
    ui.formalTaskActions.hidden=!snapshot.canWriteShared;
    ui.formalTaskEdit.hidden=!snapshot.canWriteShared;
    ui.formalScheduleActions.hidden=!snapshot.canWriteShared;
    function options(select,items,label){
      const previous=select.value;
      select.replaceChildren();
      for(const row of items){const option=document.createElement('option');option.value=row.id;option.textContent=label(row);select.append(option);}
      if(items.some(row=>row.id===previous))select.value=previous;
    }
    if(enableTaskTemplates===true){
      ui.formalTemplateActions.hidden=!templatesAvailable;
      options(ui.formalTemplateSelect,templatesAvailable?rows.taskTemplates.templates:[],row=>row.name);
      ui.formalTemplateSelect.disabled=!templatesAvailable||!!editor||!ui.formalTemplateSelect.options.length;
      ui.formalTemplateApply.disabled=ui.formalTemplateSelect.disabled||!ready||rows.tasks.length>=500;
      ui.formalTemplateAdd.hidden=!templateAdmin;ui.formalTemplateEdit.hidden=!templateAdmin;
      ui.formalTemplateAdd.disabled=!templateAdmin||!!editor||rows.taskTemplates.templates.length>=500;
      ui.formalTemplateEdit.disabled=!templateAdmin||ui.formalTemplateSelect.disabled;
    }
    options(ui.formalTaskSelect,ready&&snapshot.canWriteShared?activeTaskRows(rows):[],row=>row.title);
    options(ui.formalScheduleSelect,ready&&snapshot.canWriteShared?rows.schedules:[],row=>row.title);
    if(ready&&rows.schedules.some(row=>row.id===scheduleSelection))ui.formalScheduleSelect.value=scheduleSelection;
    ui.formalScheduleSelect.disabled=!ready||!!editor||!snapshot.canWriteShared||!rows?.schedules.length;
    ui.formalScheduleEdit.disabled=ui.formalScheduleSelect.disabled||!scheduleEditorDraft(rows?.schedules.find(row=>row.id===ui.formalScheduleSelect.value));
    ui.formalScheduleAdd.disabled=!ready||!!editor||!snapshot.canWriteShared||rows.schedules.length>=500;
    if(enableScheduleBatch===true){ui.formalScheduleCopy.hidden=false;ui.formalScheduleCopy.disabled=ui.formalScheduleEdit.disabled||!ready||rows.schedules.length>=500;}
    ui.formalScheduleTaskAdd.disabled=ui.formalScheduleSelect.disabled||rows.tasks.length>=500||!scheduleTaskCreationSeed(rows.schedules.find(row=>row.id===ui.formalScheduleSelect.value));
    if(enableBusinessMemo===true){
      ui.formalMemoActions.hidden=!memoAvailable;
      options(ui.formalMemoSelect,memoAvailable?rows.businessMemos.filter(validBusinessMemoProjectionV1):[],row=>row.title);
      ui.formalMemoSelect.disabled=!memoAvailable||!!editor||!ui.formalMemoSelect.options.length;
      ui.formalMemoEdit.disabled=ui.formalMemoSelect.disabled;
      ui.formalMemoAdd.disabled=!memoAvailable||!!editor||rows.businessMemos.length>=500;
    }
    options(ui.formalTodoSelect,ready?rows.todos:[],row=>row.text);
    options(ui.formalStickySelect,ready?rows.stickyNotes:[],row=>row.text.slice(0,80)||'空の付箋');
    if(ready&&rows.stickyNotes.some(row=>row.id===stickySelection))ui.formalStickySelect.value=stickySelection;
    ui.formalStickySelect.disabled=!ready||!!editor||!rows?.stickyNotes.length;
    ui.formalStickyAdd.disabled=!ready||!!editor||!stickyCodec||rows.stickyNotes.length>=200;
    const selectedSticky=rows?.stickyNotes.find(row=>row.id===ui.formalStickySelect.value);
    ui.formalStickyEdit.disabled=ui.formalStickySelect.disabled||!stickyRich||!editableSticky(selectedSticky);
    ui.formalStickyAppearance.disabled=ui.formalStickyEdit.disabled;
    ui.formalStickyLayout.disabled=ui.formalStickyEdit.disabled;
    const directions=stickyDirections(selectedSticky);
    ui.formalStickyMoveUp.disabled=ui.formalStickyEdit.disabled||!directions.includes('up');
    ui.formalStickyMoveDown.disabled=ui.formalStickyEdit.disabled||!directions.includes('down');
    if(ready&&rows.todos.some(row=>row.id===todoSelection))ui.formalTodoSelect.value=todoSelection;
    ui.formalTaskSelect.disabled=!ready||!!editor||!snapshot.canWriteShared||!ui.formalTaskSelect.options.length;
    ui.formalTaskEdit.disabled=ui.formalTaskSelect.disabled||Boolean(recurringAvailable&&validRecurringTaskEditorHintV1(rows.tasks.find(row=>row.id===ui.formalTaskSelect.value)?.recurrenceEditor));
    if(recurrenceFields){const available=recurringAvailable&&validRecurringTaskEditorHintV1(rows.tasks.find(row=>row.id===ui.formalTaskSelect.value)?.recurrenceEditor);ui.formalTaskRecurring.hidden=!available;ui.formalTaskRecurring.disabled=!available||ui.formalTaskSelect.disabled;}
    if(enableTaskDuplicate===true){
      ui.formalTaskDuplicate.hidden=!ready||!snapshot.canWriteShared||rows.taskCreationDetailsAvailable!==true;
      ui.formalTaskDuplicate.disabled=ui.formalTaskDuplicate.hidden||ui.formalTaskSelect.disabled||rows.tasks.length>=500||!taskDuplicateValuesV1(rows.tasks.find(row=>row.id===ui.formalTaskSelect.value));
    }
    ui.formalTaskAdd.disabled=!ready||!!editor||!snapshot.canWriteShared||rows?.taskCreationDetailsAvailable===true&&rows.tasks.length>=500;
    if(enableTaskBulk===true){
      ui.formalTaskBulkOpen.hidden=!ready||!snapshot.canWriteShared||rows.taskCreationDetailsAvailable!==true;
      ui.formalTaskBulkOpen.disabled=ui.formalTaskBulkOpen.hidden||!!editor||!activeTaskRows(rows).some(statusTransitionReady);
    }
    ui.formalTaskStatus.disabled=ui.formalTaskSelect.disabled||!statusTransitionReady(rows?.tasks.find(row=>row.id===ui.formalTaskSelect.value));
    if(enableTaskArchive===true){
      ui.formalTaskArchive.hidden=!ready||!archiveReady(rows);
      ui.formalTaskArchive.disabled=ui.formalTaskArchive.hidden||ui.formalTaskSelect.disabled||!archiveCompleted(rows?.tasks.find(row=>row.id===ui.formalTaskSelect.value));
      for(const button of ui.formalArchivedTasks.querySelectorAll('[data-formal-archive-restore]'))button.disabled=!ready||!archiveReady(rows)||!!editor;
    }
    ui.formalKnowledgeOpen.hidden=!knowledgeAvailable;
    ui.formalKnowledgeOpen.disabled=!knowledgeAvailable||ui.formalTaskSelect.disabled||!mayRequestTaskDelete(rows?.tasks.find(row=>row.id===ui.formalTaskSelect.value));
    ui.formalTodoSelect.disabled=!ready||!!editor||!rows?.todos.length;
    ui.formalTodoEdit.disabled=ui.formalTodoSelect.disabled;
    if(enableTodoPromotion===true){ui.formalTodoPromote.hidden=!ready||!todoPromotionAvailable(rows);ui.formalTodoPromote.disabled=ui.formalTodoPromote.hidden||ui.formalTodoSelect.disabled||!validTodoPromotionSourceV1(rows?.todos.find(row=>row.id===ui.formalTodoSelect.value));}
    ui.formalTodoAdd.disabled=!ready||!!editor;
    const items=segmentFor(rows,ui.formalTodoSelect.value)?.items??[],selected=items.findIndex(row=>row.id===ui.formalTodoSelect.value);
    ui.formalTodoMoveUp.disabled=ui.formalTodoSelect.disabled||selected<=0;
    ui.formalTodoMoveDown.disabled=ui.formalTodoSelect.disabled||selected<0||selected>=items.length-1;
    ui.formalEditForm.hidden=!open;
    const editing=open&&editor.state==='editing';
    const knowledgeActions=knowledgeEdit?editor.detail?.actions??[]:[];
    const knowledgeCanSave=knowledgeActions.some(action=>action==='create'||action==='edit');
    knowledgeFields.sync(Boolean(knowledgeEdit&&ready&&editor.detail),Boolean(editing&&ready&&knowledgeCanSave),knowledgeEdit?editor.draft:null);
    const templateEdit=Boolean(open&&editor.type==='task-template');
    if(enableTaskTemplates===true){
      ui.formalTemplateFields.hidden=!templateEdit;ui.formalTemplateFields.disabled=!templateEdit||!editing||!ready||!templateAdmin;
      ui.formalTemplateCategoryChoices.replaceChildren();
      if(templateEdit&&templateAdmin&&validBoardConfigV1(rows.boardConfig))for(const value of rows.boardConfig.categories){const option=document.createElement('option');option.value=value;ui.formalTemplateCategoryChoices.append(option);}
    }
    const configEdit=Boolean(open&&editor.type==='board-config');
    if(enableBoardConfig===true){
      const available=Boolean(configEdit&&configAvailable),action=ui.formalConfigAction.value,users=action.endsWith('-user')||action==='user-color',mutable=Boolean(available&&editing);
      ui.formalConfigFields.hidden=!configEdit;ui.formalConfigFields.disabled=!mutable;
      ui.formalConfigSummary.textContent=available?'担当者：'+rows.boardConfig.users.join('、')+' / 分類：'+rows.boardConfig.categories.join('、'):'';
      ui.formalConfigChoices.replaceChildren();
      if(available&&!action.startsWith('add-'))for(const name of users?rows.boardConfig.users:rows.boardConfig.categories){const option=document.createElement('option');option.value=name;ui.formalConfigChoices.append(option);}
      const rename=action==='rename-category',color=action==='add-user'||action==='user-color',move=action.startsWith('move-');
      ui.formalConfigNewNameLabel.hidden=!rename;ui.formalConfigNewName.disabled=!rename||!mutable;
      ui.formalConfigColorLabel.hidden=!color;ui.formalConfigColor.disabled=!color||!mutable;
      ui.formalConfigDirectionLabel.hidden=!move;ui.formalConfigDirection.disabled=!move||!mutable;
    }
    const memoEdit=Boolean(open&&editor.type==='business-memo');
    if(enableBusinessMemo===true){ui.formalMemoFields.hidden=!memoEdit;ui.formalMemoFields.disabled=!memoEdit||!editing||!ready||!memoAvailable;}
    const recurringEdit=Boolean(open&&editor.type==='task-recurring');
    const statusEdit=open&&(editor.type==='task-status'||recurringEdit&&editor.recurringMode==='status');
    syncStatusOptions(statusEdit&&ready?editor:null);
    if(enableTaskLinks===true){const issue=statusEdit&&ready&&ui.formalEditTaskState.value==='完了'?taskCompletionIssue(rows,editor.id):'';ui.formalTaskCompletionNotice.textContent=issue;ui.formalTaskCompletionNotice.hidden=!issue;}
    const reorderEdit=open&&editor.type==='todo-reorder';
    const scheduleEdit=Boolean(open&&editor.route==='schedule-write');
    const batchCopy=Boolean(scheduleEdit&&editor.batchCopy);
    scheduleFields.render(scheduleEdit,Boolean(editing&&ready&&!batchCopy),Boolean(ready));
    if(enableScheduleBatch===true){const showBatch=Boolean(scheduleEdit&&(batchCopy||editor.id===null));ui.formalScheduleBatchFields.hidden=!showBatch;ui.formalScheduleBatchDates.disabled=!showBatch||!editing||!ready;}
    const scheduleTaskEdit=Boolean(open&&['schedule-task-create','task-create-detailed'].includes(editor.type));
    taskFields.render(scheduleTaskEdit,Boolean(editing&&ready),Boolean(ready));
    const recurrenceCreate=Boolean(open&&editor.type==='task-create-detailed'&&editor.recurrenceAllowed),recurrenceRule=Boolean(recurringEdit&&editor.recurringMode==='rule');
    recurrenceFields?.render({visible:recurringAvailable&&(recurrenceCreate||recurrenceRule),mutable:Boolean(editing&&ready),create:recurrenceCreate,canEditCadence:!recurrenceRule||editor.hint.canEditCadence});
    renderRecurringActions(recurringEdit?editor:null,recurringAvailable,editing);
    const taskDetailEdit=Boolean(open&&editor.detailRow);
    taskDetailFields.render(taskDetailEdit,Boolean(editing&&ready),Boolean(ready));
    const sticky=open&&editor.route==='sticky-write',stickyCreate=sticky&&editor.type==='sticky-create',stickyAppearance=sticky&&editor.type==='sticky-appearance',stickyLayout=sticky&&editor.type==='sticky-layout',stickyMove=sticky&&editor.type==='sticky-move';
    const activityEdit=Boolean(open&&editor.type==='task-activity'),commentEdit=activityEdit&&['comment-add','comment-reply','comment-edit'].includes(editor.activityKind);
    const inboxEdit=Boolean(open&&editor.type==='inbox-state');
    const duplicateEdit=Boolean(open&&editor.type==='task-duplicate'),bulkEdit=Boolean(open&&editor.type==='task-bulk');
    renderBulkFields(bulkEdit?editor:null,ready,editing,rows);
    const archiveEdit=Boolean(open&&editor.type==='task-archive-operation');
    const reminderEdit=Boolean(open&&editor.type==='personal-reminder');
    if(enablePersonalReminders===true){const show=reminderEdit&&!editor.clear;ui.formalReminderFields.hidden=!show;ui.formalReminderFields.disabled=!show||!editing||!ready||!reminderAvailable(rows);}
    const linkEdit=Boolean(open&&editor.type==='task-link-operation');
    const mergeEdit=Boolean(open&&editor.type==='task-merge-operation');
    const showDetail=!mergeEdit&&!linkEdit&&!reminderEdit&&!archiveEdit&&(!recurringEdit||statusEdit)&&!bulkEdit&&!duplicateEdit&&!configEdit&&!inboxEdit&&!knowledgeEdit&&!reorderEdit&&!stickyCreate&&!stickyAppearance&&!stickyLayout&&!stickyMove&&(!activityEdit||commentEdit)&&(!statusEdit||ui.formalEditTaskState.value==='完了');
    ui.formalTaskCommentTypeLabel.hidden=!commentEdit;ui.formalTaskCommentType.hidden=!commentEdit;ui.formalTaskCommentType.disabled=!editing||!commentEdit||!ready;
    const mentionPicker=Boolean(commentEdit&&['comment-add','comment-reply'].includes(editor.activityKind)&&typeof readTaskMentionOptions==='function');
    renderTaskMentionPicker(mentionPicker,Boolean(mentionPicker&&editing&&ready&&snapshot.canWriteShared));
    ui.formalEditTextLabel.hidden=Boolean(sticky||knowledgeEdit||configEdit||bulkEdit);ui.formalEditText.hidden=Boolean(sticky||knowledgeEdit||configEdit||bulkEdit);
    ui.formalEditText.disabled=!editing||mergeEdit||linkEdit||reminderEdit||archiveEdit||recurringEdit||bulkEdit||duplicateEdit||configEdit||batchCopy||inboxEdit||activityEdit||knowledgeEdit||statusEdit||reorderEdit||Boolean(sticky)||scheduleEdit&&!ready||scheduleTaskEdit&&(!ready||!taskFields.hasOptions())||taskDetailEdit&&(!ready||!taskDetailFields.hasOptions());
    ui.formalStickyPageLabel.hidden=!(stickyCreate||stickyLayout);ui.formalStickyPage.hidden=!(stickyCreate||stickyLayout);ui.formalStickyPage.disabled=!editing||!(stickyCreate||stickyLayout);
    ui.formalStickyPageLabel.textContent=stickyLayout?'移動先ページ':'作成するページ';
    ui.formalStickyLayoutFields.hidden=!stickyLayout;
    for(const [key,[id]] of Object.entries(stickyLayoutInputs))if(key!=='page')ui[id].disabled=!editing||!stickyLayout;
    ui.formalStickyColorLabel.hidden=!stickyAppearance;ui.formalStickyColor.hidden=!stickyAppearance;ui.formalStickyColor.disabled=!editing||!stickyAppearance;
    ui.formalEditDetailLabel.hidden=!showDetail;ui.formalEditDetail.hidden=!showDetail||!!richEditor;
    if(richEditor){
      const locked=!editing||!ready||!showDetail;
      const {view,toolbar}=richEditor;
      view.surface.contentEditable=locked?'false':'plaintext-only';view.surface.tabIndex=locked?-1:0;
      view.surface.setAttribute('aria-readonly',String(locked));view.surface.inert=locked;
      toolbar.inert=locked;for(const control of toolbar.querySelectorAll('button,select'))control.disabled=locked;
    }
    ui.formalEditDetail.disabled=!editing||batchCopy||!showDetail||scheduleEdit&&!ready||scheduleTaskEdit&&(!ready||!taskFields.hasOptions())||taskDetailEdit&&(!ready||!taskDetailFields.hasOptions());ui.formalEditCompleted.disabled=!editing||editor.type!=='todo';
    ui.formalEditCompletedLabel.hidden=!open||editor.type!=='todo';
    ui.formalEditTaskStateLabel.hidden=!statusEdit;ui.formalEditTaskState.hidden=!statusEdit;ui.formalEditTaskState.disabled=!editing||!statusEdit||!ready;
    ui.formalEditDelete.hidden=!open||!(editor.type==='todo'&&editor.id||statusEdit&&editor.mayRequestDelete||scheduleEdit&&editor.mayRequestDelete||memoEdit&&editor.id||templateEdit&&editor.id||sticky&&editor.id&&!stickyMove||knowledgeEdit&&knowledgeActions.includes('unlink'));
    ui.formalEditDelete.textContent=knowledgeEdit?'ナレッジ化を解除':scheduleEdit||statusEdit?'削除の確認':'削除';
    ui.formalEditDelete.disabled=!editing||!ready;
    ui.formalEditSave.disabled=!open||!ready||!['editing','uncertain'].includes(editor.state)||Boolean(editing&&bulkEdit&&!bulkCommand(editor,rows))||Boolean(editing&&statusEdit&&!validStatusSelection(editor))||Boolean(editing&&scheduleTaskEdit&&!taskFields.hasOptions())||Boolean(editing&&taskDetailEdit&&!taskDetailFields.hasOptions())||Boolean(knowledgeEdit&&editing&&!knowledgeCanSave);
    ui.formalEditSave.textContent=open&&editor.state==='uncertain'?'同じ操作を再試行':(reorderEdit||stickyMove)?'並べ替え':activityEdit&&editor.activityKind==='comment-delete'?'削除する':duplicateEdit?'複製する':bulkEdit?'一括変更する':open&&editor.promotionSource?'共有タスクにする':open&&editor.followupSource?'作成して関連付ける':'保存';
    if(mergeEdit){
      ui.formalEditSave.disabled=!ready||!mergeAvailable(rows)||!['reviewed','uncertain'].includes(editor.state)||Boolean(editor.state==='reviewed'&&(!mergeReviewCurrent(editor,rows)||!validTaskMergeReviewV1(editor.query,editor.reviewed)));
      ui.formalEditSave.textContent=editor.state==='uncertain'?'同じ操作を再試行':'確認して重複統合する';
    }
    if(linkEdit){
      ui.formalEditSave.disabled=!ready||!snapshot.canWriteShared||!linkIndex(rows)||!['editing','uncertain'].includes(editor.state)||Boolean(editing&&!linkOperationCurrent(editor,rows));
      ui.formalEditSave.textContent=editor.state==='uncertain'?'同じ操作を再試行':editor.linked?'関係を保存':'関係を解除';
    }
    if(reminderEdit){
      ui.formalEditSave.disabled=!ready||!reminderAvailable(rows)||!['editing','uncertain'].includes(editor.state)||Boolean(editing&&!reminderCurrent(editor,rows));
      ui.formalEditSave.textContent=editor.state==='uncertain'?'同じ操作を再試行':editor.clear?'確認済み・解除する':'リマインダーを保存';
    }
    if(archiveEdit){
      ui.formalEditSave.disabled=!ready||!archiveReady(rows)||!['editing','uncertain'].includes(editor.state)||Boolean(editing&&!archiveCurrent(editor,rows));
      ui.formalEditSave.textContent=editor.state==='uncertain'?'同じ操作を再試行':editor.restore?'復元する':'アーカイブする';
    }
    if(recurringEdit){
      ui.formalEditSave.disabled=!recurringAvailable||!['editing','reviewed','uncertain'].includes(editor.state)||Boolean(editing&&statusEdit&&!validStatusSelection(editor));
      ui.formalEditSave.textContent=editor.state==='uncertain'?'同じ操作を再試行':editor.state==='reviewed'?(editor.recurringMode==='delete'?'確認して削除':'確認して保存'):editor.recurringMode==='status'?'状態を変更':'変更対象を確認';
    }
    ui.formalEditCancel.disabled=!open||editor.state==='saving';
    ui.formalEditForm.setAttribute('aria-busy',String(Boolean(open&&['saving','reviewing','loading-options'].includes(editor.state))));
    renderTaskActivityControls(Boolean(ready&&snapshot.canWriteShared&&!editor));renderInboxControls(Boolean(ready&&!editor));renderPersonalReminderControls(ready,rows);renderTaskLinks(ready,rows);renderTaskMergeControls(ready,rows);renderTaskMergeReview(mergeEdit?editor:null,ready,rows);renderTodoDrag();renderCanvasControls();syncTaskLayoutControls();scheduleDisplay?.syncControls();
    if(enableTaskMerge===true&&enableTaskArchive===true)for(const button of ui.formalArchivedTasks.querySelectorAll('[data-formal-merge-target]'))button.disabled=!ready||Boolean(editor);
    if(enableTaskLinks===true)for(const list of taskLists())for(const button of list.querySelectorAll('[data-formal-link-inspect]'))button.disabled=Boolean(editor);
    // The dialog is mounted outside the private panel. Scrub its protected
    // content during every checking/loading transition, not merely on logout.
    const target=editor?.deleteReviewTarget;
    if(target){
      const latest=ready?rows.tasks.find(row=>row.id===target.id):null;
      if(boardState?.status==='unavailable'||ready&&(!latest||latest.revision!==target.revision||latest.title!==target.title||!mayRequestTaskDelete(latest))){
        editor.deleteReviewFailure=boardState?.status==='unavailable'?'unavailable':'conflict';
        taskDeletionDialog.cancel();
      }else taskDeletionDialog.sync(snapshot,Boolean(ready&&sameScope(editor.scope,snapshot)));
    }else taskDeletionDialog.cancel();
  }
  function openTaskActivity(taskId,kind,itemId,done,thread=null){
    const rows=boardState?.data;
    if(!writableScope()||!snapshot.canWriteShared||editor||!sameScope(rows,snapshot))return;
    const row=rows.tasks.find(item=>item.id===taskId);
    if(!statusTransitionReady(row))return;
    const checklist=kind==='checklist-set',reply=kind==='comment-reply',edit=kind==='comment-edit',remove=kind==='comment-delete',react=kind==='comment-reaction-set',add=kind==='comment-add';
    if(!checklist&&!reply&&!edit&&!remove&&!react&&!add)return;
    const pageValid=validTaskCommentThreadV1(thread,{taskKey:row.id,expectedRevision:row.revision,offset:thread?.offset},snapshot);
    const parent=pageValid?thread.comments.find(comment=>comment.id===itemId):null,interaction=parent?.interaction;
    const item=checklist&&validTaskCollectionsV1(row.collections)?row.collections.checklist.find(value=>value.id===itemId):null;
    if(checklist&&(!item||typeof done!=='boolean'||item.done===done))return;
    if(!checklist&&!validTaskCommentPreviewV1(row.commentPreview))return;
    if((add||reply)&&!row.commentPreview.canAppend)return;
    if(reply&&(!parent||!thread.canAppend||interaction?.deleted))return;
    if(edit&&!interaction?.canEdit||remove&&!interaction?.canDelete)return;
    if(react&&(!interaction?.canReact||!interaction.reactions.some(value=>value.reaction===done?.reaction&&value.mine!==done.enabled&&typeof done.enabled==='boolean')))return;
    editor={scope:snapshot,type:'task-activity',route:'task-edit',id:row.id,revision:row.revision,state:'editing',pending:null,activityKind:kind,itemId,done,...(pageValid?{thread:structuredClone(thread)}:{})};
    ui.formalEditText.maxLength=512;ui.formalEditText.value=row.title;
    ui.formalEditHeading.textContent=checklist?'チェックリスト：'+item.text+' → '+(done?'完了':'未完了'):reply?'返信：'+parent.author+' / '+parent.text.slice(0,60):edit?'コメントを編集':remove?'コメントを削除しますか？（本文を非表示にします）':react?'リアクションを更新':'コメント・作業メモを追加';
    ui.formalEditTextLabel.textContent='対象タスク';ui.formalEditDetailLabel.textContent='コメント本文';
    ui.formalEditDetail.maxLength=2000;ui.formalEditDetail.value=edit?parent.text:'';ui.formalTaskCommentType.value=reply||edit?parent.type:taskCommentTypesV1[0];
    ui.formalEditTaskState.value='';ui.formalEditCompleted.checked=false;ui.formalEditStatus.textContent=remove?'対象：'+parent.text.slice(0,120)+'。返信関係と監査記録は保持されます。':'';
    renderEditor();if(checklist||react)void saveEditor();else if(remove)ui.formalEditCancel.focus();else ui.formalEditDetail.focus();
  }
  function openTaskBulk(){
    const rows=boardState?.data;
    if(enableTaskBulk!==true||!writableScope()||editor||!snapshot.canWriteShared||!sameScope(rows,snapshot)||rows.taskCreationDetailsAvailable!==true)return;
    const bulkRows=activeTaskRows(rows).filter(statusTransitionReady).map(row=>Object.freeze({taskKey:row.id,expectedRevision:row.revision,expectedStatus:currentTaskStatus(row),title:row.title}));
    if(!bulkRows.length)return;
    editor={scope:snapshot,type:'task-bulk',route:'task-lifecycle',id:null,bulkRows:Object.freeze(bulkRows),bulkIds:new Set(),bulkStatus:'完了',state:'editing',pending:null};
    ui.formalEditHeading.textContent='通常タスクの一括変更';
    ui.formalEditText.value='';ui.formalEditDetail.value='';
    ui.formalEditStatus.textContent='対象と変更先を選択してください。現在と同じ状態のタスクは変更しません。';
    renderEditor();ui.formalTaskBulkStatus.focus();
  }
  function openTaskDuplicate(){
    const rows=boardState?.data,row=rows?.tasks.find(item=>item.id===ui.formalTaskSelect.value);
    if(enableTaskDuplicate!==true||!writableScope()||editor||!snapshot.canWriteShared||!sameScope(rows,snapshot)||rows.taskCreationDetailsAvailable!==true||rows.tasks.length>=500||!taskDuplicateValuesV1(row))return;
    editor={scope:snapshot,type:'task-duplicate',route:'task-lifecycle',id:null,source:Object.freeze({taskKey:row.id,expectedRevision:row.revision}),state:'editing',pending:null};
    ui.formalEditHeading.textContent='通常タスクを複製';
    ui.formalEditTextLabel.textContent='元のタスク';ui.formalEditText.value=row.title;ui.formalEditDetail.value='';
    ui.formalEditStatus.textContent='担当者・期限・タグなどをコピーします。完了状態、コメント、履歴、関連付けは引き継ぎません。';
    renderEditor();ui.formalEditSave.focus();
  }
  function openRecurringEditor(){
    const rows=boardState?.data,row=rows?.tasks.find(item=>item.id===ui.formalTaskSelect.value);
    if(!writableScope()||editor||!sameScope(rows,snapshot)||!recurrenceAvailable(rows)||!validRecurringTaskEditorHintV1(row?.recurrenceEditor))return;
    const hint=structuredClone(row.recurrenceEditor);
    editor={scope:snapshot,type:'task-recurring',route:'task-lifecycle',id:row.id,revision:row.revision,hint,recurringMode:'status',deleteScope:hint.deleteScopes[0]??'',state:'editing',pending:null,reviewed:null,originalState:hint.status,statusRow:recurringTaskEditorStatusRowV1(row),statusDraft:hint.status};
    recurrenceFields.fill(hint.repeat);
    ui.formalEditHeading.textContent='繰り返しタスクの操作';ui.formalEditTextLabel.textContent='件名';ui.formalEditDetailLabel.textContent='完了メモ';
    ui.formalEditText.value=row.title;ui.formalEditDetail.value='';ui.formalEditDetail.maxLength=2000;ui.formalEditStatus.textContent='';
    renderEditor();ui.formalTaskRecurringMode.focus();
  }
  async function openEditor(type,id=null,templateId=null,promotionId=null,followupId=null){
    const rows=boardState?.data;
    const shared=type!=='todo',statusEdit=type==='task-status';
    if(!['task','task-status','todo'].includes(type)||!writableScope()||!sameScope(rows,snapshot)||editor||(shared&&!snapshot.canWriteShared))return;
    const followupRow=followupId===null?null:rows.tasks.find(item=>item.id===followupId);
    if(followupId!==null&&(type!=='task'||id!==null||templateId!==null||promotionId!==null||!followupCurrent({id:followupId,revision:followupRow?.revision},rows)||rows.tasks.length>=500))return;
    const followupDraft=followupRow?taskFollowupDraftV1(followupRow,snapshot.displayName):null;
    const promotionRow=promotionId===null?null:rows.todos.find(item=>item.id===promotionId);
    if(promotionId!==null&&(type!=='task'||id!==null||templateId!==null||!todoPromotionAvailable(rows)||!validTodoPromotionSourceV1(promotionRow)))return;
    let templateDraft=null;
    if(templateId!==null){
      if(enableTaskTemplates!==true||type!=='task'||id!==null||rows.taskCreationDetailsAvailable!==true||!validTaskTemplatesV1(rows.taskTemplates))return;
      templateDraft=taskTemplateDraftV1(rows.taskTemplates.templates.find(t=>t.id===templateId),snapshot.displayName);
      if(!templateDraft)return;
    }
    const row=id===null?null:(shared?activeTaskRows(rows):rows.todos).find(item=>item.id===id);
    if((id!==null&&!row)||(statusEdit&&!statusTransitionReady(row))||type==='task'&&recurrenceAvailable(rows)&&validRecurringTaskEditorHintV1(row?.recurrenceEditor))return;
    const route=statusEdit||(type==='task'&&!row)?'task-lifecycle':shared?'task-edit':'todo-write';
    editor={scope:snapshot,type,route,id,revision:row?.revision,state:'editing',pending:null,originalState:statusEdit?currentTaskStatus(row):undefined,statusRow:statusEdit?Object.freeze({...row}):null,statusDraft:statusEdit?currentTaskStatus(row):'',mayRequestDelete:statusEdit&&typeof reviewTaskDeletion==='function'&&mayRequestTaskDelete(row)};
    ui.formalEditText.maxLength=shared?120:100;ui.formalEditDetail.maxLength=shared?2000:1000;
    ui.formalEditHeading.textContent=statusEdit?'共有タスクの状態を変更':shared?(row?'共有タスクを編集':'共有タスクを作成'):row?'個人ToDoを編集':'個人ToDoを追加';
    ui.formalEditTextLabel.textContent=shared?'件名':'ToDo';ui.formalEditDetailLabel.textContent=statusEdit?'完了メモ':shared?'本文':'メモ';
    ui.formalEditText.value=row?(shared?row.title:row.text):'';
    ui.formalEditDetail.value=statusEdit?'':row?(shared?row.description:row.memo):'';
    ui.formalEditTaskState.value='';
    ui.formalEditCompleted.checked=Boolean(row?.completed);ui.formalEditStatus.textContent='';
    if(type==='task'&&!row&&rows.taskCreationDetailsAvailable===true){
      if(rows.tasks.length>=500){clearEditor();return;}
      editor.type='task-create-detailed';editor.state='loading-options';editor.recurrenceAllowed=!promotionRow&&!followupRow&&recurrenceAvailable(rows);
      if(followupRow){editor.followupSource=Object.freeze({id:followupRow.id,revision:followupRow.revision});ui.formalEditHeading.textContent='フォローアップタスクを作成';}
      if(promotionRow){
        editor.promotionSource=Object.freeze({id:promotionRow.id,revision:promotionRow.revision});
        ui.formalEditHeading.textContent='ToDoから共有タスクを作成';
      }
      if(editor.recurrenceAllowed)recurrenceFields.fill();
      taskFields.fill(followupDraft??templateDraft??{title:promotionRow?.text??'',description:promotionRow?.memo??'',assignee:snapshot.displayName,category:'その他',status:'未着手',priority:'中',dueDate:'',dueTime:'',requester:'',tags:[],checklist:[],pinned:false,recurrence:'none'},{standalone:true});
      return loadTaskCreationOptions(editor);
    }
    if(type==='task'&&row&&validTaskDetailFieldsV1(row.details)){
      const entry=editor,generation=snapshot;
      entry.detailRow=Object.freeze({...row,details:Object.freeze({...row.details}),...(Object.hasOwn(row,'collections')?{collections:snapshotTaskCollectionDraftV1(row.collections)}:{})});
      entry.state='loading-options';taskDetailFields.fill(row.details,row.collections,enableTaskStartEdit===true?(rows.taskStarts.find(item=>item.id===row.id)?.date??''):undefined);
      ui.formalEditStatus.textContent='担当者・分類を確認しています…';renderEditor();
      const current=()=>currentScopeForEditor(entry,generation)&&entry.state==='loading-options'&&boardState.data.tasks.some(item=>item.id===entry.id&&item.revision===entry.revision&&validTaskDetailFieldsV1(item.details));
      let result;try{result=typeof readScheduleOptions==='function'?await readScheduleOptions(generation,current):null;}catch{result=null;}
      if(disposed||editor!==entry)return;
      const loaded=current()&&result?.status==='ok'&&taskDetailFields.setOptions(result.options);
      entry.state='editing';
      ui.formalEditStatus.textContent=loaded?'':'担当者・分類を確認できません。閉じて再度開いてください。';
      renderEditor();
      if(loaded&&editor===entry&&entry.state==='editing')ui.formalEditText.focus();
      if(result?.status==='forbidden'||result?.status==='unauthenticated')void session.refresh({force:true});
      return;
    }
    renderEditor();(statusEdit?ui.formalEditTaskState:ui.formalEditText).focus();
  }
  async function openKnowledge(){
    const rows=boardState?.data,row=rows?.tasks.find(item=>item.id===ui.formalTaskSelect.value);
    if(!writableScope()||editor||!snapshot.canWriteShared||!sameScope(rows,snapshot)||rows.knowledgePreviewAvailable!==true||!mayRequestTaskDelete(row)||typeof readKnowledgeDetail!=='function'||typeof writeKnowledge!=='function')return;
    const generation=snapshot,entry={scope:generation,type:'knowledge',route:'knowledge-write',id:row.id,revision:row.revision,state:'loading-options',detail:null,draft:null,pending:null};
    editor=entry;ui.formalEditHeading.textContent='ナレッジ';ui.formalEditStatus.textContent='関連ナレッジを確認しています…';renderEditor();
    const current=()=>currentScopeForEditor(entry,generation)&&entry.state==='loading-options'&&boardState.data.knowledgePreviewAvailable===true&&boardState.data.tasks.some(item=>item.id===row.id&&item.revision===row.revision);
    let result;try{result=await readKnowledgeDetail(generation,{taskKey:row.id,expectedTaskRevision:row.revision},current);}catch{result=null;}
    if(disposed||editor!==entry)return;
    if(!current()||result?.status!=='ok'){
      clearEditor();ui.formalEditStatus.textContent=result?.status==='conflict'?'関連ナレッジを安全に確認できません。最新の内容をご確認ください。':'ナレッジを取得できませんでした。再確認してください。';
      if(['forbidden','unauthenticated'].includes(result?.status))void session.refresh({force:true});
      else if(snapshot.status==='bound')void loadBoard();
      return;
    }
    entry.detail=result.detail;entry.draft=knowledgeEditorDraft(result.detail);entry.state=result.detail.actions.length?'editing':'conflict';
    ui.formalEditHeading.textContent=result.detail.knowledge?'ナレッジを編集':'タスクをナレッジ化';
    ui.formalEditStatus.textContent=entry.state==='conflict'?'現在はナレッジを作成できません。':result.detail.knowledge&&!result.detail.actions.includes('edit')?'履歴上限に達しています。ナレッジ化の解除のみ可能です。':'';
    renderEditor();if(result.detail.actions.some(action=>action==='create'||action==='edit'))knowledgeFields.focus();else ui.formalEditCancel.focus();
  }
  async function saveKnowledgeEditor(entry,remove){
    if(!snapshot.canWriteShared||boardState?.data?.knowledgePreviewAvailable!==true||!entry.detail)return;
    const retrying=entry.state==='uncertain',attemptScope=snapshot;
    const current=()=>currentScopeForEditor(entry,attemptScope)&&snapshot.canWriteShared&&boardState.data.knowledgePreviewAvailable===true;
    if(!retrying){
      if(boardState.data.tasks.find(row=>row.id===entry.id)?.revision!==entry.detail.taskRevision){
        entry.state='conflict';ui.formalEditStatus.textContent='関連タスクが更新されました。閉じて最新の内容をご確認ください。';renderEditor();return;
      }
      const kind=remove?'unlink':entry.detail.knowledge?'edit':'create';
      if(!entry.detail.actions.includes(kind))return;
      if(!remove&&!ui.formalEditForm.reportValidity())return;
      entry.draft=knowledgeFields.read();
      if(remove&&!window.confirm('ナレッジ化を解除しますか？ ナレッジ本体は削除され、元のタスクは保持されます。')){ui.formalEditStatus.textContent='解除を取り消しました。変更していません。';return;}
      if(!current())return;
      let requestId;try{requestId=makeRequestId();}catch{ui.formalEditStatus.textContent='操作IDを発行できません。';return;}
      const prepared=prepareKnowledgeSubmission(entry.detail,kind,requestId,entry.draft);
      if(prepared.status!=='ready'){ui.formalEditStatus.textContent=prepared.status==='unchanged'?'変更内容がありません。':'入力内容をご確認ください。';return;}
      entry.pending=prepared.intent;
    }
    if(!entry.pending||!current())return;
    const unlinking=entry.pending.kind==='unlink';
    entry.state='saving';ui.formalEditStatus.textContent=unlinking?'ナレッジ化を解除しています…':'ナレッジを保存しています…';renderEditor();
    let result;try{result=await writeKnowledge(attemptScope,entry.pending,current);}catch{result=null;}
    if(disposed||editor!==entry)return;
    let outcome=await knowledgeEditorOutcome(attemptScope,entry.pending,current()?result:null,retrying);
    if(disposed||editor!==entry)return;
    if(!current())outcome='uncertain';
    if(outcome==='confirmed'){
      clearEditor();ui.formalEditStatus.textContent=unlinking?'ナレッジ化の解除を確認しました。':'ナレッジの保存を確認しました。';void loadBoard();return;
    }
    if(outcome==='authority-lost'){clearEditor();void session.refresh({force:true});return;}
    if(outcome==='conflict'){
      entry.pending=null;entry.state='conflict';ui.formalEditStatus.textContent='更新が競合しました。閉じて最新のナレッジをご確認ください。';void loadBoard();
    }else if(outcome==='invalid'){
      entry.pending=null;entry.state='editing';ui.formalEditStatus.textContent='入力内容をご確認ください。';
    }else{
      entry.state='uncertain';ui.formalEditStatus.textContent=unlinking?'解除結果は未確認です。同じ操作IDで再試行してください。':'保存結果は未確認です。同じ操作IDで再試行してください。';
    }
    renderEditor();
  }
  async function openSchedule(id=null,batchCopy=false,seed=null){
    const rows=boardState?.data;
    if(!writableScope()||!snapshot.canWriteShared||!sameScope(rows,snapshot)||editor)return;
    const row=id===null?null:rows.schedules.find(item=>item.id===id);
    const draft=row?scheduleEditorDraft(row):null;
    if(id!==null&&!draft||id===null&&rows.schedules.length>=500||batchCopy&&(enableScheduleBatch!==true||!draft||rows.schedules.length>=500))return;
    // Date/time presentation supplies only an unsaved draft; the existing
    // editor and server review retain all authority and overlap checks.
    if(seed!==null){
      if(id!==null||batchCopy||!exact(seed,['startLocal','endLocal']))return;
      const startAt=scheduleJapanInputToUtc(seed.startLocal),endAt=scheduleJapanInputToUtc(seed.endLocal);
      if(!startAt||!endAt||startAt>=endAt)return;
    }
    if(id!==null)scheduleSelection=id;
    editor={scope:snapshot,type:'schedule',route:'schedule-write',id,revision:draft?.revision,state:'editing',pending:null,batchCopy,originalSchedule:draft?Object.freeze({...draft}):null,mayRequestDelete:!batchCopy&&typeof reviewScheduleDeletion==='function'&&mayRequestScheduleDelete(row)};
    if(enableScheduleBatch===true)ui.formalScheduleBatchDates.value=batchCopy?new Date(Date.parse(draft.startLocal.slice(0,10))+86400000).toISOString().slice(0,10):'';
    ui.formalEditText.maxLength=80;ui.formalEditDetail.maxLength=1000;
    ui.formalEditHeading.textContent=batchCopy?'共有予定を複製':id===null?'共有予定を作成':'共有予定を編集';
    ui.formalEditTextLabel.textContent='件名';ui.formalEditDetailLabel.textContent='メモ';
    scheduleFields.fill(draft??{title:'',startLocal:seed?.startLocal??'',endLocal:seed?.endLocal??'',location:'',memo:'',assignee:snapshot.displayName,category:'その他'});
    scheduleFields.setTasks(rows.tasks);
    const entry=editor,generation=snapshot;
    entry.state='loading-options';ui.formalEditStatus.textContent='担当者・分類を確認しています…';renderEditor();
    const current=()=>!disposed&&editor===entry&&entry.state==='loading-options'&&snapshot===generation&&sameScope(boardState?.data,snapshot);
    let result;
    try{result=typeof readScheduleOptions==='function'?await readScheduleOptions(generation,current):null;}catch{result=null;}
    if(disposed||editor!==entry)return;
    const loaded=current()&&result?.status==='ok'&&scheduleFields.setOptions(result.options);
    entry.state='editing';
    ui.formalEditStatus.textContent=loaded?'':'選択肢を確認できないため、現在の担当者・分類を使用します。';
    renderEditor();
    if(snapshot.status==='bound')ui.formalEditText.focus();
    if(result?.status==='forbidden'||result?.status==='unauthenticated')void session.refresh({force:true});
  }
  async function openScheduleTask(id){
    const rows=boardState?.data;
    if(!writableScope()||!snapshot.canWriteShared||!sameScope(rows,snapshot)||editor||rows.tasks.length>=500)return;
    const seed=scheduleTaskCreationSeed(rows.schedules.find(row=>row.id===id));
    if(!seed)return;
    scheduleSelection=id;
    editor={scope:snapshot,type:'schedule-task-create',route:'task-lifecycle',id:null,source:seed.source,state:'loading-options',pending:null};
    ui.formalEditText.maxLength=120;ui.formalEditDetail.maxLength=2000;
    ui.formalEditHeading.textContent='予定から共有タスクを作成';
    ui.formalEditTextLabel.textContent='件名';ui.formalEditDetailLabel.textContent='本文';
    taskFields.fill(seed.draft);
    return loadTaskCreationOptions(editor);
  }
  async function loadTaskCreationOptions(entry){
    const generation=snapshot;
    ui.formalEditStatus.textContent='担当者・分類を確認しています…';renderEditor();
    const current=()=>!disposed&&editor===entry&&entry.state==='loading-options'&&snapshot===generation&&sameScope(boardState?.data,snapshot)&&(entry.type!=='task-create-detailed'||boardState.data.taskCreationDetailsAvailable===true)&&(!entry.promotionSource||todoPromotionCurrent(entry.promotionSource,boardState.data))&&(!entry.followupSource||followupCurrent(entry.followupSource,boardState.data));
    let result;
    try{result=typeof readScheduleOptions==='function'?await readScheduleOptions(generation,current):null;}catch{result=null;}
    if(disposed||editor!==entry)return;
    const loaded=current()&&result?.status==='ok'&&taskFields.setOptions(result.options);
    entry.state='editing';
    ui.formalEditStatus.textContent=loaded?(entry.promotionSource?'入力内容は共有タスクになります。保存すると元の個人ToDoは完了します。':entry.followupSource?'保存すると元タスクと新しいタスクが双方向で関連付けられます。元タスクの状態は変更しません。':''):'担当者・分類または元のデータを確認できません。閉じて再度開いてください。';
    renderEditor();
    if(loaded&&editor===entry&&snapshot.status==='bound')ui.formalEditText.focus();
    if(result?.status==='forbidden'||result?.status==='unauthenticated')void session.refresh({force:true});
  }
  function attachRichTextEditor(entry,format){
    const listeners=new AbortController(),view=stickyRich.attach(ui.formalEditDetail,{format});
    richEditor={view,toolbar:view.surface.previousElementSibling,listeners};
    view.surface.addEventListener('compositionstart',()=>{entry.composing=true;},{signal:listeners.signal});
    view.surface.addEventListener('compositionend',()=>{entry.composing=false;},{signal:listeners.signal});
    renderEditor();view.focusSelection({start:0,end:0,backward:false});
  }
  function openTaskTemplate(id=null){
    const rows=boardState?.data;
    if(enableTaskTemplates!==true||!writableScope()||editor||snapshot.role!=='admin'||!snapshot.canWriteShared||!sameScope(rows,snapshot)||!validTaskTemplatesV1(rows.taskTemplates))return;
    const row=id===null?null:rows.taskTemplates.templates.find(t=>t.id===id);
    if(id===null?rows.taskTemplates.templates.length>=500:!row)return;
    const values=row??{name:'',title:'',priority:'中',category:'',tags:'',description:'',checklist:''};
    editor={scope:snapshot,type:'task-template',route:'template-write',id,revision:rows.taskTemplates.revision,state:'editing',pending:null,originalTitle:row?.name};
    ui.formalEditHeading.textContent=id===null?'テンプレートを作成':'テンプレートを編集';
    ui.formalEditTextLabel.textContent='タスクの件名';ui.formalEditText.maxLength=80;ui.formalEditText.value=values.title;
    ui.formalEditDetailLabel.textContent='本文';ui.formalEditDetail.maxLength=2000;ui.formalEditDetail.value=values.description;
    ui.formalTemplateName.value=values.name;ui.formalTemplateCategory.value=values.category;ui.formalTemplatePriority.value=values.priority;ui.formalTemplateTags.value=values.tags;ui.formalTemplateChecklist.value=values.checklist;
    ui.formalEditStatus.textContent='';renderEditor();ui.formalTemplateName.focus();
  }
  function openBoardConfig(){
    const rows=boardState?.data;
    if(enableBoardConfig!==true||!writableScope()||editor||snapshot.role!=='admin'||!snapshot.canWriteShared||!sameScope(rows,snapshot)||!validBoardConfigV1(rows.boardConfig))return;
    editor={scope:snapshot,type:'board-config',route:'config-write',id:null,revision:rows.boardConfig.revision,state:'editing',pending:null};
    ui.formalEditHeading.textContent='担当者・分類の設定';
    ui.formalEditText.value='';ui.formalEditDetail.value='';ui.formalEditStatus.textContent='';
    ui.formalConfigAction.value='add-user';ui.formalConfigName.value='';ui.formalConfigNewName.value='';ui.formalConfigColor.value='#7c5cff';ui.formalConfigDirection.value='up';
    renderEditor();ui.formalConfigAction.focus();
  }
  function openMemo(id=null){
    const rows=boardState?.data;
    if(enableBusinessMemo!==true||!writableScope()||editor||!snapshot.canWriteShared||!sameScope(rows,snapshot)||rows.businessMemoWriteAvailable!==true||!stickyCodec||!stickyRich)return;
    const row=id===null?null:rows.businessMemos.find(item=>item.id===id);
    if(id===null?rows.businessMemos.length>=500:!validBusinessMemoProjectionV1(row))return;
    const values=row?.values??{title:'',body:'',category:memoCategoriesV1[0],tags:[],paperColor:'ivory',pinned:false,bodyFormat:null};
    editor={scope:snapshot,type:'business-memo',route:'memo-write',id,revision:row?.revision,state:'editing',pending:null,originalTitle:row?.title,composing:false};
    ui.formalEditHeading.textContent=id===null?'業務メモを作成':'業務メモを編集';
    ui.formalEditTextLabel.textContent='件名';ui.formalEditText.maxLength=80;ui.formalEditText.value=values.title;
    ui.formalEditDetailLabel.textContent='本文';ui.formalEditDetail.maxLength=6000;ui.formalEditDetail.value=values.body;
    ui.formalMemoCategory.value=values.category;ui.formalMemoTags.value=values.tags.join('、');ui.formalMemoColor.value=values.paperColor;ui.formalMemoPinned.checked=values.pinned;
    ui.formalEditStatus.textContent='';renderEditor();attachRichTextEditor(editor,values.bodyFormat);
    ui.formalEditText.focus();
  }
  function openSticky(type,id=null,direction=null){
    const rows=boardState?.data;
    if(!writableScope()||!sameScope(rows,snapshot)||editor||!stickyCodec||!stickyRich||!['sticky-create','sticky-content','sticky-appearance','sticky-layout','sticky-move'].includes(type))return;
    const row=id===null?null:rows.stickyNotes.find(item=>item.id===id);
    if(type==='sticky-create'?id!==null||rows.stickyNotes.length>=200:!editableSticky(row))return;
    if(type==='sticky-move'&&!stickyDirections(row).includes(direction))return;
    const metadata=row?.editor;
    if(id!==null)stickySelection=id;
    editor={scope:snapshot,type,route:'sticky-write',id,state:'editing',pending:null,revisions:metadata?Object.freeze({...metadata.revisions}):null,
      layout:metadata?Object.freeze({...metadata.layout}):null,direction,composing:false};
    ui.formalEditHeading.textContent=type==='sticky-create'?'個人付箋を作成':type==='sticky-content'?'個人付箋の本文を編集':type==='sticky-layout'?'個人付箋の配置を変更':type==='sticky-move'?'個人付箋の表示順を変更':'個人付箋の色を変更';
    ui.formalEditText.value='';ui.formalEditDetailLabel.textContent='本文';ui.formalEditDetail.maxLength=2000;ui.formalEditDetail.value=type==='sticky-content'?(row?.text??''):'';
    for(const [key,[field]] of Object.entries(stickyLayoutInputs))ui[field].value=type==='sticky-layout'?String(metadata.layout[key]):key==='page'?'1':'';
    ui.formalStickyColor.value=metadata?.color??'lemon';ui.formalEditStatus.textContent='';renderEditor();
    if(type==='sticky-move'){void saveEditor();return;}
    if(type==='sticky-content'){
      attachRichTextEditor(editor,stickyCodec.envelope(row.text,metadata.formatRuns));return;
    }
    (type==='sticky-create'?ui.formalStickyPage:type==='sticky-appearance'?ui.formalStickyColor:ui.formalStickyX).focus();
  }
  function stickyLayoutChanges(entry){
    const values={};
    for(const [key,[id,min,max]] of Object.entries(stickyLayoutInputs)){
      const input=ui[id],value=Number(input.value);
      if(input.value.trim()===''||!bounded(value,min,max))return null;
      if(value!==entry.layout[key])values[key]=value;
    }
    return Object.keys(values).length?Object.freeze(values):null;
  }
  function openTodoReorder(direction,placement=null){
    const rows=boardState?.data;
    if(!writableScope()||!sameScope(rows,snapshot)||editor)return;
    const id=placement?placement.id:ui.formalTodoSelect.value,segment=segmentFor(rows,id);
    if(!segment)return;
    const items=segment.items,index=items.findIndex(row=>row.id===id);
    let move;
    if(placement){
      if(!canDragTodo(id)||placement.board!==boardState||placement.scope!==snapshot||typeof placement.after!=='boolean')return;
      const target=items.findIndex(row=>row.id===placement.targetId);
      if(target<0||target===index)return;
      const destination=target-(index<target?1:0)+(placement.after?1:0);
      if(destination===index)return;
      move={targetId:placement.targetId,after:placement.after};
    }else{
      if(!['up','down'].includes(direction))return;
      const neighbor=index+(direction==='up'?-1:1);
      if(neighbor<0||neighbor>=items.length)return;
      move={direction};
    }
    const row=items[index],baseline=Object.freeze(items.map(item=>Object.freeze([item.id,item.revision])));
    clearTodoDrag();todoSelection=id;
    editor={scope:snapshot,type:'todo-reorder',route:'todo-write',id,revision:row.revision,state:'editing',pending:null,move:Object.freeze({...move,...segment.extra}),baseline};
    ui.formalEditHeading.textContent='個人ToDoの並べ替え';ui.formalEditTextLabel.textContent='ToDo';ui.formalEditText.value=row.text;
    ui.formalEditDetail.value='';ui.formalEditTaskState.value='';ui.formalEditCompleted.checked=false;ui.formalEditStatus.textContent='';
    renderEditor();void saveEditor();
  }
  const currentScopeForEditor=(entry,generation)=>!disposed&&editor===entry&&snapshot===generation&&sameScope(boardState?.data,snapshot);
  // Review and confirmation stay in the existing editor/account lifecycle.
  // The exact reviewed object is retained only in memory for the transport.
  function recurringFence(entry){return !disposed&&editor===entry&&snapshot===entry.attemptScope&&snapshot.status==='bound'&&sameScope(entry.scope,snapshot)&&sameScope(boardState?.data,snapshot)&&recurrenceAvailable(boardState.data);}
  async function saveRecurringEditor(entry,remove){
    if(remove||!writableScope()||!sameScope(entry.scope,snapshot)||!sameScope(boardState?.data,snapshot)||!recurrenceAvailable(boardState.data)||!['editing','reviewed','uncertain'].includes(entry.state))return;
    const retrying=entry.state==='uncertain';
    if(entry.state==='editing'){
      if(!recurringTarget(entry,boardState.data))return;
      let requestId;try{requestId=makeRequestId();}catch{requestId=null;}
      const base={requestId,taskKey:entry.id,expectedRevision:entry.revision};
      if(entry.recurringMode==='status'){
        if(!validStatusSelection(entry)||!ui.formalEditForm.reportValidity())return;
        const status=ui.formalEditTaskState.value,intent={kind:'recurring-status',...base,status,completedMemo:status==='完了'?ui.formalEditDetail.value:''};
        if(!validRecurringTaskStatusIntentV1(intent)){ui.formalEditStatus.textContent='状態・完了メモをご確認ください。';return;}
        entry.pending=Object.freeze(intent);
      }else{
        const deletion=entry.recurringMode==='delete';
        if(deletion?!entry.hint.deleteScopes.includes(entry.deleteScope):entry.recurringMode!=='rule'||!entry.hint.canEditRule)return;
        const intent=deletion?{kind:'recurring-delete',...base,scope:entry.deleteScope}:{kind:'recurring-rule-update',...base,repeat:recurrenceFields.read()};
        if(!validRecurringScopeIntentV1(intent)){ui.formalEditStatus.textContent='削除範囲または繰り返し条件をご確認ください。';return;}
        entry.attemptScope=snapshot;const generation=snapshot,reviewBoard=boardState;
        entry.state='reviewing';ui.formalEditStatus.textContent='変更対象と次回生成日を確認しています…';renderEditor();
        let result;try{result=await reviewRecurringScope(generation,intent,()=>recurringFence(entry));}catch{result=null;}
        if(disposed||editor!==entry)return;
        const command=result?.status==='ok'?prepareRecurringScopeWriteV1(intent,result.review):null;
        if(!command||!recurringFence(entry)||boardState!==reviewBoard){
          entry.state='editing';entry.reviewed=null;entry.pending=null;ui.formalEditStatus.textContent='変更を安全に確認できません。保存・削除は行っていません。最新の内容をご確認ください。';
          if(['forbidden','unauthenticated'].includes(result?.status))void session.refresh({force:true});
          renderEditor();return;
        }
        entry.reviewed=result.review;entry.pending=Object.freeze(command);entry.reviewedBoard=reviewBoard;entry.state='reviewed';
        ui.formalEditStatus.textContent='対象をご確認のうえ、確定ボタンを押してください。';renderEditor();return;
      }
    }else if(entry.state==='reviewed'&&(!recurringFence(entry)||entry.reviewedBoard!==boardState||!recurringTarget(entry,boardState.data)))return;
    if(!entry.pending)return;
    // Explicit retry may use a fresh same-account generation but never a new
    // request ID or altered review. The transport independently checks user identity.
    entry.attemptScope=snapshot;const attemptScope=snapshot,command=entry.pending;
    entry.state='saving';ui.formalEditStatus.textContent=command.kind==='recurring-delete'?'削除しています…':'保存しています…';renderEditor();
    let result;try{result=entry.reviewed?await writeReviewedRecurringScope(attemptScope,entry.reviewed,()=>recurringFence(entry)):await writeBoard(attemptScope,'task-lifecycle',command,()=>recurringFence(entry));}catch{result=null;}
    if(disposed||editor!==entry)return;
    if(!recurringFence(entry)||snapshot!==attemptScope)result=null;
    if(result&&exact(result,['status','taskKey','revision'])&&['applied','already-applied'].includes(result.status)&&result.taskKey===entry.id&&result.revision===entry.revision+1){
      clearEditor();ui.formalEditStatus.textContent=command.kind==='recurring-delete'?'削除を確認しました。':'保存を確認しました。';void loadBoard();return;
    }
    if(!retrying&&['conflict','invalid-request'].includes(result?.status)){
      entry.state='conflict';entry.pending=null;entry.reviewed=null;ui.formalEditStatus.textContent='更新内容が競合したか、現在の系列では実行できません。閉じて最新の内容から確認してください。';void loadBoard();
    }else{
      entry.state='uncertain';ui.formalEditStatus.textContent='結果は未確認です。同じ操作IDで再試行するか、一覧を確認してください。';
      if(['forbidden','unauthenticated'].includes(result?.status))void session.refresh({force:true});
    }
    renderEditor();
  }
  function openTaskArchive(id,restore=false){
    const rows=boardState?.data,row=rows?.tasks?.find(item=>item.id===id),info=archiveEntry(rows,id);
    if(!writableScope()||editor||!sameScope(rows,snapshot)||!row)return;
    const entry={scope:snapshot,type:'task-archive-operation',route:'task-lifecycle',id,revision:row.revision,restore,expectedArchive:restore?info?.archive??null:null,state:'editing',pending:null};
    if(!archiveCurrent(entry,rows))return;
    editor=entry;
    ui.formalEditHeading.textContent=restore?'アーカイブから復元':'完了タスクをアーカイブ';
    ui.formalEditTextLabel.textContent='対象タスク';ui.formalEditText.value=row.title;ui.formalEditDetail.value='';
    ui.formalEditStatus.textContent=restore?'元のタスクを通常一覧に戻します。状態や履歴は変更しません。':'タスクを削除せず、通常一覧から保管場所へ分けます。履歴や関連情報は保持します。';
    renderEditor();ui.formalEditSave.focus();
  }
  async function saveTaskArchive(entry,remove){
    if(remove||!writableScope()||!sameScope(entry.scope,snapshot)||!sameScope(boardState?.data,snapshot)||!archiveReady(boardState.data)||!['editing','uncertain'].includes(entry.state))return;
    const retrying=entry.state==='uncertain';
    if(!retrying){
      if(!archiveCurrent(entry,boardState.data))return;
      let requestId;try{requestId=makeRequestId();}catch{return;}
      const command={kind:entry.restore?'task-restore':'task-archive',requestId,taskKey:entry.id,expectedRevision:entry.revision,expectedArchive:entry.expectedArchive};
      if(!validTaskArchiveIntentV1(command))return;
      entry.pending=Object.freeze(command);
    }
    const generation=snapshot,current=()=>!disposed&&editor===entry&&snapshot===generation&&sameScope(boardState?.data,generation)&&archiveReady(boardState.data);
    entry.state='saving';ui.formalEditStatus.textContent=entry.restore?'復元しています…':'アーカイブしています…';renderEditor();
    let result;try{result=await writeBoard(generation,'task-lifecycle',entry.pending,current);}catch{result=null;}
    if(disposed||editor!==entry)return;
    if(!current())result=null;
    if(taskArchiveAckV1(entry.pending,result)){
      const message=entry.restore?'復元を確認しました。':'アーカイブを確認しました。';
      clearEditor();ui.formalEditStatus.textContent=message;void loadBoard();return;
    }
    if(!retrying&&['conflict','invalid-request'].includes(result?.status)){
      entry.state='conflict';entry.pending=null;ui.formalEditStatus.textContent='状態が変更されたか、操作を安全に実行できません。閉じて最新の内容をご確認ください。';void loadBoard();
    }else{
      entry.state='uncertain';ui.formalEditStatus.textContent='操作結果は未確認です。同じ操作IDで再試行するか、一覧を確認してください。';
      if(['forbidden','unauthenticated'].includes(result?.status))void session.refresh({force:true});
    }
    renderEditor();
  }
  async function saveEditor(remove=false){
    const entry=editor;
    if(entry?.type==='task-merge-operation')return saveTaskMerge(entry,remove);
    if(entry?.type==='task-link-operation')return saveTaskLinkOperation(entry,remove);
    if(entry?.type==='personal-reminder')return savePersonalReminder(entry,remove);
    if(entry?.type==='task-archive-operation')return saveTaskArchive(entry,remove);
    if(entry?.type==='task-recurring')return saveRecurringEditor(entry,remove);
    if(!entry||!writableScope()||!sameScope(entry.scope,snapshot)||!sameScope(boardState?.data,snapshot)||!['editing','uncertain'].includes(entry.state))return;
    if(entry.type==='knowledge')return saveKnowledgeEditor(entry,remove);
    const bulkEdit=entry.type==='task-bulk',duplicateEdit=entry.type==='task-duplicate',detailedCreate=entry.type==='task-create-detailed',activityEdit=entry.type==='task-activity',inboxEdit=entry.type==='inbox-state',memoEdit=entry.type==='business-memo',configEdit=entry.type==='board-config',templateEdit=entry.type==='task-template';
    if(templateEdit&&(snapshot.role!=='admin'||!snapshot.canWriteShared||!validTaskTemplatesV1(boardState.data.taskTemplates)))return;
    if(configEdit&&(snapshot.role!=='admin'||!snapshot.canWriteShared||!validBoardConfigV1(boardState.data.boardConfig)))return;
    if(memoEdit&&(!snapshot.canWriteShared||boardState.data.businessMemoWriteAvailable!==true))return;
    if(inboxEdit&&!inboxTarget(entry,boardState.data))return;
    if(activityEdit&&(!snapshot.canWriteShared||!activityTarget(entry,boardState.data)))return;
    if((detailedCreate||duplicateEdit||bulkEdit)&&(!snapshot.canWriteShared||boardState.data.taskCreationDetailsAvailable!==true))return;
    const retrying=entry.state==='uncertain';let layoutChanges,stickyContent,scheduleValues,compositeValues,batchDates,memoValues,configChange,templateChange;
    if(!retrying){
      if(remove){
        if(templateEdit&&entry.id){
          const generation=snapshot,list=boardState.data.taskTemplates;
          if(list.revision!==entry.revision||!list.templates.some(t=>t.id===entry.id)||!window.confirm('「'+entry.originalTitle+'」を削除しますか？'+(list.templates.length===1?' 最後のテンプレートなので標準テンプレートを復元します。':''))||!currentScopeForEditor(entry,generation)||boardState.data.taskTemplates?.revision!==entry.revision)return;
          templateChange={action:'template-remove',templateId:entry.id};
        }
        else if(memoEdit&&entry.id){const generation=snapshot,latest=boardState.data.businessMemos.find(row=>row.id===entry.id);if(!validBusinessMemoProjectionV1(latest)||latest.revision!==entry.revision||!window.confirm('「'+entry.originalTitle+'」を削除しますか？')||!currentScopeForEditor(entry,generation)||boardState.data.businessMemos.find(row=>row.id===entry.id)?.revision!==entry.revision)return;}
        else if(entry.route==='sticky-write'&&entry.id&&entry.type!=='sticky-move'){if(!window.confirm('この付箋を削除しますか？'))return;}
        else if(entry.type==='todo'&&entry.id){if(!window.confirm('このToDoを削除しますか？'))return;}
        else if(entry.type==='task-status'&&entry.mayRequestDelete&&snapshot.canWriteShared){/* Consent follows the read-only task impact review. */}
        else if(entry.route==='schedule-write'&&entry.mayRequestDelete&&snapshot.canWriteShared){/* Consent follows the read-only server review. */}
        else return;
      }else if(templateEdit){
        const list=boardState.data.taskTemplates;
        if(list.revision!==entry.revision){entry.state='conflict';ui.formalEditStatus.textContent='テンプレートが更新されました。開き直してください。';renderEditor();return;}
        if(!ui.formalEditForm.reportValidity())return;
        const values={name:ui.formalTemplateName.value.normalize('NFKC').trim(),title:ui.formalEditText.value.normalize('NFKC').trim(),priority:ui.formalTemplatePriority.value,category:ui.formalTemplateCategory.value.normalize('NFKC').trim(),tags:ui.formalTemplateTags.value,description:ui.formalEditDetail.value,checklist:ui.formalTemplateChecklist.value};
        templateChange=entry.id?{action:'template-edit',templateId:entry.id,values}:{action:'template-add',values};
        if(!validTaskTemplateIntentV1({kind:'update',requestId:'check',expectedRevision:entry.revision,change:templateChange})){ui.formalEditStatus.textContent='名称・件名・分類・本文・タグ（20件まで）・チェックリスト（40件まで）をご確認ください。';return;}
        if(entry.id){const prior=list.templates.find(t=>t.id===entry.id);if(!prior)return;if(Object.keys(values).every(k=>prior[k]===values[k])){ui.formalEditStatus.textContent='変更内容がありません。';return;}}
      }else if(configEdit){
        const config=boardState.data.boardConfig;
        if(config.revision!==entry.revision){entry.state='conflict';ui.formalEditStatus.textContent='設定が更新されました。開き直してください。';renderEditor();return;}
        if(!ui.formalEditForm.reportValidity())return;
        const action=ui.formalConfigAction.value,users=action.endsWith('-user')||action==='user-color';
        const name=ui.formalConfigName.value.normalize('NFKC').trim();
        configChange={action,name:users?name.replace(/\s+/g,''):name,...(action==='rename-category'?{newName:ui.formalConfigNewName.value.normalize('NFKC').trim()}:{}),...(action==='add-user'||action==='user-color'?{color:ui.formalConfigColor.value.trim()}:{}),...(action.startsWith('move-')?{direction:ui.formalConfigDirection.value}:{})};
        if(!validBoardConfigIntentV1({kind:'update',requestId:'check',expectedRevision:entry.revision,change:configChange})){ui.formalEditStatus.textContent='操作・名称・色・移動方向をご確認ください。';return;}
        if(!action.startsWith('add-')&&!(users?config.users:config.categories).includes(configChange.name)){ui.formalEditStatus.textContent='登録済みの名称を指定してください。';return;}
        if(action.startsWith('remove-')||action==='rename-category'){
          const generation=snapshot,message=action==='remove-user'?'「'+configChange.name+'」を担当者一覧から外しますか？ 既存タスクの担当者とログイン権限は変更しません。':'「'+configChange.name+'」の分類を変更しますか？ 使用中の分類は変更されません。';
          if(!window.confirm(message)||!currentScopeForEditor(entry,generation)||boardState.data.boardConfig?.revision!==entry.revision)return;
        }
      }else if(memoEdit){
        if(entry.composing||!richEditor||!ui.formalEditForm.reportValidity())return;
        const latest=entry.id?boardState.data.businessMemos.find(row=>row.id===entry.id):null;
        if(entry.id&&(!validBusinessMemoProjectionV1(latest)||latest.revision!==entry.revision)){entry.state='conflict';ui.formalEditStatus.textContent='業務メモが更新されました。開き直してください。';renderEditor();return;}
        const body=richEditor.view.getText(),bodyFormat=stickyCodec.envelope(body,stickyCodec.read(body,richEditor.view.getFormat()));
        const values=prepareMemoEditorValuesV1({title:ui.formalEditText.value,body,bodyFormat,category:ui.formalMemoCategory.value,tags:ui.formalMemoTags.value.split(/[,、\n]/).map(tag=>tag.trim()).filter(Boolean),paperColor:ui.formalMemoColor.value,pinned:ui.formalMemoPinned.checked});
        if(!values){ui.formalEditStatus.textContent='件名・本文・分類・タグ（12件以内）・書式をご確認ください。';return;}
        if(latest&&equalMemoV1(latest.values,values)){ui.formalEditStatus.textContent='変更内容がありません。';return;}
        memoValues=JSON.parse(JSON.stringify(values));
      }else if(inboxEdit){
        if(inboxTarget(entry,boardState.data)?.row.revision!==entry.revision)return;
      }else if(activityEdit){
        if(!ui.formalEditForm.reportValidity())return;
      }else if(entry.type==='schedule-task-create'||detailedCreate){
        if(!snapshot.canWriteShared||!ui.formalEditForm.reportValidity())return;
        if(detailedCreate&&boardState.data.tasks.length>=500){ui.formalEditStatus.textContent='タスク件数の上限に達しています。';return;}
        compositeValues=taskFields.read();if(!compositeValues)return;
      }else if(entry.route==='schedule-write'){
        if(!snapshot.canWriteShared||!ui.formalEditForm.reportValidity())return;
        if(enableScheduleBatch===true&&(entry.batchCopy||entry.id===null&&ui.formalScheduleBatchDates.value.trim())){
          batchDates=parseScheduleBatchDatesV1(ui.formalScheduleBatchDates.value);
          if(!batchDates||boardState.data.schedules.length+batchDates.length>500){ui.formalEditStatus.textContent='日付をYYYY-MM-DD形式で入力してください。一度に200件まで、全体で500件までです。';return;}
        }
        if(!entry.batchCopy){
        scheduleValues=scheduleFields.read(boardState.data.tasks);
        if(!scheduleValues){ui.formalEditStatus.textContent='件名・日時・担当者・分類・場所・メモ・関連タスクをご確認ください。終了日時は開始日時より後にしてください。関連タスクが更新された場合は閉じて最新の内容を開き直してください。';return;}
        if(entry.originalSchedule&&Object.keys(scheduleValues).every(key=>scheduleValues[key]===entry.originalSchedule[key])){
          ui.formalEditStatus.textContent='変更内容がありません。';return;
        }
        if(batchDates&&!scheduleValues.assignment){ui.formalEditStatus.textContent='担当者・分類を選択してから一括登録してください。';return;}
        }
      }else if(entry.route==='sticky-write'){
        if(entry.type==='sticky-create'&&!bounded(Number(ui.formalStickyPage.value),1,5))return;
        if(entry.type==='sticky-appearance'&&!Object.hasOwn(stickyColors,ui.formalStickyColor.value))return;
        if(entry.type==='sticky-content'){
          if(entry.composing||!richEditor){ui.formalEditStatus.textContent='\u6587\u5b57\u5165\u529b\u306e\u78ba\u5b9a\u5f8c\u306b\u4fdd\u5b58\u3057\u3066\u304f\u3060\u3055\u3044\u3002';return;}
          const text=richEditor.view.getText();if(!detail(text,2000))return;
          const format=stickyCodec.envelope(text,stickyCodec.read(text,richEditor.view.getFormat()));
          // Snapshot the canonical formatting at submit, not a live editor
          // reference: a retry must have exactly the original text and runs.
          stickyContent=Object.freeze({text,format:format?Object.freeze({text,runs:Object.freeze(format.runs.map(run=>Object.freeze({...run})))}):null});
        }
        if(entry.type==='sticky-layout'){
          layoutChanges=stickyLayoutChanges(entry);
          if(!layoutChanges){ui.formalEditStatus.textContent='有効な変更内容を入力してください。';return;}
        }
        if(entry.type==='sticky-move'&&!stickyDirections(boardState.data.stickyNotes.find(row=>row.id===entry.id)).includes(entry.direction))return;
      }else if(bulkEdit){
        if(!bulkCommand(entry,boardState.data))return;
      }else if(entry.type==='task-status'){
        if(!validStatusSelection(entry)||!ui.formalEditForm.reportValidity())return;
      }else if(entry.type!=='todo-reorder'&&(!ui.formalEditForm.reportValidity()||!ui.formalEditText.value.trim()))return;
      let requestId;
      try{requestId=makeRequestId();if(typeof requestId!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(requestId))throw Error('Invalid request ID');}
      catch{ui.formalEditStatus.textContent='操作IDを発行できません。';return;}
      const text=ui.formalEditText.value,body=ui.formalEditDetail.value;
      let compositeIntent,detailIntent,activityIntent;
      if(activityEdit){
        const latest=activityTarget(entry,boardState.data),kind=entry.activityKind;
        if(['comment-add','comment-reply'].includes(kind)&&parseTaskMentionNamesV1(body)===null){ui.formalEditStatus.textContent='通知先の表記を確認してください。本文2000文字、通知先20人以内です。';return;}
        const activity=kind==='checklist-set'?{kind,itemId:entry.itemId,done:entry.done}:kind==='comment-delete'?{kind,commentId:entry.itemId}:kind==='comment-reaction-set'?{kind,commentId:entry.itemId,reaction:entry.done.reaction,enabled:entry.done.enabled}:{kind,type:ui.formalTaskCommentType.value,text:body,...(kind==='comment-reply'?{replyTo:entry.itemId}:kind==='comment-edit'?{commentId:entry.itemId}:{})};
        const prepared=prepareTaskActivityV1({scope:snapshot,row:latest,thread:entry.thread,expectedRevision:entry.revision,requestId,activity});
        if(prepared.status!=='ready'){
          if(prepared.status==='stale'){entry.state='conflict';ui.formalEditStatus.textContent='タスクが更新されました。閉じて最新の内容をご確認ください。';renderEditor();void loadBoard();}
          else ui.formalEditStatus.textContent='操作またはコメント本文をご確認ください。';return;
        }
        activityIntent=prepared.intent;
      }
      if(entry.detailRow){
        const latest=boardState.data.tasks.find(row=>row.id===entry.id);
        if(!latest||latest.revision!==entry.revision||!validTaskDetailFieldsV1(latest.details)||Object.hasOwn(entry.detailRow,'collections')&&!validTaskCollectionsV1(latest.collections)){
          entry.state='conflict';ui.formalEditStatus.textContent='タスクが更新されました。閉じて最新の内容から編集してください。';renderEditor();return;
        }
        const prepared=prepareTaskDetailEdit({row:entry.detailRow,options:taskDetailFields.options(),title:text,description:body,details:taskDetailFields.read(),collections:taskDetailFields.readCollections(),startDate:taskDetailFields.readStartDate(),requestId});
        if(prepared.status!=='ready'){ui.formalEditStatus.textContent='担当者・分類・期限・タグ・チェックリストなどの入力内容をご確認ください。';return;}
        detailIntent=prepared.intent;
      }
      if(detailedCreate){
        const prepared=prepareDetailedTaskCreationV1({scope:snapshot,options:taskFields.options(),values:compositeValues,requestId});
        if(prepared.status!=='ready'){ui.formalEditStatus.textContent='担当者・分類・期限・タグ・チェックリストなど、入力内容をご確認ください。';return;}
        compositeIntent=prepared.intent;
        if(entry.promotionSource){
          const source=entry.promotionSource,generation=snapshot;
          if(!todoPromotionCurrent(source,boardState.data)){
            entry.state='conflict';ui.formalEditStatus.textContent='元のToDoが変更されました。閉じて最新の内容をご確認ください。';renderEditor();return;
          }
          const command={...compositeIntent,kind:'create-from-todo',todoId:source.id,expectedTodoRevision:source.revision};
          if(!validTodoPromotionIntentV1(command))return;
          if(!window.confirm('入力した件名・本文などを共有タスクとして登録し、元の個人ToDoを完了します。よろしいですか？')||!currentScopeForEditor(entry,generation)||!todoPromotionCurrent(source,boardState.data))return;
          compositeIntent=command;
        }
        if(entry.followupSource){
          const source=entry.followupSource;
          if(!followupCurrent(source,boardState.data)){entry.state='conflict';ui.formalEditStatus.textContent='元タスクが変更されました。閉じて最新の内容をご確認ください。';renderEditor();return;}
          const command={...compositeIntent,kind:'create-followup',sourceTaskKey:source.id,expectedSourceRevision:source.revision};
          if(!validTaskFollowupIntentV1(command))return;
          compositeIntent=command;
        }
        if(entry.recurrenceAllowed&&recurrenceFields?.enabled()){
          if(!recurrenceAvailable(boardState.data))return;
          const repeat=recurrenceFields.read();if(!repeat){ui.formalEditStatus.textContent='繰り返し周期・基準日・終了条件をご確認ください。';return;}
          compositeIntent={...compositeIntent,repeat};
        }
      }
      if(entry.type==='schedule-task-create'){
        const prepared=prepareScheduleTaskCreation({scope:snapshot,source:entry.source,row:boardState.data.schedules.find(row=>row.id===entry.source.scheduleId),options:taskFields.options(),values:compositeValues,requestId});
        if(prepared.status!=='ready'){
          if(prepared.status==='stale'){
            entry.state='conflict';ui.formalEditStatus.textContent='元の予定が更新されたか、すでに関連付けされています。閉じて最新の予定をご確認ください。';void loadBoard();renderEditor();
          }else ui.formalEditStatus.textContent='担当者・分類・期限・タグ・チェックリストなど、入力内容をご確認ください。';
          return;
        }
        compositeIntent=prepared.intent;
      }
      const inboxIntent=inboxEdit?{kind:'set-state',requestId,inboxId:entry.id,expectedRevision:entry.revision,...entry.inboxDesired}:null;
      if(inboxEdit&&!validInboxStateIntentV1(inboxIntent))return;
      const batchIntent=batchDates?entry.batchCopy?{kind:'copy',requestId,scheduleId:entry.id,expectedRevision:entry.revision,dates:batchDates}:{kind:'create-many',requestId,dates:batchDates,values:scheduleValues}:null;
      const memoIntent=memoEdit?{kind:remove?'delete':entry.id?'update':'create',requestId,...(entry.id?{memoId:entry.id,expectedRevision:entry.revision}:{}),...(remove?{}:{values:memoValues})}:null;
      if(memoEdit&&!validBusinessMemoIntentV1(memoIntent))return;
      const configIntent=configEdit?{kind:'update',requestId,expectedRevision:entry.revision,change:configChange}:null;
      if(configEdit&&!validBoardConfigIntentV1(configIntent))return;
      const templateIntent=templateEdit?{kind:'update',requestId,expectedRevision:entry.revision,change:templateChange}:null;
      if(templateEdit&&!validTaskTemplateIntentV1(templateIntent))return;
      const duplicateIntent=duplicateEdit?{kind:'duplicate',requestId,...entry.source}:null;
      if(duplicateEdit&&(remove||!validTaskDuplicateIntentV1(duplicateIntent)||!boardState.data.tasks.some(row=>row.id===entry.source.taskKey&&row.revision===entry.source.expectedRevision&&taskDuplicateValuesV1(row))))return;
      const bulkIntent=bulkEdit?bulkCommand(entry,boardState.data,requestId):null;
      if(bulkEdit){
        if(remove||!bulkIntent)return;
        const generation=snapshot,changed=bulkIntent.items.filter(row=>row.expectedStatus!==bulkIntent.status).length;
        if(!window.confirm(bulkIntent.items.length+'件を確認し、'+changed+'件の状態を「'+bulkIntent.status+'」に変更しますか？'))return;
        if(!currentScopeForEditor(entry,generation)||JSON.stringify(bulkCommand(entry,boardState.data,requestId))!==JSON.stringify(bulkIntent))return;
      }
      const intent=bulkIntent??duplicateIntent??templateIntent??configIntent??memoIntent??batchIntent??inboxIntent??activityIntent??compositeIntent??detailIntent??(entry.route==='schedule-write'?(remove?{kind:'delete',requestId,scheduleId:entry.id,expectedRevision:entry.revision}:{kind:entry.id?'update':'create',requestId,...(entry.id?{scheduleId:entry.id,expectedRevision:entry.revision}:{}),...scheduleValues}):
        entry.route==='sticky-write'?(remove?{kind:'delete',requestId,noteId:entry.id,expectedRevisions:entry.revisions}:
        entry.type==='sticky-create'?{kind:'create',requestId,page:Number(ui.formalStickyPage.value)}:
        entry.type==='sticky-content'?{kind:'update',requestId,noteId:entry.id,field:'content',expectedRevision:entry.revisions.content,values:stickyContent}:
        entry.type==='sticky-layout'?{kind:'update',requestId,noteId:entry.id,field:'layout',expectedRevision:entry.revisions.layout,values:layoutChanges}:
        entry.type==='sticky-move'?{kind:'move',requestId,noteId:entry.id,direction:entry.direction,expectedRevision:entry.revisions.mobile,expectedLayoutRevision:entry.revisions.layout}:
        {kind:'update',requestId,noteId:entry.id,field:'appearance',expectedRevision:entry.revisions.appearance,values:{color:ui.formalStickyColor.value}}):
        entry.type==='todo-reorder'?{kind:'reorder',requestId,todoId:entry.id,expectedRevision:entry.revision,...entry.move,baseline:entry.baseline}:
        entry.route==='task-lifecycle'?(entry.type==='task'?{kind:'create',requestId,title:text,description:body}:
        {kind:remove?'delete':'status',requestId,taskKey:entry.id,expectedRevision:entry.revision,...(remove?{}:{status:ui.formalEditTaskState.value,completedMemo:ui.formalEditTaskState.value==='完了'?body:''})}):
        entry.route==='task-edit'?{taskKey:entry.id,expectedRevision:entry.revision,requestId,title:text,description:body}:
        remove?{kind:'delete',todoId:entry.id,expectedRevision:entry.revision,requestId}:
        {kind:entry.id?'update':'create',requestId,...(entry.id?{todoId:entry.id,expectedRevision:entry.revision}:{}),text,memo:body,completed:ui.formalEditCompleted.checked});
      const reviewingTask=remove&&entry.type==='task-status';
      if(entry.route==='schedule-write'||reviewingTask){
        let generation=snapshot,reviewBoard=boardState;
        if(reviewingTask){entry.mixedReview=null;entry.mixedReviewLease=null;}
        const valuesKey=JSON.stringify(scheduleValues),datesKey=batchDates?ui.formalScheduleBatchDates.value:null;
        entry.state='reviewing';ui.formalEditStatus.textContent=reviewingTask?'削除対象と関連データを確認しています…':remove?'削除できる予定か確認しています…':'最新の予定の重複を確認しています…';renderEditor();
        const current=()=>!disposed&&editor===entry&&entry.state==='reviewing'&&snapshot===generation&&sameScope(boardState?.data,snapshot)&&(remove?boardState===reviewBoard:(!batchDates||ui.formalScheduleBatchDates.value===datesKey)&&(entry.batchCopy?boardState.data.schedules.find(row=>row.id===entry.id)?.editor?.revision===entry.revision:JSON.stringify(scheduleFields.read(boardState.data.tasks))===valuesKey));
        let prepared=reviewingTask?await prepareTaskDeletion({
          scope:generation,intent,row:reviewBoard.data.tasks.find(row=>row.id===entry.id),isCurrent:current,reviewTaskDeletion,
          mixedAvailable:()=>mixedDeleteAvailable(entry),
          reviewTaskDeletionV2:(scope,command,fence)=>{
            const lease={};entry.mixedReviewLease=lease;
            return bindMixedTaskReview(reviewTaskDeletionV2,()=>entry.mixedReviewLease===lease&&mixedDeleteAvailable(entry)&&['reviewing','saving','uncertain'].includes(entry.state))(scope,command,fence);
          },
          requestConsent:(impact,scope)=>{
            if(!current())return false;
            entry.deleteReviewTarget=Object.freeze({id:entry.id,revision:entry.revision,title:impact.title});
            entry.deleteReviewFailure=null;
            return taskDeletionDialog.request(impact,scope);
          },
          verifiedContext:()=>{
            if(disposed||editor!==entry||entry.state!=='reviewing'||entry.deleteReviewFailure||!writableScope()||!snapshot.canWriteShared||!sameScope(entry.scope,snapshot)||!sameScope(boardState?.data,snapshot))return null;
            // Refresh the fences only after consent, using the same original
            // operation and a newly verified same-account board snapshot.
            generation=snapshot;reviewBoard=boardState;
            ui.formalEditStatus.textContent='承認内容を最新の関連データと照合しています…';
            return {scope:generation,row:reviewBoard.data.tasks.find(row=>row.id===entry.id),isCurrent:current};
          }
        }):
          remove?await prepareScheduleDeletion({scope:generation,intent,row:reviewBoard.data.schedules.find(row=>row.id===entry.id),isCurrent:current,reviewScheduleDeletion,confirmDeletion:message=>window.confirm(message)}):
          await prepareScheduleSubmission({scope:generation,intent,isCurrent:current,reviewSchedule,confirmOverlap:message=>window.confirm(message)});
        if(disposed||editor!==entry)return;
        if(reviewingTask){
          const failure=entry.deleteReviewFailure;
          entry.deleteReviewTarget=null;entry.deleteReviewFailure=null;taskDeletionDialog.cancel();
          if(failure){
            prepared={status:failure};
            if(snapshot.status==='bound'&&sameScope(entry.scope,snapshot)&&sameScope(boardState?.data,snapshot)){
              generation=snapshot;reviewBoard=boardState;
            }
          }
        }
        if(prepared.status!=='ready'||!current()){
          // No write was attempted. Never present a read failure as an
          // uncertain save or retain a command that was not approved.
          entry.pending=null;entry.mixedReview=null;entry.mixedReviewLease=null;entry.state='editing';
          if(prepared.status==='conflict'&&currentScopeForEditor(entry,generation)){
            entry.state='conflict';ui.formalEditStatus.textContent=reviewingTask?'タスクまたは関連データが競合しているか、安全に削除できません。閉じて最新の内容をご確認ください。':remove?'この予定は削除できません。閉じて最新の内容をご確認ください。':'予定または設定が更新されました。閉じて最新の内容をご確認ください。';void loadBoard();
          }else{
            ui.formalEditStatus.textContent=reviewingTask&&prepared.status==='unreviewed'?'関連データが多いか安全に確認できません。削除していません。関連予定を確認してください。':remove?(prepared.status==='cancelled'?'削除を取り消しました。変更していません。':'削除前の確認を完了できませんでした。削除していません。再確認してください。'):prepared.status==='cancelled'?'重複確認を取り消しました。保存していません。':prepared.status==='unreviewed'?'重複予定を安全に確認できません。内容を変更して再確認してください。':'保存前の確認を完了できませんでした。再確認してください。';
            if(prepared.status==='forbidden'||prepared.status==='unauthenticated')void session.refresh({force:true});
          }
          renderEditor();return;
        }
        entry.pending=prepared.intent;
        if(reviewingTask){
          entry.mixedReview=prepared.mixedReview??null;
          if(!entry.mixedReview)entry.mixedReviewLease=null;
        }
      }else entry.pending=Object.freeze(intent);
    }
    const deletingSchedule=entry.route==='schedule-write'&&entry.pending?.kind==='delete',composite=entry.type==='schedule-task-create',promotion=entry.pending?.kind==='create-from-todo',followup=entry.pending?.kind==='create-followup';
    const deletingTask=entry.type==='task-status'&&entry.pending?.kind==='delete',deleting=deletingSchedule||deletingTask||memoEdit&&entry.pending?.kind==='delete'||templateEdit&&entry.pending?.change?.action==='template-remove';
    if(entry.mixedReview&&!mixedDeleteAvailable(entry))return;
    entry.state='saving';ui.formalEditStatus.textContent=deleting?'削除しています…':'保存しています…';renderEditor();
    const attemptScope=snapshot;
    const current=()=>!disposed&&editor===entry&&snapshot.status==='bound'&&sameScope(entry.scope,snapshot)&&
      (entry.route!=='schedule-write'&&!composite&&!detailedCreate&&!deletingTask&&!entry.detailRow&&!activityEdit&&!inboxEdit&&!memoEdit&&!configEdit&&!templateEdit&&!duplicateEdit&&!bulkEdit||snapshot===attemptScope)&&(!templateEdit||snapshot.role==='admin'&&snapshot.canWriteShared&&sameScope(boardState?.data,snapshot)&&validTaskTemplatesV1(boardState.data.taskTemplates))&&(!configEdit||snapshot.role==='admin'&&snapshot.canWriteShared&&sameScope(boardState?.data,snapshot)&&validBoardConfigV1(boardState.data.boardConfig))&&(!memoEdit||snapshot.canWriteShared&&sameScope(boardState?.data,snapshot)&&boardState.data.businessMemoWriteAvailable===true)&&(!inboxEdit||sameScope(boardState?.data,snapshot)&&Boolean(inboxTarget(entry,boardState.data)))&&(!activityEdit||snapshot.canWriteShared&&sameScope(boardState?.data,snapshot)&&Boolean(activityTarget(entry,boardState.data)))&&(!(detailedCreate||duplicateEdit||bulkEdit)||sameScope(boardState?.data,snapshot)&&snapshot.canWriteShared&&boardState.data.taskCreationDetailsAvailable===true)&&(!entry.pending?.repeat||recurrenceAvailable(boardState?.data))&&(!followup||followupAvailable(boardState?.data))&&(!entry.mixedReview||mixedDeleteAvailable(entry));
    let result;
    // V2 uses only the exact renewed transport handle; never fall back to V1
    // after consent, denial, or an uncertain response.
    try{result=entry.mixedReview?await writeReviewedTaskDeletionV2(attemptScope,entry.mixedReview,current):await writeBoard(entry.route==='schedule-write'||composite||detailedCreate||deletingTask||entry.detailRow||activityEdit||inboxEdit||memoEdit||configEdit||templateEdit||duplicateEdit||bulkEdit?attemptScope:entry.scope,entry.route,entry.pending,current);}
    catch{result=null;}
    if(disposed||editor!==entry)return;
    // A same-account permission recheck can temporarily hide the view. Keep
    // the exact command, but do not accept a late ACK in a locked state.
    if(!current())result=null;
    const sticky=entry.route==='sticky-write',schedule=entry.route==='schedule-write',shared=entry.route!=='todo-write'&&!sticky,key=schedule?'scheduleId':shared?'taskKey':'todoId',expectedRevision=entry.id?entry.revision+1+(entry.mixedReview?.knowledge.length??0):1;
    const createdKey=schedule?/^formalSchedule_[0-9a-f]{64}$/:shared?/^formalTask_[0-9a-f]{64}$/:/^formalTodo_[0-9a-f]{64}$/;
    const success=result&&[entry.route==='task-edit'?'updated':'applied','already-applied'].includes(result.status)&&(bulkEdit?Boolean(taskBulkAckV1(entry.pending,result)):(configEdit||templateEdit)?exact(result,['status','requestId','revision'])&&result.requestId===entry.pending.requestId&&result.revision===entry.revision+1:memoEdit?exact(result,['status','memoId','revision'])&&result.revision===expectedRevision&&(entry.id?result.memoId===entry.id:typeof result.memoId==='string'&&/^formalMemo_[0-9a-f]{64}$/.test(result.memoId)):isScheduleBatchV1(entry.pending)?Boolean(scheduleBatchAckV1(entry.pending,result)):inboxEdit?exact(result,['status','inboxId','revision'])&&result.inboxId===entry.id&&result.revision===entry.revision+1:sticky?
      Object.keys(result).length===2&&typeof result.noteId==='string'&&(entry.id?result.noteId===entry.id:/^formalNote_[0-9a-f]{64}$/.test(result.noteId)):
      promotion?Boolean(todoPromotionAckV1(entry.pending,result,result.taskKey)):
      followup?Boolean(taskFollowupAckV1(entry.pending,result,result.taskKey)):
      composite?exact(result,['status','taskKey','revision','scheduleId','scheduleRevision'])&&result.revision===1&&typeof result.taskKey==='string'&&createdKey.test(result.taskKey)&&result.scheduleId===entry.source.scheduleId&&result.scheduleRevision===entry.source.expectedRevision+1:
      (!(deletingTask||detailedCreate||entry.detailRow||activityEdit||duplicateEdit)||exact(result,['status','taskKey','revision']))&&(!schedule||Object.keys(result).length===3)&&result.revision===expectedRevision&&(entry.id?result[key]===entry.id:typeof result[key]==='string'&&createdKey.test(result[key])));
    if(success){const batchCount=isScheduleBatchV1(entry.pending)?result.count:null,bulkCount=bulkEdit?result.count:null;clearEditor();ui.formalEditStatus.textContent=bulkCount?bulkCount+'件の状態変更を確認しました。':batchCount?batchCount+'件の予定の登録を確認しました。':deleting?'削除を確認しました。':promotion?'共有タスクの作成と元のToDoの完了を確認しました。':followup?'フォローアップの作成と元タスクへの関連付けを確認しました。':composite?'タスクの作成と関連付けを確認しました。':'保存を確認しました。';void loadBoard();return;}
    if(!retrying&&(result?.status==='conflict'||((entry.type==='todo-reorder'||deleting)&&result?.status==='invalid-request'))){
      entry.state='conflict';entry.pending=null;entry.mixedReview=null;entry.mixedReviewLease=null;ui.formalEditStatus.textContent=templateEdit?'テンプレートが競合したか、分類や入力内容が正しくありません。閉じて最新の内容をご確認ください。':configEdit?'設定が競合したか、使用中の分類など変更できない内容です。閉じて最新の設定をご確認ください。':deletingTask?'タスクまたは関連データが競合しているか、安全に削除できません。閉じて最新の内容をご確認ください。':deletingSchedule?'この予定は削除できません。閉じて最新の内容をご確認ください。':entry.type==='todo-reorder'?'並べ替えが競合または拒否されました。閉じて最新の一覧をご確認ください。':'更新が競合しました。入力を確認し、閉じて最新の内容から編集してください。';
      if(schedule&&!deletingSchedule){
        // A definitive denial permits a fresh review only when the target
        // revision has not changed. Never rebase a stale edit or reuse its ID.
        void loadBoard().then(()=>{
          if(!currentScopeForEditor(entry,attemptScope)||entry.state!=='conflict')return;
          const latest=entry.id?scheduleEditorDraft(boardState.data.schedules.find(row=>row.id===entry.id)):null;
          if(entry.id?latest?.revision===entry.revision:boardState.data.schedules.length<500){
            entry.state='editing';ui.formalEditStatus.textContent='予定または設定が変更されたため保存できませんでした。再確認して保存してください。';renderEditor();
          }
        });
      }else void loadBoard();
    }else if(!retrying&&result?.status==='invalid-request'){
      entry.state='editing';entry.pending=null;ui.formalEditStatus.textContent='入力内容をご確認ください。';
    }else{
      entry.state='uncertain';ui.formalEditStatus.textContent=deleting?'削除結果は未確認です。同じ操作IDで再試行してください。':'保存結果は未確認です。同じ操作IDで再試行してください。';
      if(result?.status==='forbidden'||result?.status==='unauthenticated')void session.refresh({force:true});
    }
    renderEditor();
  }
  function closeEditor(){
    if(!editor||editor.state==='saving')return;
    const message=editor.state==='uncertain'?'保存済みの可能性があります。操作IDと入力を破棄しますか？ 再作成前に一覧を確認してください。':'入力中の変更を破棄しますか？';
    if(window.confirm(message)){clearEditor();void loadBoard();}
  }
  // A page belongs to its current rendered card, account and board revision.
  // Never cache the full comment thread in boardState or browser storage.
  function appendTaskCommentThread(card,row){
    if(typeof readTaskCommentThread!=='function'||!row.commentPreview?.total)return;
    const region=document.createElement('section');region.className='task-comment-thread';
    const controls=document.createElement('div');controls.className='task-thread-controls';
    const open=document.createElement('button'),previous=document.createElement('button'),next=document.createElement('button'),close=document.createElement('button');
    for(const button of [open,previous,next,close]){button.type='button';button.className='text-button';}
    open.textContent='コメント全件を表示';open.dataset.taskCommentThreadOpen=row.id;
    previous.textContent='前のページ';next.textContent='次のページ';close.textContent='閉じる';
    const status=document.createElement('p');status.className='hint';status.setAttribute('role','status');
    const list=document.createElement('div');list.dataset.taskCommentThreadPage=row.id;
    controls.append(open,previous,next,close);region.append(controls,status,list);card.append(region);
    previous.hidden=next.hidden=close.hidden=true;
    const scope=snapshot,generation=boardGeneration;
    let ticket=0,active=false,page=null;
    const current=()=>!disposed&&region.isConnected&&snapshot===scope&&boardGeneration===generation&&sameScope(boardState?.data,scope)&&boardState.data.tasks.some(item=>item.id===row.id&&item.revision===row.revision);
    function hide(){
      ticket++;active=false;page=null;list.replaceChildren();status.textContent='';
      open.hidden=false;open.disabled=false;previous.hidden=next.hidden=close.hidden=true;
    }
    async function load(offset){
      if(!current())return;
      const id=++ticket;active=true;page=null;list.replaceChildren();open.hidden=true;previous.hidden=next.hidden=true;close.hidden=false;
      status.textContent='コメントを取得しています…';
      const query={taskKey:row.id,expectedRevision:row.revision,offset};
      const permitted=()=>active&&ticket===id&&current();
      let result;try{result=await readTaskCommentThread(scope,query,permitted);}catch{result=null;}
      if(!permitted())return;
      if(result?.status!=='ok'||!validTaskCommentThreadV1(result.detail,query,scope)){
        status.textContent=result?.status==='conflict'?'タスクが更新されています。一覧を再読み込みしてください。':'コメント全件を安全に取得できませんでした。閉じて再度お試しください。';
        if(['forbidden','unauthenticated'].includes(result?.status))void session.refresh({force:true});
        return;
      }
      page=result.detail;status.textContent=page.total?(page.offset+1)+'〜'+(page.offset+page.comments.length)+' / '+page.total+'件':'コメントはありません。';
      previous.hidden=next.hidden=false;previous.disabled=page.offset===0;next.disabled=page.offset+page.comments.length>=page.total;
      for(const comment of page.comments){
        const entry=document.createElement('article');entry.className='task-comment-entry';
        const meta=document.createElement('p');meta.className='hint';meta.textContent=comment.type+' / '+comment.author+' / '+reminderTime.format(comment.createdAt);
        const body=document.createElement('p');body.className='task-comment-body';body.textContent=comment.text;
        entry.append(meta);
        if(comment.replyTo){
          const parent=page.comments.find(item=>item.id===comment.replyTo),reference=document.createElement('p');reference.className='hint';
          reference.textContent=parent?'返信先：'+parent.author+' / '+parent.text.slice(0,60):'返信（前のページのコメント）';entry.append(reference);
        }
        entry.append(body);
        const interaction=comment.interaction;
        if(interaction?.edited&&!interaction.deleted){const edited=document.createElement('span');edited.className='hint';edited.textContent='（編集済み）';meta.append(edited);}
        if(!interaction?.deleted){
          const actions=document.createElement('div');actions.className='task-thread-controls';
          const action=(kind,label,value,pressed)=>{
            const button=document.createElement('button');button.type='button';button.className='text-button';button.textContent=label;button.dataset.taskActivityAction=kind;button.dataset.commentId=comment.id;button.disabled=true;
            if(pressed!==undefined){button.classList.add('task-comment-reaction');button.setAttribute('aria-pressed',String(pressed));button.setAttribute('aria-label',label);}
            button.addEventListener('click',()=>{if(current()&&page&&!button.disabled)openTaskActivity(row.id,kind,comment.id,value,page);});actions.append(button);
          };
          if(page.canAppend)action('comment-reply','返信');
          if(interaction?.canEdit)action('comment-edit','編集');
          if(interaction?.canDelete)action('comment-delete','削除');
          if(interaction?.legacyReactions){const note=document.createElement('span');note.className='hint';note.textContent='旧リアクションは移行対象';actions.append(note);}
          else if(interaction)for(const reaction of interaction.reactions){
            const label=reaction.reaction+' '+reaction.count;
            if(interaction.canReact)action('comment-reaction-set',label,{reaction:reaction.reaction,enabled:!reaction.mine},reaction.mine);
            else if(reaction.count){const count=document.createElement('span');count.className='hint';count.textContent=label;actions.append(count);}
          }
          entry.append(actions);
        }
        list.append(entry);
      }
      renderTaskActivityControls(Boolean(writableScope()&&snapshot.canWriteShared&&!editor));
    }
    open.addEventListener('click',()=>void load(0));
    previous.addEventListener('click',()=>{if(page&&page.offset>0)void load(page.offset-taskCommentPageSizeV1);});
    next.addEventListener('click',()=>{if(page&&page.offset+page.comments.length<page.total)void load(page.offset+taskCommentPageSizeV1);});
    close.addEventListener('click',hide);
  }
  function appendTaskActivity(card,row){
    if(validTaskCollectionsV1(row.collections)&&row.collections.checklist.length){
      const group=document.createElement('div');group.className='task-checklist-preview';
      const heading=document.createElement('p');heading.className='hint';heading.textContent='チェックリスト '+row.collections.checklist.filter(item=>item.done).length+'/'+row.collections.checklist.length;group.append(heading);
      for(const item of row.collections.checklist){
        const label=document.createElement('label'),control=document.createElement('input');label.className='editor-check task-activity-check';
        control.type='checkbox';control.checked=item.done;control.disabled=true;control.dataset.taskActivityAction='checklist-set';control.dataset.taskId=row.id;control.dataset.itemId=item.id;
        label.append(control,document.createTextNode(item.text));group.append(label);
      }
      card.append(group);
    }
    if(!validTaskCommentPreviewV1(row.commentPreview))return;
    const preview=row.commentPreview;
    if(preview.total){
      const details=document.createElement('details');details.className='task-comment-preview';
      const summary=document.createElement('summary');summary.textContent='コメント・作業メモ '+preview.total+'件（直近'+preview.recent.length+'件）';details.append(summary);
      for(const comment of preview.recent){
        const entry=document.createElement('div');entry.className='task-comment-entry';
        const meta=document.createElement('p');meta.className='hint';meta.textContent=comment.type+' / '+comment.author+' / '+reminderTime.format(comment.createdAt);
        const body=document.createElement('p');body.className='task-comment-body';body.textContent=comment.text;
        entry.append(meta,body);details.append(entry);
      }
      card.append(details);appendTaskCommentThread(card,row);
    }
    if(preview.canAppend){
      const button=document.createElement('button');button.type='button';button.className='text-button task-comment-add';button.textContent='コメント・作業メモを追加';button.disabled=true;
      button.dataset.taskActivityAction='comment-add';button.dataset.taskId=row.id;card.append(button);
    }
  }
  function appendInboxActions(card,row,archived,rows){
    const group=document.createElement('div');group.className='task-thread-controls';
    const button=(label,action)=>{
      const control=document.createElement('button');control.type='button';control.className='text-button';control.textContent=label;control.disabled=true;control.addEventListener('click',action);group.append(control);return control;
    };
    const navigate=button('対象タスクを表示',()=>{
      if(!sameScope(boardState?.data,snapshot)||editor||!boardState.data.tasks.some(task=>task.id===row.taskId))return;
      const target=findTaskCard(row.taskId);
      if(target){target.focus({preventScroll:true});target.scrollIntoView({block:'nearest'});}
    });navigate.dataset.inboxNavigate=row.taskId;
    if(Array.isArray(rows.inboxArchive)&&validInboxStateRowV1(row)){
      button(row.read?'未読に戻す':'既読にする',()=>openInboxState(row.id,!row.read,archived)).dataset.inboxWrite='';
      button(archived?'一覧に戻す':'アーカイブ',()=>openInboxState(row.id,row.read,!archived)).dataset.inboxWrite='';
    }
    card.append(group);
  }
  function inboxFeedFrom(rows){return {inbox:rows?.inbox,inboxArchive:rows?.inboxArchive};}
  function inboxRefreshReady(){
    return typeof readInboxFeed==='function'&&!disposed&&snapshot.status==='bound'&&!busy&&!document.hidden&&boardState?.status==='ready'&&sameScope(boardState.data,snapshot)&&validInboxFeedV1(inboxFeedFrom(boardState.data))&&editor?.route!=='inbox-write';
  }
  function renderInboxSection(rows){
    ui.formalInbox.replaceChildren();ui.formalInboxArchive.replaceChildren();
    const append=(list,text)=>{const card=document.createElement('li');card.textContent=text;list.append(card);return card;};
    for(const row of rows.inbox)appendInboxActions(append(ui.formalInbox,(row.read?'既読 ':'未読 ')+row.title),row,false,rows);
    if(!rows.inbox.length)append(ui.formalInbox,'通知はありません');
    ui.formalInboxSummary.textContent='未読 '+rows.inbox.filter(row=>!row.read).length+'件 / '+rows.inbox.length+'件';
    ui.formalInboxArchiveSection.hidden=!Array.isArray(rows.inboxArchive);
    if(Array.isArray(rows.inboxArchive)){
      ui.formalInboxArchiveSummary.textContent='アーカイブ（'+rows.inboxArchive.length+'件）';
      for(const row of rows.inboxArchive)appendInboxActions(append(ui.formalInboxArchive,(row.read?'既読 ':'未読 ')+row.title),row,true,rows);
      if(!rows.inboxArchive.length)append(ui.formalInboxArchive,'アーカイブされた通知はありません');
    }
    ui.formalInboxRefresh.hidden=typeof readInboxFeed!=='function'||!validInboxFeedV1(inboxFeedFrom(rows));
    renderInboxControls(Boolean(writableScope()&&!editor&&sameScope(rows,snapshot)));
  }
  // The independent inbox read must not rebuild the board, disturb a task
  // draft, invalidate a schedule review or replace a focused notice button.
  async function refreshInbox(){
    if(inboxFlight||!inboxRefreshReady()||ui.formalInbox.contains(document.activeElement)||ui.formalInboxArchive.contains(document.activeElement))return;
    const scope=snapshot,generation=boardGeneration,rows=boardState.data,ticket={};
    inboxFlight=ticket;ui.formalInboxRefresh.disabled=true;
    const current=()=>inboxFlight===ticket&&snapshot===scope&&boardGeneration===generation&&boardState?.data===rows&&inboxRefreshReady();
    try{
      let result;try{result=await readInboxFeed(scope,current);}catch{result=null;}
      if(!current())return;
      if(['unauthenticated','forbidden'].includes(result?.status)){void session.refresh({force:true});return;}
      const merged=result?.status==='ok'?reconcileInboxFeedV1(inboxFeedFrom(rows),result.feed):null;
      if(!merged){ui.formalInboxRefreshStatus.textContent='通知の最新状態を確認できません。再試行してください。';return;}
      if(merged.changed&&(ui.formalInbox.contains(document.activeElement)||ui.formalInboxArchive.contains(document.activeElement)))return;
      if(merged.changed){Object.assign(rows,merged.feed);renderInboxSection(rows);}
      ui.formalInboxRefreshStatus.textContent='';
    }finally{
      if(inboxFlight===ticket){inboxFlight=null;ui.formalInboxRefresh.disabled=!inboxRefreshReady();}
    }
  }
  function focusMessagingRecord(ref){
    if(disposed||snapshot.status!=='bound'||ref.roomId!==snapshot.roomId||!sameScope(boardState?.data,snapshot)||editor||canvasSession)return false;
    if(ref.type==='schedule'&&scheduleDisplay&&!scheduleDisplay.revealRecord(ref.recordId))return false;
    const list={schedule:ui.formalSchedules,memo:ui.formalBusinessMemos}[ref.type];
    const card=ref.type==='task'?findTaskCard(ref.recordId):list&&Array.from(list.querySelectorAll('[data-formal-messaging-record-id]')).find(node=>node.dataset.formalMessagingRecordId===ref.recordId);
    if(!card?.isConnected)return false;
    if(ref.type==='schedule'){const details=card.closest('details[data-formal-schedule-extra]');if(details)details.open=true;}
    if(ref.type==='memo'){const details=card.querySelector('details');if(details)details.open=true;}
    if(ref.type==='task'&&enableTaskArchive===true&&ui.formalArchivedTasks.contains(card))ui.formalTaskArchiveSection.open=true;
    card.scrollIntoView({block:'nearest'});card.focus({preventScroll:true});
    return true;
  }
  function renderBoard(){
    scheduleDisplay?.clear(false);hideTaskLayout();hideTaskFilters();hideTaskSort();hideTaskFavorites();
    // The connector always reads the current verified scope and current board
    // projection; it never owns a second copy of the protected collections.
    try{messagingHost?.publish();}catch{disposeMessaging();}
    const visible=typeof readBoard==='function'&&snapshot.status==='bound';
    ui.formalBoardPanel.hidden=!visible;
    clearBoardLists();
    ui.formalBoardStatus.textContent='';
    ui.formalBoardReload.disabled=!visible||boardState?.status==='loading';
    if(!visible){renderEditor();return;}
    const rows=boardState?.data;
    if(!rows||!sameScope(rows,snapshot)){
      ui.formalBoardStatus.textContent=boardState?.status==='unavailable'?'\u696d\u52d9\u30c7\u30fc\u30bf\u3092\u8aad\u307f\u8fbc\u3081\u307e\u305b\u3093\u3002\u518d\u8aad\u307f\u8fbc\u307f\u3057\u3066\u304f\u3060\u3055\u3044\u3002':'\u8aad\u307f\u8fbc\u307f\u4e2d\u2026';
      renderEditor();return;
    }
    ui.formalBoardStatus.textContent='架空データのみ・隔離検証';
    function append(list,text,id){const li=document.createElement('li');li.textContent=text;if(id!==undefined)li.dataset.formalTodoId=id;list.append(li);return li;}
    const taskTitles=new Map(rows.tasks.map(row=>[row.id,row.title])),links=linkIndex(rows);
    const partitions=enableTaskReservationView===true?partitionTaskReservationsV1(rows.tasks,rows.taskStarts,Date.now()):null;
    if(enableTaskReservationView===true&&!partitions){ui.formalBoardStatus.textContent='開始日情報を確認できません。再読み込みしてください。';renderEditor();return;}
    const timelineStarts=enableTaskLayout===true?new Map(rows.taskStarts.map(row=>[row.id,row.date])):null;
    const timelineDues=enableTaskLayout===true&&Array.isArray(rows.taskSortHints)?new Map(rows.taskSortHints.map(row=>[row.id,row.due])):null;
    function appendTask(list,row,label){
      const card=append(list,label);card.dataset.formalTaskId=row.id;card.tabIndex=-1;if(messagingHost)card.dataset.formalMessagingRecordId=row.id;
      if(enableTaskLayout===true&&list===ui.formalTasks){
        const dates=document.createElement('p'),start=timelineStarts.get(row.id),due=timelineDues?.get(row.id);
        dates.className='formal-timeline-card-dates hint';dates.textContent=(start?'開始日 '+start+' / ':'')+(due===''?'期限なし':typeof due==='string'?'期限 '+due.slice(0,10):'期限未確認');card.append(dates);
      }
      appendTaskActivity(card,row);appendTaskLinkSummary(card,row,links);appendTaskFavorite(card,row);
    }
    for(const list of collections){
      if(list.key==='inbox')continue;
      const items=list.key==='tasks'?(partitions?partitions.active:rows.tasks).filter(row=>!archiveEntry(rows,row.id)):rows[list.key];
      if(list.key==='tasks'){
        for(const row of items)appendTask(ui.formalTasks,row,list.label(row,taskTitles));
        if(!items.length)append(ui.formalTasks,list.empty);
        if(partitions){
          ui.formalReservedTaskSection.hidden=false;
          const dates=new Map(rows.taskStarts.map(row=>[row.id,row.date]));
          const reserved=partitions.reserved.filter(row=>!archiveEntry(rows,row.id));
          for(const row of reserved)appendTask(ui.formalReservedTasks,row,list.label(row,taskTitles)+' / 開始日 '+dates.get(row.id));
          if(!reserved.length)append(ui.formalReservedTasks,'予約タスクはありません');
        }
        if(enableTaskArchive===true){
          ui.formalTaskArchiveSection.hidden=false;
          ui.formalTaskArchiveSummary.textContent='完了タスクのアーカイブ（'+rows.taskArchives.length+'件）';
          for(const info of [...rows.taskArchives].sort((a,b)=>(b.archive?.archivedAt??0)-(a.archive?.archivedAt??0))){
            const row=rows.tasks.find(item=>item.id===info.id);
            const label=row.title+(info.duplicateTargetId?' / 重複統合先：'+(taskTitles.get(info.duplicateTargetId)??'確認できません'):info.archive.reason==='duplicate'?' / 重複統合（統合先未確認）':info.archive.archivedAt?' / '+new Date(info.archive.archivedAt).toLocaleDateString('ja-JP',{timeZone:'Asia/Tokyo'}):'');
            const card=append(ui.formalArchivedTasks,label);card.dataset.formalTaskId=row.id;card.tabIndex=-1;
            if(messagingHost)card.dataset.formalMessagingRecordId=row.id;
            appendTaskLinkSummary(card,row,links);
            if(enableTaskMerge===true&&info.duplicateTargetId&&taskTitles.has(info.duplicateTargetId)){
              const button=document.createElement('button');button.type='button';button.className='text-button';button.textContent='統合先を見る';button.dataset.formalMergeTarget=info.duplicateTargetId;card.append(button);
            }
            if(!info.duplicateTargetId&&info.archive?.reason!=='duplicate'&&archiveReady(rows)){
              const button=document.createElement('button');button.type='button';button.className='text-button';button.textContent='復元';button.dataset.formalArchiveRestore=row.id;card.append(button);
            }
          }
          if(!rows.taskArchives.length)append(ui.formalArchivedTasks,'アーカイブされたタスクはありません');
        }
        continue;
      }
      for(const row of items){const card=append(ui[list.id],list.label(row,taskTitles),list.key==='todos'?row.id:undefined);if(enableScheduleDisplay===true&&list.key==='schedules'){card.dataset.formalScheduleId=row.id;card.tabIndex=-1;const wall=value=>scheduleUtcToJapanInput(value.length===20?value.slice(0,-1)+'.000Z':value);const start=wall(row.startAt),end=wall(row.endAt);if(start&&end)card.textContent=row.title+' / '+start.slice(0,16).replace('T',' ')+' ～ '+end.slice(0,16).replace('T',' ')+' JST';}if(messagingHost&&['schedules','businessMemos'].includes(list.key)){card.dataset.formalMessagingRecordId=row.id;card.tabIndex=-1;}if(list.key==='businessMemos'&&enableBusinessMemo===true&&validBusinessMemoProjectionV1(row)){
          const details=document.createElement('details'),summary=document.createElement('summary'),body=document.createElement('div');
          summary.textContent=(row.values.pinned?'固定 / ':'')+row.values.category+(row.values.tags.length?' / '+row.values.tags.join('、'):'')+' / 本文を表示';
          body.style.whiteSpace='pre-wrap';body.style.overflowWrap='anywhere';if(stickyRich)stickyRich.renderInto(body,row.values.body,row.values.bodyFormat);else body.textContent=row.values.body;
          details.append(summary,body);card.append(details);
        }}
      if(!items.length)append(ui[list.id],list.empty);
    }
    renderInboxSection(rows);
    renderEditor();
    renderTaskFilters();renderTaskFavorites();renderTaskSort();renderTaskLayout();scheduleDisplay?.render();
  }
  async function loadBoard(){
    if(disposed||typeof readBoard!=='function'||snapshot.status!=='bound'||canvasSession&&sameScope(boardState?.data,snapshot))return;
    const scope=snapshot,ticket=++boardGeneration;
    reminderRuntime?.suspend();
    inboxFlight=null;boardState={status:'loading'};renderBoard();
    const current=()=>!disposed&&ticket===boardGeneration&&snapshot===scope;
    try{
      const data=await readBoard(scope,current);
      if(!current())return;
      if(!validBoardProjection(data,scope))throw Error('Invalid board projection');
      boardState={status:'ready',data};
      if(canvasSession&&sameScope(canvasSession.scope,scope)){canvasSession.data=data;canvasSession.view?.refresh();}
      renderBoard();
    }catch{if(current()){boardState={status:'unavailable'};renderBoard();}}
  }
  ui.demoAccountFields.hidden=true;ui.account.disabled=true;ui.account.required=false;
  ui.formalAccountFields.hidden=false;ui.formalOptions.hidden=false;
  ui.formalEmail.disabled=false;ui.formalEmail.required=true;
  ui.rememberAccount.disabled=false;ui.rememberAccount.checked=false;ui.requestReset.disabled=false;
  ui.authForm.autocomplete='on';ui.password.autocomplete='current-password';
  ui.passwordLabel.textContent='パスワード';ui.authTitle.textContent='アカウントでログイン';ui.signIn.textContent='ログイン';
  ui.passwordHint.textContent='検証用：alice@example.invalid / Demo-Only-A!580、bob@example.invalid / Demo-Only-B!580。実際のアカウントは使用できません。';
  // The shared template's demo credentials remain visible only in the isolated preview.
  ui.switchHint.hidden=true;ui.cancelSwitch.hidden=true;
  function render(){
    const bound=snapshot.status==='bound',reason=snapshot.reason;
    const login=!bound&&loginReasons.has(reason),verify=!bound&&reason==='email-unverified';
    ui.authPanel.hidden=!login;ui.privatePanel.hidden=!bound;ui.verificationPanel.hidden=!verify;
    ui.offlinePanel.hidden=bound||login||verify||waitReasons.has(reason);
    ui.displayName.textContent=bound?snapshot.displayName:'-';
    ui.role.textContent=bound?(roles[snapshot.role]||'-'):'-';
    ui.writeAccess.textContent=bound?(snapshot.canWriteShared?'可（エミュレータ）':'不可（閲覧専用）'):'-';
    if(!bound)mask();
    ui.lockedTitle.textContent=reason==='logout-pending'?'ログアウトを再試行してください':'認証状態を確認できません';
    ui.lockedDescription.textContent=notices[reason]||'認証状態を再確認するか、ログアウトしてやり直してください。';
    ui.retry.hidden=reason==='logout-pending';ui.lockedSignOut.hidden=false;
    ui.lockedSignOut.textContent=reason==='logout-pending'?'ログアウトを再試行':'ログアウトしてやり直す';
    ui.authForm.setAttribute('aria-busy',String(busy));
    renderFormalTheme();renderBoard();
    for(const id of ['formalEmail','password','togglePassword','rememberAccount','requestReset','signIn','switchAccount','signOut','retry','lockedSignOut','sendVerification','checkVerification','verificationSignOut'])ui[id].disabled=busy;
  }
  function publish(next){
    const keepCanvas=!!canvasSession&&(next.status==='bound'?sameScope(canvasSession.scope,next):next.reason==='checking');
    // Keep only in-memory selection IDs during a transient recheck; the
    // private DOM and reads are still invalidated, and a new scope never inherits them.
    const keepSelections=next.status==='bound'?sameScope(selectionScope,next):next.reason==='checking';
    revision++;statusSettingsEditor.setScope(next);statusSettingsReader.clear();clearBoard(keepCanvas,keepSelections);snapshot=next;if(!keepSelections&&next.reason!=='checking')reminderRuntime?.reset();sharedStatusRetirement.setScope(next);
    if(next.status==='bound')selectionScope=next;
    if((next.status!=='bound'&&next.reason!=='checking')||(editor&&next.status==='bound'&&!sameScope(editor.scope,next)))clearEditor();
    if(next.status==='bound'){
      clearPassword();ui.formalEmail.value='';ui.rememberAccount.checked=false;
      status('本人確認が完了しました。','success');
    }else{
      if(next.reason==='signed-out'){clearPrivate();ui.formalEmail.value='';ui.rememberAccount.checked=false;}
      status(notices[next.reason]||'認証状態を確認できません。',waitReasons.has(next.reason)||loginReasons.has(next.reason)||next.reason==='email-unverified'?'neutral':'error');
      if(next.reason==='sign-in-failed')ui.status.dataset.level='error';
    }
    render();
    if(next.status==='bound'){void loadBoard();void loadStatusSettings();}
  }
  session=createStagedBrowserAccountSession({...adapters,clearPrivateState:clearPrivate});
  const unsubscribe=session.subscribe(publish);
  async function run(operation,ack){
    if(busy||disposed)return;
    busy=true;render();
    const before=revision;
    try{
      const result=await operation();
      if(!disposed)ack?.(result,revision===before);
    }catch{if(!disposed&&revision===before)status('処理を完了できませんでした。再試行してください。','error');}
    finally{busy=false;if(!disposed)render();}
  }
  function focusLogin(){if(!ui.authPanel.hidden)ui.formalEmail.focus();}
  function leave(switching=false){
    if(busy||disposed)return;
    if(snapshot.status==='bound'&&(ui.draft.value.trim()||editor||statusSettingsEditor.hasChanges()||sharedStatusRetirement.hasPending()||canvasSession?.view?.hasPending()||messagingHost?.hasDrafts())&&!window.confirm('未保存の入力や未確認の保存操作を破棄して続けますか？ 保存済みの可能性がある場合は一覧をご確認ください。'))return;
    clearPrivate();ui.formalEmail.value='';ui.rememberAccount.checked=false;
    void run(()=>session.signOut(),result=>{
      if(result.status==='signed-out'&&snapshot.reason==='signed-out'){
        status(switching?'別のアカウントでログインしてください。':'ログアウトしました。','success');
        queueMicrotask(focusLogin);
      }
    });
  }
  async function handleSharedStatusRetirement(kind){
    const selected=ui.formalStatusSettingsSelect.value;
    if(busy||snapshot.status!=='bound'||!selected||taskStates.includes(selected)||!ownStatusOptions)return;
    const privateFallback=async()=>{
      if(kind==='rename'){await statusSettingsEditor.rename();return;}
      if(window.confirm('ステータス「'+selected+'」を自分の設定から削除しますか？共有タスクで使用中の場合は削除できません。'))
        await statusSettingsEditor.deleteSelected(selected);
    };
    if(typeof reviewSharedStatusRetirement!=='function'||typeof writeSharedStatusRetirement!=='function'||
      snapshot.canWriteShared!==true||!['editor','admin'].includes(snapshot.role)){
      await privateFallback();return;
    }
    sharedStatusRetirement.setScope(snapshot);
    sharedStatusRetirement.setStatuses(ownStatusOptions);
    sharedStatusRetirement.select(selected);
    sharedStatusRetirement.setReplacement(kind==='rename'?ui.formalStatusSettingsRenameName.value:ui.formalStatusSettingsReplacement.value);
    const reviewed=kind==='rename'
      ?await sharedStatusRetirement.beginRename()
      :await sharedStatusRetirement.beginDelete();
    if(reviewed.status==='not-in-use'){await privateFallback();return;}
    if(reviewed.status!=='reviewed'){
      if(['forbidden','unauthenticated'].includes(reviewed.status))void session.refresh({force:true});
      return;
    }
    const target=reviewed.targetStatus;
    const message=kind==='rename'
      ?reviewed.count+'件の共有タスクで「'+selected+'」が使用されています。\n\n共有タスクの状態と自分のステータス設定を「'+target+'」へ変更します。\n\nタスクの他の情報と履歴は保持し、他の利用者の個人設定は変更しません。続行しますか？'
      :reviewed.count+'件の共有タスクで「'+selected+'」が使用されています。\n\n共有タスクの状態を「'+target+'」へ移行し、自分のステータス設定から「'+selected+'」を削除します。\n\nタスクの他の情報と履歴は保持し、他の利用者の個人設定は変更しません。続行しますか？';
    if(!window.confirm(message)){await sharedStatusRetirement.confirm(false);return;}
    const outcome=await sharedStatusRetirement.confirm(true);
    if(['forbidden','unauthenticated'].includes(outcome.status))void session.refresh({force:true});
  }
  on(ui.authForm,'submit',event=>{
    event.preventDefault();if(busy||!loginReasons.has(snapshot.reason))return;
    if(!ui.authForm.reportValidity())return;
    const email=ui.formalEmail.value.trim(),password=ui.password.value,remember=ui.rememberAccount.checked;
    clearPassword();
    void run(()=>session.signIn({email,password,remember}),(result,unchanged)=>{
      if(unchanged&&['invalid','not-ready','unavailable','sign-out-required'].includes(result.status))status('ログインを開始できません。認証状態をご確認ください。','error');
    });
  });
  on(ui.togglePassword,'click',()=>{if(busy)return;const show=ui.password.type==='password';ui.password.type=show?'text':'password';ui.togglePassword.setAttribute('aria-pressed',String(show));});
  on(ui.formalEmail,'change',clearPassword);
  on(window,'blur',mask);
  // Before a page can enter the back-forward cache, purge its private DOM and
  // invalidate in-flight reads. Returning always requires a fresh authority check.
  on(window,'pagehide',()=>{clearPrivate();ui.formalEmail.value='';ui.rememberAccount.checked=false;session.pause();});
  on(window,'pageshow',()=>{void session.resume();});
  on(document,'visibilitychange',()=>{if(document.hidden)mask();});
  on(ui.requestReset,'click',()=>{
    if(busy||!loginReasons.has(snapshot.reason))return;
    clearPassword();if(!ui.formalEmail.reportValidity())return;
    const email=ui.formalEmail.value.trim();
    void run(()=>session.requestPasswordReset(email),(result,unchanged)=>{
      if(!unchanged||!loginReasons.has(snapshot.reason))return;
      status(result.status==='reset-requested'?'メールアドレスが登録されている場合は、再設定の案内が届きます。':'再設定を要求できませんでした。通信状態をご確認ください。',result.status==='reset-requested'?'success':'error');
    });
  });
  on(ui.sendVerification,'click',()=>{
    if(snapshot.reason!=='email-unverified')return;
    void run(()=>session.requestEmailVerification(),(result,unchanged)=>{
      if(!unchanged||snapshot.reason!=='email-unverified')return;
      status(result.status==='verification-requested'?'確認メールを要求しました。受信したリンクから確認してください。':'確認メールを要求できませんでした。','neutral');
    });
  });
  on(ui.checkVerification,'click',()=>{
    if(snapshot.reason!=='email-unverified')return;
    void run(()=>session.checkEmailVerification(),result=>{if(snapshot.reason==='email-unverified')status(result.status==='verification-checked'?'まだ確認が完了していません。':'確認状態を取得できませんでした。','neutral');});
  });
  on(ui.signOut,'click',()=>leave());on(ui.switchAccount,'click',()=>leave(true));
  on(ui.lockedSignOut,'click',()=>leave());on(ui.verificationSignOut,'click',()=>leave());
  on(ui.formalBoardReload,'click',()=>void loadBoard());
  if(enableTaskLayout===true){
    on(ui.formalTaskLayoutSelect,'change',()=>{
      if(!taskLayoutControlsReady())return;
      const result=setFormalTaskLayoutV1(devicePreferenceStorage(),snapshot,layoutObserved.stored,ui.formalTaskLayoutSelect.value);
      renderTaskLayout(result.status==='conflict'?'別の画面で表示形式が変更されました。':result.status==='ok'?'':'保存を確認できませんでした。');renderTaskSort();
    });
    on(ui.formalTaskLayoutImport,'click',()=>{
      if(!taskLayoutControlsReady()||layoutObserved.stored!==null)return;
      const storage=devicePreferenceStorage(),scope=snapshot,owner=boardState,review=reviewLegacyTaskLayoutV1(storage,scope);
      if(review.status!=='available'){
        renderTaskLayout(review.status==='missing'?'旧版の表示形式は保存されていません。':'旧版の設定を引き継げません。');return;
      }
      const name=review.mode==='board'?'状態別ボード':review.mode==='timeline'?'タイムライン':'一覧';
      if(!window.confirm('旧版のルーム共通設定「'+name+'」を個人設定に引き継ぎますか？ 元の設定は変更しません。'))return;
      if(snapshot!==scope||boardState!==owner||!taskLayoutControlsReady())return;
      const result=importLegacyTaskLayoutV1(storage,scope,review.mode);
      renderTaskLayout(result.status==='ok'?'旧版の表示形式を引き継ぎました。':'引き継ぎを確認できませんでした。');renderTaskSort();
    });
    on(ui.formalTimelineRange,'change',()=>{if(taskTimelineControlsReady())saveTaskTimelinePeriod(ui.formalTimelineRange.value,timelineObserved.period.start);});
    on(ui.formalTimelineStart,'change',()=>{if(taskTimelineControlsReady())saveTaskTimelinePeriod(timelineObserved.period.range,ui.formalTimelineStart.value);});
    on(ui.formalTimelineToday,'click',()=>{if(taskTimelineControlsReady())saveTaskTimelinePeriod(timelineObserved.period.range,taskTimelineToday());});
    for(const [button,direction] of [[ui.formalTimelinePrevious,-1],[ui.formalTimelineNext,1]])on(button,'click',()=>{
      if(!taskTimelineControlsReady())return;
      const period=shiftFormalTimelineV1(timelineObserved.period,direction);if(period)saveTaskTimelinePeriod(period.range,period.start);
    });
    on(window,'storage',event=>{
      if(taskDisplayReady()&&!busy&&!editor&&!canvasSession&&(event.key===null||event.key===formalTaskLayoutKeyV1(snapshot)||event.key===formalTimelineKeyV1(snapshot))){renderTaskLayout();renderTaskSort();}
    });
    on(window,'focus',()=>{if(taskDisplayReady()&&!busy&&!editor&&!canvasSession){renderTaskLayout();renderTaskSort();}});
  }
  if(enableFormalTheme===true){
    on(ui.formalThemeSelect,'change',()=>{
      if(disposed||busy||snapshot.status!=='bound'||themeObserved?.scope!==snapshot)return;
      const result=setFormalThemeV1(devicePreferenceStorage(),snapshot,themeObserved.stored,ui.formalThemeSelect.value);
      renderFormalTheme(result.status==='ok'?'配色を保存しました。':result.status==='conflict'?'別の画面で配色が変更されました。':'配色の保存を確認できませんでした。');
    });
    on(window,'storage',event=>{if(!disposed&&!busy&&snapshot.status==='bound'&&(event.key===null||event.key===formalThemeKeyV1(snapshot)))renderFormalTheme();});
    on(window,'pageshow',()=>{if(!disposed&&!busy&&snapshot.status==='bound')renderFormalTheme();});
  }
  if(enableTaskFilters===true){
    on(ui.formalTaskSearch,'input',readTaskFilterControls);
    for(const id of Object.values(taskFilterFields))on(ui[id],'change',readTaskFilterControls);
    on(ui.formalTaskFilterPinned,'change',readTaskFilterControls);
    on(ui.formalTaskFilterReset,'click',()=>{if(taskDisplayReady())resetTaskDisplayFilters();});
    on(window,'focus',()=>renderTaskVisibility());
    on(document,'visibilitychange',()=>{if(!document.hidden)renderTaskVisibility();});
  }
  if(enableTaskSort===true){
    on(ui.formalTaskSort,'change',()=>{
      if(!taskSortReady()||!sortObserved)return;
      const result=setFormalTaskSortV1(devicePreferenceStorage(),snapshot,sortObserved.stored,ui.formalTaskSort.value);
      renderTaskSort(result.status==='conflict'?'別の画面で表示順が変更されました。':result.status==='ok'?'':'保存を確認できませんでした。');
    });
    on(ui.formalTaskSortImport,'click',()=>{
      if(!taskSortReady()||!sortObserved||sortObserved.stored!==null)return;
      const storage=devicePreferenceStorage(),scope=snapshot,review=reviewLegacyTaskSortV1(storage,scope);
      if(review.status!=='available'){renderTaskSort(review.status==='missing'?'この端末に旧版の表示順はありません。':'旧版の設定を引き継げません。');return;}
      const label=Array.from(ui.formalTaskSort.options).find(option=>option.value===review.mode)?.textContent;
      if(!label||!window.confirm('旧版のルーム共通の表示順「'+label+'」を、このアカウントの個人設定として引き継ぎますか？ 元の設定は変更しません。'))return;
      if(snapshot!==scope||!taskSortReady())return;
      const result=importLegacyTaskSortV1(storage,scope,review.mode);
      renderTaskSort(result.status==='ok'?'旧版の表示順を引き継ぎました。':'引き継ぎを確認できません。最新の設定をご確認ください。');
    });
    on(window,'storage',event=>{if(taskSortReady()&&(event.key===null||event.key===formalTaskSortKeyV1(snapshot)))renderTaskSort();});
    on(window,'focus',()=>{if(taskSortReady())renderTaskSort();});
    on(document,'visibilitychange',()=>{if(!document.hidden&&taskSortReady())renderTaskSort();});
  }
  if(favoriteImportEnabled){
    on(ui.formalFavoriteImportFile,'change',()=>void readFavoriteImportFile());
    on(ui.formalFavoriteImportCandidates,'change',syncFavoriteImportConfirm);
    on(ui.formalFavoriteImportAll,'click',()=>{
      if(!favoriteImportReview||!favoriteImportCurrent(favoriteImportReview))return;
      for(const box of favoriteImportBoxes())box.checked=true;
      syncFavoriteImportConfirm();
    });
    on(ui.formalFavoriteImportConfirm,'click',confirmFavoriteImport);
    on(ui.formalFavoriteImportCancel,'click',()=>resetFavoriteImport('取り込みを中止しました。'));
    on(ui.formalFavoriteImport,'toggle',()=>{if(!ui.formalFavoriteImport.open)resetFavoriteImport();});
  }
  if(enableTaskFavorites===true){
    on(ui.formalTaskFavoriteOnly,'change',()=>{
      if(!favoriteScopeReady())return;
      favoriteOnly=ui.formalTaskFavoriteOnly.checked;renderTaskFavorites();
    });
    for(const list of displayTaskLists())on(list,'click',event=>{
      const button=event.target?.closest?.('[data-formal-task-favorite]');
      if(!button||button.disabled||!list.contains(button)||!favoriteScopeReady())return;
      const id=button.dataset.formalTaskFavorite,card=button.closest('[data-formal-task-id]');
      if(card?.dataset.formalTaskId!==id||!boardState.data.tasks.some(row=>row.id===id))return;
      const expected=button.getAttribute('aria-pressed')==='true';
      const result=setFormalTaskFavoriteV1(devicePreferenceStorage(),snapshot,id,expected,!expected);
      renderTaskFavorites(result.status==='conflict'?'別の画面で設定が変更されました。':result.status!=='ok'?'保存を確認できませんでした。':'');
    });
    on(window,'storage',event=>{
      if(!favoriteScopeReady())return;
      if(event.key===null||displayTaskCards().some(card=>formalTaskFavoriteKeyV1(snapshot,card.dataset.formalTaskId)===event.key))renderTaskFavorites();
    });
  }
  on(ui.formalInboxRefresh,'click',()=>void refreshInbox());
  if(typeof readInboxFeed==='function'){
    const timer=window.setInterval(()=>void refreshInbox(),30000);
    abort.signal.addEventListener('abort',()=>window.clearInterval(timer),{once:true});
    on(document,'visibilitychange',()=>{if(!document.hidden)void refreshInbox();});
    on(window,'focus',()=>void refreshInbox());
  }
  on(ui.formalStatusSettingsReload,'click',()=>{if(!busy&&!ui.formalStatusSettingsPanel.hidden&&snapshot.status==='bound')void loadStatusSettings();});
  on(ui.formalStatusSettingsName,'input',()=>statusSettingsEditor.setDraft(ui.formalStatusSettingsName.value));
  on(ui.formalStatusSettingsName,'keydown',event=>{if(event.key==='Enter'&&!event.isComposing){event.preventDefault();void statusSettingsEditor.add();}});
  on(ui.formalStatusSettingsAdd,'click',()=>void statusSettingsEditor.add());
  on(ui.formalStatusSettingsSelect,'change',()=>statusSettingsEditor.select(ui.formalStatusSettingsSelect.value));
  on(ui.formalStatusSettingsUp,'click',()=>void statusSettingsEditor.move('up'));
  on(ui.formalStatusSettingsDown,'click',()=>void statusSettingsEditor.move('down'));
  on(ui.formalStatusSettingsRenameName,'input',()=>{statusSettingsEditor.setRenameDraft(ui.formalStatusSettingsRenameName.value);sharedStatusRetirement.setReplacement(ui.formalStatusSettingsRenameName.value);});
  on(ui.formalStatusSettingsReplacement,'change',()=>sharedStatusRetirement.setReplacement(ui.formalStatusSettingsReplacement.value));
  on(ui.formalStatusSettingsRenameName,'keydown',event=>{if(event.key==='Enter'&&!event.isComposing){event.preventDefault();void handleSharedStatusRetirement('rename');}});
  on(ui.formalStatusSettingsRename,'click',()=>void handleSharedStatusRetirement('rename'));
  on(ui.formalStatusSettingsDelete,'click',()=>{if(!ui.formalStatusSettingsDelete.disabled)void handleSharedStatusRetirement('delete');});
  on(ui.formalSharedStatusRetry,'click',()=>void sharedStatusRetirement.retry());
  on(ui.formalSharedStatusDiscard,'click',()=>{if(window.confirm('共有変更の保存結果は未確認です。操作を破棄して最新の一覧を読み込みますか？'))sharedStatusRetirement.discard();});
  on(ui.formalStatusSettingsRetry,'click',()=>void statusSettingsEditor.retry());
  on(ui.formalStatusSettingsDiscard,'click',()=>{if(window.confirm('保存済みの可能性があります。未確認の操作を破棄し、最新の一覧を読み込みますか？'))statusSettingsEditor.discard();});
  on(ui.formalStickyCanvasOpen,'click',openCanvas);
  on(ui.formalStickyCanvasClose,'click',closeCanvas);
  on(ui.formalScheduleSelect,'change',()=>{scheduleSelection=ui.formalScheduleSelect.value;renderEditor();});
  on(ui.formalScheduleEdit,'click',()=>openSchedule(ui.formalScheduleSelect.value));
  on(ui.formalScheduleAdd,'click',()=>openSchedule());
  if(enableBusinessMemo===true){on(ui.formalMemoAdd,'click',()=>openMemo());on(ui.formalMemoEdit,'click',()=>openMemo(ui.formalMemoSelect.value));}
  if(enableBoardConfig===true){on(ui.formalConfigOpen,'click',openBoardConfig);on(ui.formalConfigAction,'change',()=>{if(editor?.type==='board-config'&&editor.state==='editing'){ui.formalConfigName.value='';ui.formalConfigNewName.value='';ui.formalConfigColor.value='#7c5cff';ui.formalConfigDirection.value='up';renderEditor();}});}
  if(enableScheduleBatch===true)on(ui.formalScheduleCopy,'click',()=>openSchedule(ui.formalScheduleSelect.value,true));
  on(ui.formalScheduleTaskAdd,'click',()=>openScheduleTask(ui.formalScheduleSelect.value));
  on(ui.formalTaskSelect,'change',renderEditor);
  if(enableTaskLinks===true){
    on(ui.formalTaskLinkSource,'change',()=>inspectTaskLinks(ui.formalTaskLinkSource.value));
    on(ui.formalTaskLinkKind,'change',renderEditor);
    on(ui.formalTaskLinkAdd,'click',()=>{if(!ui.formalTaskLinkAdd.disabled)openTaskLinkOperation(ui.formalTaskLinkKind.value,ui.formalTaskLinkPeer.value,true);});
    on(ui.formalTaskFollowup,'click',()=>{if(!ui.formalTaskFollowup.disabled)void openEditor('task',null,null,null,taskLinkSelection);});
    on(ui.formalTaskLinksSection,'click',event=>{
      const remove=event.target?.closest?.('[data-formal-link-remove]'),navigate=event.target?.closest?.('[data-formal-link-navigate]');
      if(remove&&!remove.disabled&&ui.formalTaskLinksSection.contains(remove))openTaskLinkOperation(remove.dataset.formalLinkKind,remove.dataset.formalLinkRemove,false);
      if(navigate&&!navigate.disabled&&ui.formalTaskLinksSection.contains(navigate))inspectTaskLinks(navigate.dataset.formalLinkNavigate,true);
    });
    for(const list of taskLists())on(list,'click',event=>{const button=event.target?.closest?.('[data-formal-link-inspect]');if(button&&!button.disabled&&list.contains(button))inspectTaskLinks(button.dataset.formalLinkInspect,true);});
  }
  if(enablePersonalReminders===true){
    on(document,'visibilitychange',scheduleReminderSync);
    on(window,'focus',scheduleReminderSync);
    on(ui.draft,'input',scheduleReminderSync);
    on(ui.formalStatusSettingsPanel,'input',scheduleReminderSync);
    on(ui.formalStatusSettingsPanel,'change',scheduleReminderSync);
    on(ui.formalReminderNotificationPermission,'click',()=>{
      const native=window.Notification;
      if(!reminderContext()||reminderPermissionPending||typeof native?.requestPermission!=='function'||native.permission!=='default')return;
      reminderPermissionPending=true;renderReminderNotificationPermission(true);
      let permission;
      try{permission=native.requestPermission();}catch{permission=null;}
      Promise.resolve(permission).catch(()=>{}).finally(()=>{reminderPermissionPending=false;scheduleReminderSync();});
    });
    on(ui.formalReminderTaskSelect,'change',renderEditor);
    on(ui.formalReminderSet,'click',()=>openPersonalReminder(false));
    on(ui.formalReminderClear,'click',()=>openPersonalReminder(true));
    on(ui.formalReminderFields,'click',event=>{
      const button=event.target?.closest?.('[data-formal-reminder-preset]');
      if(!button||ui.formalReminderFields.disabled||editor?.type!=='personal-reminder'||editor.clear||editor.state!=='editing')return;
      const now=Date.now(),preset=button.dataset.formalReminderPreset;
      let at=preset==='30m'?now+1800000:preset==='1h'?now+3600000:null;
      if(preset==='tomorrow9'){
        const wall=new Date(now+32400000);wall.setUTCDate(wall.getUTCDate()+1);wall.setUTCHours(9,0,0,0);at=wall.getTime()-32400000;
      }
      if(at!==null){ui.formalReminderAt.value=reminderInputAt(at);ui.formalReminderAt.focus();}
    });
  }
  if(enableTaskMerge===true){
    on(ui.formalTaskMergeTarget,'change',renderEditor);
    on(ui.formalTaskMergeOpen,'click',()=>{if(!ui.formalTaskMergeOpen.disabled)void openTaskMerge();});
    if(enableTaskArchive===true)on(ui.formalArchivedTasks,'click',event=>{
      const button=event.target?.closest?.('[data-formal-merge-target]');
      if(!button||button.disabled||editor||!ui.formalArchivedTasks.contains(button)||!sameScope(boardState?.data,snapshot))return;
      const target=findTaskCard(button.dataset.formalMergeTarget);if(!target)return;
      if(ui.formalArchivedTasks.contains(target))ui.formalTaskArchiveSection.open=true;
      target.scrollIntoView({block:'nearest'});target.focus({preventScroll:true});
    });
  }
  if(enableTaskArchive===true){
    on(ui.formalTaskArchive,'click',()=>openTaskArchive(ui.formalTaskSelect.value));
    on(ui.formalArchivedTasks,'click',event=>{
      const button=event.target?.closest?.('[data-formal-archive-restore]');
      if(button&&!button.disabled&&ui.formalArchivedTasks.contains(button))openTaskArchive(button.dataset.formalArchiveRestore,true);
    });
  }
  for(const list of taskLists())on(list,'change',event=>{
    const input=event.target;if(input.dataset?.taskActivityAction!=='checklist-set'||input.disabled)return;
    const next=input.checked,row=boardState?.data?.tasks.find(item=>item.id===input.dataset.taskId),item=row?.collections?.checklist.find(value=>value.id===input.dataset.itemId);
    if(!item)return;
    // The checkbox represents confirmed state, not an optimistic write.
    input.checked=item.done;openTaskActivity(row.id,'checklist-set',item.id,next);
  });
  for(const list of taskLists())on(list,'click',event=>{
    const button=event.target.closest?.('[data-task-activity-action="comment-add"]');
    if(button&&!button.disabled)openTaskActivity(button.dataset.taskId,'comment-add');
  });
  on(ui.formalTaskEdit,'click',()=>void openEditor('task',ui.formalTaskSelect.value));
  on(ui.formalTaskAdd,'click',()=>void openEditor('task'));
  if(recurrenceFields){
    on(ui.formalTaskRecurring,'click',openRecurringEditor);
    on(ui.formalTaskRecurringMode,'change',()=>{
      if(editor?.type!=='task-recurring'||editor.state!=='editing'||ui.formalTaskRecurringActions.disabled)return;
      const mode=ui.formalTaskRecurringMode.value;
      if(mode!=='status'&&!(mode==='delete'&&editor.hint.deleteScopes.length)&&!(mode==='rule'&&editor.hint.canEditRule))return;
      editor.recurringMode=mode;ui.formalEditStatus.textContent='';renderEditor();
    });
    on(ui.formalTaskRecurringScope,'change',()=>{
      if(editor?.type==='task-recurring'&&editor.state==='editing'&&!ui.formalTaskRecurringScope.disabled&&editor.hint.deleteScopes.includes(ui.formalTaskRecurringScope.value))editor.deleteScope=ui.formalTaskRecurringScope.value;
    });
    on(ui.formalTaskRecurrenceFields,'change',()=>{if(editor?.state==='editing')renderEditor();});
  }
  if(enableTaskDuplicate===true)on(ui.formalTaskDuplicate,'click',openTaskDuplicate);
  if(enableTaskBulk===true){
    on(ui.formalTaskBulkOpen,'click',openTaskBulk);
    on(ui.formalTaskBulkStatus,'change',()=>{
      if(editor?.type!=='task-bulk'||editor.state!=='editing'||ui.formalTaskBulkFields.disabled)return;
      editor.bulkStatus=ui.formalTaskBulkStatus.value;renderEditor();
    });
    on(ui.formalTaskBulkRows,'change',event=>{
      if(editor?.type!=='task-bulk'||editor.state!=='editing'||ui.formalTaskBulkFields.disabled)return;
      const checkbox=event.target;
      if(!checkbox.matches('input[type="checkbox"]')||!editor.bulkRows.some(row=>row.taskKey===checkbox.value))return;
      if(checkbox.checked&&editor.bulkIds.size<taskBulkMaxItemsV1)editor.bulkIds.add(checkbox.value);
      else if(!checkbox.checked)editor.bulkIds.delete(checkbox.value);
      checkbox.checked=editor.bulkIds.has(checkbox.value);renderEditor();
    });
  }
  if(enableTaskTemplates===true){on(ui.formalTemplateApply,'click',()=>void openEditor('task',null,ui.formalTemplateSelect.value));on(ui.formalTemplateAdd,'click',()=>openTaskTemplate());on(ui.formalTemplateEdit,'click',()=>openTaskTemplate(ui.formalTemplateSelect.value));}
  on(ui.formalTaskStatus,'click',()=>openEditor('task-status',ui.formalTaskSelect.value));
  on(ui.formalKnowledgeOpen,'click',()=>void openKnowledge());
  on(ui.formalKnowledgeFields,'input',()=>{if(editor?.type==='knowledge'&&editor.state==='editing'&&!ui.formalKnowledgeFields.hidden)editor.draft=knowledgeFields.read();});
  on(ui.formalEditTaskState,'change',()=>{
    if((editor?.type==='task-status'||editor?.type==='task-recurring'&&editor.recurringMode==='status')&&editor.state==='editing'&&!ui.formalEditTaskState.disabled)editor.statusDraft=ui.formalEditTaskState.value;
    renderEditor();
  });
  on(ui.formalTodoSelect,'change',()=>{todoSelection=ui.formalTodoSelect.value;renderEditor();});
  on(ui.formalTodoMoveUp,'click',()=>openTodoReorder('up'));
  on(ui.formalTodoMoveDown,'click',()=>openTodoReorder('down'));
  // Native desktop drag/drop; keep up/down buttons as the keyboard/touch
  // alternative. Never put private row IDs or text on the drag clipboard.
  function eventTodoRow(event){
    const row=event.target?.closest?.('[data-formal-todo-id]');
    return row&&row.parentElement===ui.formalTodos?row:null;
  }
  function dropPlacement(event){
    const row=eventTodoRow(event),drag=todoDrag;
    if(!drag||!canDragTodo(drag.id)||drag.board!==boardState||drag.scope!==snapshot||!row?.draggable||!event.dataTransfer)return null;
    const targetId=row.dataset.formalTodoId,items=segmentFor(boardState.data,drag.id)?.items??[];
    const source=items.findIndex(item=>item.id===drag.id),target=items.findIndex(item=>item.id===targetId);
    if(source<0||target<0||source===target)return null;
    const rect=row.getBoundingClientRect(),fraction=(event.clientY-rect.top)/Math.max(1,rect.height);
    const after=fraction<0.4?false:fraction>0.6?true:source<target;
    if(target-(source<target?1:0)+(after?1:0)===source)return null;
    return {...drag,targetId,after,row};
  }
  on(ui.formalTodos,'dragstart',event=>{
    clearTodoDrag();const row=eventTodoRow(event);
    if(!row?.draggable||!event.dataTransfer||!canDragTodo(row.dataset.formalTodoId)){event.preventDefault();return;}
    todoDrag={id:row.dataset.formalTodoId,board:boardState,scope:snapshot};
    event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain','formal-todo-move');
  });
  on(ui.formalTodos,'dragover',event=>{
    clearDropMarkers();const placement=dropPlacement(event);
    if(!placement)return;
    event.preventDefault();event.dataTransfer.dropEffect='move';placement.row.dataset.formalTodoDrop=placement.after?'after':'before';
  });
  on(ui.formalTodos,'dragleave',clearDropMarkers);
  on(ui.formalTodos,'drop',event=>{
    const placement=dropPlacement(event);clearTodoDrag();
    if(!placement)return;
    event.preventDefault();openTodoReorder(null,placement);
  });
  on(window,'dragend',clearTodoDrag);
  on(ui.formalTodoEdit,'click',()=>openEditor('todo',ui.formalTodoSelect.value));
  if(enableTodoPromotion===true)on(ui.formalTodoPromote,'click',()=>void openEditor('task',null,null,ui.formalTodoSelect.value));
  on(ui.formalTodoAdd,'click',()=>openEditor('todo'));
  on(ui.formalStickySelect,'change',()=>{stickySelection=ui.formalStickySelect.value;renderEditor();});
  on(ui.formalStickyAdd,'click',()=>openSticky('sticky-create'));
  on(ui.formalStickyEdit,'click',()=>openSticky('sticky-content',ui.formalStickySelect.value));
  on(ui.formalStickyAppearance,'click',()=>openSticky('sticky-appearance',ui.formalStickySelect.value));
  on(ui.formalStickyLayout,'click',()=>openSticky('sticky-layout',ui.formalStickySelect.value));
  on(ui.formalStickyMoveUp,'click',()=>openSticky('sticky-move',ui.formalStickySelect.value,'up'));
  on(ui.formalStickyMoveDown,'click',()=>openSticky('sticky-move',ui.formalStickySelect.value,'down'));
  on(ui.formalTaskMentionLoad,'click',()=>void loadTaskMentionOptions());
  on(ui.formalTaskMentionAdd,'click',insertTaskMention);
  on(ui.formalEditForm,'submit',event=>{event.preventDefault();void saveEditor();});
  on(ui.formalEditDelete,'click',()=>void saveEditor(true));
  on(ui.formalEditCancel,'click',closeEditor);
  on(ui.retry,'click',()=>void run(()=>session.refresh({force:true})));
  on(window,'beforeunload',event=>{if(snapshot.status==='bound'&&(ui.draft.value.trim()||editor))event.preventDefault();});
  if(typeof mountMessaging==='function'){
    try{
      messagingHost=mountMessaging({document,session,readScope:()=>disposed?null:snapshot,
        readProjection:()=>!disposed&&snapshot.status==='bound'&&boardState?.status==='ready'&&sameScope(boardState.data,snapshot)?boardState.data:null,
        focusRecord:focusMessagingRecord});
      if(['publish','purge','hasDrafts','dispose'].some(key=>typeof messagingHost?.[key]!=='function'))throw new Error('Disposable formal messaging host required');
      messagingHost.publish();
    }catch{
      disposeMessaging();
      const host=document.getElementById('formalMessagingHost'),notice=document.getElementById('formalMessagingNotice');
      if(host&&notice){host.hidden=false;notice.textContent='メッセージ機能を開始できませんでした。管理者にご確認ください。';}
    }
  }
  void session.setRoom(roomId);
  return Object.freeze({refresh:()=>session.refresh({force:true}),async dispose(){disposed=true;abort.abort();unsubscribe();disposeMessaging();clearPrivate();ui.privatePanel.hidden=true;ui.displayName.textContent='-';ui.role.textContent='-';ui.writeAccess.textContent='-';await session.dispose();}});
}
