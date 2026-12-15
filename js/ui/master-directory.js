/* ── 会社の画面 ──
   一覧＋編集（担当者は複数、追加の項目は利用者が決める）と、名前を押すと開く会社の小窓。
   型式は「分類と型式」の窓（setup/window.js）で、分類の中の表として編集する。 */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc, uid, norm } = KK.util;
  const D = KK.directory;

  const showAssets = (query) => { KK.state.set({ query, searchScope: 'all', locationId: 'ALL', statusFilter: 'all', selectedId: null }); KK.toast(`「${query}」で台帳を絞り込みました`, { kind: 'info' }); };
  const tel = (p) => (p ? `<a href="tel:${esc(p.replace(/[^\d+]/g, ''))}">${esc(p)}</a>` : '');
  const mail = (m) => (m ? `<a href="mailto:${esc(m)}">${esc(m)}</a>` : '');
  const companyFields = () => KK.repo.settings.get('companyFields', []);

  // ════ 会社の小窓（詳細から開く） ════
  function openCard(id) {
    const c = KK.repo.companies.get(id); if (!c) return;
    const u = D.companyUsage(id);
    const row = (k, v) => (v ? `<dt>${esc(k)}</dt><dd>${v}</dd>` : '');
    const w = KK.floating({ id: 'companyCard', title: c.name, icon: 'fa-building', width: 440, body: `
      <div class="company-card">
        <div class="company-card__roles">
          <span class="badge badge--muted"><i class="fa-solid fa-industry"></i>メーカーとして ${u.maker} 台</span>
          <span class="badge badge--muted"><i class="fa-solid fa-truck-fast"></i>校正会社として ${u.calibrator} 台</span>
          ${u.models ? `<span class="badge badge--muted"><i class="fa-solid fa-tag"></i>型式 ${u.models} 件</span>` : ''}</div>
        <dl class="props">${row('略称', esc(c.short))}${row('代表電話', tel(c.phone))}${row('住所', esc(c.address))}
          ${row('URL', c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.url)}</a>` : '')}${row('認定', esc(c.accreditation))}
          ${companyFields().map((f) => row(f.label, KK.fieldTypes.get(f.type)?.format(c.props?.[f.key] ?? '', f) ?? esc(c.props?.[f.key]))).join('')}
          ${row('備考', esc(c.note).replace(/\n/g, '<br>'))}</dl>
        <h4 class="trace__label">担当者</h4>
        ${(c.contacts || []).length ? `<ul class="contact-list">${c.contacts.map((p) => `<li><b>${esc(p.name)}</b> <span class="sub">${esc(p.dept)}</span>
          <div>${p.phone ? `<i class="fa-solid fa-phone"></i> ${tel(p.phone)}` : ''} ${p.email ? `<i class="fa-solid fa-envelope"></i> ${mail(p.email)}` : ''}</div>${p.note ? `<div class="sub">${esc(p.note)}</div>` : ''}</li>`).join('')}</ul>` : '<div class="sub">まだ登録されていません</div>'}
      </div>`,
      foot: '<button class="btn" data-show><i class="fa-solid fa-filter"></i>この会社の機器を表示</button><button class="btn btn--primary" data-edit><i class="fa-solid fa-pen"></i>編集</button>' });
    w.addEventListener('click', (e) => {
      if (e.target.closest('[data-edit]')) { w.close(); openCompanies(id); }
      if (e.target.closest('[data-show]')) showAssets(c.name);
    });
  }

  // ════ 会社の一覧・編集 ════
  let coWin = null, coEdit = null, coQuery = '', editFields = false;

  function coListHtml() {
    const q = norm(coQuery);
    const list = KK.repo.companies.list().filter((c) => !q || norm(`${c.name} ${c.short} ${(c.contacts || []).map((p) => p.name).join(' ')}`).includes(q));
    return `<label class="search"><i class="fa-solid fa-magnifying-glass"></i><input class="input" data-co-q value="${esc(coQuery)}" placeholder="会社・担当者で探す"></label>
      <div class="mlist__scroll">${list.map((c) => { const u = D.companyUsage(c.id); return `<button class="mlist__item" data-co="${c.id}" aria-current="${coEdit?.id === c.id}">
        <span>${esc(c.name)}</span><span class="sub" title="メーカーとして／校正会社として">${u.maker}／${u.calibrator}</span></button>`; }).join('') || '<div class="sub">該当する会社はありません</div>'}</div>
      <button class="btn btn--ghost mlist__add" data-co-new><i class="fa-solid fa-plus"></i>会社を追加</button>`;
  }

  function coEditorHtml() {
    if (!coEdit) return '<div class="empty">左の一覧から会社を選んでください</div>';
    const c = coEdit; const u = KK.repo.companies.get(c.id) ? D.companyUsage(c.id) : { maker: 0, calibrator: 0, models: 0, direct: 0 };
    const f = (k, label, span, extra = '') => `<div class="field span-${span}"><label>${label}</label><input class="input" data-co-f="${k}" value="${esc(c[k] || '')}" ${extra}></div>`;
    const fields = companyFields();
    return `
      <div class="form-grid" data-co-form>
        <div class="field span-4"><label>会社名<span class="req">*</span></label><input class="input" data-co-f="name" value="${esc(c.name)}"></div>
        ${f('short', '略称', 2)}${f('phone', '代表電話', 2, 'inputmode="tel"')}${f('url', 'URL', 4)}${f('address', '住所', 6)}
        ${f('accreditation', '認定（JCSS 登録番号など）', 6)}
        ${fields.map((fd) => `<div class="field span-${fd.type === 'longtext' ? 6 : 3}"><label>${esc(fd.label)}</label>${KK.fieldTypes.get(fd.type)?.input(fd, c.props?.[fd.key] ?? '') || ''}</div>`).join('')}
        <div class="field span-6"><label>備考</label><textarea class="input input--area" data-co-f="note" rows="2">${esc(c.note || '')}</textarea></div>
        <div class="form-sep">担当者 <button type="button" class="btn btn--ghost btn--small" data-ct-add><i class="fa-solid fa-plus"></i>担当者を追加</button></div>
        <div class="span-6">${(c.contacts || []).length ? `<table class="mini-grid"><thead><tr><th>氏名</th><th>部署</th><th>電話</th><th>メール</th><th>備考</th><th></th></tr></thead><tbody>
          ${c.contacts.map((p, i) => `<tr data-ci="${i}">${['name', 'dept', 'phone', 'email', 'note'].map((k) => `<td><input class="input" data-ct="${k}" value="${esc(p[k] || '')}"></td>`).join('')}
            <td><button class="btn btn--ghost btn--icon" data-ct-del title="外す"><i class="fa-solid fa-xmark"></i></button></td></tr>`).join('')}</tbody></table>` : '<div class="sub">まだ登録されていません</div>'}</div>
        <div class="form-sep">追加の項目（すべての会社に共通） <button type="button" class="btn btn--ghost btn--small" data-cf-toggle>${editFields ? '閉じる' : '<i class="fa-solid fa-shapes"></i>項目を編集'}</button></div>
        ${editFields ? `<div class="span-6"><table class="mini-grid"><tbody>${fields.map((fd, i) => `<tr data-cfi="${i}"><td><input class="input" data-cf="label" value="${esc(fd.label)}"></td>
            <td><select class="input" data-cf="type">${KK.fieldTypes.list().filter((t) => t.id !== 'number').map((t) => `<option value="${t.id}"${t.id === fd.type ? ' selected' : ''}>${esc(t.label)}</option>`).join('')}</select></td>
            <td><button class="btn btn--ghost btn--icon" data-cf-del title="項目を外す"><i class="fa-solid fa-xmark"></i></button></td></tr>`).join('')}</tbody></table>
          <button class="btn btn--ghost" data-cf-add><i class="fa-solid fa-plus"></i>項目を追加</button> <button class="btn" data-cf-save><i class="fa-solid fa-check"></i>項目を保存</button>
          <div class="hint">例：取引先コード・支払条件・校正の納期。項目を外しても入れた値は残ります。</div></div>` : ''}
      </div>
      <div class="editor-foot">
        <button class="btn btn--ghost" data-co-del ${u.direct ? 'disabled' : ''} title="${u.direct ? '機器・型式から使われているため削除できません' : '削除'}"><i class="fa-solid fa-trash-can"></i>会社を削除</button>
        <span class="sub">${u.direct ? `機器・型式から ${u.direct} か所で使用中のため削除できません` : ''}</span>
        <span class="spacer"></span>
        <button class="btn" data-co-show ${KK.repo.companies.get(c.id) ? '' : 'disabled'}><i class="fa-solid fa-filter"></i>機器を表示</button>
        <button class="btn btn--primary" data-co-save><i class="fa-solid fa-check"></i>会社を保存</button>
      </div>`;
  }

  function coRead() {
    const root = coWin.querySelector('[data-co-form]'); if (!root) return;
    root.querySelectorAll('[data-co-f]').forEach((el) => { coEdit[el.dataset.coF] = el.value.trim(); });
    root.querySelectorAll('[data-ci]').forEach((tr) => {
      const p = coEdit.contacts[Number(tr.dataset.ci)];
      tr.querySelectorAll('[data-ct]').forEach((el) => { p[el.dataset.ct] = el.value.trim(); });
    });
    coEdit.props = { ...(coEdit.props || {}) };
    companyFields().forEach((fd) => { const el = root.querySelector(`[data-prop="${CSS.escape(fd.key)}"]`); if (el) coEdit.props[fd.key] = KK.fieldTypes.get(fd.type)?.read(el) ?? el.value; });
  }
  function coRender() {
    coWin.querySelector('.mlist').innerHTML = coListHtml();
    coWin.querySelector('.meditor').innerHTML = coEditorHtml();
  }
  function coSelect(id) {
    const c = KK.repo.companies.get(id);
    coEdit = c ? JSON.parse(JSON.stringify({ contacts: [], props: {}, ...c })) : null;
    coRender();
  }
  async function coSave() {
    coRead();
    if (!coEdit.name) { KK.toast('会社名を入力してください', { kind: 'warn' }); return; }
    const dup = KK.repo.companies.list().find((x) => x.id !== coEdit.id && norm(x.name) === norm(coEdit.name));
    if (dup) { KK.toast(`会社「${dup.name}」は既にあります`, { kind: 'warn' }); return; }
    const before = KK.repo.companies.get(coEdit.id);
    const saved = { ...coEdit, contacts: coEdit.contacts.filter((p) => p.name || p.phone || p.email), sample: before ? before.sample : false, updatedAt: KK.util.nowIso() };
    await KK.repo.companies.save(saved);
    KK.toast(`会社「${saved.name}」を保存しました`, before ? { undo: () => KK.repo.companies.save(before) } : {});
    if (!coWin) return;
    coSelect(saved.id); KK.flash(coWin.querySelector('.editor-foot'));
  }

  /**
   * 会社の台帳を開く。opt.name があれば、その名前で新しい会社を書き始める（選ぶ欄で一覧になかったとき）。
   * 保存すると、開いている選ぶ欄が打ってあった名前を自動で選ぶ（KK.combo.rematch）
   */
  function openCompanies(selectId, opt = {}) {
    if (coWin && opt.name) { startNew(opt.name); return; }
    coQuery = ''; editFields = false;
    coWin = KK.floating({ id: 'coWin', title: '会社', icon: 'fa-building', width: 900,
      body: '<div class="master"><nav class="mlist"></nav><div class="meditor"></div></div>', onClose: () => { coWin = null; coEdit = null; } });
    if (opt.name) startNew(opt.name); else coSelect(selectId || KK.repo.companies.list()[0]?.id);
    coWin.addEventListener('input', (e) => { if (e.target.matches('[data-co-q]')) { coQuery = e.target.value; coWin.querySelector('.mlist').innerHTML = coListHtml(); const q = coWin.querySelector('[data-co-q]'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); } });
    coWin.addEventListener('click', async (e) => {
      const t = e.target;
      const it = t.closest('[data-co]'); if (it) { coSelect(it.dataset.co); return; }
      if (t.closest('[data-co-new]')) { startNew(''); return; }
      if (!coEdit) return;
      if (t.closest('[data-ct-add]')) { coRead(); coEdit.contacts.push({ name: '', dept: '', phone: '', email: '', note: '' }); coRender(); coWin.querySelector('[data-ci]:last-child [data-ct="name"]')?.focus(); }
      else if (t.closest('[data-ct-del]')) { coRead(); coEdit.contacts.splice(Number(t.closest('[data-ci]').dataset.ci), 1); coRender(); }
      else if (t.closest('[data-cf-toggle]')) { coRead(); editFields = !editFields; coRender(); }
      else if (t.closest('[data-cf-add]')) { coRead(); await KK.repo.settings.set('companyFields', [...readFieldDefs(), { key: uid('cp'), label: '', type: 'text' }]); coRender(); coWin.querySelector('[data-cfi]:last-child [data-cf="label"]')?.focus(); }
      else if (t.closest('[data-cf-del]')) { coRead(); const defs = readFieldDefs(); defs.splice(Number(t.closest('[data-cfi]').dataset.cfi), 1); await KK.repo.settings.set('companyFields', defs); coRender(); }
      else if (t.closest('[data-cf-save]')) { coRead(); await KK.repo.settings.set('companyFields', readFieldDefs().filter((fd) => fd.label)); editFields = false; coRender(); KK.toast('会社の項目を保存しました'); }
      else if (t.closest('[data-co-save]')) coSave();
      else if (t.closest('[data-co-show]')) showAssets(coEdit.name);
      else if (t.closest('[data-co-del]')) {
        const before = KK.repo.companies.get(coEdit.id);
        if (before) await KK.repo.commit([KK.repo.del('companies', before.id)], 'companies');
        coEdit = null; if (coWin) coRender();
        if (before) KK.toast(`会社「${before.name}」を削除しました`, { kind: 'warn', undo: () => KK.repo.companies.save(before) });
      }
    });
    coWin.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); coSave(); } });
    KK.wireFormAssist(coWin);
  }
  /** 新しい会社を書き始める。名前が決まっていれば次の欄（略称）へ進める */
  function startNew(name) {
    const dup = name && KK.repo.companies.list().find((c) => norm(c.name) === norm(name));
    if (dup) { coSelect(dup.id); KK.flash(coWin.querySelector('[data-co-f="name"]')); return; }
    coEdit = { id: uid('co'), name: name || '', short: '', phone: '', address: '', url: '', accreditation: '', note: '', contacts: [], props: {} };
    coRender();
    const el = coWin.querySelector(name ? '[data-co-f="short"]' : '[data-co-f="name"]');
    if (name) KK.flash(coWin.querySelector('[data-co-f="name"]'));
    el?.focus();
    if (name) KK.toast(`「${name}」を会社の台帳に書き始めました。保存すると、選んでいた欄に入ります`, { kind: 'info' });
  }
  /** 会社を選ぶ欄の候補と、一覧にないときの案内（会社の台帳で足す） */
  function companySource(role) {
    return {
      items: () => KK.directory.companyItems(role),
      missing: { label: (t) => `「${t}」は会社の台帳にありません → 会社の台帳で追加`, run: (t) => openCompanies(null, { name: t }) }
    };
  }

  function readFieldDefs() {
    const defs = companyFields().map((x) => ({ ...x }));
    coWin.querySelectorAll('[data-cfi]').forEach((tr) => {
      const d = defs[Number(tr.dataset.cfi)];
      tr.querySelectorAll('[data-cf]').forEach((el) => { d[el.dataset.cf] = el.value.trim(); });
    });
    return defs;
  }

  KK.directoryUi = { openCard, openCompanies, companySource };
})();
