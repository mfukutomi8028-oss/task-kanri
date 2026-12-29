// 予約・当番表・会議の記録・台帳・自動のきまりの画面で共通に使う部品。
(function installOriginRoutineParts(root) {
  'use strict';
  if (root.WorkBoardOriginRoutineParts) return;
  const ERRORS = Object.freeze({ refused: '保存できませんでした。ほかの人が先に変えたか、権限がありません。いまの内容を確かめてください。', network: '保存できませんでした。通信を確認して、もう一度お試しください。' });
  const glyph = path => `<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
  // 左メニューの1行。
  const sideLink = ({ action, active, icon, label, count = 0, countLabel = '' }) => `<button type="button" class="side-link" data-action="${action}"${active ? ' aria-current="page"' : ''}>${icon}<span>${label}</span>${count ? `<small class="is-new" aria-label="${countLabel}${count}件">${count}</small>` : ''}</button>`;
  // 保存の途中で重ねて押されることを防ぎ、断られたときの理由を知らせる。
  function runner(notify) {
    const state = { busy: false, error: '' };
    state.run = async (work, done, explain = () => '') => {
      if (state.busy) return null;
      state.busy = true; state.error = '';
      const result = await work();
      state.busy = false;
      if (result.ok) { if (done) notify(done); return result; }
      state.error = explain(result) || ERRORS[result.error] || ERRORS.network;
      notify(state.error, true);
      return null;
    };
    state.markup = esc => state.error ? `<p class="project-error" role="alert">${esc(state.error)}</p>` : '';
    return state;
  }
  const options = (esc, list, chosen, first) => `${first === undefined ? '' : `<option value="">${esc(first)}</option>`}${list.map(([value, label]) => `<option value="${esc(value)}"${value === chosen ? ' selected' : ''}>${esc(label)}</option>`).join('')}`;
  const css = `
.routine-row{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center}
.routine-near{color:var(--red);font-weight:650}
.routine-pick{display:flex;flex-wrap:wrap;gap:0 18px}
.project-form .routine-pick label{display:flex;flex-direction:row;align-items:center;gap:8px;min-height:44px;font-weight:500}
.routine-pick input{width:19px;height:19px;min-height:0;margin:0;flex:none;accent-color:var(--accent)}
.routine-text{margin:0;font-size:14px;line-height:1.8;white-space:pre-wrap;overflow-wrap:anywhere}`;
  root.WorkBoardOriginRoutineParts = Object.freeze({ css, glyph, sideLink, runner, options });
})(window);
