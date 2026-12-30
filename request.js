// 受付フォーム。ログインせずに1件を送り、控えのリンクで状況だけを確認できる。
// 送れるかどうかは Realtime Database Rules が判定する（security/account-rules.mjs）。
(function runRequestForm() {
  'use strict';
  const root = document.getElementById('request');
  const DAY = 86400000, GAP = 3200, PER_DAY = 100, TRIES = 4;
  const now = { '.sv': 'timestamp' };
  const STATUS = {
    new: ['受け付けました', '担当者の確認を待っています。'], task: ['対応中です', '担当者が対応を進めています。'],
    done: ['対応が終わりました', ''], declined: ['今回は対応を見送りました', '詳しくは担当者へお問い合わせください。']
  };
  const token = new URLSearchParams(location.search).get('f') || '';
  // 機器に貼ったラベルから開いたときは、機器の名前を件名に入れておく。
  const subject = (new URLSearchParams(location.search).get('t') || '').slice(0, 60);
  const base = new URL(window.firebaseConfig?.databaseURL || 'about:blank');

  const wait = time => new Promise(resolve => setTimeout(resolve, time));
  function url(path, query = '') {
    const target = new URL(`/${path}.json`, base);
    target.search = [base.search.slice(1), query].filter(Boolean).join('&');
    return target;
  }
  async function read(path) {
    const response = await fetch(url(path), { cache: 'no-store', credentials: 'omit' });
    if (!response.ok) throw new Error(`read-${response.status}`);
    return response.json();
  }
  function el(tag, attributes = {}, ...children) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) {
      if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
      else if (value !== false) node.setAttribute(name, value === true ? '' : value);
    }
    node.append(...children.filter(Boolean));
    return node;
  }
  function show(title, ...children) {
    const heading = el('h1', { tabindex: '-1' }, title);
    root.replaceChildren(heading, ...children.filter(Boolean));
    document.title = title;
    heading.focus({ preventScroll: true });
  }
  const retry = () => el('button', { type: 'button', onclick: () => location.reload() }, 'もう一度試す');

  // 件数の枠は24時間ごと。端末の時計がずれていても送れるよう、断られたらもう一方の枠で試す。
  const nextGate = (gate, id, inWindow) => inWindow && gate
    ? { at: now, from: gate.from, count: gate.count + 1, last: id } : { at: now, from: now, count: 1, last: id };
  async function send(form, values) {
    const id = Array.from(crypto.getRandomValues(new Uint8Array(28)), value => 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789'[value % 53]).join('');
    for (let attempt = 0; attempt < TRIES; attempt += 1) {
      if (attempt) await wait(GAP);
      const gate = await read(`intakeForms/${token}/gate`), inWindow = Boolean(gate) && Date.now() < gate.from + DAY;
      for (const choice of gate ? [inWindow, !inWindow] : [false]) {
        if (choice && gate.count >= PER_DAY) { if (inWindow) return { error: 'full' }; continue; }
        const response = await fetch(url('', 'print=silent'), { method: 'PATCH', credentials: 'omit', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
          [`roomsV2/${form.board}/intake/${id}`]: { form: token, ...values, status: 'new', createdAt: now },
          [`intakeStatus/${form.board}/${id}`]: { status: 'new', updatedAt: now },
          [`intakeForms/${token}/gate`]: nextGate(gate, id, choice)
        }) });
        if (response.ok) return { id };
        if (![401, 403].includes(response.status)) throw new Error(`send-${response.status}`);
      }
    }
    return { error: 'refused' };
  }

  // プロジェクトに足した項目。定義は管理者が保存した文字列なので、読めないときは尋ねない。
  function readAsks(value) {
    try { const list = JSON.parse(value || '[]'); return Array.isArray(list) ? list.filter(item => item?.id && item.name && item.type).slice(0, 10) : []; }
    catch { return []; }
  }
  const EXTRA_MAX = 6000;
  function askInput(ask, field) {
    const name = `ask:${ask.id}`, need = ask.required ? '' : '任意', options = Array.isArray(ask.options) ? ask.options : [];
    if (ask.type === 'multi' || ask.type === 'check') {
      const items = ask.type === 'check' ? ['はい'] : options;
      return el('fieldset', { class: 'choices' }, el('legend', {}, ask.name, need ? el('small', {}, ` ${need}`) : null),
        ...items.map(item => el('label', {}, el('input', { type: 'checkbox', name, value: item }), item)));
    }
    if (ask.type === 'select') return field(name, ask.name, need, el('select', {}, el('option', { value: '' }, '選んでください'), ...options.map(item => el('option', { value: item }, item))));
    if (ask.type === 'long') return field(name, ask.name, need || '500文字まで', el('textarea', { maxlength: '500', rows: '4' }));
    if (ask.type === 'date') return field(name, ask.name, need, el('input', { type: 'date', max: '2099-12-31' }));
    return field(name, ask.name, [need, ask.type === 'number' ? '数字' : ''].filter(Boolean).join('・'), el('input', { maxlength: '200', ...(ask.type === 'number' ? { inputmode: 'decimal' } : {}) }));
  }
  // 答えを確かめて、項目の名前と一緒に送る形へそろえる。足りない・合わないときは、その欄と理由を返す。
  function readAnswers(box, asks) {
    const answers = [];
    for (const ask of asks) {
      const name = `ask:${ask.id}`, inputs = [...box.querySelectorAll('[name]')].filter(input => input.name === name);
      const several = ['multi', 'check'].includes(ask.type), value = several ? inputs.filter(input => input.checked).map(input => input.value) : inputs[0].value.trim();
      const stop = message => ({ problem: { input: inputs[0], message } });
      if (inputs[0]?.validity.badInput) return stop(`「${ask.name}」を正しく入力してください。`);
      if (!value.length) { if (ask.required) return stop(`「${ask.name}」を${several || ask.type === 'select' ? '選んで' : '入力して'}ください。`); continue; }
      if (ask.type === 'number' && !Number.isFinite(Number(value.normalize('NFKC').replace(/,/g, '')))) return stop(`「${ask.name}」は数字で入力してください。`);
      answers.push({ id: ask.id, name: ask.name, value: ask.type === 'check' ? 'はい' : value });
    }
    const extra = answers.length ? JSON.stringify(answers) : '';
    return extra.length > EXTRA_MAX ? { problem: { input: null, message: '入力した内容が長すぎます。短くして送信してください。' } } : { extra };
  }

  // 返事の目安と、よくある質問。公開している受付だけが返ってくる。
  function readGuide(value) {
    const parse = text => { try { return JSON.parse(text || 'null'); } catch { return null; } };
    const promise = parse(value?.promise), faq = parse(value?.faq);
    return { days: promise?.days || {}, faq: Array.isArray(faq) ? faq.filter(item => item?.q && item?.a).slice(0, 20) : [] };
  }
  const daysText = days => days === 0 ? 'その日のうち' : `${days}営業日以内`;
  function showForm(form, guide) {
    const field = (name, label, note, node) => el('label', {}, el('span', {}, label, note ? el('small', {}, ` ${note}`) : null), Object.assign(node, { name }));
    const error = el('p', { class: 'error', role: 'alert' }), button = el('button', { type: 'submit' }, '送信する');
    const asks = readAsks(form.asks), kinds = String(form.kinds || '').split('\n').filter(Boolean), today = new Date(), pad = value => String(value).padStart(2, '0');
    const box = el('form', { novalidate: true },
      kinds.length ? field('kind', '種類', '', el('select', { required: true }, el('option', { value: '' }, '選んでください'), ...kinds.map(kind => el('option', { value: kind }, kind)))) : null,
      field('title', '件名', '80文字まで', el('input', { required: true, maxlength: '80', value: subject })),
      field('body', '内容', '3,000文字まで', el('textarea', { required: true, maxlength: '3000' })),
      form.askDept ? field('dept', '所属・部署', '', el('input', { required: true, maxlength: '40', autocomplete: 'organization' })) : null,
      field('name', form.askDept ? 'お名前' : 'お名前（部署名など）', '', el('input', { required: true, maxlength: '40', autocomplete: 'name' })),
      field('contact', '連絡先', '任意。内線番号やメールアドレスなど', el('input', { maxlength: '100' })),
      form.askDue ? field('due', '希望日', '任意。ご希望に添えないこともあります', el('input', { type: 'date', min: `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`, max: '2099-12-31' })) : null, ...asks.map(ask => askInput(ask, field)), error, button);;
    box.addEventListener('submit', async event => {
      event.preventDefault();
      if (box.elements.due?.validity.badInput) { error.textContent = '希望日を正しく入力するか、空にしてください。'; box.elements.due.focus(); return; }
      const values = Object.fromEntries([...new FormData(box)].filter(([key]) => !key.startsWith('ask:')).map(([key, value]) => [key, value.trim()]).filter(([key, value]) => value || !['kind', 'dept', 'due'].includes(key)));
      const missing = [['kind', '種類を選んで'], ['title', '件名を入力して'], ['body', '内容を入力して'], ['dept', '所属・部署を入力して'], ['name', 'お名前を入力して']].find(([key]) => box.elements[key] && !values[key]);
      if (missing) { error.textContent = `${missing[1]}ください。`; box.elements[missing[0]].focus(); return; }
      const { problem, extra } = readAnswers(box, asks);
      if (problem) { error.textContent = problem.message; problem.input?.focus(); return; }
      if (extra) values.extra = extra;
      error.textContent = ''; button.disabled = true; button.textContent = '送信しています…';
      let result;
      try { result = await send(form, values); } catch (failure) { console.warn(failure); result = { error: 'network' }; }
      if (result.id) {
        location.hash = `r=${form.board}.${result.id}`;
        return showReceipt(form.board, result.id);
      }
      button.disabled = false; button.textContent = '送信する';
      error.textContent = result.error === 'full' ? '本日の受付数の上限に達しました。時間をおいて送信するか、担当者へ直接ご連絡ください。'
        : result.error === 'network' ? '通信できませんでした。入力した内容は残っています。接続を確認して、もう一度送信してください。'
          : '送信できませんでした。入力した内容は残っています。少し待ってから、もう一度送信してください。';
    });
    const reply = el('p', { class: 'hint', 'aria-live': 'polite' }), tellReply = () => { const days = guide.days[box.elements.kind?.value] ?? guide.days['']; reply.textContent = Number.isInteger(days) ? `返事の目安：${daysText(days)}（土日・祝日を除く）` : ''; };
    box.elements.kind?.addEventListener('change', tellReply); tellReply();
    show(form.title, form.description ? el('p', { class: 'description' }, form.description) : null, reply,
      guide.faq.length ? el('section', { class: 'faq' }, el('h2', {}, 'よくある質問'), ...guide.faq.map(item => el('details', {}, el('summary', {}, String(item.q)), el('p', {}, String(item.a))))) : null,
      el('p', { class: 'notice' }, 'お客さまや患者さんなど個人が分かる情報や、パスワードなどの大切な情報は書かないでください。'), box);
  }

  async function showReceipt(board, id) {
    const status = await read(`intakeStatus/${board}/${id}`).catch(() => undefined);
    if (status === undefined) return show('状況を確認できませんでした', el('p', {}, '通信の状態を確認してください。'), retry());
    if (!status) return show('受付が見つかりません', el('p', {}, 'リンクが途中で切れていないか確認してください。'));
    const [label, note] = STATUS[status.status] || STATUS.new;
    const copy = el('button', { type: 'button', onclick: async () => {
      try { await navigator.clipboard.writeText(location.href); copy.textContent = 'コピーしました'; }
      catch { window.prompt('次のリンクをコピーしてください。', location.href); }
    } }, '控えのリンクをコピー');
    show('送信した内容の状況', el('div', { class: 'status' }, el('strong', {}, label), note && !status.reply ? el('p', { style: 'margin:4px 0' }, note) : null,
      el('span', {}, `更新：${new Date(status.updatedAt).toLocaleString('ja-JP')}`)),
    status.reply ? el('section', { class: 'reply' }, el('h2', {}, '担当者からの返信'), el('p', {}, status.reply)) : null,
    el('p', {}, 'このページのリンクを控えておくと、あとから状況と返信を確認できます。送信した内容は、このページには表示されません。'),
    el('div', { class: 'actions' }, copy, el('button', { type: 'button', class: 'sub', onclick: () => { history.replaceState(null, '', `${location.pathname}?f=${token}`); void open(); } }, '別の内容を送る')));
  }

  async function open() {
    const receipt = location.hash.match(/^#r=([^./#$[\]]{1,60})\.([A-Za-z0-9]{24,40})$/);
    if (receipt) return showReceipt(receipt[1], receipt[2]);
    if (!/^[A-Za-z0-9]{24,40}$/.test(token) || !/^https?:$/.test(base.protocol)) return show('このリンクは使えません', el('p', {}, 'リンクが途中で切れていないか確認してください。'));
    try {
      const form = await read(`intakeForms/${token}`);
      if (!form) return show('このリンクは使えません', el('p', {}, '受付が終わったか、リンクが新しくなりました。案内元へご確認ください。'));
      if (!form.enabled) return show('現在は受け付けていません', el('p', {}, '再開までお待ちいただくか、担当者へ直接ご連絡ください。'));
      showForm(form, readGuide(await read(`roomsV2/${form.board}/reception`).catch(() => null)));
    } catch (error) {
      console.warn(error);
      show('フォームを開けませんでした', el('p', {}, '通信の状態を確認してください。'), retry());
    }
  }
  void open();
})();
