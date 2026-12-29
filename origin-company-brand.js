// 企業のロゴと色。左上（スマートフォンではメニューの先頭）に出し、「その他」の「管理」で企業の管理者が決める。
// 「画面のカラー」は個人の設定なので変えない。企業の色は、上の線とロゴの札にだけ使う。
(function installOriginCompanyBrand(root) {
  'use strict';
  const core = root.WorkBoardCompanyBrandCore, company = root.WorkBoardCompany;
  if (!core || !company || root.WorkBoardOriginCompanyBrand) return;
  const css = `
.company-brand{display:flex;align-items:center;gap:9px;min-width:0;padding-left:14px;border-left:1px solid var(--line);font-size:14px;font-weight:700}
.company-brand img{display:block;flex:none;max-width:120px;height:32px;padding:3px;border-radius:7px;background:#fff;object-fit:contain}
.company-brand i{flex:none;display:grid;place-items:center;width:32px;height:32px;border-radius:8px;color:#fff;font-style:normal}
.company-brand span{overflow:hidden;max-width:180px;text-overflow:ellipsis;white-space:nowrap}
.side-nav>.company-brand{display:none}
.brand-row{display:flex;flex-wrap:wrap;align-items:center;gap:10px 14px;margin-top:14px}
.brand-row .company-brand{padding:0;border:0}
.origin-management .brand-row input[type=color]{width:56px;height:44px;min-height:44px;padding:4px;flex:none;cursor:pointer}
.brand-file{position:relative;display:inline-flex;align-items:center}
.brand-file input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
.brand-file:focus-within{outline:3px solid var(--accent);outline-offset:2px}
@media(max-width:1100px){.header .company-brand span{display:none}}
@media(max-width:770px){.header .company-brand{display:none}.side-nav>.company-brand{display:flex;padding:0 8px 10px;border:0}.side-nav>.company-brand span{max-width:none}}`;

  function create({ mount, esc, notify, render }) {
    let session = null, brand = {}, busy = false, note = '';
    const name = () => company.company().name || '', decides = () => company.isCompanyAdmin() && !session.readOnly;
    const color = () => core.readable(brand.color) || '';
    const mark = () => `${brand.logo ? `<img src="${esc(brand.logo)}" alt="">` : `<i style="background:${color() || 'var(--accent)'}" aria-hidden="true">${esc([...name()][0] || '')}</i>`}<span>${esc(name())}</span>`;
    // 左上の表示。ロゴも色も決めていない企業では、何も足さない。
    function paint() {
      const chosen = Boolean(brand.logo || brand.color) && name();
      for (const [host, place] of [[mount.querySelector('.header .brand'), 'after'], [mount.querySelector('.side-nav'), 'prepend']]) {
        if (!host) continue;
        let box = place === 'after' ? host.parentElement.querySelector(':scope>.company-brand') : host.querySelector(':scope>.company-brand');
        if (!chosen) { box?.remove(); continue; }
        if (!box) { box = document.createElement('div'); box.className = 'company-brand'; host[place](box); }
        box.title = name(); box.innerHTML = mark();
      }
      mount.querySelector('.header').style.boxShadow = color() ? `inset 0 3px ${color()}` : '';
    }
    const draw = () => { paint(); render(); };
    void Promise.resolve(root.WorkBoardSession?.ready).then(value => {
      session = value;
      if (!session?.account || session.site || session.outside === 'support') return;
      const { ref, onValue } = session.sdk.database;
      onValue(ref(session.db, root.WorkBoardSession.accessPath(session.companyId, 'brand')), item => {
        const saved = item.val() || {};
        brand = { ...(core.isLogo(saved.logo) ? { logo: saved.logo } : {}), ...(core.readable(saved.color) ? { color: saved.color } : {}) };
        draw();
      }, error => console.warn('企業のロゴと色を読めませんでした', error));
      company.subscribe(paint);
    });

    async function save(change, done) {
      if (busy) return;
      busy = true;
      const next = { ...brand, ...change }, { ref, update } = session.sdk.database;
      for (const key of Object.keys(next)) if (!next[key]) delete next[key];
      try {
        await update(ref(session.db), { [root.WorkBoardSession.accessPath(session.companyId, 'brand')]: Object.keys(next).length ? next : null, ...await root.WorkBoardAudit.entry('company.brand', '全員', done, session.companyId) });
        notify(`${done}。`);
      } catch (error) { console.warn('企業のロゴと色を保存できませんでした', error); notify('保存できませんでした。通信を確認して、もう一度お試しください。', true); }
      busy = false; render();
    }
    // 画像を小さくし、文字にする。大きすぎるときは、もう一段小さくして収める。
    async function shrink(file) {
      const image = await createImageBitmap(file);
      try {
        for (const scale of [1, 0.75, 0.5]) {
          const size = core.fit(image.width, image.height), canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(size.width * scale)); canvas.height = Math.max(1, Math.round(size.height * scale));
          canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
          for (const type of ['image/png', 'image/webp']) { const text = canvas.toDataURL(type, 0.9); if (core.isLogo(text)) return text; }
        }
        return '';
      } finally { image.close(); }
    }
    async function choose(file) {
      if (!file) return;
      let logo = '';
      if (/^image\/(png|jpeg|webp)$/.test(file.type) && file.size <= core.LOGO.file) try { logo = await shrink(file); } catch (error) { console.warn('画像を読めませんでした', error); }
      if (!logo) return notify('この画像は使えません。3MBまでのPNG、JPEG、WebPを選んでください。', true);
      await save({ logo }, 'ロゴを変えました');
    }
    mount.addEventListener('change', event => {
      if (event.target.id === 'companyLogo') void choose(event.target.files[0]);
      else if (event.target.id === 'companyColor') {
        const wanted = event.target.value, used = core.readable(wanted);
        note = used === wanted ? '' : '選んだ色では白い文字が読みにくいため、少し濃くしました。';
        void save({ color: used }, '企業の色を変えました');
      }
    });
    function action(element) { note = ''; return element.dataset.value === 'logo' ? save({ logo: '' }, 'ロゴを外しました') : save({ color: '' }, '企業の色を外しました'); }
    function section() {
      if (!session?.account || !decides()) return '';
      const off = busy ? ' disabled' : '';
      return `<section class="origin-management" data-group="brand"><h2>企業のロゴと色</h2><p class="quiet-small">企業の全員の画面の左上に出ます。スマートフォンでは、メニューの先頭に出ます。</p>
<div class="brand-row"><div class="company-brand">${mark()}</div><label class="secondary-button brand-file">ロゴを選ぶ<input type="file" id="companyLogo" accept="image/png,image/jpeg,image/webp"${off}></label>${brand.logo ? `<button type="button" class="text-button" data-action="brand-clear" data-value="logo"${off}>ロゴを外す</button>` : ''}</div>
<div class="brand-row"><label for="companyColor">企業の色</label><input type="color" id="companyColor" value="${color() || '#2a3bb7'}"${off}>${brand.color ? `<button type="button" class="text-button" data-action="brand-clear" data-value="color"${off}>色を外す</button>` : ''}</div>${note ? `<p class="quiet-small" role="status">${note}</p>` : ''}</section>`;
    }
    return Object.freeze({ section, action });
  }
  root.WorkBoardOriginCompanyBrand = Object.freeze({ css, create });
})(window);
