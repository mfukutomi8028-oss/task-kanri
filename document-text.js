// プロジェクトの文書の書き方。ふつうの文章に少しの記号を足して書き、見出し・箇条書き・表・チェックとして表示する。
// 保存するのは文章だけ。HTMLは保存も読み込みもしないので、ここで組み立てたもの以外は画面に出ない。
// 2つの版の見比べと、同時に直した文章の合わせ方も、行を単位にここで計算する。
(function installDocumentText(root) {
  'use strict';
  if (root.WorkBoardDocumentText) return;

  const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = value => String(value).replace(/[&<>"']/g, ch => ESCAPES[ch]);
  const MAX_INDENT = 3, MAX_COLUMNS = 20;

  // ---- 行の種類 ------------------------------------------------------------
  // 全角の空白1つ、または半角の空白2つを、1段の字下げとみなす。
  const indentOf = space => Math.min(MAX_INDENT, Math.floor([...space].reduce((sum, ch) => sum + (ch === '　' || ch === '\t' ? 2 : 1), 0) / 2));
  function readLine(line) {
    let match;
    if ((match = /^(#{1,3})[ 　]+(\S.*)$/.exec(line))) return { type: 'heading', level: match[1].length, text: match[2] };
    if ((match = /^■[ 　]*(\S.*)$/.exec(line))) return { type: 'heading', level: 1, text: match[1] };
    if (/^-{3,}\s*$/.test(line)) return { type: 'rule' };
    if (/^\|.*\S/.test(line)) return { type: 'table' };
    if ((match = /^([ 　\t]*)(?:(?:・|[-*])[ 　]*)?\[([ 　xX])\][ 　]*(.*)$/.exec(line))) return { type: 'check', indent: indentOf(match[1]), done: /x/i.test(match[2]), text: match[3] };
    if ((match = /^([ 　\t]*)(?:・[ 　]*|[-*][ 　]+)(.*)$/.exec(line))) return { type: 'ul', indent: indentOf(match[1]), text: match[2] };
    if ((match = /^([ 　\t]*)(\d{1,3})\.[ 　]+(.*)$/.exec(line))) return { type: 'ol', indent: indentOf(match[1]), number: Number(match[2]), text: match[3] };
    if ((match = /^>[ 　]?(.*)$/.exec(line))) return { type: 'quote', text: match[1] };
    return { type: 'text', text: line };
  }
  function cellsOf(line) {
    const body = line.trim().replace(/^\|/, '').replace(/\|$/, '');
    return body.split(/(?<!\\)\|/).slice(0, MAX_COLUMNS).map(cell => cell.replace(/\\\|/g, '|').trim());
  }
  const isDivider = cells => cells.every(cell => /^:?-{2,}:?$/.test(cell));

  // 行を、見出しや表などのまとまりにする。from は始まりの行番号。
  function parse(value) {
    const lines = String(value ?? '').replace(/\r\n?/g, '\n').split('\n'), blocks = [];
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index], last = blocks.at(-1);
      if (/^```/.test(line)) {
        const end = lines.findIndex((item, at) => at > index && /^```\s*$/.test(item)), stop = end < 0 ? lines.length : end;
        blocks.push({ type: 'code', from: index, text: lines.slice(index + 1, stop).join('\n') });
        index = stop;
        continue;
      }
      if (!line.trim()) { blocks.push({ type: 'blank', from: index }); continue; }
      const item = { ...readLine(line), line: index };
      if (item.type === 'heading' || item.type === 'rule') { blocks.push({ ...item, from: index }); continue; }
      if (item.type === 'table') {
        const cells = cellsOf(line);
        if (last?.type === 'table' && last.to === index - 1) {
          last.to = index;
          if (last.rows.length === 1 && !last.head && isDivider(cells)) last.head = true; else last.rows.push(cells);
        } else blocks.push({ type: 'table', from: index, to: index, head: false, rows: [cells] });
        continue;
      }
      const type = ['ul', 'ol', 'check'].includes(item.type) ? 'list' : item.type;
      if (last?.type === type) last.items.push(item); else blocks.push({ type, from: index, items: [item] });
    }
    return blocks.filter(block => block.type !== 'blank');
  }

  // ---- 文字の書式とリンク --------------------------------------------------
  // 画像は「![名前](file:番号)」。文書に付けたファイルだけを指し、外のサイトの画像は読み込まない。
  const INLINE = /!\[([^\]\n]*)\]\(file:([0-9a-f-]{36})\)|`([^`\n]+)`|\*\*([^\n]+?)\*\*|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>"'`「」『』（）、。，．【】\u3000|]+)|(?<![\w#&/])#(\d{1,6})(?![\w])/g;
  function anchor(url, label) {
    let safe = '';
    try { safe = new URL(url).href; } catch { return label; }
    return `<a href="${esc(safe)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  }
  // mention(番号) はタスクの呼び出しを、picture(ファイルの番号, 名前) は画像を組み立てる。渡さないときは文字のまま出す。
  function inline(value, mention, picture) {
    const text = String(value ?? '');
    let result = '', cursor = 0;
    for (const match of text.matchAll(INLINE)) {
      const [whole, caption, file, code, strong, label, target, bare, number] = match;
      let part = '', length = whole.length;
      if (file !== undefined) part = picture?.(file, caption) || esc(caption ? `（画像：${caption}）` : '（画像）');
      else if (code !== undefined) part = `<code>${esc(code)}</code>`;
      else if (strong !== undefined) part = `<strong>${inline(strong, mention, picture)}</strong>`;
      else if (label !== undefined) part = anchor(target, esc(label));
      else if (bare !== undefined) { const url = bare.replace(/[.,;:!?)\]}]+$/, ''); part = anchor(url, esc(url)); length = url.length; }
      else part = mention?.(Number(number)) || esc(whole);
      result += esc(text.slice(cursor, match.index)) + part;
      cursor = match.index + length;
    }
    return result + esc(text.slice(cursor));
  }

  // ---- 表示 ----------------------------------------------------------------
  // canCheck のときは、読む画面からチェックを付け外しできる（data-doc-check は行番号）。
  function markup(value, { mention = null, picture = null, canCheck = false, prefix = 'doc' } = {}) {
    let headings = 0;
    const words = text => inline(text, mention, picture);
    function list(items) {
      let html = '', at = 0;
      const level = depth => {
        const kind = items[at].type, number = items[at].number;
        let part = kind === 'ol' ? `<ol${number > 1 ? ` start="${number}"` : ''}>` : `<ul${kind === 'check' ? ' class="doc-checks"' : ''}>`;
        while (at < items.length && items[at].indent >= depth && items[at].type === kind) {
          const item = items[at];
          at += 1;
          let inner = kind === 'check' ? `<label><input type="checkbox" data-doc-check="${item.line}"${item.done ? ' checked' : ''}${canCheck ? '' : ' disabled'}><span>${words(item.text)}</span></label>` : words(item.text);
          while (at < items.length && items[at].indent > item.indent) inner += level(items[at].indent);
          part += `<li${item.done ? ' class="is-done"' : ''}>${inner}</li>`;
          if (at < items.length && items[at].indent < depth) break;
        }
        return `${part}</${kind === 'ol' ? 'ol' : 'ul'}>`;
      };
      while (at < items.length) html += level(items[at].indent);
      return html;
    }
    return parse(value).map(block => {
      if (block.type === 'heading') { headings += 1; return `<h${block.level + 2} id="${prefix}-h${headings}" tabindex="-1">${words(block.text)}</h${block.level + 2}>`; }
      if (block.type === 'rule') return '<hr>';
      if (block.type === 'code') return `<pre><code>${esc(block.text)}</code></pre>`;
      if (block.type === 'quote') return `<blockquote>${block.items.map(item => words(item.text)).join('<br>')}</blockquote>`;
      if (block.type === 'text') return `<p>${block.items.map(item => words(item.text)).join('<br>')}</p>`;
      if (block.type === 'list') return list(block.items);
      const width = Math.max(...block.rows.map(row => row.length)), rows = [...block.rows], head = block.head ? rows.shift() : null;
      const row = (cells, tag) => `<tr>${Array.from({ length: width }, (_, index) => `<${tag}>${words(cells[index] || '')}</${tag}>`).join('')}</tr>`;
      return `<div class="doc-table" tabindex="0" role="region" aria-label="表"><table>${head ? `<thead>${row(head, 'th')}</thead>` : ''}<tbody>${rows.map(cells => row(cells, 'td')).join('')}</tbody></table></div>`;
    }).join('');
  }
  const plainInline = text => String(text).replace(INLINE, (whole, caption, file, code, strong, label) => file !== undefined ? caption : code ?? (strong !== undefined ? plainInline(strong) : label ?? whole));
  const outline = value => parse(value).filter(block => block.type === 'heading').map((block, index) => ({ id: index + 1, level: block.level, text: plainInline(block.text) }));
  // 文書の中で呼び出しているタスクの番号。
  function mentions(value) {
    const found = new Set();
    markup(value, { mention: number => { found.add(number); return ''; } });
    return [...found];
  }
  // 本文に入れた画像の、ファイルの番号。
  function pictures(value) {
    const found = new Set();
    markup(value, { picture: file => { found.add(file); return ''; } });
    return [...found];
  }

  function toggle(value, index) {
    const lines = String(value).split('\n');
    if (lines[index] === undefined || readLine(lines[index]).type !== 'check') return null;
    lines[index] = lines[index].replace(/\[([ 　xX])\]/, (_, mark) => /x/i.test(mark) ? '[ ]' : '[x]');
    return lines.join('\n');
  }

  // ---- 書くときの手伝い ----------------------------------------------------
  // 改行したとき、次の行の先頭に入れる記号。空の項目で改行したら、箇条書きを終える（null）。
  function continuation(line) {
    const item = readLine(line), space = /^[ 　\t]*/.exec(line)[0];
    if (!['ul', 'ol', 'check', 'quote'].includes(item.type)) return '';
    if (!item.text.trim()) return null;
    if (item.type === 'ol') return `${space}${item.number + 1}. `;
    if (item.type === 'check') return `${space}[ ] `;
    if (item.type === 'quote') return '> ';
    return `${space}・`;
  }
  // 選んだ行に記号を付ける。すべての行に付いているときは外す。
  const MARKS = { h1: '# ', h2: '## ', h3: '### ', ul: '・', check: '[ ] ', quote: '> ' };
  function strip(line) {
    const space = /^[ 　\t]*/.exec(line)[0], item = readLine(line);
    if (item.type === 'text' || item.type === 'rule' || item.type === 'table') return { space, text: line.slice(space.length), kind: '' };
    return { space: ['heading', 'quote'].includes(item.type) ? '' : space, text: item.text, kind: item.type === 'heading' ? `h${item.level}` : item.type };
  }
  function mark(lines, kind) {
    const read = lines.map(strip), filled = read.filter(item => item.text.trim() || item.kind), off = filled.length > 0 && filled.every(item => item.kind === kind);
    let number = 0;
    return read.map((item, index) => {
      if (!item.text.trim() && !item.kind && lines.length > 1) return lines[index];
      if (off) return item.space + item.text;
      number += 1;
      const space = /^h|quote/.test(kind) ? '' : item.space;
      return `${space}${kind === 'ol' ? `${number}. ` : MARKS[kind]}${item.text}`;
    });
  }
  const indent = (lines, step) => lines.map(line => step > 0 ? (line.trim() ? `　${line}` : line) : line.replace(/^(?:　|\t| {1,2})/, ''));
  // Excelなどから写した表（タブ区切り）を、この書き方の表にする。表でないときは空。
  function fromTsv(value) {
    const rows = String(value).replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n').map(line => line.split('\t'));
    const width = rows[0].length;
    if (width < 2 || width > MAX_COLUMNS || rows.some(row => row.length !== width)) return '';
    const line = cells => `| ${cells.map(cell => cell.trim().replace(/\|/g, '\\|')).join(' | ')} |`;
    return [line(rows[0]), `|${' --- |'.repeat(width)}`, ...rows.slice(1).map(line)].join('\n');
  }
  // 業務メモの本文から、文書の書き方へ。太字だけを引き継ぐ。
  function fromNote(value, runs = []) {
    const text = String(value ?? '');
    let result = '', cursor = 0;
    for (const run of runs.filter(item => item.flags & 1)) {
      const body = text.slice(run.start, run.end), marked = body.split('\n').map(part => part.trim() ? part.replace(/^(\s*)(.*?)(\s*)$/, '$1**$2**$3') : part).join('\n');
      result += text.slice(cursor, run.start) + marked;
      cursor = run.end;
    }
    return result + text.slice(cursor);
  }

  // ---- 見比べと、合わせ方 --------------------------------------------------
  const WORK_LIMIT = 6000000;
  // 同じ行の組（a の行番号、b の行番号）。最長共通部分列で求める。大きすぎるときは、前後の同じ部分だけを使う。
  function pairs(a, b) {
    let head = 0, tail = 0;
    while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
    while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;
    const n = a.length - head - tail, m = b.length - head - tail, result = [];
    for (let index = 0; index < head; index += 1) result.push([index, index]);
    if (n && m && n * m <= WORK_LIMIT) {
      const width = m + 1, table = new Uint16Array((n + 1) * width);
      for (let i = n - 1; i >= 0; i -= 1) for (let j = m - 1; j >= 0; j -= 1) {
        table[i * width + j] = a[head + i] === b[head + j] ? table[(i + 1) * width + j + 1] + 1 : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
      }
      for (let i = 0, j = 0; i < n && j < m;) {
        if (a[head + i] === b[head + j]) { result.push([head + i, head + j]); i += 1; j += 1; }
        else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) i += 1; else j += 1;
      }
    }
    for (let index = tail; index > 0; index -= 1) result.push([a.length - index, b.length - index]);
    return result;
  }
  // 前の版と後の版の違い。type は same・add・cut。
  function diff(before, after) {
    const a = String(before).split('\n'), b = String(after).split('\n'), rows = [];
    let i = 0, j = 0;
    for (const [x, y] of [...pairs(a, b), [a.length, b.length]]) {
      while (i < x) rows.push({ type: 'cut', text: a[i++] });
      while (j < y) rows.push({ type: 'add', text: b[j++] });
      if (x < a.length) { rows.push({ type: 'same', text: a[x] }); i += 1; j += 1; }
    }
    return rows;
  }
  // もとの文章 base から、2人がそれぞれ直した文章を合わせる。
  // 直した所が離れていれば両方を残し、同じ段落を違う内容に直した所だけを、選ぶ所（both）として返す。
  function merge(base, mine, theirs) {
    const o = String(base).split('\n'), a = String(mine).split('\n'), b = String(theirs).split('\n');
    const inMine = new Map(pairs(o, a)), inTheirs = new Map(pairs(o, b)), parts = [];
    const same = (x, y) => x.length === y.length && x.every((line, index) => line === y[index]);
    const push = (type, value) => { const last = parts.at(-1); if (type === 'same' && last?.type === 'same') last.lines.push(...value.lines); else parts.push({ type, ...value }); };
    let i = 0, j = 0, k = 0;
    const settle = (x, y, z) => {
      const from = o.slice(i, x), left = a.slice(j, y), right = b.slice(k, z);
      if (from.length || left.length || right.length) {
        if (same(left, right) || same(right, from)) push('same', { lines: left });
        else if (same(left, from)) push('same', { lines: right });
        else push('both', { base: from, mine: left, theirs: right });
      }
      [i, j, k] = [x, y, z];
    };
    for (let at = 0; at < o.length; at += 1) {
      if (!inMine.has(at) || !inTheirs.has(at)) continue;
      const y = inMine.get(at), z = inTheirs.get(at);
      // 空の行だけでは段落の切れ目にとどまるので、両方が変えた所のすぐ隣にある行として扱い、分かれ目に使う。
      settle(at, y, z);
      push('same', { lines: [o[at]] });
      [i, j, k] = [at + 1, y + 1, z + 1];
    }
    settle(o.length, a.length, b.length);
    const conflicts = parts.filter(part => part.type === 'both').length;
    return { parts, conflicts, text: conflicts ? null : parts.flatMap(part => part.lines).join('\n') };
  }
  // 選んだ結果で1つの文章にする。choices は、選ぶ所の順に mine・theirs・all。
  function resolve(parts, choices) {
    let index = 0;
    return parts.flatMap(part => {
      if (part.type === 'same') return part.lines;
      const choice = choices[index++];
      return choice === 'theirs' ? part.theirs : choice === 'all' ? [...part.theirs, ...part.mine] : part.mine;
    }).join('\n');
  }

  root.WorkBoardDocumentText = Object.freeze({ parse, inline, markup, outline, mentions, pictures, toggle, continuation, mark, indent, fromTsv, fromNote, diff, merge, resolve, plainInline });
})(globalThis);
