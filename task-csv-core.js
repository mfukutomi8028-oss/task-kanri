// タスクCSVの読み書きと取り込み計画。画面にも保存先にも触れず、保存できる形のデータまでを作る。
(function installTaskCsvCore(root) {
  'use strict';

  const core = root.WorkBoardProjectCore, links = root.WorkBoardImportLinks;
  const LIMITS = Object.freeze({ bytes: 5 * 1024 * 1024, rows: 1000, title: 80, requester: 40, tags: 80, body: 6000 });
  const PRIORITIES = Object.freeze(['緊急', '高', '中', '低']);

  // 見出しの別名。Backlog・Jooto・Trello・Asana と、このボード自身の書き出しで使われる名前。
  const FIELDS = Object.freeze([
    { key: 'title', label: '件名', names: ['件名', 'タスク名', 'タイトル', '課題名', 'カード名', 'title', 'name', 'card name', 'task name', 'subject', 'summary'] },
    { key: 'description', label: '説明', names: ['説明', '説明欄', '説明文', '詳細', '内容', '本文', 'メモ', 'description', 'card description', 'notes', 'body'] },
    { key: 'status', label: '状態', names: ['状態', 'ステータス', '進捗', 'status', 'state'] },
    { key: 'priority', label: '優先度', names: ['優先度', '重要度', 'priority'] },
    { key: 'category', label: '分類', names: ['分類', 'カテゴリ', 'カテゴリー', 'カテゴリー名', 'カテゴリ名', '種別', '種別名', 'category', 'type'] },
    { key: 'assignee', label: '担当者', names: ['担当者', 'タスク担当者', '担当', 'assignee', 'assigned to', 'members', 'owner'] },
    { key: 'requester', label: '依頼元', names: ['依頼元', '依頼者', '依頼部署', '部署', 'requester', 'requested by'] },
    { key: 'dueDate', label: '期限日', names: ['期限日', '期限', 'タスク締切日', '締切日', '締切', '期日', 'due date', 'due', 'deadline'] },
    { key: 'dueTime', label: '期限時刻', names: ['期限時刻', 'タスク締切時間', '締切時間', 'due time'] },
    { key: 'startDate', label: '開始日', names: ['開始日', 'タスク開始日', 'start date', 'start'] },
    { key: 'tags', label: 'タグ', names: ['タグ', 'ラベル', 'tags', 'labels', 'label'] },
    { key: 'list', label: 'リスト名', names: ['リスト名', 'リスト', 'セクション', 'list name', 'list', 'section/column', 'section'] },
    { key: 'checklist', label: 'チェックリスト', names: ['チェックリスト', 'checklist', 'checklists'] },
    { key: 'checkItem', label: 'チェック項目（1行に1つ）', names: ['アイテム名'] },
    { key: 'checkDone', label: 'チェック項目の完了', names: ['アイテム完了フラグ'] },
    { key: 'createdAt', label: '作成日', names: ['作成日', '作成日時', '登録日', '登録日時', 'created at', 'created date', 'created'] },
    { key: 'completedAt', label: '完了日', names: ['完了日', '完了日時', '実績完了日', 'completed at', 'completed date', 'completed on'] },
    { key: 'key', label: '元の番号（親を探すため）', names: ['キー', '課題キー', 'タスクid', 'issue key', 'key', 'task id', 'card id', 'id'] },
    { key: 'parent', label: '親のタスク（番号か件名）', names: ['親課題キー', '親課題', '親タスク', '親', 'parent issue key', 'parent key', 'parent task', 'parent issue', 'parent'] },
    { key: 'milestone', label: 'マイルストーン', names: ['マイルストーン', 'マイルストーン名', 'milestone', 'milestones'] },
    { key: 'estimate', label: '予定時間', names: ['予定時間', '見積時間', '見積もり時間', 'estimated hours', 'estimated time', 'estimate'] },
    { key: 'actual', label: '実績時間', names: ['実績時間', '作業時間', 'actual hours', 'actual time', 'actual'] }
  ]);

  const STATUS_WORDS = Object.freeze([
    { target: '完了', words: ['完了', '完了済み', '済', '済み', '終了', 'done', 'closed', 'complete', 'completed', 'クローズ'] },
    { target: '確認待ち', words: ['確認待ち', '処理済み', '確認中', 'レビュー', 'レビュー中', 'resolved', 'review', 'in review', 'waiting'] },
    { target: '保留', words: ['保留', '保留中', '中断', 'on hold', 'pending', 'hold'] },
    { target: '対応中', words: ['対応中', '処理中', '進行中', '作業中', '着手中', 'doing', 'in progress', 'inprogress', 'working'] },
    { target: '未着手', words: ['未着手', '未対応', '未処理', '新規', 'to do', 'todo', 'open', 'not started', 'new', 'backlog'] }
  ]);
  const PRIORITY_WORDS = Object.freeze({
    緊急: ['緊急', '至急', '最高', 'urgent', 'critical', 'highest'], 高: ['高', '高い', 'high'],
    中: ['中', '普通', '通常', 'medium', 'normal'], 低: ['低', '低い', 'low', 'lowest']
  });

  const fold = value => String(value ?? '').normalize('NFKC').replace(/[\s　]+/g, ' ').trim().toLowerCase();
  const foldHeader = value => fold(value).replace(/^[[【(]\s*|\s*[\]】)]$/g, '');
  const fold0 = value => fold(value).replace(/\s/g, '');

  // UTF-8 として正しくなければ、日本語版Excelが保存する Shift_JIS とみなす。
  // Excelのファイル（xlsxはZIP、xlsは複合ファイル）。文字として読むと、意味のない見出しが並んでしまう。
  function isWorkbook(buffer) {
    const [a, b, c, d] = new Uint8Array(buffer.slice(0, 4));
    return (a === 0x50 && b === 0x4b && c === 3 && d === 4) || (a === 0xd0 && b === 0xcf && c === 0x11 && d === 0xe0);
  }
  function decode(buffer) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { return new TextDecoder('shift_jis').decode(bytes); }
  }

  function parse(source, fixedDelimiter = '') {
    const text = String(source || '').replace(/^\ufeff/, '');
    const firstLine = text.slice(0, (text.search(/[\r\n]/) + 1 || text.length + 1) - 1);
    const delimiter = fixedDelimiter || (firstLine.includes('\t') && !firstLine.includes(',') ? '\t'
      : firstLine.includes(';') && !firstLine.includes(',') ? ';' : ',');
    const rows = [];
    let row = [], cell = '', quoted = false, wasQuoted = false;
    const endCell = () => { row.push(cell); cell = ''; wasQuoted = false; };
    const endRow = () => { endCell(); if (row.some(value => value.trim())) rows.push(row); row = []; };
    for (let index = 0; index < text.length; index += 1) {
      const char = text[index];
      if (quoted) {
        if (char !== '"') cell += char;
        else if (text[index + 1] === '"') { cell += '"'; index += 1; }
        else quoted = false;
      } else if (char === '"' && !cell && !wasQuoted) { quoted = true; wasQuoted = true; }
      else if (char === delimiter) endCell();
      else if (char === '\n') endRow();
      else if (char === '\r') { if (text[index + 1] !== '\n') endRow(); }
      else cell += char;
    }
    if (quoted) throw new Error('unclosed-quote');
    if (cell || row.length) endRow();
    return rows;
  }

  // 表計算ソフトが数式として実行する先頭文字を無害化する。取り込み時は restoreCell で戻す。
  const RISKY = /^[=+\-@\t\r]/;
  const guardCell = value => RISKY.test(value) && !/^[+-]?\d+(\.\d+)?$/.test(value) ? `'${value}` : value;
  const restoreCell = value => /^'[=+\-@\t\r]/.test(value) ? value.slice(1) : value;

  function stringify(rows) {
    return `\ufeff${rows.map(row => row.map(value => {
      const text = guardCell(String(value ?? ''));
      return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    }).join(',')).join('\r\n')}\r\n`;
  }

  const pad = value => String(value).padStart(2, '0');
  const toDate = value => { const d = new Date(value); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const toStamp = value => { if (!(value > 0)) return ''; const d = new Date(value); return `${toDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };

  // 値は、読み取り直せるように桁区切りや「2027/01/15」への書き換えをしない形で出す。
  const plainField = (field, value) => value === undefined || value === null || value === false ? ''
    : field.type === 'check' ? 'はい' : Array.isArray(value) ? value.join('、') : String(value);
  // プロジェクトに足した項目は、同じ名前を1つの列にまとめる。決まった見出しと同じ名前には印を付ける。
  function exportTasks(tasks, projects = [], starts = {}) {
    const byId = new Map((projects || []).map(project => [project.id, project]));
    const used = [...new Set(tasks.map(task => task.projectId).filter(id => byId.has(id)))].map(id => byId.get(id));
    const lists = new Map(used.map(project => [project.id, core.fieldList(project)])), names = [...new Set([...lists.values()].flat().map(field => field.name))];
    const base = ['件名', '説明', '状態', '優先度', '分類', '担当者', '依頼元', '開始日', '期限日', '期限時刻', 'タグ', 'チェックリスト', '作成日', '完了日', '完了の理由'];
    const extraHead = [...(used.length ? ['プロジェクト'] : []), ...names.map(name => base.includes(name) || name === 'プロジェクト' ? `${name}（追加の項目）` : name)];
    const extra = task => [...(used.length ? [byId.get(task.projectId)?.name || ''] : []), ...names.map(name => {
      const field = lists.get(task.projectId)?.find(item => item.name === name);
      return field ? plainField(field, task.fields?.[field.id]) : '';
    })];
    return stringify([
      [...base, ...extraHead],
      ...tasks.map(task => [task.title, task.description, task.status, task.priority, task.category, task.assignee,
        task.requester, starts[task.id]?.date || '', task.dueDate, task.dueTime, (task.tags || []).join(', '),
        (task.checklist || []).map(item => `[${item.done ? 'x' : ' '}] ${item.text}`).join('\n'),
        toStamp(task.createdAt), toStamp(task.completedAt), task.completed ? task.completedReason || '対応済み' : '', ...extra(task)])
    ]);
  }
  const exportSchedules = items => stringify([
    ['件名', '開始', '終了', '場所', '分類', '担当者', 'メモ'],
    ...items.map(item => [item.title, toStamp(new Date(item.startAt).getTime()), toStamp(new Date(item.endAt).getTime()),
      item.location, item.category, item.assignee, item.memo])
  ]);
  const exportMemos = items => stringify([
    ['件名', '本文', '分類', 'タグ', '更新日'],
    ...items.map(item => [item.title, item.body, item.category, (item.tags || []).join(', '), toStamp(Number(item.updatedAt))])
  ]);
  const exportKnowledge = items => stringify([
    ['件名', '概要', '症状', '対応', '確認点'],
    ...items.map(item => [item.title, item.summary, item.symptom, item.action, item.checkpoint])
  ]);

  // 見出しごとの列番号。別名の並び順を優先度とし、同じ列を2つの項目へ割り当てない。
  // fields は、取り込み先のプロジェクトに足した項目。見出しが同じ名前の列へ割り当てる。
  function guessMapping(headers, fields = []) {
    const folded = headers.map(foldHeader), used = new Set(), mapping = {};
    for (const { id, name } of fields) {
      const index = folded.findIndex((header, at) => (header === foldHeader(name) || header === foldHeader(`${name}（追加の項目）`)) && !used.has(at));
      mapping[`field:${id}`] = index;
      if (index >= 0) used.add(index);
    }
    for (const { key, names } of FIELDS) {
      mapping[key] = -1;
      for (const name of names) {
        const index = folded.findIndex((header, at) => header === fold(name) && !used.has(at));
        if (index < 0) continue;
        mapping[key] = index; used.add(index); break;
      }
    }
    return mapping;
  }

  const realDate = (year, month, day) => {
    const d = new Date(year, month - 1, day);
    return year >= 1970 && year <= 9999 && d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day;
  };
  // 日と月の順は、どちらかが13以上の値が列にあるときだけ決められる。矛盾する場合も決めない。
  function dayMonthOrder(values) {
    let dayFirst = false, monthFirst = false;
    for (const value of values) {
      const match = fold(value).match(/^(\d{1,2})[/.-](\d{1,2})[/.-]\d{4}\b/);
      if (!match) continue;
      if (Number(match[1]) > 12) dayFirst = true;
      if (Number(match[2]) > 12) monthFirst = true;
    }
    return dayFirst === monthFirst ? '' : dayFirst ? 'day' : 'month';
  }
  // now を渡すと、「1/20」「1月20日」のような年のない日付も読む。60日より前になる日付は、来年とみなす。
  function parseMoment(value, order = '', now = 0) {
    const text = fold(value);
    if (!text) return null;
    const short = now && text.match(/^(\d{1,2})\s*[/.\-月]\s*(\d{1,2})(?![\d/.\-])\s*日?(.*)$/);
    if (short) {
      const at = add => parseMoment(`${new Date(now).getFullYear() + add}/${short[1]}/${short[2]}${short[3]}`), moment = at(0);
      return moment && new Date(`${moment.date}T23:59`).getTime() >= now - 60 * 86400000 ? moment : at(1) || moment;
    }
    if (/^\d{4}-\d{2}-\d{2}t.*(z|[+-]\d{2}:?\d{2})$/.test(text)) {
      const d = new Date(text.toUpperCase());
      return Number.isFinite(d.getTime()) ? { date: toDate(d), time: `${pad(d.getHours())}:${pad(d.getMinutes())}` } : null;
    }
    let year, month, day, rest;
    let match = text.match(/^(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?(.*)$/) || text.match(/^(\d{4})(\d{2})(\d{2})()$/);
    if (match) [year, month, day] = match.slice(1, 4).map(Number);
    else {
      match = text.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(.*)$/);
      if (!match || !order) return null;
      year = Number(match[3]);
      [month, day] = order === 'month' ? [Number(match[1]), Number(match[2])] : [Number(match[2]), Number(match[1])];
    }
    rest = match[4];
    if (!realDate(year, month, day)) return null;
    return { date: `${year}-${pad(month)}-${pad(day)}`, time: parseTime(rest.replace(/^\s*(\([^)]*\))?\s*t?\s*/, '')) };
  }
  function parseTime(value) {
    const match = fold(value).match(/^(\d{1,2})\s*[:時]\s*(\d{1,2})?/);
    if (!match || Number(match[1]) > 23 || Number(match[2] || 0) > 59) return '';
    return `${pad(match[1])}:${pad(match[2] || 0)}`;
  }

  const matchBoard = (value, options) => options.find(option => fold0(option) === fold0(value)) || '';
  function matchStatus(value, board) {
    const exact = matchBoard(value, board.statuses);
    if (exact) return exact;
    const group = STATUS_WORDS.find(item => item.words.some(word => fold0(word) === fold0(value)));
    return group ? matchBoard(group.target, board.statuses) : '';
  }
  const matchPriority = value => PRIORITIES.find(name => PRIORITY_WORDS[name].some(word => fold0(word) === fold0(value))) || '';
  function matchCategory(value, board) { return matchBoard(value, board.categories); }
  function matchAssignee(value, board) {
    const names = String(value).split(/[,;、\n]/).map(fold0).filter(Boolean);
    const hit = names.length === 1 ? board.assignees.find(option => fold0(option) === names[0]) : '';
    if (hit) return hit;
    // 「山田 太郎」のように姓名で書かれた値は、該当者が1人だけのときに限り対応づける。
    const candidates = names.length === 1 ? board.assignees.filter(option => names[0].startsWith(fold0(option))) : [];
    return candidates.length === 1 ? candidates[0] : '';
  }
  const MATCHERS = { status: matchStatus, category: matchCategory, assignee: matchAssignee, priority: matchPriority };
  const matchValue = (field, value, board) => value ? MATCHERS[field](value, board) : '';

  function fallbackFor(field, board) {
    if (field === 'status') return board.statuses.find(status => status === '未着手')
      || board.statuses.find(status => status !== '完了') || board.statuses[0];
    if (field === 'category') return matchBoard('その他', board.categories) || board.categories[0];
    if (field === 'assignee') return board.assignees.includes(board.currentUser) ? board.currentUser : board.assignees[0] || '';
    return '中';
  }

  // 元データに出てくる値と、割り当て先。画面で選び直した値は choices から受け取る。
  function collectValues(records, mapping, board, choices = {}) {
    const result = {};
    for (const field of ['status', 'assignee', 'category', 'priority']) {
      const counts = new Map();
      if (mapping[field] >= 0) for (const record of records) {
        const value = record.cell(field);
        if (value) counts.set(value, (counts.get(value) || 0) + 1);
      }
      result[field] = [...counts].map(([value, count]) => {
        const matched = MATCHERS[field](value, board), chosen = choices[field]?.[value] || '';
        return { value, count, target: chosen || matched || fallbackFor(field, board), matched: Boolean(chosen || matched) };
      }).sort((a, b) => Number(a.matched) - Number(b.matched) || b.count - a.count);
    }
    return result;
  }

  const truthy = value => /^(1|true|yes|x|済|完了|✓)$/i.test(fold(value));
  const checklistFrom = value => String(value || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(line => ({
    text: line.replace(/^\[(x| )?\]\s*/i, '').trim(), done: /^\[x\]/i.test(line)
  })).filter(item => item.text);

  function toRecords(rows, mapping) {
    const records = [];
    rows.slice(1).forEach((cells, index) => {
      const cell = field => mapping[field] >= 0 ? restoreCell(String(cells[mapping[field]] ?? '').trim()) : '';
      const item = mapping.checkItem >= 0 ? cell('checkItem') : '';
      const items = item ? [{ text: item, done: truthy(cell('checkDone')) }] : [];
      // チェック項目を1行ずつ持つ形式では、項目以外の列が同じ連続行を1件にまとめる。
      const identity = JSON.stringify(cells.filter((_, at) => at < firstItemColumn(rows[0], mapping)));
      const last = records.at(-1);
      if (item && last?.items.length && last.identity === identity) { last.items.push(...items); return; }
      records.push({ line: index + 2, cell, items, identity });
    });
    return records;
  }
  function firstItemColumn(headers, mapping) {
    const group = headers.findIndex(header => foldHeader(header) === 'チェックリスト名');
    return group >= 0 ? Math.min(group, mapping.checkItem) : mapping.checkItem;
  }

  const duplicateKey = (title, dueDate) => `${fold0(title)}\u0000${dueDate || ''}`;

  // 取り込む文字を、項目の種類に合う形へ直す。合わないときは error を返し、元の値は説明へ残す。
  function readField(field, raw, order) {
    if (field.type === 'check') return { value: truthy(raw) || fold(raw) === 'はい' || undefined };
    if (field.type === 'date') { const moment = parseMoment(raw, order); return moment ? { value: moment.date } : { error: true }; }
    if (field.type === 'multi') {
      const list = raw.split(/[,、;\n]/).map(item => item.trim()).filter(Boolean).map(item => matchBoard(item, field.options));
      return list.every(Boolean) ? core.fieldValue(field, list) : { error: true };
    }
    if (field.type === 'select') { const value = matchBoard(raw, field.options); return value ? { value } : { error: true }; }
    return core.fieldValue(field, raw);
  }

  // project は取り込み先（これから作るものも含む）。親子とマイルストーンは、行をすべて読んだ後でつなぐ。
  function plan({ rows, mapping, fields = [], project = null, board, existing = [], choices = {}, includeCompleted = true, skipDuplicates = true, now = Date.now() }) {
    if (!(mapping.title >= 0)) return { error: 'title-required', tasks: [], skipped: [], values: {} };
    const records = toRecords(rows, mapping);
    const values = collectValues(records, mapping, board, choices);
    const lookup = Object.fromEntries(Object.entries(values).map(([field, list]) => [field, new Map(list.map(item => [item.value, item]))]));
    const order = dayMonthOrder(records.flatMap(record => ['dueDate', 'startDate', 'createdAt', 'completedAt', ...fields.filter(field => field.type === 'date').map(field => `field:${field.id}`)].map(record.cell)));
    const known = new Set(existing.map(task => duplicateKey(task.title, task.dueDate)));
    const knownKeys = new Set(existing.filter(task => task.importKey && (task.projectId || '') === (project?.id || '')).map(task => fold(task.importKey)));
    const drafts = [], tasks = [], skipped = [];
    let unreadableDates = 0, unreadableFields = 0, shortened = 0;

    for (const record of records) {
      const cell = record.cell, fullTitle = cell('title').replace(/\s+/g, ' ');
      const skip = reason => skipped.push({ line: record.line, title: fullTitle || '（件名なし）', reason });
      if (!fullTitle) { skip('件名が空です'); continue; }
      const notes = [];
      const resolve = field => {
        const hit = lookup[field].get(cell(field));
        if (!hit) return fallbackFor(field, board);
        if (!hit.matched) notes.push(`元の${FIELDS.find(item => item.key === field).label}：${hit.value}`);
        return hit.target;
      };
      const status = resolve('status'), completed = status === '完了';
      if (completed && !includeCompleted) { skip('完了済みのため対象外です'); continue; }
      const readDate = field => {
        const raw = cell(field), moment = parseMoment(raw, order, ['dueDate', 'startDate'].includes(field) ? now : 0);
        if (raw && !moment) { unreadableDates += 1; notes.push(`元の${FIELDS.find(item => item.key === field).label}：${raw}`); }
        return moment;
      };
      const due = readDate('dueDate'), created = readDate('createdAt'), finished = completed ? readDate('completedAt') : null;
      const dueDate = due?.date || '';
      const title = fullTitle.length > LIMITS.title ? `${fullTitle.slice(0, LIMITS.title - 1)}…` : fullTitle;
      const key = duplicateKey(title, dueDate);
      if (skipDuplicates && known.has(key)) { skip('同じ件名と期限のタスクがあります'); continue; }
      const sourceKey = cell('key').slice(0, links.KEY_LENGTH);
      if (skipDuplicates && sourceKey && knownKeys.has(fold(sourceKey))) { skip('前に取り込んだタスクです'); continue; }
      known.add(key);

      const task = { line: record.line, title, status, dueDate, dueTime: '', completed };
      if (dueDate) task.dueTime = mapping.dueTime >= 0 ? parseTime(cell('dueTime')) : due.time === '00:00' ? '' : due.time;
      for (const field of ['priority', 'category', 'assignee']) task[field] = resolve(field);
      let lead = '';
      if (fullTitle.length > LIMITS.title) { shortened += 1; lead = `${fullTitle}\n\n`; }
      const requester = cell('requester').replace(/\s+/g, ' ');
      if (requester.length > LIMITS.requester) notes.push(`元の依頼元：${requester}`);
      task.requester = requester.slice(0, LIMITS.requester);
      const start = readDate('startDate');
      if (start && dueDate && start.date > dueDate) notes.push(`元の開始日：${cell('startDate')}`);
      else if (start) task.startDate = start.date;
      for (const field of ['estimate', 'actual']) {
        const raw = cell(field), hours = raw ? core.hours(fold(raw).replace(/,/g, '').replace(/\s*(h|時間|hours?)$/, '')) : 0;
        if (hours) task[field] = hours; else if (raw && Number(raw) !== 0) notes.push(`元の${FIELDS.find(item => item.key === field).label}：${raw}`);
      }
      const [milestone = '', ...others] = cell('milestone').split(/[,、;\n]/).map(value => value.trim()).filter(Boolean);
      if (milestone && project && milestone.length <= core.LIMITS.milestoneName) task.milestoneName = milestone; else if (milestone) others.unshift(milestone);
      if (others.length) notes.push(`元のマイルストーン：${others.join('、')}`);
      if (sourceKey) task.importKey = sourceKey;
      const tags = [cell('list'), ...cell('tags').split(/[,、\n]/)].map(value => value.replace(/[,、\s]+/g, ' ').trim()).filter(Boolean);
      const kept = [...new Set(tags)].filter((_, index, all) => all.slice(0, index + 1).join(',').length <= LIMITS.tags);
      if (kept.length < new Set(tags).size) notes.push(`元のタグ：${tags.join('、')}`);
      task.tags = kept;
      if (fields.length) {
        task.fields = {};
        for (const field of fields) {
          const raw = cell(`field:${field.id}`), result = raw ? readField(field, raw, order) : {};
          if (result.error) { unreadableFields += 1; notes.push(`元の${field.name}：${raw}`); }
          else if (result.value !== undefined) task.fields[field.id] = result.value;
        }
      }
      task.checklist = [...checklistFrom(cell('checklist')), ...record.items];
      const describe = extra => `${lead}${cell('description')}${notes.length + extra.length ? `\n\n―― 取り込み元の情報 ――\n${[...new Set([...notes, ...extra])].join('\n')}` : ''}`.trim();
      task.description = describe([]);
      if (task.description.length > LIMITS.body || task.checklist.map(item => item.text).join('\n').length > LIMITS.body) {
        skip(`説明またはチェックリストが${LIMITS.body}文字を超えています`); continue;
      }
      const stamp = moment => moment ? new Date(`${moment.date}T${moment.time || '00:00'}`).getTime() : 0;
      task.createdAt = Math.min(stamp(created) || now, now);
      task.completedAt = completed ? Math.min(stamp(finished), now) : 0;
      drafts.push({ task, describe, key: cell('key'), title: fullTitle, parent: cell('parent') });
    }
    let lostParents = 0;
    const around = existing.filter(task => (task.projectId || '') === (project?.id || '')), tree = core.buildTree(around);
    links.linkParents(drafts, around.map(task => ({ id: task.id, importKey: task.importKey, depth: tree.depthOf(task) }))).forEach((link, at) => {
      const { task, describe, parent } = drafts[at];
      if (link.parent?.row !== undefined) task.parentLine = drafts[link.parent.row].task.line; else if (link.parent) task.parentId = link.parent.id;
      if (link.lost) {
        lostParents += 1;
        const text = describe([`元の親：${parent}`]);
        if (text.length <= LIMITS.body) task.description = text;
      }
      task.depth = link.depth;
      tasks.push(task);
    });
    const milestones = [...new Set(tasks.map(task => task.milestoneName).filter(Boolean))], had = new Set(Object.values(project?.milestones || {}).map(item => core.same(item.name)));
    return { tasks, skipped, values, unreadableDates, unreadableFields, shortened, lostParents, linked: tasks.filter(task => task.parentLine || task.parentId).length,
      milestones, newMilestones: milestones.filter((name, at) => !had.has(core.same(name)) && milestones.findIndex(other => core.same(other) === core.same(name)) === at), sourceRows: rows.length - 1 };
  }

  root.WorkBoardTaskCsv = Object.freeze({
    LIMITS, FIELDS, PRIORITIES, isWorkbook, decode, parse, stringify, exportTasks, exportSchedules, exportMemos, exportKnowledge,
    guessMapping, parseMoment, dayMonthOrder, matchStatus, matchValue, fallbackFor, duplicateKey, plan
  });
})(globalThis);
