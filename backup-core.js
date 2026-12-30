// ボードの控えの計算。ファイルの形、読み取れるかの判定、書き戻す順と大きさ、照合。通信はしない。
(function installBackupCore(root) {
  'use strict';
  if (root.WorkBoardBackupCore) return;
  const FORMAT = 'work-board-backup', COMPANY_FORMAT = 'work-board-company-backup', VERSION = 1, DAY = 86400000, DUE_DAYS = 30, CHUNK = 1500000, MAX_BYTES = 80000000;
  const PARTS = ['shared', 'documents', 'worklogs', 'workTotals', 'projectTemplates', 'views', 'meetings', 'weeklies', 'ledger'];
  const LABELS = [['tasks', 'タスク'], ['schedules', '予定'], ['memos', '業務メモ'], ['knowledge', 'ナレッジ'], ['projects', 'プロジェクト'], ['documents', '文書'], ['worklogs', '作業時間の記録']];
  const record = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const size = value => Object.keys(value && typeof value === 'object' ? value : {}).length;
  // キーの順に左右されない文字列。照合と、ファイルが壊れていないかの確認に使う。
  // Firebaseは番号の抜けた並びを穴のある配列で返すため、穴も null として数える。
  function stable(value) {
    if (Array.isArray(value)) return `[${Array.from(value, item => stable(item ?? null)).join(',')}]`;
    if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`;
    return JSON.stringify(value ?? null);
  }
  async function digest(data) {
    const bytes = await root.crypto.subtle.digest('SHA-256', new TextEncoder().encode(stable(data)));
    return Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2, '0')).join('');
  }
  const counts = data => ({ tasks: size(data.shared?.tasks), schedules: size(data.shared?.schedules), memos: size(data.shared?.businessMemos), knowledge: size(data.shared?.knowledge), projects: size(data.shared?.projects),
    documents: size(data.documents?.index), worklogs: size(data.worklogs), meetings: size(data.meetings), ledger: size(data.ledger) });
  const describe = value => LABELS.map(([key, label]) => [label, value[key] || 0]);
  // 受付フォームのリンクと、控えの日付は、元のボードだけのもの。編集中の印も含めない。
  function tidy(data) {
    const next = Object.fromEntries(PARTS.filter(part => data[part]).map(part => [part, { ...data[part] }]));
    if (next.shared) { delete next.shared.intakeForm; delete next.shared.backup; }
    if (next.documents) delete next.documents.editing;
    return next;
  }
  async function make(raw, { name, by, now }) {
    const data = tidy(raw);
    return { format: FORMAT, version: VERSION, board: name, savedAt: now, by, counts: counts(data), digest: await digest(data), data };
  }
  // 会社全体の控え。1つの場所の控えを、そのまま並べて持つ。
  const makeCompany = (boards, { name, by, now }) => ({ format: COMPANY_FORMAT, version: VERSION, company: name, savedAt: now, by, boards });
  // 読み取った結果は、どちらの控えでも「場所ごとの控えの並び」にそろえる。
  async function read(text) {
    let file;
    try { file = JSON.parse(String(text).replace(/^\uFEFF/, '')); } catch { return { error: 'not-json' }; }
    if (file?.format !== COMPANY_FORMAT) { const one = await readBoard(file); return one.error ? one : { boards: [one.board] }; }
    if (file.version !== VERSION) return { error: 'newer' };
    const boards = [];
    for (const item of Array.isArray(file.boards) ? file.boards : []) { const one = await readBoard(item); if (one.error) return one; boards.push(one.board); }
    return boards.length ? { company: String(file.company || ''), boards } : { error: 'broken' };
  }
  async function readBoard(file) {
    if (file?.format !== FORMAT || !file.data || typeof file.data !== 'object') return { error: 'not-backup' };
    if (file.version !== VERSION) return { error: 'newer' };
    if (Object.keys(file.data).some(part => !PARTS.includes(part)) || await digest(file.data) !== file.digest) return { error: 'broken' };
    return { board: { name: String(file.board || ''), savedAt: Number(file.savedAt) || 0, by: String(file.by || ''), counts: counts(file.data), data: file.data } };
  }

  // 書き戻す単位。units は一緒に書かないと許可されない組（文書の一覧と本文と版など）。1回の更新が大きくなりすぎないように束ねる。
  // stamp は「今の時刻」を表す値、uid は戻す人。テンプレートと共有の絞り込みは、この2つを書き換えないと保存できない。
  function chunks(data, { uid, stamp }) {
    const units = [], add = unit => { if (Object.keys(unit).length) units.push(unit); };
    for (const [part, value] of Object.entries(record(data.shared))) {
      if (Array.isArray(value) || typeof value !== 'object' || value === null) add({ [`shared/${part}`]: value });
      else for (const [id, item] of Object.entries(value)) add({ [`shared/${part}/${id}`]: item });
    }
    const documents = record(data.documents);
    for (const id of Object.keys(record(documents.index))) {
      const unit = { [`documents/index/${id}`]: documents.index[id], [`documents/body/${id}`]: documents.body?.[id] };
      for (const part of ['history', 'text']) for (const [revision, item] of Object.entries(documents[part]?.[id] || {})) if (item !== null) unit[`documents/${part}/${id}/${revision}`] = item;
      add(unit);
    }
    for (const part of ['worklogs', 'workTotals', 'meetings', 'weeklies', 'ledger']) for (const [id, item] of Object.entries(record(data[part]))) add({ [`${part}/${id}`]: item });
    const templates = record(data.projectTemplates);
    for (const id of Object.keys(record(templates.index))) add({ [`projectTemplates/index/${id}`]: { ...templates.index[id], savedAt: stamp }, [`projectTemplates/body/${id}`]: templates.body?.[id] });
    for (const [id, item] of Object.entries(record(data.views))) add({ [`views/${id}`]: { ...item, by: uid, updatedAt: stamp } });
    const packs = [];
    let pack = {}, weight = 0;
    for (const unit of units) {
      const bytes = JSON.stringify(unit).length;
      if (weight && weight + bytes > CHUNK) { packs.push(pack); pack = {}; weight = 0; }
      Object.assign(pack, unit); weight += bytes;
    }
    if (weight) packs.push(pack);
    return packs;
  }
  // 書き戻したものと控えを比べる。書き換えないと保存できなかった項目と、付け直した名前だけを除く。
  function compare(data, saved) {
    const same = value => {
      const next = structuredClone(tidy(value));
      if (next.shared?.meta) delete next.shared.meta.roomName;
      for (const item of Object.values(record(next.projectTemplates?.index))) delete item.savedAt;
      for (const item of Object.values(record(next.views))) { delete item.by; delete item.updatedAt; }
      return next;
    };
    const left = same(data), right = same(saved), differ = [];
    for (const part of PARTS) {
      if (part !== 'shared') { if (stable(left[part] || null) !== stable(right[part] || null)) differ.push(part); continue; }
      for (const key of new Set([...Object.keys(record(left.shared)), ...Object.keys(record(right.shared))])) if (stable(left.shared?.[key]) !== stable(right.shared?.[key])) differ.push(`shared/${key}`);
    }
    return { ok: !differ.length, differ, counts: counts(right) };
  }
  // 前回から30日を過ぎたら知らせる。一度も保存していないときは、使い始めて30日を過ぎたら知らせる。
  const due = (last, since, now) => now - (last?.at ?? since) > DUE_DAYS * DAY;
  root.WorkBoardBackupCore = Object.freeze({ PARTS, MAX_BYTES, DUE_DAYS, make, makeCompany, read, chunks, compare, counts, describe, due, stable });
})(globalThis);
