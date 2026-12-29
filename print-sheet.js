// 画面を切り替えずに、1枚の書類として印刷する。業務レポートと受付の案内が使う。
(function installPrintSheet(root) {
  'use strict';
  if (root.WorkBoardPrintSheet) return;
  // title と style と body は、呼び出し側で値を無害化してから渡す。
  function print({ label, title, style, body }) {
    if (root.WorkBoardPolicy?.refuseExport()) return;
    const frame = document.createElement('iframe');
    frame.title = label;
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
    document.body.append(frame);
    const target = frame.contentDocument;
    target.open();
    target.write(`<!doctype html><html lang="ja"><meta charset="utf-8"><title>${title}</title><style>@page{margin:16mm}body{font:10.5pt/1.6 "Yu Gothic",Meiryo,"Noto Sans JP",sans-serif;color:#111}${style}</style>${body}</html>`);
    target.close();
    frame.contentWindow.addEventListener('afterprint', () => setTimeout(() => frame.remove(), 0), { once: true });
    frame.contentWindow.focus();
    frame.contentWindow.print();
  }
  root.WorkBoardPrintSheet = Object.freeze({ print });
})(globalThis);
