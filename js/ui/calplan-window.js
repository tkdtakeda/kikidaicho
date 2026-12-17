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
  const sel = new Set(); // まとめて外部へ出す機器
  const canSend = (a) => a && a.state !== 'out' && !KK.outside.blocked(a);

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
    const tag = out ? `<span class="badge ${KK.outside.late(a) ? 'badge--warn' : 'badge--muted'}" title="外部に出している（${esc(a.out?.dest || '')}）"><i class="fa-solid fa-truck-fast"></i>${a.out?.returnDue ? `戻り ${esc(a.out.returnDue.slice(5).replace('-', '/'))}` : '外部'}</span>`
      : a.state === 'stored' || KK.storage.isIn(a) ? '<span class="badge badge--muted"><i class="fa-solid fa-box-archive"></i>保管中</span>' : '';
    const why = KK.outside.blocked(a);
    const ok = canSend(a);
    return `<div class="cp-row${sel.has(a.id) ? ' is-sel' : ''}" data-cp-asset="${a.id}">
      ${ok ? `<input type="checkbox" class="cp-chk" data-cp-sel="${a.id}" ${sel.has(a.id) ? 'checked' : ''} aria-label="まとめて出す機器に入れる" title="まとめて外部へ出す機器に入れる">` : '<span class="cp-chk"></span>'}
      <div class="cp-row__main"><b>${esc(KK.trace.displayName(a))}</b>${showDue && x.due ? ` <span class="sub nowrap">期限 ${esc(x.due)}</span>` : ''}
        <div class="sub cp-row__path">${esc(loc?.name || '')}${cal ? ` ・ ${esc(cal)}` : ''}</div></div>
      ${tag}
      ${out ? `<button type="button" class="btn btn--small" data-cp-back="${a.id}" title="外部から戻ってきた（今日の日付。校正の結果は「校正を記録」で残す）"><i class="fa-solid fa-truck-ramp-box"></i>戻ってきた</button>` : `<button type="button" class="btn btn--small" data-cp-out="${a.id}" ${why ? `disabled title="${esc(why)}"` : 'title="校正・修理などで外部へ出す"'}><i class="fa-solid fa-truck-fast"></i>外部へ出す</button>`}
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
    const sendable = b.external.filter((x) => canSend(x.asset)).map((x) => x.asset.id);
    const allSel = sendable.length && sendable.every((id) => sel.has(id));
    const pickAll = (ext) => (ext && sendable.length > 1 ? `<label class="cp-all" title="この区切りの出せる機器をまとめて選ぶ"><input type="checkbox" data-cp-selall="${b.key}" ${allSel ? 'checked' : ''}>すべて選ぶ</label>` : '');
    const col = (title, icon, n, html, empty, ext) => `<div class="cp-col"><div class="cp-col__head"><i class="fa-solid ${icon}"></i>${title} <b>${n}</b>${pickAll(ext)}</div>${n ? html : `<div class="sub cp-none">${empty}</div>`}</div>`;
    return `<section class="cp-month ${cls}" data-cp-month="${b.key}">
      <h4>${b.key === 'overdue' ? '<i class="fa-solid fa-circle-exclamation"></i>' : b.label.includes('（今月）') ? '<i class="fa-solid fa-clock"></i>' : ''}${esc(b.label)}</h4>
      <div class="cp-cols cp-cols--${f.side || 'both'}">
        ${showIn ? col('社内校正（ライン）', 'fa-clipboard-check', nIn, b.internal.map((x) => lineHtml(x, !/^\d/.test(b.key))).join(''), 'なし') : ''}
        ${showEx ? col('外部校正（機器）', 'fa-truck-fast', nEx, b.external.map((x) => devHtml(x, !/^\d/.test(b.key))).join(''), 'なし', true) : ''}
      </div></section>`;
  }

  // ── 印刷（PDF）：画面と同じ範囲・種類で、表 1 枚にする。紙で回して印を付けられるよう「済」の空欄を置く ──
  const PRINT_CSS = `body{font-family:"Yu Gothic UI","Meiryo",sans-serif;font-size:9pt;color:#000;margin:0}
    h1{font-size:14pt;margin:0 0 2mm}.meta{display:flex;justify-content:space-between;font-size:8.5pt;margin-bottom:3mm}
    table{width:100%;border-collapse:collapse}th,td{border:0.3mm solid #555;padding:1mm 1.5mm;vertical-align:top}
    th{background:#e8edf3;font-weight:600;text-align:left}thead{display:table-header-group}tr{page-break-inside:avoid}
    .m td{background:#f2f4f7;font-weight:600}.m.od td{background:#fbe3e3}.none{color:#777}.c{text-align:center}.n{text-align:right}.s{color:#444;font-size:8pt}`;
  function print() {
    const list = P().build({ months: f.months });
    const showIn = f.side !== 'ext'; const showEx = f.side !== 'int';
    const rows = list.map((b) => {
      const ins = showIn ? b.internal : []; const exs = showEx ? b.external : [];
      if (!ins.length && !exs.length && ['overdue', 'later', 'nocal'].includes(b.key)) return '';
      const head = `<tr class="m${b.key === 'overdue' ? ' od' : ''}"><td colspan="7">${esc(b.label)}${ins.length + exs.length ? `（${ins.length + exs.length} 件）` : ''}</td></tr>`;
      if (!ins.length && !exs.length) return `${head}<tr><td colspan="7" class="none">予定なし</td></tr>`;
      return head + ins.map((x) => `<tr><td>社内</td><td><b>${esc(x.loc.name)}</b><div class="s">${esc(KK.repo.locations.path(x.loc.id))}</div></td><td class="n">${x.total} 台</td><td>${esc(x.due || '—')}</td><td>${x.run ? `途中 ${KK.calRun.progressWith(x.run).done} / ${KK.calRun.progressWith(x.run).total}` : ''}</td><td></td><td class="c"></td></tr>`).join('')
        + exs.map((x) => { const a = x.asset; return `<tr><td>外部</td><td><b>${esc(KK.trace.displayName(a))}</b><div class="s">${esc(KK.repo.locations.get(a.locationId)?.name || '')}</div></td><td class="n">1 台</td><td>${esc(x.due || '—')}</td><td>${a.state === 'out' ? `外部に出している${a.out?.returnDue ? `（戻り ${esc(a.out.returnDue)}）` : ''}` : a.state === 'stored' || KK.storage.isIn(a) ? '保管中' : ''}</td><td>${esc(KK.inherit.calibratorName(a) || '')}</td><td class="c"></td></tr>`; }).join('');
    }).join('');
    const months = list.filter((b) => /^\d/.test(b.key)).map((b) => b.key);
    const range = `${months[0].replace('-', '年')}月〜${months[months.length - 1].replace('-', '年')}月`.replace(/年0/g, '年');
    const kind = f.side === 'int' ? '（社内校正）' : f.side === 'ext' ? '（外部校正）' : '';
    const body = `<h1>校正の予定${kind}</h1><div class="meta"><span>${esc(range)}　期限は各月の末日。社内校正はラインで最も早い機器の月に置く</span><span>作成日 ${esc(KK.util.today())}</span></div>
      <table><thead><tr><th style="width:9mm">種類</th><th>ライン／機器</th><th style="width:14mm">台数</th><th style="width:22mm">期限</th><th style="width:34mm">状態</th><th style="width:30mm">校正会社</th><th style="width:9mm">済</th></tr></thead><tbody>${rows}</tbody></table>`;
    KK.printHtml({ name: `校正の予定${kind}_${KK.util.today()}`, body, css: PRINT_CSS, page: 'size:A4;margin:12mm' });
  }

  let last = [];
  function render() {
    const list = P().build({ months: f.months }); last = list;
    // 出せなくなった物（出した・廃棄した）は選びから外す
    [...sel].forEach((id) => { if (!canSend(KK.repo.assets.get(id))) sel.delete(id); });
    const pend = f.side === 'int' ? [] : P().pendingResults();
    const pendHtml = pend.length ? `<section class="cp-month is-warn" data-cp-month="result"><h4><i class="fa-solid fa-file-circle-exclamation"></i>外部校正から戻り、結果が未記録（${pend.length} 台）</h4>
      <div class="cp-col">${pend.map((x) => `<div class="cp-row" data-cp-asset="${x.asset.id}"><span class="cp-chk"></span>
        <div class="cp-row__main"><b>${esc(KK.trace.displayName(x.asset))}</b> <span class="sub nowrap">${esc(x.out.backDate || '')} に戻る</span><div class="sub cp-row__path">${esc(KK.repo.locations.get(x.asset.locationId)?.name || '')} ・ ${esc(x.out.dest || '')}</div></div>
        <button type="button" class="btn btn--small btn--primary" data-cp-result="${x.asset.id}"><i class="fa-solid fa-file-circle-check"></i>結果を記録</button></div>`).join('')}</div></section>` : '';
    const body = pendHtml + list.map(sectionHtml).join('');
    const top = win.querySelector('.cp-wrap')?.scrollTop || 0;
    win.querySelector('.floating__body').innerHTML = `
      <div class="crl-bar">
        <div class="seg seg--small" role="radiogroup" aria-label="出す範囲">${[[3, '3 か月'], [6, '6 か月'], [12, '12 か月']].map(([v, l]) => `<button type="button" class="seg__btn" data-cp-months="${v}" aria-pressed="${f.months === v}">${l}</button>`).join('')}</div>
        <div class="seg seg--small" role="radiogroup" aria-label="種類">${[['', 'すべて'], ['int', '社内校正'], ['ext', '外部校正']].map(([v, l]) => `<button type="button" class="seg__btn" data-cp-side="${v}" aria-pressed="${f.side === v}">${l}</button>`).join('')}</div>
        <span class="sub cp-hint" title="期限は各月の末日です。社内校正はラインで最も早い機器の月に置きます。外部校正の機器は印を付けてまとめて外部へ出せます"><i class="fa-solid fa-circle-info"></i>期限は月末</span>
        <span class="spacer"></span>
        ${sel.size ? `<span class="cp-selbar"><b>${sel.size}</b> 台を選択中<button type="button" class="btn btn--small btn--ghost" data-cp-unsel title="選びを外す"><i class="fa-solid fa-xmark"></i></button>
          <button type="button" class="btn btn--small btn--primary" data-cp-sendsel><i class="fa-solid fa-truck-fast"></i>まとめて外部へ出す</button></span>` : ''}
        <button type="button" class="btn btn--small" data-cp-print title="今の範囲・種類で表にして印刷の窓を開きます（「PDF に保存」で PDF）"><i class="fa-solid fa-print"></i>印刷・PDF</button>
      </div>
      <div class="crl-wrap cp-wrap">${body || '<div class="empty"><i class="fa-solid fa-calendar-check empty__icon"></i><p>予定がありません。</p></div>'}</div>`;
    win.querySelector('.cp-wrap').scrollTop = top;
  }

  function open() {
    if (win) { render(); KK.flash(win); return; }
    win = KK.floating({ id: 'calPlanWin', title: '校正の予定（月ごと）', icon: 'fa-calendar-days', width: 1000, body: '', onClose: () => { win = null; if (unsub) unsub(); unsub = null; } });
    win.classList.add('floating--tall');
    win.addEventListener('click', (e) => {
      if (e.target.closest('[data-cp-print]')) { print(); return; }
      const ck = e.target.closest('[data-cp-sel]');
      if (ck) { if (ck.checked) sel.add(ck.dataset.cpSel); else sel.delete(ck.dataset.cpSel); render(); return; }
      const all = e.target.closest('[data-cp-selall]');
      if (all) {
        const b = last.find((x) => x.key === all.dataset.cpSelall);
        (b?.external || []).filter((x) => canSend(x.asset)).forEach((x) => (all.checked ? sel.add(x.asset.id) : sel.delete(x.asset.id)));
        render(); return;
      }
      if (e.target.closest('.cp-all')) return;
      if (e.target.closest('[data-cp-unsel]')) { sel.clear(); render(); return; }
      if (e.target.closest('[data-cp-sendsel]')) { KK.outForm.open([...sel]); return; }
      const m = e.target.closest('[data-cp-months]'); if (m) { f.months = Number(m.dataset.cpMonths); render(); return; }
      const s = e.target.closest('[data-cp-side]'); if (s) { f.side = s.dataset.cpSide; render(); return; }
      const run = e.target.closest('[data-cp-run]');
      if (run) { KK.state.set({ locationId: run.dataset.cpRun, selectedId: null }); KK.calRunUi.open(run.dataset.cpRun); return; }
      const rs = e.target.closest('[data-cp-result]'); if (rs) { KK.outForm.recordResult(rs.dataset.cpResult); return; }
      const bk = e.target.closest('[data-cp-back]'); if (bk) { KK.outForm.back(bk.dataset.cpBack); return; }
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
