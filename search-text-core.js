// 画面の中の検索が、どこでも同じ規則で文字を比べるための部品。画面にも保存先にも触れない。
// 全角・半角、大文字・小文字、ひらがな・カタカナの違いをそろえる。保存した文字は変えない。
(function installSearchText(root) {
  'use strict';
  if (root.WorkBoardSearchText) return;

  // カタカナ（ァ〜ヶ）は、ひらがなと同じ並びで 0x60 離れている。
  const fold = value => String(value ?? '').normalize('NFKC').toLowerCase().replace(/[\u30a1-\u30f6]/g, char => String.fromCharCode(char.charCodeAt(0) - 0x60));
  const words = query => fold(query).split(/\s+/).filter(Boolean);
  // 入力した言葉をすべて含むか。言葉が無いときは、いつも含むとみなす。
  function matcher(query) {
    const list = Array.isArray(query) ? query : words(query);
    return (...values) => { if (!list.length) return true; const text = fold(values.flat().filter(value => value !== null && value !== undefined).join(' ')); return list.every(word => text.includes(word)); };
  }
  // 見つけた言葉が、元の文章のどこにあるか。半角カナの濁点のように、そろえると文字数が変わる所も元の位置へ戻す。
  function ranges(value, list) {
    const source = String(value ?? ''), starts = [], ends = [];
    let text = '', at = 0;
    for (const part of source.match(/\P{M}[\p{M}\uff9e\uff9f]*|\p{M}+/gu) || []) {
      const folded = fold(part);
      for (let index = 0; index < folded.length; index += 1) { starts.push(at); ends.push(at + part.length); }
      text += folded; at += part.length;
    }
    const found = [];
    for (const word of list) for (let index = text.indexOf(word); word && index >= 0; index = text.indexOf(word, index + word.length)) found.push([starts[index], ends[index + word.length - 1]]);
    found.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
    return found.reduce((merged, range) => { const last = merged.at(-1); if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]); else merged.push([...range]); return merged; }, []);
  }

  root.WorkBoardSearchText = Object.freeze({ fold, words, matcher, ranges });
})(globalThis);
