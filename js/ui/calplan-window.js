/* ── 校正の予定（月ごと）の窓 ──
   上から時間の順（期限切れ → 今月 → 来月 …）に 1 列で並べ、月ごとに左＝社内校正（ライン）、右＝外部校正（機器）。
   見たらすぐ動けるように、行に 1 つだけ操作を置く（ライン：校正する／続ける、機器：外部へ出す）。行を押すと台帳でその機器・ラインを開く。
   予定の無い月も細い行で残し、時間の並びが途切れないようにする。 */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc } = KK.util;
  const P = () => KK.calPlan;
  const R = () => KK.rules;

  let win = null;
  let unsub = null;
  const f = { months: 6, side: '' };

  function lineHtml(x, showDue) {
    const path = KK.repo.locations.path(x.loc.id);
    return `<div class="cp-row" data-cp-loc="${x.loc.id}" title="${esc(path)}">
      <div class="cp-row__main"><b>${esc(x.loc.name)}</b>${showDue && x.due ? ` <span class="sub nowrap">期限 ${esc(x.due)}</span>` : ''} <span class="sub">${x.total} 台${x.inMonth && x.inMonth !== x.total ? `（${x.key === 'overdue' ? '期限切れ' : x.key === 'later' ? '最も早い期限' : 'この月が期限'} ${x.inMonth} 台）` : ''}${x.nocal ? `・校正日なし ${x.nocal} 台` : ''}</span>
        <div class="sub cp-row__path">${esc(path)}</div></div>
      ${x.run ? `<span class="badge badge--warn"><i class="fa-solid fa-hourglass-half"></i>途中 ${KK.calRun.progressWith(x.run).done} / ${KK.calRun.progressWith(x.run).total}</span>` : ''}
      <button type="button" class="btn btn--small ${x.run ? 'btn--primary' : ''}" data-cp-run="${x.loc.id}"><i class="fa-solid fa-clipboard-check"></i>${x.run ? '続ける' : '校正する'}</button>
    </div>`;
  }
  function devHtml(x, showDue) {
    const a = x.asset; const loc = KK.repo.locations.get(a.locationId);
    const cal = KK.inherit.calibratorName(a);
    const out = a.state === 'out';
    const tag = out ? `<span class="badge badge--muted"><i class="fa-solid fa-truck-fast"></i>外部に出している${a.out?.returnDue ? `（戻り ${esc(a.out.returnDue)}）` : ''}</span>`
      : a.state === 'stored' || KK.storage.isIn(a) ? '<span class="badge badge--muted"><i class="fa-solid fa-box-archive"></i>保管中</span>' : '';
    const why = KK.outside.blocked(a);
    return `<div class="cp-row" data-cp-asset="${a.id}">
      <div class="cp-row__main"><b>${esc(KK.trace.displayName(a))}</b>${showDue && x.due ? ` <span class="sub nowrap">期限 ${esc(x.due)}</span>` : ''}
        <div class="sub cp-row__path">${esc(loc?.name || '')}${cal ? ` ・ ${esc(cal)}` : ''}</div></div>
      ${tag}
      ${out ? '' : `<button type="button" class="btn btn--small" data-cp-out="${a.id}" ${why ? `disabled title="${esc(why)}"` : 'title="校正・修理などで外部へ出す"'}><i class="fa-solid fa-truck-fast"></i>外部へ出す</button>`}
    </div>`;
  }

  function sectionHtml(b) {
    const showIn = f.side !== 'ext'; const showEx = f.side !== 'int';
    const nIn = showIn ? b.internal.length : 0; const nEx = showEx ? b.external.length : 0;
    const cls = b.key === 'overdue' ? 'is-danger' : b.label.includes('（今月）') ? 'is-warn' : '';
    if (!nIn && !nEx) {
      if (b.key === 'overdue' || b.key === 'nocal' || b.key === 'later') return '';
      return `<section class="cp-month cp-month--empty"><h4>${esc(b.label)}</h4><span class="sub">予定なし</span></section>`;
    }
    const col = (title, icon, n, html, empty) => `<div class="cp-col"><div class="cp-col__head"><i class="fa-solid ${icon}"></i>${title} <b>${n}</b></div>${n ? html : `<div class="sub cp-none">${empty}</div>`}</div>`;
    return `<section class="cp-month ${cls}" data-cp-month="${b.key}">
      <h4>${b.key === 'overdue' ? '<i class="fa-solid fa-circle-exclamation"></i>' : b.label.includes('（今月）') ? '<i class="fa-solid fa-clock"></i>' : ''}${esc(b.label)}</h4>
      <div class="cp-cols cp-cols--${f.side || 'both'}">
        ${showIn ? col('社内校正（ライン）', 'fa-clipboard-check', nIn, b.internal.map((x) => lineHtml(x, !/^\d/.test(b.key))).join(''), 'なし') : ''}
        ${showEx ? col('外部校正（機器）', 'fa-truck-fast', nEx, b.external.map((x) => devHtml(x, !/^\d/.test(b.key))).join(''), 'なし') : ''}
      </div></section>`;
  }

  function render() {
    const list = P().build({ months: f.months });
    const body = list.map(sectionHtml).join('');
    win.querySelector('.floating__body').innerHTML = `
      <div class="crl-bar">
        <div class="seg seg--small" role="radiogroup" aria-label="出す範囲">${[[3, '3 か月'], [6, '6 か月'], [12, '12 か月']].map(([v, l]) => `<button type="button" class="seg__btn" data-cp-months="${v}" aria-pressed="${f.months === v}">${l}</button>`).join('')}</div>
        <div class="seg seg--small" role="radiogroup" aria-label="種類">${[['', 'すべて'], ['int', '社内校正'], ['ext', '外部校正']].map(([v, l]) => `<button type="button" class="seg__btn" data-cp-side="${v}" aria-pressed="${f.side === v}">${l}</button>`).join('')}</div>
        <span class="spacer"></span>
        <span class="sub">期限は月末。社内校正はラインで最も早い機器の月に置きます</span>
      </div>
      <div class="crl-wrap cp-wrap">${body || '<div class="empty"><i class="fa-solid fa-calendar-check empty__icon"></i><p>予定がありません。</p></div>'}</div>`;
  }

  function open() {
    if (win) { render(); KK.flash(win); return; }
    win = KK.floating({ id: 'calPlanWin', title: '校正の予定（月ごと）', icon: 'fa-calendar-days', width: 1000, body: '', onClose: () => { win = null; if (unsub) unsub(); unsub = null; } });
    win.classList.add('floating--tall');
    win.addEventListener('click', (e) => {
      const m = e.target.closest('[data-cp-months]'); if (m) { f.months = Number(m.dataset.cpMonths); render(); return; }
      const s = e.target.closest('[data-cp-side]'); if (s) { f.side = s.dataset.cpSide; render(); return; }
      const run = e.target.closest('[data-cp-run]');
      if (run) { KK.state.set({ locationId: run.dataset.cpRun, selectedId: null }); KK.calRunUi.open(run.dataset.cpRun); return; }
      const out = e.target.closest('[data-cp-out]'); if (out) { KK.outForm.open(out.dataset.cpOut); return; }
      const ar = e.target.closest('[data-cp-asset]');
      if (ar) { const a = KK.repo.assets.get(ar.dataset.cpAsset); if (a) KK.state.set({ locationId: a.locationId, selectedId: a.id }); return; }
      const lr = e.target.closest('[data-cp-loc]'); if (lr) KK.state.set({ locationId: lr.dataset.cpLoc, selectedId: null });
    });
    unsub = KK.bus.on('data:changed', () => { if (win) render(); });
    render();
  }

  KK.calPlanUi = { open, isOpen: () => !!win };
})();
