/* ── 校正の回の一覧（過去の回を探す） ──
   脇パネルの「最近終わった校正」は 6 件まで。それより前の回は、この窓で探す。
   絞り込みは表の上に 1 列（ライン・年・状態・言葉）。新しい順。行の操作は「開く」「帳票」の 2 つだけ（迷わせない）。
   不合格を含む回は札で目立たせる（調べ直しのきっかけ）。 */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc } = KK.util;
  const CR = () => KK.calRun;

  let win = null;
  let unsub = null;
  const f = { loc: '', year: '', state: '', q: '' };

  function rows() {
    const norm = KK.util.norm;
    return KK.repo.calruns.list().map((r) => {
      const ents = Object.values(r.entries || {}).filter((e) => e.status === 'done');
      const pg = CR().progressWith(r);
      const loc = KK.repo.locations.get(r.locationId);
      const date = r.status === 'done' ? r.completedDate : (r.date || '');
      return { r, loc, date, pg, ng: ents.filter((e) => e.result === 'fail').length, by: r.header?.by || '' };
    }).filter((x) => (!f.loc || x.r.locationId === f.loc) && (!f.year || x.date.startsWith(f.year))
      && (!f.state || (f.state === 'open' ? x.r.status !== 'done' : f.state === 'ng' ? x.ng > 0 : x.r.status === 'done'))
      && (!f.q || norm(`${x.loc?.name || ''} ${KK.repo.locations.path(x.r.locationId)} ${x.by} ${x.r.header?.approver || ''}`).includes(norm(f.q))))
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }

  function render() {
    const all = KK.repo.calruns.list();
    const locs = [...new Set(all.map((r) => r.locationId))].map((id) => KK.repo.locations.get(id)).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name, 'ja'));
    const years = [...new Set(all.map((r) => (r.completedDate || r.date || '').slice(0, 4)).filter(Boolean))].sort().reverse();
    const list = rows();
    win.querySelector('.floating__body').innerHTML = `
      <div class="crl-bar">
        <label class="search"><i class="fa-solid fa-magnifying-glass"></i><input class="input" data-crl="q" value="${esc(f.q)}" placeholder="ライン・実施者・承認者で探す"></label>
        <select class="input" data-crl="loc" aria-label="ライン"><option value="">すべてのライン</option>${locs.map((l) => `<option value="${l.id}" ${f.loc === l.id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select>
        <select class="input" data-crl="year" aria-label="年"><option value="">すべての年</option>${years.map((y) => `<option value="${y}" ${f.year === y ? 'selected' : ''}>${y} 年</option>`).join('')}</select>
        <div class="seg seg--small" role="radiogroup" aria-label="状態">${[['', 'すべて'], ['done', '終わった'], ['open', '途中'], ['ng', '不合格あり']].map(([v, l]) => `<button type="button" class="seg__btn" data-crl-state="${v}" aria-pressed="${f.state === v}">${l}</button>`).join('')}</div>
        <span class="spacer"></span><span class="sub">${list.length} / ${all.length} 回</span>
      </div>
      <div class="crl-wrap">${list.length ? `<table class="crl-grid"><thead><tr><th>日付</th><th>ライン</th><th>状態</th><th class="num">台数</th><th>実施者</th><th></th></tr></thead><tbody>
        ${list.map((x) => `<tr data-run="${x.r.id}">
          <td class="nowrap">${esc(x.date || '—')}</td>
          <td><b>${esc(x.loc?.name || '（設置先なし）')}</b><div class="sub">${esc(KK.repo.locations.path(x.r.locationId))}</div></td>
          <td>${x.r.status === 'done' ? '<span class="badge badge--ok"><i class="fa-solid fa-flag-checkered"></i>完了</span>' : `<span class="badge badge--warn"><i class="fa-solid fa-hourglass-half"></i>途中 ${x.pg.done} / ${x.pg.total}</span>`}
            ${x.ng ? `<span class="badge badge--danger"><i class="fa-solid fa-circle-xmark"></i>不合格 ${x.ng}</span>` : ''}${x.r.sample ? ' <span class="tag tag--sample">サンプル</span>' : ''}</td>
          <td class="num">${x.pg.total}</td>
          <td>${esc(x.by)}</td>
          <td class="nowrap"><button type="button" class="btn btn--small" data-crl-open title="測定値を見る・直す"><i class="fa-solid fa-eye"></i>開く</button>
            <button type="button" class="btn btn--small" data-crl-report ${x.pg.done ? '' : 'disabled title="完了した機器がありません"'}><i class="fa-solid fa-file-pdf"></i>帳票</button></td></tr>`).join('')}
        </tbody></table>` : `<div class="empty"><i class="fa-solid fa-clipboard-check empty__icon"></i><p>${all.length ? '条件に合う回がありません。' : 'まだ校正の回がありません。台帳でラインを選び「このラインを校正する」から始めます。'}</p>${all.length ? '<button type="button" class="btn" data-crl-clear><i class="fa-solid fa-xmark"></i>条件を解除</button>' : ''}</div>`}</div>`;
  }

  function open() {
    if (win) { render(); KK.flash(win); return; }
    win = KK.floating({ id: 'calRunList', title: '校正の回の一覧', icon: 'fa-list', width: 900, body: '', onClose: () => { win = null; if (unsub) unsub(); unsub = null; } });
    win.classList.add('floating--tall');
    win.addEventListener('input', (e) => {
      if (e.target.matches('[data-crl="q"]')) { f.q = e.target.value; const pos = e.target.selectionStart; render(); const q = win.querySelector('[data-crl="q"]'); q.focus(); q.setSelectionRange(pos, pos); }
    });
    win.addEventListener('change', (e) => { const k = e.target.dataset.crl; if (k && k !== 'q') { f[k] = e.target.value; render(); } });
    win.addEventListener('click', (e) => {
      const s = e.target.closest('[data-crl-state]'); if (s) { f.state = s.dataset.crlState; render(); return; }
      if (e.target.closest('[data-crl-clear]')) { Object.assign(f, { loc: '', year: '', state: '', q: '' }); render(); return; }
      const tr = e.target.closest('tr[data-run]'); if (!tr) return;
      const r = KK.repo.calruns.get(tr.dataset.run); if (!r) return;
      if (e.target.closest('[data-crl-report]')) KK.reportUi.openForRun(r.id);
      else if (e.target.closest('[data-crl-open]')) KK.calRunUi.open(r.locationId, { runId: r.id });
    });
    unsub = KK.bus.on('data:changed', onData);
    render();
    setTimeout(() => win?.querySelector('[data-crl="q"]')?.focus(), 0);
  }
  function onData() { if (win && !win.contains(document.activeElement)) render(); }

  KK.calRunList = { open };
})();
