// 引っ越しのための計算。親子・マイルストーンのつながり、取り込み先に足す状態と項目、対応付けの控え、取り込みのまとまり。
// 画面にも保存先にも触れない。CSVの読み取りは task-csv-core.js が受け持つ。
import './project-core.js';

(function installImportLinksCore(root) {
  'use strict';
  if (root.WorkBoardImportLinks) return;
  const core = root.WorkBoardProjectCore, MAPS_KEPT = 10, KEY_LENGTH = 80, SELECT_MAX = 12;
  const fold = value => String(value ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
  // 項目として足しても使い道の無い列。内部の番号、登録や更新の記録、コメントなど。
  const NOISE = /^(id|.*[^a-z]id|.* id|プロジェクト名?|project|projects|登録者|作成者|更新者|更新日時?|最終更新日時?|created by|creator|last modified|modified|updated.*|添付.*|共有ファイル|コメント.*|comments?\d*|attachment.*|スター|url|リンク)$/;

  // 親を探す。同じファイルの中のキー、件名（1件だけのとき）、前に取り込んだタスクのキーの順。
  // rows は { key, title, parent }。返す parents は、同じファイルの行番号か、すでにあるタスクのID。
  function linkParents(rows, existing = []) {
    const byKey = new Map(), byTitle = new Map(), known = new Map(existing.filter(task => task.importKey).map(task => [fold(task.importKey), task]));
    rows.forEach((row, at) => {
      if (row.key && !byKey.has(fold(row.key))) byKey.set(fold(row.key), at);
      byTitle.set(fold(row.title), byTitle.has(fold(row.title)) ? -1 : at);
    });
    const up = rows.map((row, at) => {
      const name = fold(row.parent);
      if (!name) return null;
      const hit = byKey.get(name) ?? (byTitle.get(name) >= 0 ? byTitle.get(name) : undefined);
      if (hit !== undefined) return hit === at ? null : { row: hit };
      return known.has(name) ? { id: known.get(name).id, depth: known.get(name).depth || 0 } : null;
    });
    const chain = at => {
      const path = [];
      for (let next = up[at]; next && next.row !== undefined; next = up[next.row]) {
        if (next.row === at || path.some(item => item.row === next.row)) return null;
        path.push(next);
      }
      const top = path.length ? up[path.at(-1).row] : up[at];
      return top?.id ? [...path, top] : path;
    };
    // 親子は3段まで。深いものは、入れられるいちばん下の親へつなぐ。
    return rows.map((row, at) => {
      const asked = Boolean(String(row.parent || '').trim());
      if (!up[at]) return { parent: null, depth: 0, lost: asked };
      const path = chain(at);
      if (!path) return { parent: null, depth: 0, lost: true };
      const outer = path.at(-1).id ? path.at(-1).depth : 0, depths = path.map((_, index) => outer + path.length - 1 - index);
      const fit = depths.findIndex(depth => depth < core.MAX_DEPTH);
      return fit < 0 ? { parent: null, depth: 0, lost: true } : { parent: path[fit], depth: depths[fit] + 1, lost: fit > 0 };
    });
  }

  // 使っていない列のうち、項目として残す値のある列。値から種類を決める。
  function spareColumns(rows, mapping, parseDate) {
    const used = new Set(Object.values(mapping).filter(at => at >= 0)), names = new Set();
    return rows[0].map((header, at) => ({ at, name: String(header || '').replace(/^[[【(]\s*|\s*[\]】)]$/g, '').trim() })).filter(({ at, name }) => {
      const key = fold(name);
      if (!key || used.has(at) || names.has(key) || NOISE.test(key) || !rows.slice(1).some(row => String(row[at] ?? '').trim())) return false;
      names.add(key);
      return true;
    }).slice(0, core.LIMITS.fields).map(({ at, name }) => ({ at, name: name.slice(0, core.LIMITS.fieldName), ...kindOf(rows.slice(1).map(row => String(row[at] ?? '').trim()).filter(Boolean), parseDate) }));
  }
  function kindOf(values, parseDate) {
    const kinds = [...new Set(values)];
    if (values.every(value => /^[+-]?[\d,]+(\.\d+)?$/.test(value) && !/^0\d/.test(value) && Number.isFinite(Number(value.replace(/,/g, ''))))) return { type: 'number', options: [] };
    if (values.every(parseDate)) return { type: 'date', options: [] };
    if (values.some(value => value.length > core.LIMITS.fieldText || value.includes('\n'))) return { type: 'long', options: [] };
    // 同じ値が繰り返し出てくる列だけを、選択とみなす。
    if (kinds.length <= SELECT_MAX && kinds.length * 2 <= values.length && kinds.every(value => value.length <= core.LIMITS.optionName)) return { type: 'select', options: kinds };
    return { type: 'text', options: [] };
  }

  // 新しいプロジェクトの状態。元の状態の名前が、いまの状態に当てはまらないときだけ、元の並びで持たせる。
  function statusesFor(values, matches) {
    const names = [...new Set(values.filter(Boolean))];
    if (names.every(matches)) return [];
    return core.normalizeStatuses(names.filter(name => !['未着手', '完了'].includes(matches(name))).map((name, at) => ({ name, color: core.COLORS[(at + 1) % core.COLORS.length] })));
  }

  // 対応付けの控え。見出しの並びが同じファイルに、次も使う。列は番号ではなく見出しの位置で決まるので、並びが違えば使わない。
  const shapeOf = headers => headers.map(fold).join('\u0001');
  const keepMap = (kept, headers, value, now) => [{ shape: shapeOf(headers), at: now, ...value }, ...(Array.isArray(kept) ? kept : []).filter(item => item?.shape !== shapeOf(headers))].slice(0, MAPS_KEPT);
  const findMap = (kept, headers) => (Array.isArray(kept) ? kept : []).find(item => item?.shape === shapeOf(headers) && item.mapping) || null;

  // 取り込みのまとまり。印には取り込んだ時刻を含めるので、一覧のための保存は要らない。
  const batchId = (now, random) => `imp-${now}-${random}`;
  const batchTime = id => Number(/^imp-(\d{13})-[a-z0-9]{4,12}$/.exec(id || '')?.[1]) || 0;
  function batches(tasks) {
    const groups = new Map();
    for (const task of tasks) if (batchTime(task.importBatch)) groups.set(task.importBatch, [...(groups.get(task.importBatch) || []), task]);
    return [...groups].map(([id, list]) => ({ id, at: batchTime(id), by: list[0].createdBy, count: list.length, projectIds: [...new Set(list.map(task => task.projectId).filter(Boolean))],
      // 子から先に取り消せるよう、深いものを前に置く。
      ids: childrenFirst(list) })).sort((a, b) => b.at - a.at);
  }
  function childrenFirst(list) {
    const tree = core.buildTree(list);
    return list.map(task => [tree.depthOf(task), task.id]).sort((a, b) => b[0] - a[0]).map(([, id]) => id);
  }
  root.WorkBoardImportLinks = Object.freeze({ KEY_LENGTH, linkParents, spareColumns, statusesFor, keepMap, findMap, batchId, batchTime, batches });
})(globalThis);
