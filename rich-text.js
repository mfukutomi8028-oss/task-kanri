// タスクの説明とコメントを、見出し線・箇条書き・番号・引用・リンクつきで表示する。
// 保存するのは「ふつうの文章」と、太字などの範囲だけ。行の先頭の「・」「1. 」「> 」はそのまま文章に残るので、
// CSVや検索、書式に対応していない画面でも読める。HTMLは保存も読み込みもしない。
(function installRichText(root) {
  'use strict';
  if (root.WorkBoardRichText) return;
  const editor = root.WorkBoardOriginNoteEditorV671, model = root.WorkBoardNoteTextFormatV671;
  if (!editor || !model) return;

  const css = `
.rich-text{overflow-wrap:anywhere;white-space:normal!important}
.rich-text>*{margin:0;white-space:pre-wrap}
.rich-text>p:empty::before{content:"\\200b"}
.rich-text ul,.rich-text ol{padding:0 0 0 1.6em;white-space:normal}
.rich-text ol{padding-left:2em}
.rich-text li{padding:0;border:0;background:none;white-space:pre-wrap}
.rich-text ul{list-style:disc}.rich-text ol{list-style:decimal}
.rich-text ul,.rich-text ol{display:block}
.rich-text .rich-quote{margin:4px 0;padding:4px 0 4px 12px;border:0;border-left:3px solid var(--line);border-radius:0;background:none;font-size:inherit;color:var(--ink-soft);line-height:inherit}
.rich-text a{color:var(--accent-dark);text-decoration:underline;text-underline-offset:2px;overflow-wrap:anywhere}
.rich-text a:focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:3px}
.rich-text em{font-style:italic;font-synthesis:weight style}`;

  const URL_PATTERN = /https?:\/\/[^\s<>"'`「」『』（）、。，．【】\u3000]+/g;
  // 選んだ文字にURLを貼ると「[文字](URL)」になる。文書と同じ書き方で、表示では文字だけを出す。
  const NAMED = /\[([^[\]\n]{1,200})\]\((https?:\/\/[^\s()<>"']+)\)/g;
  const LINKS = new RegExp(`${NAMED.source}|${URL_PATTERN.source}`, 'g');
  function linkFor(label, pasted) {
    const url = String(pasted || '').trim();
    if (!/^https?:\/\/\S+$/.test(url) || !label.trim() || /[[\]\n]/.test(label) || label.length > 200 || /^https?:\/\/\S+$/.test(label.trim())) return '';
    try { return `[${label}](${new URL(url).href.replace(/[()'"<>]/g, ch => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`)})`; } catch { return ''; }
  }
  const escape = value => value.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

  const lineKind = line => { const prefix = editor.linePrefix(line); return { ...prefix, kind: prefix.kind || 'p' }; };

  // 文章の一部分だけを、その範囲の書式つきで組み立てる。
  function slice(text, runs, start, end) {
    const part = text.slice(start, end);
    const inside = runs.filter(run => run.end > start && run.start < end)
      .map(run => ({ ...run, start: Math.max(run.start, start) - start, end: Math.min(run.end, end) - start }));
    return editor.markup(part, inside.length ? { text: part, runs: inside } : null);
  }
  function inline(text, runs, start, end) {
    let markup = '', cursor = start;
    for (const match of text.slice(start, end).matchAll(LINKS)) {
      const named = match[2], url = named || match[0].replace(/[.,;:!?)\]}]+$/, '');
      let safe = '';
      try { safe = new URL(url).href; } catch { continue; }
      const from = start + match.index, end = from + (named ? match[0] : url).length;
      const shown = named ? [from + 1, from + 1 + match[1].length] : [from, end];
      markup += slice(text, runs, cursor, from) + `<a href="${escape(safe)}" target="_blank" rel="noopener noreferrer"${named ? ` title="${escape(safe)}"` : ''}>${slice(text, runs, ...shown)}</a>`;
      cursor = end;
    }
    return markup + slice(text, runs, cursor, end);
  }

  function markup(value, format) {
    const text = String(value ?? ''), runs = model.read(text, format), blocks = [];
    let offset = 0;
    for (const line of text.split('\n')) {
      const { kind, length, number } = lineKind(line), end = offset + line.length;
      const last = blocks.at(-1), item = { start: offset + length, end };
      if (last?.kind === kind) last.items.push(item);
      else blocks.push({ kind, number, items: [item] });
      offset = end + 1;
    }
    return blocks.map(({ kind, number, items }) => {
      const first = items[0].start, last = items.at(-1).end;
      if (kind === 'p') return `<p>${inline(text, runs, first, last)}</p>`;
      if (kind === 'quote') return `<blockquote class="rich-quote">${items.map(item => inline(text, runs, item.start, item.end)).join('\n')}</blockquote>`;
      return `<${kind}${kind === 'ol' && number > 1 ? ` start="${number}"` : ''}>${items.map(item => `<li>${inline(text, runs, item.start, item.end)}</li>`).join('')}</${kind}>`;
    }).join('');
  }

  // 一覧や通知など、1行で見せる場所のための文章。
  const plain = value => String(value ?? '').replace(NAMED, '$1').split('\n').map(line => line.slice(lineKind(line).length)).join(' ').replace(/\s+/g, ' ').trim();

  root.WorkBoardRichText = Object.freeze({ css, markup, plain, linkFor });
})(window);
