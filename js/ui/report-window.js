/* ── 帳票の窓：確かめて PDF に出す／様式を直す ──
   真ん中：実際のページ（用紙の大きさで描く）。主ボタンは「PDF に出す」の 1 つ（1-2）。
   様式を直すとき：ページのセルを押すと、右の脇にそのセルの設定が出る（見たまま直す。説明を読まずに済む）。
   脇は機能ごとの塊（選んだセル・行・帯・用紙）に分け、選んだセル以外は畳んでおく。
   直した様式は自動で保存し、消す操作は通知の「元に戻す」で戻せる（1-5）。
   PDF：見えない iframe に同じページを描き、印刷の窓（「PDF に保存」）を開く。file:// でも動く。 */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc } = KK.util;
  const RP = () => KK.report;

  /** ページの見た目（画面と印刷で同じもの。印刷の iframe にも入れる） */
  const PAGE_CSS = `
    .rp-page{box-sizing:border-box;background:#fff;color:#111;overflow:hidden;font-family:"Yu Gothic UI","Meiryo","Hiragino Sans",sans-serif}
    .rp-table{border-collapse:collapse;table-layout:fixed}
    .rp-c{padding:0 1.2mm;vertical-align:middle;overflow:hidden;line-height:1.25}
    .rp-t{overflow:hidden;white-space:pre-wrap;word-break:break-all}
    .rp-b-all{border:0.25mm solid #333}
    .rp-b-bottom{border-bottom:0.25mm solid #333}
    .rp-b-none{border:none}`;
  const PRINT_CSS = `@page{size:auto;margin:0}html,body{margin:0;padding:0}.rp-page{page-break-after:always;break-after:page}.rp-page:last-child{page-break-after:auto;break-after:auto}${PAGE_CSS}`;
  (function injectOnce() {
    if (document.getElementById('rpPageCss')) return;
    const s = document.createElement('style'); s.id = 'rpPageCss'; s.textContent = PAGE_CSS; document.head.appendChild(s);
  })();

  const SWATCH = ['', '#eef3f9', '#dfe8f3', '#f3f4f6', '#fff7e0'];
  let win = null;
  let c = null; // { runId, tpl, design, sel:{band,row,cell}, zoom, open:{} }

  // ── 材料 ──
  const runsWithDone = () => KK.repo.calruns.list().filter((r) => Object.values(r.entries || {}).some((e) => e.status === 'done'))
    .sort((a, b) => (b.completedDate || b.date || '').localeCompare(a.completedDate || a.date || ''));
  function dataOf() {
    if (c.runId && KK.repo.calruns.get(c.runId)) return RP().build(c.runId);
    return { run: { id: '', locationId: '', header: {}, entries: {}, completedDate: '' }, loc: null, devices: [] };
  }
  const selCell = () => { const s = c.sel; return s ? c.tpl.bands[s.band]?.rows[s.row]?.cells[s.cell] || null : null; };
  const selRow = () => { const s = c.sel; return s ? c.tpl.bands[s.band]?.rows[s.row] || null : null; };

  // ── 描画 ──
  function toolbarHtml() {
    const runs = runsWithDone();
    const r = KK.repo.calruns.get(c.runId);
    return `<div class="rp-bar">
      <label class="rp-bar__run"><i class="fa-solid fa-clipboard-check"></i>
        <select class="input" data-run aria-label="どの校正の帳票か">${runs.length ? runs.map((x) => `<option value="${x.id}" ${x.id === c.runId ? 'selected' : ''}>${esc(KK.calRun.title(x))}</option>`).join('') : '<option value="">（完了した校正がまだありません）</option>'}</select></label>
      ${r && r.status !== 'done' ? '<span class="badge badge--warn" title="完了した機器だけを載せています"><i class="fa-solid fa-hourglass-half"></i>途中の回（完了した機器だけ）</span>' : ''}
      ${tplHtml(r)}
      <span class="spacer"></span>
      <div class="seg" role="group" aria-label="表示の大きさ">
        <button type="button" class="seg__btn" data-zoom="fit" aria-pressed="${c.zoom === 'fit'}" title="幅に合わせる"><i class="fa-solid fa-left-right"></i></button>
        <button type="button" class="seg__btn" data-zoom="1" aria-pressed="${c.zoom === '1'}" title="実際の大きさ">100%</button>
      </div>
      <button type="button" class="btn ${c.design ? 'btn--primary-soft' : ''}" data-design aria-pressed="${c.design}" title="ページのセルを押して直す"><i class="fa-solid fa-pen-ruler"></i>${c.design ? '様式を直し終える' : '様式を直す'}</button>
    </div>`;
  }
  /** 様式を選ぶ欄。ラインの様式と違う様式を見ているときだけ「このラインの様式にする」を出す（黙って変えない） */
  function tplHtml(r) {
    const list = RP().list();
    const lineTpl = r ? RP().forLoc(r.locationId) : '';
    const loc = r ? KK.repo.locations.get(r.locationId)?.name || '' : '';
    return `<label class="rp-bar__tpl"><i class="fa-solid fa-table-cells" title="様式"></i>
        <select class="input" data-tpl aria-label="様式">${list.map((t) => `<option value="${t.id}" ${t.id === c.tplId ? 'selected' : ''}>${esc(t.name)}${t.id === lineTpl && r ? '（このライン）' : ''}</option>`).join('')}</select></label>
      <button type="button" class="btn btn--ghost btn--icon" data-tpl-more title="様式を写す・名前を変える・消す"><i class="fa-solid fa-ellipsis-vertical"></i></button>
      ${r && lineTpl !== c.tplId ? `<button type="button" class="btn btn--small" data-tpl-assign title="${esc(loc)} の帳票は、次からこの様式で出します"><i class="fa-solid fa-thumbtack"></i>${esc(loc)} の様式にする</button>` : ''}`;
  }
  /** 名前を聞く小さな窓 */
  function askName(title, value) {
    return new Promise((resolve) => {
      let done = false;
      const w = KK.floating({ id: 'rpNameWin', title, icon: 'fa-i-cursor', width: 380,
        body: `<div class="field"><label>様式の名前</label><input class="input" data-nm value="${esc(value)}"></div>`,
        foot: '<button type="button" class="btn" data-x>閉じる</button><button type="button" class="btn btn--primary" data-ok><i class="fa-solid fa-check"></i>決める</button>',
        onClose: () => { if (!done) resolve(null); } });
      const ok = () => { done = true; const v = w.querySelector('[data-nm]').value.trim(); w.close(); resolve(v || null); };
      w.addEventListener('click', (e) => { if (e.target.closest('[data-ok]')) ok(); if (e.target.closest('[data-x]')) w.close(); });
      w.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); ok(); } });
      setTimeout(() => { const i = w.querySelector('[data-nm]'); i.focus(); i.select(); }, 0);
    });
  }
  async function switchTpl(id) {
    await flushSave();
    c.tplId = id; c.tpl = RP().template(id); c.sel = null;
    render(); KK.flash(win.querySelector('.rp-pages'));
  }
  async function tplMenu(btn) {
    const isMain = c.tplId === RP().MAIN;
    KK.menu(btn, [
      { icon: 'fa-copy', label: 'この様式を写して新しい様式を作る', run: async () => {
        const nm = await askName('新しい様式', `${c.tpl.name}（写し）`); if (!nm || !win) return;
        await flushSave(); const id = await RP().duplicate(c.tplId, nm);
        await switchTpl(id); c.design = true; render();
        KK.toast(`様式「${nm}」を作りました。セルを押して直せます`, { kind: 'ok' });
      } },
      { icon: 'fa-i-cursor', label: '名前を変える', run: async () => {
        const nm = await askName('様式の名前を変える', c.tpl.name); if (!nm || !win) return;
        try { await flushSave(); const undo = await RP().rename(c.tplId, nm); c.tpl = RP().template(c.tplId); render(); KK.toast(`名前を「${nm}」にしました`, { undo: async () => { await undo(); if (c) { c.tpl = RP().template(c.tplId); render(); } } }); } catch (e) { KK.toast(e.message, { kind: 'warn' }); }
      } },
      { sep: true },
      { icon: 'fa-trash-can', label: 'この様式を消す', danger: true, disabled: isMain, reason: isMain ? '標準の様式は消せません（中身は「既定の様式に戻す」で戻せます）' : '', run: async () => {
        const id = c.tplId; const name = c.tpl.name; const n = RP().usage(id);
        try {
          clearTimeout(saveTimer); saveTimer = null;
          const undo = await RP().remove(id); await switchTpl(RP().MAIN);
          KK.toast(`様式「${name}」を消しました${n ? `（使っていた ${n} ラインは標準の様式に戻ります）` : ''}`, { kind: 'warn', undo: async () => { await undo(); if (c) await switchTpl(id); } });
        } catch (e) { KK.toast(e.message, { kind: 'warn' }); }
      } }
    ]);
  }

  function pagesHtml() {
    const data = dataOf();
    const out = RP().renderPages(c.tpl, data, { design: c.design });
    c.lastCount = out.pages.length; c.lastWarn = out.warn;
    const unknown = RP().unknownVars(c.tpl);
    const notes = [
      ...out.warn.map((w) => `<div class="rp-note rp-note--warn"><i class="fa-solid fa-triangle-exclamation"></i>${esc(w)}</div>`),
      ...(unknown.length ? [`<div class="rp-note rp-note--warn"><i class="fa-solid fa-circle-question"></i>知らない変数：${unknown.map((u) => `{${esc(u)}}`).join('・')}（文字のまま出ます）</div>`] : []),
      ...(!data.devices.length ? ['<div class="rp-note"><i class="fa-solid fa-circle-info"></i>完了した機器がないため、頭・備考・終わりだけを描いています。様式は直せます。</div>'] : [])
    ].join('');
    return `${notes}<div class="rp-pages" style="${c.zoom === 'fit' ? '' : 'zoom:1'}">${out.pages.map((p, i) => `<div class="rp-sheet"><span class="rp-sheet__no">${i + 1} / ${out.pages.length}</span>${p}</div>`).join('')}</div>`;
  }

  // 脇：選んだセル・行・帯・用紙
  function sideHtml() {
    const cell = selCell(); const row = selRow(); const s = c.sel;
    const band = s ? RP().BANDS.find((b) => b.id === s.band) : null;
    const sec = (id, icon, title, body, openDefault) => `<details class="rp-sec" data-sec="${id}" ${(c.open[id] ?? openDefault) ? 'open' : ''}><summary><i class="fa-solid ${icon}"></i>${title}</summary><div class="rp-sec__body">${body}</div></details>`;
    const cellBody = cell ? `
      <div class="rp-where"><i class="fa-solid ${band.icon}"></i>${esc(band.label)}・${s.row + 1} 行目・${s.cell + 1} 番目のセル</div>
      <label class="rp-lab">文字 <span class="sub">{ } は変数。下から押して入れる。入りきらなければ自動で縮めます</span></label>
      <textarea class="input rp-text" data-cp="t" rows="2">${esc(cell.t)}</textarea>
      ${varsHtml(s.band)}
      <div class="rp-grid2">
        <div><label class="rp-lab">幅（列の数）</label><div class="rp-step"><button type="button" class="btn btn--small" data-span="-1" ${cell.span <= 1 ? 'disabled' : ''}><i class="fa-solid fa-minus"></i></button><b>${cell.span}</b><button type="button" class="btn btn--small" data-span="1"><i class="fa-solid fa-plus"></i></button></div></div>
        <div><label class="rp-lab">文字の大きさ（pt）</label><input class="input" data-cp="size" inputmode="decimal" value="${esc(cell.size)}"></div>
      </div>
      <label class="rp-lab">そろえ</label>${seg('align', RP().ALIGNS, cell.align)}
      <div class="rp-grid2"><div><label class="rp-lab">枠の線</label>${seg('border', RP().BORDERS, cell.border)}</div><div><label class="rp-lab">縦の位置</label>${seg('valign', RP().VALIGNS, cell.valign || 'middle')}</div></div>
      <div class="rp-grid2">
        <div><label class="rp-lab">太字</label><button type="button" class="btn btn--small" data-bold aria-pressed="${!!cell.bold}"><i class="fa-solid fa-bold"></i>${cell.bold ? '太字' : 'ふつう'}</button></div>
        <div><label class="rp-lab">塗り</label><div class="rp-swatch">${SWATCH.map((col) => `<button type="button" data-bg="${col}" aria-pressed="${(cell.bg || '') === col}" title="${col || 'なし'}" style="background:${col || '#fff'}">${col ? '' : '<i class="fa-solid fa-slash"></i>'}</button>`).join('')}</div></div>
      </div>
      <div class="rp-acts"><button type="button" class="btn btn--small" data-cell-add><i class="fa-solid fa-table-columns"></i>右にセルを足す</button><button type="button" class="btn btn--small btn--danger-ghost" data-cell-del ${row.cells.length <= 1 ? 'disabled title="行に 1 つは要ります（行を消してください）"' : ''}><i class="fa-solid fa-trash-can"></i>セルを消す</button></div>`
      : '<p class="sub rp-empty"><i class="fa-solid fa-hand-pointer"></i>ページのセルを押すと、ここで直せます。</p>';
    const rowBody = row ? `
      <div class="rp-grid2">
        <div><label class="rp-lab">高さ（mm）</label><input class="input" data-rp="h" inputmode="decimal" value="${esc(row.h)}"></div>
        <div><label class="rp-lab">並び</label><div class="rp-step"><button type="button" class="btn btn--small" data-row-move="-1" title="上へ" ${s.row === 0 ? 'disabled' : ''}><i class="fa-solid fa-arrow-up"></i></button><button type="button" class="btn btn--small" data-row-move="1" title="下へ" ${s.row >= c.tpl.bands[s.band].rows.length - 1 ? 'disabled' : ''}><i class="fa-solid fa-arrow-down"></i></button></div></div>
      </div>
      <div class="rp-acts"><button type="button" class="btn btn--small" data-row-add><i class="fa-solid fa-plus"></i>下に行を足す</button><button type="button" class="btn btn--small btn--danger-ghost" data-row-del><i class="fa-solid fa-trash-can"></i>行を消す</button></div>`
      : '<p class="sub rp-empty">セルを選ぶと、その行を直せます。</p>';
    const bandsBody = RP().BANDS.map((b) => `<div class="rp-band"><i class="fa-solid ${b.icon}"></i><span><b>${esc(b.label)}</b><span class="sub">${esc(b.hint)}</span></span>
      <span class="rp-band__n">${(c.tpl.bands[b.id]?.rows || []).length} 行</span><button type="button" class="btn btn--small btn--ghost" data-band-add="${b.id}" title="${esc(b.label)}に行を足す"><i class="fa-solid fa-plus"></i></button></div>`).join('');
    const t = c.tpl; const used = RP().contentWidth(t); const room = RP().paperSize(t).w - t.margin.l - t.margin.r;
    const paperBody = `
      <div class="rp-grid2"><div><label class="rp-lab">用紙</label>${seg('paper', { A4: 'A4', A3: 'A3' }, t.paper)}</div><div><label class="rp-lab">向き</label>${seg('orient', { portrait: '縦', landscape: '横' }, t.orient)}</div></div>
      <label class="rp-lab">余白（mm）上・右・下・左</label>
      <div class="rp-grid4">${['t', 'r', 'b', 'l'].map((k) => `<input class="input" data-margin="${k}" inputmode="decimal" value="${esc(t.margin[k])}">`).join('')}</div>
      <label class="rp-lab">列の幅（mm） <span class="${used > room ? 'cr-warn' : 'sub'}">合計 ${used} ／ 使える幅 ${room}${used > room ? '（はみ出します）' : ''}</span></label>
      <div class="rp-cols">${t.cols.map((w, i) => `<label class="rp-col"><span class="sub">${i + 1}</span><input class="input" data-colw="${i}" inputmode="decimal" value="${esc(w)}"></label>`).join('')}
        <button type="button" class="btn btn--small btn--ghost" data-col="1" title="列を足す"><i class="fa-solid fa-plus"></i></button><button type="button" class="btn btn--small btn--ghost" data-col="-1" title="右の列を減らす" ${t.cols.length <= 1 ? 'disabled' : ''}><i class="fa-solid fa-minus"></i></button></div>
      <button type="button" class="btn btn--small" data-fitcols><i class="fa-solid fa-arrows-left-right-to-line"></i>使える幅に合わせる</button>`;
    return `<div class="rp-side">
      <div class="rp-side__head"><i class="fa-solid fa-pen-ruler"></i><b>様式を直す</b><span class="spacer"></span><span class="sub"><i class="fa-solid fa-floppy-disk"></i>自動で保存</span></div>
      ${sec('cell', 'fa-i-cursor', '選んだセル', cellBody, true)}
      ${sec('row', 'fa-grip-lines', '選んだ行', rowBody, !!row)}
      ${sec('bands', 'fa-layer-group', '帯（繰り返しの単位）', bandsBody, false)}
      ${sec('paper', 'fa-file', '用紙と列の幅', paperBody, false)}
      <div class="rp-side__foot"><button type="button" class="btn btn--small btn--danger-ghost" data-reset ${RP().isCustom(c.tplId) ? '' : 'disabled title="既定の様式のままです"'}><i class="fa-solid fa-rotate-left"></i>既定の様式に戻す</button></div>
    </div>`;
  }
  function seg(key, opts, cur) {
    return `<div class="seg" role="group">${Object.entries(opts).map(([v, l]) => `<button type="button" class="seg__btn" data-seg="${key}" data-v="${v}" aria-pressed="${String(cur) === v}">${esc(l)}</button>`).join('')}</div>`;
  }
  function varsHtml(bandId) {
    const label = { run: '回・ページ', device: '機器', point: '測定点' };
    return `<div class="rp-vars">${RP().varsFor(bandId).map((g, i) => `<details ${i === 0 ? 'open' : ''}><summary>${label[g.scope]}</summary><div class="rp-vars__list">${g.list.map((v) => `<button type="button" class="rp-var" data-var="${esc(v.key)}" title="${esc(v.desc)}">{${esc(v.key)}}</button>`).join('')}</div></details>`).join('')}</div>`;
  }

  function render(focusSel) {
    const pagesBox = win.querySelector('.rp-main');
    const scroll = pagesBox?.scrollTop || 0; const sideScroll = win.querySelector('.rp-side')?.scrollTop || 0;
    win.querySelector('.floating__title').textContent = `帳票（${c.tpl.name || '社内校正記録表'}）`;
    win.querySelector('.floating__body').innerHTML = `${toolbarHtml()}<div class="rp-wrap ${c.design ? 'is-design' : ''}"><div class="rp-main">${pagesHtml()}</div>${c.design ? sideHtml() : ''}</div>`;
    const main = win.querySelector('.rp-main'); main.scrollTop = scroll;
    const side = win.querySelector('.rp-side'); if (side) side.scrollTop = sideScroll;
    fitZoom();
    markSelected();
    renderFoot();
    if (focusSel) win.querySelector(focusSel)?.focus();
  }
  function renderPagesOnly() {
    const main = win.querySelector('.rp-main'); const scroll = main.scrollTop;
    main.innerHTML = pagesHtml(); main.scrollTop = scroll; fitZoom(); markSelected(); renderFoot();
  }
  function markSelected() {
    win.querySelectorAll('.rp-c.is-sel').forEach((x) => x.classList.remove('is-sel'));
    if (!c.sel) return;
    win.querySelectorAll(`.rp-c[data-band="${c.sel.band}"][data-row="${c.sel.row}"][data-cell="${c.sel.cell}"]`).forEach((x) => x.classList.add('is-sel'));
  }
  function fitZoom() {
    const box = win.querySelector('.rp-pages'); if (!box) return;
    if (c.zoom !== 'fit') { box.style.zoom = 1; return; }
    const main = win.querySelector('.rp-main');
    const pw = RP().paperSize(c.tpl).w * 3.7795; // mm → px
    box.style.zoom = Math.min(1.4, Math.max(0.3, (main.clientWidth - 48) / pw)).toFixed(3);
  }
  function renderFoot() {
    const data = dataOf();
    const n = data.devices.length;
    win.querySelector('.floating__foot').innerHTML = `<span class="cr-foot__msg"><i class="fa-solid fa-file-lines"></i><b>${c.lastCount}</b> ページ・機器 <b>${n}</b> 台</span>
      <span class="sub">印刷の窓で「PDF に保存」を選んでください</span><span class="spacer"></span>
      <button type="button" class="btn" data-xlsx ${n ? '' : 'disabled title="完了した機器がありません"'}><i class="fa-solid fa-file-excel"></i>Excel に出す</button>
      <button type="button" class="btn btn--primary" data-print ${n ? '' : 'disabled title="完了した機器がありません"'}><i class="fa-solid fa-file-pdf"></i>PDF に出す</button>`;
  }

  // ── 様式を変える ──
  let saveTimer = null;
  function changed(opt = {}) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => { try { await RP().save(c.tpl); saveTimer = null; const rb = win?.querySelector('[data-reset]'); if (rb) { rb.disabled = false; rb.title = ''; } } catch (e) { KK.toast(`様式を保存できませんでした：${e.message}`, { kind: 'danger' }); } }, 400);
    if (opt.full) render(opt.focus); else renderPagesOnly();
    if (opt.flash !== false) KK.flash(win.querySelector('.rp-c.is-sel'));
  }
  async function flushSave() { if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; await RP().save(c.tpl); } }
  /** 消す操作：前の様式を覚えて、通知で戻せるようにする */
  function destructive(msg, fn) {
    const before = JSON.parse(JSON.stringify(c.tpl)); const beforeSel = c.sel;
    fn(); changed({ full: true, flash: false });
    KK.toast(msg, { undo: () => { if (!c) return; c.tpl = before; c.sel = beforeSel; changed({ full: true }); } });
  }

  function onClick(e) {
    const t = e.target;
    if (t.closest('[data-print]')) { print(); return; }
    if (t.closest('[data-xlsx]')) { excel(); return; }
    if (t.closest('[data-tpl-more]')) { tplMenu(t.closest('[data-tpl-more]')); return; }
    if (t.closest('[data-tpl-assign]')) {
      const r = KK.repo.calruns.get(c.runId); if (!r) return;
      const prev = RP().forLoc(r.locationId); const loc = KK.repo.locations.get(r.locationId)?.name || '';
      RP().setForLoc(r.locationId, c.tplId).then(() => { render(); KK.toast(`${loc} の帳票は「${c.tpl.name}」で出します`, { undo: async () => { await RP().setForLoc(r.locationId, prev); if (c) render(); } }); });
      return;
    }
    if (t.closest('[data-design]')) { c.design = !c.design; if (!c.design) flushSave(); render(); return; }
    const z = t.closest('[data-zoom]'); if (z) { c.zoom = z.dataset.zoom; render(); return; }
    if (!c.design) return;
    const td = t.closest('.rp-c[data-band]');
    if (td) { c.sel = { band: td.dataset.band, row: Number(td.dataset.row), cell: Number(td.dataset.cell) }; c.open.cell = true; render('[data-cp="t"]'); const ta = win.querySelector('[data-cp="t"]'); ta?.select(); return; }
    const cell = selCell(); const row = selRow(); const s = c.sel;
    const v = t.closest('[data-var]');
    if (v && cell) { const ta = win.querySelector('[data-cp="t"]'); const a = ta.selectionStart ?? ta.value.length; const b = ta.selectionEnd ?? a; const ins = `{${v.dataset.var}}`; cell.t = ta.value.slice(0, a) + ins + ta.value.slice(b); ta.value = cell.t; ta.focus(); ta.setSelectionRange(a + ins.length, a + ins.length); changed(); return; }
    const sg = t.closest('[data-seg]');
    if (sg) {
      const k = sg.dataset.seg; const val = sg.dataset.v;
      if ((k === 'align' || k === 'border' || k === 'valign') && cell) cell[k] = val; else if (k === 'paper' || k === 'orient') c.tpl[k] = val;
      changed({ full: true }); return;
    }
    const sp = t.closest('[data-span]'); if (sp && cell) { cell.span = Math.max(1, cell.span + Number(sp.dataset.span)); changed({ full: true }); return; }
    if (t.closest('[data-bold]') && cell) { cell.bold = !cell.bold; changed({ full: true }); return; }
    const bg = t.closest('[data-bg]'); if (bg && cell) { cell.bg = bg.dataset.bg; changed({ full: true }); return; }
    if (t.closest('[data-cell-add]') && row) { row.cells.splice(s.cell + 1, 0, RP().cell('', 1, { size: selCell().size })); c.sel = { ...s, cell: s.cell + 1 }; changed({ full: true, focus: '[data-cp="t"]' }); return; }
    if (t.closest('[data-cell-del]') && row && row.cells.length > 1) { destructive('セルを消しました', () => { row.cells.splice(s.cell, 1); c.sel = { ...s, cell: Math.max(0, s.cell - 1) }; }); return; }
    if (t.closest('[data-row-add]') && row) { const nr = { h: row.h, cells: [RP().cell('', c.tpl.cols.length)] }; c.tpl.bands[s.band].rows.splice(s.row + 1, 0, nr); c.sel = { band: s.band, row: s.row + 1, cell: 0 }; changed({ full: true, focus: '[data-cp="t"]' }); return; }
    if (t.closest('[data-row-del]') && row) {
      destructive(`${RP().BANDS.find((b) => b.id === s.band).label}の行を消しました`, () => { c.tpl.bands[s.band].rows.splice(s.row, 1); c.sel = null; });
      return;
    }
    const mv = t.closest('[data-row-move]');
    if (mv && row) { const rows = c.tpl.bands[s.band].rows; const j = s.row + Number(mv.dataset.rowMove); if (j < 0 || j >= rows.length) return; [rows[s.row], rows[j]] = [rows[j], rows[s.row]]; c.sel = { ...s, row: j }; changed({ full: true }); return; }
    const ba = t.closest('[data-band-add]');
    if (ba) { const id = ba.dataset.bandAdd; const rows = c.tpl.bands[id].rows; rows.push({ h: 6, cells: [RP().cell('', c.tpl.cols.length)] }); c.sel = { band: id, row: rows.length - 1, cell: 0 }; c.open.cell = true; changed({ full: true, focus: '[data-cp="t"]' }); return; }
    const col = t.closest('[data-col]');
    if (col) { if (Number(col.dataset.col) > 0) c.tpl.cols.push(10); else if (c.tpl.cols.length > 1) destructive('右の列を減らしました', () => c.tpl.cols.pop()); else return; if (Number(col.dataset.col) > 0) changed({ full: true }); return; }
    if (t.closest('[data-fitcols]')) {
      const room = RP().paperSize(c.tpl).w - c.tpl.margin.l - c.tpl.margin.r; const sum = RP().contentWidth(c.tpl);
      let acc = 0; c.tpl.cols = c.tpl.cols.map((w, i, arr) => { const n = i === arr.length - 1 ? Math.round((room - acc) * 10) / 10 : Math.round((w * room / sum) * 10) / 10; acc += n; return n; });
      changed({ full: true }); return;
    }
    if (t.closest('[data-reset]')) {
      clearTimeout(saveTimer); saveTimer = null;
      RP().reset(c.tplId).then((undo) => { c.tpl = RP().template(c.tplId); c.sel = null; render(); KK.toast('既定の様式に戻しました', { undo: async () => { await undo(); if (c) { c.tpl = RP().template(c.tplId); render(); } } }); });
    }
  }
  function onInput(e) {
    const t = e.target; const cell = selCell(); const row = selRow();
    if (t.matches('[data-cp="t"]') && cell) { cell.t = t.value; changed({ flash: false }); return; }
    const num = (x) => { const n = Number(KK.num.clean(x.value)); return Number.isFinite(n) && x.value.trim() !== '' ? n : null; };
    if (t.matches('[data-cp="size"]') && cell) { const n = num(t); if (n && n >= 5 && n <= 40) { cell.size = n; changed({ flash: false }); } return; }
    if (t.matches('[data-rp="h"]') && row) { const n = num(t); if (n && n >= 3 && n <= 200) { row.h = n; changed({ flash: false }); } return; }
    if (t.matches('[data-margin]')) { const n = num(t); if (n !== null && n >= 0 && n <= 50) { c.tpl.margin[t.dataset.margin] = n; changed({ flash: false }); } return; }
    if (t.matches('[data-colw]')) { const n = num(t); if (n && n >= 3 && n <= 300) { c.tpl.cols[Number(t.dataset.colw)] = n; changed({ flash: false }); } }
  }
  function onChange(e) {
    const t = e.target;
    if (t.matches('[data-tpl]')) { switchTpl(t.value); return; }
    if (t.matches('[data-run]')) {
      // 回を変えたら、そのラインの様式に切り替える
      c.runId = t.value; const r = KK.repo.calruns.get(c.runId);
      const id = r ? RP().forLoc(r.locationId) : c.tplId;
      if (id !== c.tplId) { switchTpl(id); return; }
      render(); KK.flash(win.querySelector('.rp-pages')); return;
    }
    // 用紙・列の幅を入れ終えたら、合計などの表示を直す
    if (t.matches('[data-colw], [data-margin]')) render(`[data-${t.matches('[data-colw]') ? 'colw' : 'margin'}="${t.dataset.colw ?? t.dataset.margin}"]`);
  }

  const fileName = (data) => `${c.tpl.name || '校正記録'}_${data.loc?.name || ''}_${data.run.completedDate || KK.calRun.completedDateOf(data.run) || KK.util.today()}`;

  // ── Excel（PDF と同じ割り付け。様式を変えるのはこの窓で行う） ──
  async function excel() {
    await flushSave();
    const data = dataOf(); if (!data.devices.length) return;
    const name = fileName(data).replace(/[\\/:*?"<>|]/g, '_');
    try {
      const blob = await KK.xlsx.build(RP().layout(c.tpl, data), { name: data.loc?.name || c.tpl.name });
      const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `${name}.xlsx`; link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
      KK.toast(`「${name}.xlsx」に書き出しました`);
    } catch (e) { KK.toast(`書き出せませんでした：${e.message}`, { kind: 'danger' }); }
  }

  // ── PDF（印刷の窓） ──
  async function print() {
    await flushSave();
    const data = dataOf(); if (!data.devices.length) return;
    const out = RP().renderPages(c.tpl, data, { design: false });
    const name = fileName(data);
    KK.printHtml({ name, body: out.pages.join(''), css: PRINT_CSS, page: `size:${out.size.w}mm ${out.size.h}mm;margin:0` });
  }

  function open(opt = {}) {
    const runs = runsWithDone();
    const runId = opt.runId || (runs[0]?.id || '');
    const r0 = KK.repo.calruns.get(runId);
    const tplId = r0 ? RP().forLoc(r0.locationId) : RP().MAIN;
    if (win) { c.runId = runId || c.runId; c.design = opt.design ?? c.design; if (tplId !== c.tplId) { switchTpl(tplId); } else render(); KK.flash(win); return; }
    c = { runId, tplId, tpl: RP().template(tplId), design: !!opt.design, sel: null, zoom: 'fit', open: {}, lastCount: 0, lastWarn: [] };
    win = KK.floating({ id: 'reportWin', title: '帳票（社内校正記録表）', icon: 'fa-file-pdf', width: 1240, body: '', foot: ' ',
      onClose: () => { flushSave(); win = null; window.removeEventListener('resize', fitZoom); setTimeout(() => { c = null; }, 0); } });
    win.classList.add('floating--tall');
    KK.wireFormAssist(win);
    win.addEventListener('click', onClick);
    win.addEventListener('input', onInput);
    win.addEventListener('change', onChange);
    win.addEventListener('toggle', (e) => { const d = e.target.closest?.('[data-sec]'); if (d && c) c.open[d.dataset.sec] = d.open; }, true);
    window.addEventListener('resize', fitZoom);
    render();
  }

  KK.reportUi = {
    openForRun: (runId) => open({ runId }),
    openEditor: () => open({ design: true }),
    isOpen: () => !!win
  };
})();
