/* ── アイコン列と脇パネル ──
   パネルは登録簿（KK.panelRegistry）から作る。足すときは register() だけでよい。
   最初は閉じておき、アイコンを押すと開く。 */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc } = KK.util;

  KK.panelRegistry = KK.createRegistry('panels');
  let railEl = null, panelEl = null, openId = null;

  // ── 絞り込み ──
  KK.panelRegistry.register({
    id: 'filter', order: 1, group: 'work', icon: 'fa-filter', label: '絞り込み',
    active: () => { const s = KK.state.get(); return s.kinds.length + (s.showRetired ? 1 : 0) + (s.calTypeFilter ? 1 : 0) + (s.calibratorFilter ? 1 : 0); },
    render() {
      const s = KK.state.get();
      const n = (k) => KK.repo.assets.list().filter((a) => KK.rules.category(a).kind === k && a.state !== 'retired').length;
      return `<h3><i class="fa-solid fa-filter"></i>絞り込み</h3>
        <div class="panel-group"><div class="panel-group__label">大分類（選ばなければすべて）</div>
          ${KK.kinds.list().map((k) => `<label class="chk"><input type="checkbox" data-kind="${k.id}" ${s.kinds.includes(k.id) ? 'checked' : ''}><i class="fa-solid ${k.icon}"></i>${esc(k.label)}<span class="count">${n(k.id)}</span></label>`).join('')}</div>
        <div class="panel-group"><div class="panel-group__label">校正区分</div>
          <div class="seg">${[['', 'すべて'], ['internal', '社内'], ['external', '外部']].map(([v, l]) => `<button class="seg__btn" data-caltype="${v}" aria-pressed="${s.calTypeFilter === v}">${l}</button>`).join('')}</div></div>
        <div class="panel-group"><div class="panel-group__label">校正会社（外部校正）</div>
          <select class="input" data-calibrator style="width:100%"><option value="">すべて</option>${KK.directory.companyItems('calibrator').filter((c) => KK.directory.companyUsage(c.id).calibrator > 0 || c.id === s.calibratorFilter)
            .map((c) => `<option value="${c.id}"${c.id === s.calibratorFilter ? ' selected' : ''}>${esc(c.label)}（${KK.directory.companyUsage(c.id).calibrator}）</option>`).join('')}</select></div>
        <div class="panel-group"><div class="panel-group__label">廃棄</div>
          <label class="chk"><input type="checkbox" data-retired ${s.showRetired ? 'checked' : ''}>廃棄した個体も表示する<span class="count">${KK.repo.assets.list().filter((a) => a.state === 'retired').length}</span></label></div>
        <div class="panel-group"><div class="panel-group__label">状態</div><div class="sub">状態の絞り込みは、表の上の件数ボタンで行います。</div></div>`;
    },
    wire(el) {
      el.addEventListener('change', (e) => {
        if (e.target.dataset.kind) {
          const set = new Set(KK.state.get().kinds);
          e.target.checked ? set.add(e.target.dataset.kind) : set.delete(e.target.dataset.kind);
          KK.state.set({ kinds: [...set] });
        }
        if (e.target.matches('[data-retired]')) KK.state.set({ showRetired: e.target.checked });
        if (e.target.matches('[data-calibrator]')) KK.state.set({ calibratorFilter: e.target.value });
      });
      el.addEventListener('click', (e) => { const b = e.target.closest('[data-caltype]'); if (b) KK.state.set({ calTypeFilter: b.dataset.caltype }); });
    }
  });

  // ── 表示 ──
  KK.panelRegistry.register({
    id: 'view', order: 2, group: 'work', icon: 'fa-sliders', label: '表示',
    render() {
      const s = KK.state.get();
      const dens = [['compact', 'コンパクト'], ['standard', '標準'], ['comfortable', 'ゆったり']];
      return `<h3><i class="fa-solid fa-sliders"></i>表示</h3>
        <div class="panel-group"><div class="panel-group__label">表示密度</div>
          <div class="seg">${dens.map(([v, l]) => `<button class="seg__btn" data-density="${v}" aria-pressed="${s.density === v}">${l}</button>`).join('')}</div></div>
        <div class="panel-group"><div class="panel-group__label">表示する列</div>
          ${KK.columns.list().map((c) => `<label class="chk"><input type="checkbox" data-col="${c.id}" ${c.fixed ? 'checked disabled' : (s.hiddenColumns.includes(c.id) ? '' : 'checked')}>${esc(c.label)}${c.fixed ? '<span class="count">常に表示</span>' : ''}</label>`).join('')}
          <button class="btn btn--ghost" data-col-reset><i class="fa-solid fa-rotate-left"></i>初期の列に戻す</button></div>
        <div class="panel-group"><div class="panel-group__label">列の幅</div>
          <div class="sub">列見出しの右端をドラッグすると幅を変えられます。ダブルクリックでその列だけ自動の幅に戻ります。</div>
          <button class="btn btn--ghost" data-width-reset ${Object.keys(s.columnWidths).length ? '' : 'disabled title="手動で変えた列はありません"'}><i class="fa-solid fa-left-right"></i>すべての列を自動の幅に戻す${Object.keys(s.columnWidths).length ? `（${Object.keys(s.columnWidths).length} 列）` : ''}</button></div>`;
    },
    wire(el) {
      el.addEventListener('click', (e) => {
        const d = e.target.closest('[data-density]'); if (d) { KK.state.set({ density: d.dataset.density }); rerender(); }
        if (e.target.closest('[data-col-reset]')) { KK.state.set({ hiddenColumns: KK.defaultHiddenColumns.slice() }); rerender(); }
        if (e.target.closest('[data-width-reset]')) { KK.state.set({ columnWidths: {} }); rerender(); KK.toast('列の幅を自動に戻しました'); }
      });
      el.addEventListener('change', (e) => {
        const id = e.target.dataset.col; if (!id) return;
        const set = new Set(KK.state.get().hiddenColumns);
        e.target.checked ? set.delete(id) : set.add(id);
        KK.state.set({ hiddenColumns: [...set] });
      });
    }
  });

  // ── ラインの校正（設備＝ライン単位の社内校正・帳票） ──
  KK.panelRegistry.register({
    id: 'calib', order: 2.5, group: 'work', icon: 'fa-clipboard-check', label: 'ラインの校正',
    active: () => KK.repo.calruns.list().filter((r) => r.status !== 'done').length,
    render() {
      const CR = KK.calRun; const today = KK.util.today();
      const open = KK.repo.calruns.list().filter((r) => r.status !== 'done');
      const lines = CR.lines().map((l) => {
        const list = CR.targets(l.id).list; const st = list.map((a) => KK.rules.status(a, today).key);
        return { l, n: list.length, over: st.filter((k) => k === 'overdue').length, soon: st.filter((k) => k === 'soon' || k === 'nocal').length, last: CR.lastDone(l.id), cur: CR.current(l.id), due: CR.lineDue(l.id, today) };
      }).sort((x, y) => (x.due?.due || '9999').localeCompare(y.due?.due || '9999') || (y.over - x.over) || x.l.name.localeCompare(y.l.name, 'ja'));
      const done = KK.repo.calruns.list().filter((r) => r.status === 'done').sort((a, b) => (b.completedDate || '').localeCompare(a.completedDate || '')).slice(0, 6);
      const progress = (r) => { const p = CR.progressWith(r); return `<span class="cal-prog"><span class="cal-prog__bar"><i style="width:${p.total ? Math.round((p.done / p.total) * 100) : 0}%"></i></span>${p.done} / ${p.total} 台</span>`; };
      return `<h3><i class="fa-solid fa-clipboard-check"></i>ラインの校正</h3>
        <div class="sub" style="margin-bottom:8px">ライン（設備）ごとに、社内校正の機器をまとめて校正します。保管庫の機器は対象外（外部校正だけ）。</div>
        ${open.length ? `<div class="panel-group"><div class="panel-group__label">進行中</div>${open.map((r) => `<div class="calp-row"><b>${esc(KK.repo.locations.get(r.locationId)?.name || '（設置先なし）')}</b>${progress(r)}
          <button class="btn btn--small btn--primary" data-calp-open="${r.locationId}"><i class="fa-solid fa-pen"></i>続ける</button></div>`).join('')}</div>` : ''}
        <div class="panel-group"><button class="btn btn--block" data-calp-plan><i class="fa-solid fa-calendar-days"></i>校正の予定（月ごと・社内と外部）</button>
          <button class="btn btn--block" data-calp-label style="margin-top:6px"><i class="fa-solid fa-tag"></i>校正ラベル（${esc(KK.repo.locations.get(KK.state.get().locationId)?.name || 'すべての設置先')}）</button></div>
        <div class="panel-group"><div class="panel-group__label">ライン（期限の近い順。期限はラインで最も早い機器の月末）</div>
          ${lines.length ? lines.map((x) => `<div class="calp-row calp-line" title="${esc(KK.repo.locations.path(x.l.id))}">
            <div class="calp-main"><span class="calp-name">${esc(x.l.name)} <span class="sub">${x.n} 台</span></span>
              <span class="calp-meta">${KK.calRunUi?.lineDueHtml(x.due) || ''}${x.over ? `<span class="locnav__mark is-danger" title="期限切れの機器"><i class="fa-solid fa-circle-exclamation"></i>${x.over}</span>` : ''}${x.soon ? `<span class="locnav__mark is-warn" title="期限間近・校正日なしの機器"><i class="fa-solid fa-clock"></i>${x.soon}</span>` : ''}${x.last ? `<span class="sub calp-last">前回 ${esc(x.last.completedDate)}</span>` : ''}</span></div>
            <button class="btn btn--small" data-calp-open="${x.l.id}">${x.cur ? '続ける' : '校正する'}</button></div>`).join('')
            : '<div class="sub">社内校正の機器が置いてあるラインがありません。</div>'}</div>
        ${done.length ? `<div class="panel-group"><div class="panel-group__label">最近終わった校正</div>${done.map((r) => `<div class="calp-row"><span class="calp-name">${esc(KK.repo.locations.get(r.locationId)?.name || '')} <span class="sub">${esc(r.completedDate)}</span></span>
          <button class="btn btn--small btn--ghost" data-calp-view="${r.id}" title="測定値を見る・直す"><i class="fa-solid fa-eye"></i></button>
          <button class="btn btn--small" data-calp-report="${r.id}"><i class="fa-solid fa-file-pdf"></i>帳票</button></div>`).join('')}</div>` : ''}
        ${KK.repo.calruns.list().length ? `<div class="panel-group"><button class="btn btn--block" data-calp-list><i class="fa-solid fa-list"></i>校正の回をすべて見る（${KK.repo.calruns.list().length} 回）</button></div>` : ''}
        <div class="panel-group"><button class="btn btn--block" data-calp-tpl><i class="fa-solid fa-pen-ruler"></i>帳票の様式を直す</button>
          <div class="sub">ページのセルを押して直します。{管理番号}・{測定値} などの変数が使えます（様式 ${KK.report.list().length} つ。ラインごとに選べます）</div></div>`;
    },
    wire(el) {
      el.addEventListener('click', (e) => {
        const o = e.target.closest('[data-calp-open]'); if (o) { KK.state.set({ locationId: o.dataset.calpOpen, selectedId: null }); KK.calRunUi.open(o.dataset.calpOpen); return; }
        const v = e.target.closest('[data-calp-view]'); if (v) { const r = KK.repo.calruns.get(v.dataset.calpView); if (r) KK.calRunUi.open(r.locationId, { runId: r.id }); return; }
        const rp = e.target.closest('[data-calp-report]'); if (rp) { KK.reportUi.openForRun(rp.dataset.calpReport); return; }
        if (e.target.closest('[data-calp-list]')) { KK.calRunList.open(); return; }
        if (e.target.closest('[data-calp-label]')) { KK.calLabelUi.openForPlace(KK.state.get().locationId); return; }
        if (e.target.closest('[data-calp-plan]')) { KK.calPlanUi.open(); return; }
        if (e.target.closest('[data-calp-tpl]')) KK.reportUi.openEditor();
      });
    }
  });

  // ── 分類と型式・会社・設置先 ──
  KK.panelRegistry.register({
    id: 'master', order: 3, group: 'setup', icon: 'fa-shapes', label: '分類と型式・会社・設置先',
    render() {
      return `<h3><i class="fa-solid fa-shapes"></i>分類と型式・会社・設置先</h3>
        <div class="panel-group"><button class="btn btn--block" data-open-cat><i class="fa-solid fa-shapes"></i>分類と型式</button>
          <div class="sub">分類ごとの項目・校正周期、型式ごとの測定範囲などの値、大分類の見分け方を 1 つの窓で決めます。分類 ${KK.repo.categories.list().length} 件・型式 ${KK.repo.models.list().length} 件</div></div>
        <div class="panel-group"><button class="btn btn--block" data-open-companies><i class="fa-solid fa-building"></i>会社（メーカー・校正会社）</button>
          <div class="sub">担当者・電話番号など。会社 ${KK.repo.companies.list().length} 件</div></div>
        <div class="panel-group"><button class="btn btn--block" data-open-loc><i class="fa-solid fa-location-dot"></i>設置先を編集</button>
          <div class="sub">部 › 課 › ライン の階層。設置先 ${KK.repo.locations.list().length} 件</div></div>`;
    },
    wire(el) {
      el.addEventListener('click', (e) => {
        if (e.target.closest('[data-open-cat]')) KK.setupUi.open();
        if (e.target.closest('[data-open-loc]')) KK.masters.openLocations();
        if (e.target.closest('[data-open-companies]')) KK.directoryUi.openCompanies();
      });
    }
  });

  // ── サンプルデータ ──
  KK.panelRegistry.register({
    id: 'sample', order: 4, group: 'data', icon: 'fa-flask', label: 'サンプルデータ',
    render() {
      const loaded = KK.sampleService.loaded(); const n = KK.sampleService.count();
      return `<h3><i class="fa-solid fa-flask"></i>サンプルデータ</h3>
        <div class="sub" style="margin-bottom:8px">読み込むと動きを確かめられます。サンプルには <span class="tag">サンプル</span> の印が付き、自分で登録したデータとは別に消せます。</div>
        ${KK.samplePatterns.list().map((p) => {
          const done = loaded.includes(p.id);
          return `<div class="sample-card"><div class="sample-card__title"><i class="fa-solid ${p.icon}"></i>${esc(p.label)}</div>
            <div class="sub">${esc(p.desc)}</div>
            <button class="btn btn--small" data-load="${p.id}" ${done ? 'disabled' : ''}>${done ? '<i class="fa-solid fa-check"></i>読み込み済み' : '<i class="fa-solid fa-download"></i>読み込む'}</button></div>`;
        }).join('')}
        <div class="panel-group" style="margin-top:12px">
          <button class="btn btn--block" data-clear-sample ${n ? '' : 'disabled'}><i class="fa-solid fa-eraser"></i>サンプルだけを消す${n ? `（${n.toLocaleString()} 個体）` : ''}</button>
          <div class="sub">${n ? '自分で登録したデータは残ります。消した後も「元に戻す」で戻せます。' : 'サンプルは読み込まれていません。'}</div></div>`;
    },
    wire(el) {
      el.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-load]');
        if (b) {
          b.disabled = true; b.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>読み込み中…';
          try {
            const t0 = performance.now();
            const d = await KK.sampleService.load(b.dataset.load);
            KK.toast(`サンプル「${KK.samplePatterns.get(b.dataset.load).label}」を読み込みました（${d.assets.length.toLocaleString()} 個体・${Math.round(performance.now() - t0)} ms）`);
          } catch (err) { KK.toast(`読み込めませんでした：${err.message}`, { kind: 'danger' }); }
          rerender(); return;
        }
        const c = e.target.closest('[data-clear-sample]');
        if (c) {
          c.disabled = true; c.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>消去中…';
          try {
            const snap = await KK.sampleService.clear();
            KK.state.set({ selectedId: null });
            KK.toast(`サンプル ${snap.assets.length.toLocaleString()} 個体を消しました。自分のデータは残っています${snap.detached.length ? `（自分の機器が入っているセット ${snap.detached.map((x) => KK.rules.identity(x)).join('・')} は、自分のデータとして残しました）` : ''}`, { kind: 'warn', undo: async () => { await KK.sampleService.undoClear(snap); rerender(); } });
          } catch (err) { KK.toast(`消せませんでした：${err.message}`, { kind: 'danger' }); }
          rerender();
        }
      });
    }
  });

  // ── バックアップ ──
  KK.panelRegistry.register({
    id: 'backup', order: 5, group: 'data', icon: 'fa-floppy-disk', label: 'バックアップ',
    active: () => (KK.backupService.needsReminder() ? 1 : 0),
    render() {
      const last = KK.backupService.lastExport();
      const warn = KK.backupService.needsReminder();
      return `<h3><i class="fa-solid fa-floppy-disk"></i>バックアップ</h3>
        <div class="notice notice--${warn ? 'warn' : 'info'}"><i class="fa-solid ${warn ? 'fa-triangle-exclamation' : 'fa-circle-info'}"></i>
          <span>データはこの PC のこのブラウザの中だけに保存されています。ブラウザのデータを消すと台帳も消えるため、定期的に書き出し、共有フォルダなど別の場所にも置いてください。</span></div>
        <div class="panel-group"><div class="panel-group__label">前回の書き出し：<b>${last ? esc(last) : 'まだありません'}</b></div>
          <button class="btn btn--block" data-export><i class="fa-solid fa-file-export"></i>バックアップを書き出す</button>
          <div class="sub">台帳と写真・書類を 1 つの ZIP にまとめます。写真・書類はエクスプローラーでも開けます。</div></div>
        <div class="panel-group">
          <label class="btn btn--block"><i class="fa-solid fa-file-import"></i>バックアップを読み込む<input type="file" accept=".zip,.json,application/zip,application/json" hidden data-import></label>
          <div class="sub">読み込むと、いまの台帳を置き換えます（以前の JSON も読めます）。直後なら「元に戻す」で戻せます。</div></div>
        <div class="panel-group"><div class="panel-group__label">保存量</div><div class="sub" data-usage>確認中…</div></div>`;
    },
    async after(el) {
      const est = await KK.db.estimate();
      const u = el.querySelector('[data-usage]');
      if (u) u.textContent = est ? `${KK.util.formatBytes(est.usage || 0)} 使用（上限の目安 ${KK.util.formatBytes(est.quota || 0)}）` : 'このブラウザでは確認できません';
    },
    wire(el) {
      el.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-export]'); if (!b) return;
        b.disabled = true; b.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>書き出し中…';
        try { const r = await KK.backupService.exportFile(); KK.toast(`${r.assets.toLocaleString()} 個体と写真・書類 ${r.files.toLocaleString()} 件を「${r.name}」に書き出しました（${KK.util.formatBytes(r.size)}）`); }
        catch (err) { KK.toast(`書き出せませんでした：${err.message}`, { kind: 'danger' }); }
        rerender(); renderRail();
      });
      el.addEventListener('change', async (e) => {
        if (!e.target.matches('[data-import]') || !e.target.files[0]) return;
        try {
          const r = await KK.backupService.importFile(e.target.files[0]);
          KK.state.set({ selectedId: null, locationId: 'ALL' });
          KK.toast(`${r.assets.toLocaleString()} 個体を読み込みました（${(r.exportedAt || '').slice(0, 10)} の書き出し）`, { undo: () => KK.backupService.undoImport(r.before) });
          r.notes.forEach((n) => KK.toast(n, { kind: 'info' }));
        } catch (err) { KK.toast(`読み込めませんでした：${err.message}`, { kind: 'danger' }); }
        e.target.value = ''; rerender();
      });
    }
  });

  // ── 開閉 ──
  function renderRail() {
    const groups = ['work', 'setup', 'data'];
    railEl.innerHTML = groups.map((g) => KK.panelRegistry.list().filter((p) => p.group === g).map((p) => {
      const n = p.active ? p.active() : 0;
      return `<button class="rail__btn" data-panel="${p.id}" aria-pressed="${openId === p.id}" aria-label="${esc(p.label)}" data-tip="${esc(p.label)}"><i class="fa-solid ${p.icon}"></i>${n ? `<span class="dot">${n}</span>` : ''}</button>`;
    }).join('')).join('<div class="rail__sep"></div>') +
      '<div class="rail__spacer"></div><button class="rail__btn" data-help aria-label="取扱説明書" data-tip="取扱説明書（F1）"><i class="fa-solid fa-circle-question"></i></button>';
  }
  function rerender() {
    if (!openId) return;
    const p = KK.panelRegistry.get(openId);
    const inner = panelEl.querySelector('.sidepanel__inner');
    inner.innerHTML = p.render();
    p.after && p.after(inner);
  }
  function open(id) {
    const direct = KK.panelRegistry.get(id); if (direct?.run) { direct.run(); return; } // 脇パネルでなく窓を開くもの
    openId = openId === id ? null : id;
    panelEl.classList.toggle('is-open', !!openId);
    const inner = panelEl.querySelector('.sidepanel__inner');
    if (openId) {
      const p = KK.panelRegistry.get(openId);
      const fresh = inner.cloneNode(false); inner.replaceWith(fresh); // 前のパネルのイベントを外す
      fresh.innerHTML = p.render(); p.wire && p.wire(fresh); p.after && p.after(fresh);
    }
    renderRail();
  }

  function mount(rail, panel) {
    railEl = rail; panelEl = panel;
    railEl.addEventListener('click', (e) => {
      const b = e.target.closest('[data-panel]'); if (b) open(b.dataset.panel);
      if (e.target.closest('[data-help]')) KK.help.open();
    });
    KK.bus.on('state:changed', ({ keys }) => {
      renderRail();
      if (keys.some((k) => ['kinds', 'showRetired', 'calTypeFilter', 'calibratorFilter'].includes(k)) && openId === 'filter') rerender();
      if (keys.includes('columnWidths') && openId === 'view') rerender();
    });
    KK.bus.on('data:changed', () => { renderRail(); if (openId && openId !== 'view') rerender(); });
    KK.bus.on('filters:cleared', () => { if (openId === 'filter') rerender(); });
    renderRail();
  }

  KK.panels = { mount, open, rerender };
})();
