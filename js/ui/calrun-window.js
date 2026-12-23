/* ── ラインの校正の窓（採用案 A：台帳の上の非モーダルの窓で進める） ──
   上：既定の校正日と見出しの項目（実施者・承認者・温度。＋で足せる）。1 回入れれば全台に使う。
   左：対象の機器（状態の札つき）。押すとその機器に移る。対象外（外部校正・保管中など）は理由つきで畳む。
   右：機器ごとの入力（calrun-entry.js）。右下の主ボタンは「〇〇 を完了して次へ」の 1 つ（1-2）。
   入力は自動で下書きに保存する（閉じても消えない）。完了は通知の「元に戻す」で戻せる（1-5）。 */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc } = KK.util;
  const R = KK.rules;
  const CR = () => KK.calRun;
  const S = () => KK.calSpec;
  const E = () => KK.calRunEntry;

  let win = null;
  let c = null; // { runId, run, assetId, asset, entry, errors, tried, pop, skippedOpen }

  const stateBadge = {
    done: '<span class="badge badge--ok"><i class="fa-solid fa-circle-check"></i>完了</span>',
    draft: '<span class="badge badge--warn"><i class="fa-solid fa-pen"></i>入力中</span>',
    todo: '<span class="badge badge--muted"><i class="fa-regular fa-circle"></i>未</span>'
  };

  // ── 描画 ──
  function headHtml() {
    const r = c.run; const pg = CR().progressWith(r);
    const fields = CR().headerFields();
    return `<div class="cr-hdr">
        <div class="cr-hdr__f"><label>校正日（既定）</label>${KK.dateInputHtml('runDate', r.date)}</div>
        ${fields.map((f) => `<div class="cr-hdr__f"><label>${esc(f.label)}${f.id === 'temp' ? '<span class="req">*</span>' : ''}${f.unit ? ` <span class="sub">${esc(f.unit)}</span>` : ''}</label><input class="input" data-hdr="${esc(f.id)}" value="${esc(r.header?.[f.id] ?? '')}" ${f.unit ? 'inputmode="decimal"' : ''}></div>`).join('')}
        <button type="button" class="btn btn--ghost cr-hdr__add" data-hdr-add title="帳票に載せる見出しの項目を足す（例：天候・測定室）"><i class="fa-solid fa-plus"></i>項目</button>
        <span class="spacer"></span>
        ${r.status === 'done' ? '' : lineDueHtml(CR().lineDue(r.locationId))}
        <div class="cr-hdr__prog" title="完了 ${pg.done} / ${pg.total} 台"><span class="cal-prog__bar"><i style="width:${pg.total ? Math.round((pg.done / pg.total) * 100) : 0}%"></i></span><b>${pg.done} / ${pg.total}</b> 台 完了
          ${r.status === 'done' ? `<span class="badge badge--ok"><i class="fa-solid fa-flag-checkered"></i>校正完了日 ${esc(r.completedDate)}</span>` : ''}</div>
      </div>`;
  }

  function listHtml() {
    const r = c.run; const { list, skipped } = CR().targets(r.locationId);
    return `<div class="cr-list" role="listbox" aria-label="対象の機器">
      ${list.map((a) => {
        const st = CR().stateOf(r, a); const res = r.entries?.[a.id]?.result;
        return `<button type="button" class="cr-item" role="option" data-dev="${a.id}" aria-current="${a.id === c.assetId}" aria-selected="${a.id === c.assetId}">
          <span class="cr-item__main"><b>${esc(R.identity(a))}</b><span class="sub">${esc(R.category(a).name)}${S().of(a).items.length ? '' : '・<span class="cr-warn">校正内容なし</span>'}</span></span>
          ${st === 'done' && res === 'fail' ? '<span class="badge badge--danger"><i class="fa-solid fa-circle-xmark"></i>不合格</span>' : stateBadge[st]}</button>`;
      }).join('')}
      ${skipped.length ? `<details class="cr-skip" ${c.skippedOpen ? 'open' : ''} data-skip><summary>対象外 ${skipped.length} 台</summary>${skipped.map((x) => `<div class="cr-skip__row"><b>${esc(R.identity(x.asset))}</b> <span class="sub">${esc(R.category(x.asset).name)}・${esc(x.reason)}</span></div>`).join('')}</details>` : ''}
    </div>`;
  }

  /** 右下：総合判定と主ボタン（押せないときは理由を出す。1-4） */
  function footHtml() {
    const r = c.run; const a = c.asset;
    if (!a) {
      return r.status === 'done'
        ? `<span class="cr-foot__msg"><i class="fa-solid fa-flag-checkered"></i>全台の校正が終わりました（校正完了日 ${esc(r.completedDate)}）</span><span class="spacer"></span><button type="button" class="btn" data-label title="合格した機器に貼るラベルを印刷"><i class="fa-solid fa-tag"></i>ラベル</button><button type="button" class="btn btn--primary" data-report><i class="fa-solid fa-file-pdf"></i>帳票を出す（PDF）</button>`
        : '<span class="sub">左の一覧から機器を選んでください</span>';
    }
    const items = S().of(a).items;
    const j = S().judgeAll(items, c.entry.values, a);
    const err = CR().check(r, a, c.entry);
    const n = Object.keys(err).length;
    const done = c.entry.status === 'done';
    const dirty = done && c.dirty;
    const pg = CR().progressWith(r);
    const nextTodo = nextOf(a.id);
    const label = done ? (dirty ? `直した内容で ${R.identity(a)} を記録し直す` : (nextTodo ? `次の機器（${R.identity(nextTodo)}）へ` : '帳票を出す（PDF）'))
      : `${R.identity(a)} を完了${pg.done + 1 === pg.total ? 'する（これで全台）' : 'して次へ'}`;
    const can = done && !dirty ? true : n === 0;
    const firstErr = Object.entries(err)[0];
    const reason = can ? '' : !items.length ? '校正内容がありません' : (firstErr[0].startsWith('item:') ? `未入力・判定できない項目が ${Object.keys(err).filter((k) => k.startsWith('item:')).length} 件` : firstErr[1]);
    const total = j.result === 'pass' ? '<b class="cr-total cr-total--ok"><i class="fa-solid fa-circle-check"></i>合格</b>' : j.result === 'fail' ? `<b class="cr-total cr-total--danger"><i class="fa-solid fa-circle-xmark"></i>不合格（× ${j.ng} 件）</b>` : `<b class="cr-total"><i class="fa-regular fa-circle"></i>判定中（残り ${j.pending} 項目）</b>`;
    return `<span class="cr-foot__msg">総合判定：${total}</span>
      <span class="cr-foot__msg sub">校正日 ${esc(CR().dateOf(r, c.entry))}</span>
      <span class="spacer"></span>
      ${reason ? (firstErr && firstErr[0].startsWith('item:')
    ? `<button type="button" class="btn btn--ghost cr-foot__why cr-foot__why--go" data-why data-goto-open title="まだ判定が出ていない項目へ移ります（押すたびに次へ）"><i class="fa-solid fa-location-arrow"></i>${esc(reason)}<b>次の未入力へ</b></button>`
    : firstErr && firstErr[0] === 'temp' ? `<button type="button" class="btn btn--ghost cr-foot__why cr-foot__why--go" data-why data-goto-temp><i class="fa-solid fa-temperature-half"></i>${esc(reason)}<b>温度の欄へ</b></button>`
    : `<span class="cr-foot__why" data-why><i class="fa-solid fa-circle-info"></i>${esc(reason)}</span>`) : ''}
      <button type="button" class="btn" data-prev ${prevOf(a.id) ? '' : 'disabled title="最初の機器です"'}><i class="fa-solid fa-arrow-up"></i>前の機器</button>
      <button type="button" class="btn btn--primary" data-done ${can ? '' : 'disabled'} title="${esc(reason || 'Ctrl+Enter')}"><i class="fa-solid ${done && !dirty ? (nextTodo ? 'fa-arrow-down' : 'fa-file-pdf') : 'fa-check'}"></i>${esc(label)}</button>`;
  }

  function devHtml() {
    if (!c.asset) return c.run.status === 'done' ? summaryHtml() : '<div class="empty"><i class="fa-solid fa-clipboard-check empty__icon"></i><p>左の一覧から機器を選んでください。</p></div>';
    return E().deviceHtml({ run: c.run, asset: c.asset, entry: c.entry, errors: c.tried ? CR().check(c.run, c.asset, c.entry) : {}, tried: c.tried, pop: c.pop });
  }

  /** 全台が終わったとき：結果のまとめ（合否・備考に出る機器・不合格の次の一手）と帳票へ */
  function summaryHtml() {
    const r = c.run; const list = CR().reportAssets(r);
    const ng = list.filter((a) => r.entries[a.id]?.result === 'fail');
    const rem = CR().remarks(r);
    const chip = (a) => `<button type="button" class="cr-sum__dev${r.entries[a.id]?.result === 'fail' ? ' is-ng' : ''}" data-dev="${a.id}" title="開いて確かめる・直す"><b>${esc(R.identity(a))}</b><span class="sub">${esc(R.category(a).name)}</span>${r.entries[a.id]?.result === 'fail' ? '<i class="fa-solid fa-circle-xmark"></i>' : '<i class="fa-solid fa-circle-check"></i>'}</button>`;
    return `<div class="cr-sum">
      <div class="cr-sum__head"><i class="fa-solid fa-flag-checkered"></i><div><b>${esc(KK.repo.locations.get(r.locationId)?.name || '')} の校正が終わりました</b><div class="sub">校正完了日 ${esc(r.completedDate)}・${list.length} 台（合格 ${list.length - ng.length}・不合格 ${ng.length}）</div></div></div>
      <div class="cr-sum__devs">${list.map(chip).join('')}</div>
      ${ng.length ? `<div class="cr-sum__note cr-sum__note--ng"><i class="fa-solid fa-triangle-exclamation"></i><div><b>不合格の機器が ${ng.length} 台あります</b>：${ng.map((a) => esc(R.identity(a))).join('・')}。<br>処置を決めるまで使用停止です。調整・修理して測り直したら、機器を開いて直し「記録し直す」を押します。外部で直すときは、機器の詳細の ⋮ から「外部へ出す」。
        <div class="out-card__acts">${ng.map((a) => `<button type="button" class="btn btn--small" data-nc-open="${r.entries[a.id].eventId}"><i class="fa-solid fa-hand"></i>${esc(R.identity(a))} の処置</button>`).join('')}</div></div></div>` : ''}
      <div class="cr-sum__note"><i class="fa-solid fa-note-sticky"></i><div><b>帳票の備考</b>：${rem.length ? rem.map((x) => esc(x.text)).join('／') : '校正完了日と違う日に校正した機器はありません'}</div></div>
      <div class="sub"><i class="fa-solid fa-arrow-down"></i> 右下の「帳票を出す（PDF）」で帳票にします。</div>
    </div>`;
  }

  function render(focusSel) {
    const scroll = win.querySelector('.cr-dev')?.scrollTop || 0;
    const lscroll = win.querySelector('.cr-list')?.scrollTop || 0;
    win.querySelector('.floating__body').innerHTML = `${headHtml()}<div class="cr-main"><div class="cr-left">${listHtml()}</div><div class="cr-dev">${devHtml()}</div></div>`;
    setFoot();
    win.querySelector('.cr-dev').scrollTop = scroll; const l = win.querySelector('.cr-list'); if (l) l.scrollTop = lscroll;
    win.querySelector('.floating__title').textContent = `${KK.repo.locations.get(c.run.locationId)?.name || ''} の校正`;
    if (focusSel) win.querySelector(focusSel)?.focus();
  }
  /** 入力中に変わる所だけを描き直す（打っている欄のフォーカスを奪わない） */
  function refreshLive(itemId) {
    if (itemId) {
      const it = S().of(c.asset).items.find((x) => x.id === itemId);
      const row = win.querySelector(`tr[data-item="${itemId}"]`);
      if (it && row) {
        const j = S().judgeItem(it, c.entry.values[itemId], c.asset);
        row.querySelector('[data-res]').innerHTML = E().judgeHtml(j);
        row.classList.toggle('is-ng', j.result === 'ng');
        if (j.result) row.classList.remove('is-missing');
        const st = row.querySelector('.cr-stats'); const html = (() => { const t = document.createElement('div'); t.innerHTML = E().rowHtml({ run: c.run, asset: c.asset, entry: c.entry, errors: {}, tried: false, pop: null }, it, 0); return t.querySelector('.cr-stats')?.outerHTML || ''; })();
        if (st) st.outerHTML = html || ''; else if (html) row.querySelector('.cr-in').insertAdjacentHTML('beforeend', html);
      }
    }
    setFoot();
    const item = win.querySelector(`[data-dev="${c.assetId}"]`);
    if (item) { const b = item.querySelector('.badge'); const st = CR().stateOf(c.run, c.asset); if (b && c.entry.status !== 'done') b.outerHTML = stateBadge[st]; }
  }

  /** 下の段を描き直す。主ボタンにフォーカスがあれば、描き直したあとも主ボタンに残す（Enter で続けて押せるように） */
  let footSig = '';
  function setFoot() {
    const foot = win.querySelector('.floating__foot');
    const had = foot.contains(document.activeElement) ? ['data-done', 'data-prev', 'data-report'].find((k) => document.activeElement.hasAttribute(k)) : null;
    const html = footHtml();
    if (foot.isConnected && footSig === html && foot.childElementCount) return; // 変わらないなら描き直さない（フォーカスの移り途中で主ボタンを消さないように）
    foot.innerHTML = html; footSig = html;
    if (had) (foot.querySelector(`[${had}]:not([disabled])`) || foot.querySelector('[data-done]:not([disabled])'))?.focus();
  }

  // ── 状態 ──
  function stage() {
    // 今の機器の入力を回に写す（保存は別）
    if (!c.asset) return;
    c.run.entries = c.run.entries || {};
    const touched = c.entry.status === 'done' || CR().stateOf({ entries: { x: c.entry } }, { id: 'x' }) !== 'todo' || c.entry.date;
    if (touched) c.run.entries[c.asset.id] = { ...c.entry, status: c.entry.status === 'done' ? 'done' : 'draft' };
  }
  let saveTimer = null;
  function saveSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 400);
  }
  async function flush() {
    clearTimeout(saveTimer);
    if (!c) return;
    stage();
    // 完了した機器の入力は、記録し直すまで回に書かない（記録と食い違わないように）
    const toSave = JSON.parse(JSON.stringify(c.run));
    const stored = KK.repo.calruns.get(c.runId);
    if (stored) Object.entries(stored.entries || {}).forEach(([id, e]) => { if (e.status === 'done' && c.dirty && id === c.assetId) toSave.entries[id] = e; });
    try { await CR().save(toSave); } catch (e) { KK.toast(`下書きを保存できませんでした：${e.message}`, { kind: 'danger' }); }
  }

  function select(assetId, focus = true) {
    if (c.asset) stage();
    const a = KK.repo.assets.get(assetId); if (!a) return;
    c.assetId = a.id; c.asset = a; lastItem = ''; c.tried = false; c.pop = null; c.dirty = false;
    c.entry = CR().entryOf(c.run, a);
    // 標準器：まだ選んでいない点には、前に同じ項目で使った物（使えるものだけ）を入れておく
    if (c.entry.status !== 'done') S().of(a).items.forEach((it) => { const v = c.entry.values[it.id]; if (!(v.stds || []).length) v.stds = CR().suggestStds(c.run, a, it); });
    render();
    if (focus) setTimeout(() => (win?.querySelector('.cr-row .cr-val, .cr-row .cr-mark') || win?.querySelector('[data-open-spec]'))?.focus(), 0);
    KK.flash(win.querySelector(`[data-dev="${a.id}"]`));
  }
  const ordered = () => CR().targets(c.run.locationId).list;
  function nextOf(id) {
    const list = ordered(); const i = list.findIndex((a) => a.id === id);
    return [...list.slice(i + 1), ...list.slice(0, i)].find((a) => c.run.entries?.[a.id]?.status !== 'done') || null;
  }
  function prevOf(id) { const list = ordered(); const i = list.findIndex((a) => a.id === id); return i > 0 ? list[i - 1] : null; }

  /** 不合格だった機器が合格になった：入力の誤りか、直して測り直したかを選ぶ（不合格の事実を黙って消さないため）。閉じれば何もしない */
  function askWhyPassed(a) {
    return new Promise((resolve) => {
      const w = KK.floating({ id: 'crWhy', title: `${R.identity(a)} は不合格の記録があります`, icon: 'fa-circle-question', width: 460, onClose: () => resolve(null),
        body: `<p>合格に変わった理由を選んでください。</p><div class="cr-why">
          <button type="button" class="btn btn--primary" data-why-fix="1"><i class="fa-solid fa-screwdriver-wrench"></i><span>調整・修理して測り直した<small>不合格の記録を残し、合格を新しい記録として足します</small></span></button>
          <button type="button" class="btn" data-why-fix="0"><i class="fa-solid fa-eraser"></i><span>入力の誤りを直した<small>不合格の記録を、合格に書き換えます</small></span></button></div>` });
      w.addEventListener('click', (e) => { const b = e.target.closest('[data-why-fix]'); if (b) { resolve({ keepFail: b.dataset.whyFix === '1' }); w.close(); } });
      w.querySelector('[data-why-fix]').focus();
    });
  }

  async function complete() {
    const a = c.asset; if (!a) return;
    if (c.entry.status === 'done' && !c.dirty) { const n = nextOf(a.id); if (n) select(n.id); else report(); return; }
    c.tried = true;
    const err = CR().check(c.run, a, c.entry);
    if (Object.keys(err).length) { render(); win.querySelector('.cr-row.is-missing .cr-val, .cr-row.is-missing .cr-mark, .field-error')?.focus?.(); KK.toast('入力を確認してください', { kind: 'warn' }); return; }
    let opt = {};
    const before = c.entry.eventId && KK.repo.events.get(c.entry.eventId);
    if (before?.result === 'fail' && S().judgeAll(S().of(a).items, c.entry.values, a).result === 'pass') {
      opt = await askWhyPassed(a);
      if (!opt || !c || c.assetId !== a.id) return;
    }
    stage();
    try {
      await CR().save(c.run); // 見出し・ほかの機器の下書きを先に保存
      const res = await CR().complete(c.runId, a.id, c.entry, opt);
      c.run = JSON.parse(JSON.stringify(res.run));
      // 完了した入力を手元にも写す（次の機器へ移るときの stage() が、完了前の入力で上書きしないように）
      c.entry = JSON.parse(JSON.stringify(c.run.entries[a.id])); c.dirty = false;
      const label = `${R.category(a).name} ${R.identity(a)}`;
      KK.toast(`${label}：${KK.calRecord.RESULTS[res.event.result].label}を記録しました${res.event.result === 'fail' ? '。使用停止にしました' : ''}${res.runDone ? `。${KK.repo.locations.get(c.run.locationId)?.name} の校正が完了しました（校正完了日 ${c.run.completedDate}）` : ''}`,
        { kind: res.event.result === 'fail' ? 'warn' : 'ok', undo: async () => { await res.undo(); if (c && c.runId === res.run.id) { c.run = JSON.parse(JSON.stringify(KK.repo.calruns.get(c.runId))); select(a.id); } } });
      const n = nextOf(a.id);
      if (n) select(n.id); else { c.asset = null; c.assetId = null; c.entry = null; render(); win.querySelector('[data-report]')?.focus(); }
    } catch (e) { KK.toast(`記録できませんでした：${e.message}`, { kind: 'danger' }); }
  }

  function report() {
    flush().then(() => {
      if (!KK.reportUi) { KK.toast('帳票の機能を読み込めませんでした', { kind: 'danger' }); return; }
      KK.reportUi.openForRun(c.runId);
    });
  }

  /** この機器だけの例外（使わない項目・違う合格基準） */
  function openOwn() { if (c.asset) KK.calSpecDevice.open(c.asset.id, { onChange: refreshSpec }); }
  /** 校正内容が変わった：入力はそのまま、項目と判定を描き直す */
  function refreshSpec() { if (c && c.asset) { stage(); c.asset = KK.repo.assets.get(c.asset.id); c.entry = CR().entryOf(c.run, c.asset); render(); } }
  function openSpec() {
    const a = c.asset; if (!a) return;
    const o = S().ownerFor(a);
    KK.calSpecUi.open(o, { asset: a, onChange: refreshSpec });
  }

  // ── 入力の受け取り ──
  function itemOf(el) {
    const tr = el.closest('tr[data-item], .cr-poprow'); if (!tr) return null;
    const id = tr.dataset.item || tr.previousElementSibling?.dataset.item;
    return S().of(c.asset).items.find((x) => x.id === id) || null;
  }
  function onClick(e) {
    const t = e.target;
    const dev = t.closest('[data-dev]'); if (dev) { select(dev.dataset.dev); return; }
    if (t.closest('[data-done]')) { complete(); return; }
    if (t.closest('[data-nc-open]')) { KK.nonconformUi.open(t.closest('[data-nc-open]').dataset.ncOpen); return; }
    if (t.closest('[data-trend]')) { KK.calTrendUi.open(c.assetId, t.closest('[data-trend]').dataset.trend); return; }
    if (t.closest('[data-goto-open]')) { gotoOpen(document.activeElement?.closest?.('tr.cr-row')?.dataset.item || lastItem); return; }
    if (t.closest('[data-prev]')) { const p = prevOf(c.assetId); if (p) select(p.id); return; }
    if (t.closest('[data-report]')) { report(); return; }
    if (t.closest('[data-label]')) { KK.calLabelUi.openForRun(KK.repo.calruns.get(c.runId)); return; }
    if (t.closest('[data-open-spec]')) { openSpec(); return; }
    if (t.closest('[data-goto-temp]')) { const x = win.querySelector(c.entry?.temp ? '[data-entry-temp]' : '[data-hdr="temp"]'); x?.focus(); KK.flash(x); return; }
    if (t.closest('[data-open-own]')) { openOwn(); return; }
    if (t.closest('[data-hdr-add]')) { addHeaderField(); return; }
    if (t.closest('[data-run-more]')) { runMenu(t.closest('[data-run-more]')); return; }
    const it = itemOf(t);
    const mk = t.closest('[data-mark]');
    if (mk && it) {
      const v = c.entry.values[it.id]; v.mark = v.mark === mk.dataset.mark ? '' : mk.dataset.mark; touch();
      render(`tr[data-item="${it.id}"] [data-mark="${mk.dataset.mark}"]`); KK.flash(win.querySelector(`tr[data-item="${it.id}"] [data-res]`));
      return;
    }
    const rp = t.closest('[data-reps]');
    if (rp && it) {
      const v = c.entry.values[it.id]; const d = Number(rp.dataset.reps);
      if (d > 0 && v.values.length < S().MAX_REPS) v.values.push(''); else if (d < 0 && v.values.length > 1) v.values.pop();
      touch(); render(d > 0 ? `tr[data-item="${it.id}"] [data-val="${v.values.length - 1}"]` : `tr[data-item="${it.id}"] [data-reps="-1"]`);
      return;
    }
    if (t.closest('[data-std-open]') && it) { c.pop = c.pop?.itemId === it.id ? null : { itemId: it.id, q: '', source: it.std?.source || '' }; render(c.pop ? '[data-pop-q]' : null); return; }
    if (t.closest('[data-pop-close]')) { const id = c.pop?.itemId; c.pop = null; render(`tr[data-item="${id}"] [data-std-open]`); return; }
    const src = t.closest('[data-pop-src]'); if (src) { c.pop.source = src.dataset.popSrc; render('[data-pop-q]'); return; }
    const rm = t.closest('[data-std-rm]');
    if (rm && it) { const v = c.entry.values[it.id]; v.stds = v.stds.filter((x) => x !== rm.dataset.stdRm); touch(); render(`tr[data-item="${it.id}"] [data-std-open]`); }
  }
  function onChange(e) {
    const t = e.target;
    const pk = t.dataset.pick;
    if (pk) {
      const it = S().of(c.asset).items.find((x) => x.id === c.pop?.itemId); if (!it) return;
      const v = c.entry.values[it.id];
      const wasEmpty = !(v.stds || []).length;
      v.stds = t.checked ? KK.trace.normalize([...(v.stds || []), pk]) : v.stds.filter((x) => x !== pk);
      // 最初の 1 つを選んだら、同じ種類の標準器を使う空の行にも入れる（同じ物で続けて測ることが多いため。通知で戻せる）
      const filled = t.checked && wasEmpty && it.std?.source ? S().of(c.asset).items
        .filter((x) => x.id !== it.id && x.std?.source === it.std.source && !(c.entry.values[x.id]?.stds || []).length) : [];
      filled.forEach((x) => { c.entry.values[x.id].stds = [...v.stds]; });
      touch(); render(`[data-pick="${pk}"]`); KK.flash(win.querySelector(`tr[data-item="${it.id}"] .std-picked`));
      if (filled.length) {
        filled.forEach((x) => KK.flash(win.querySelector(`tr[data-item="${x.id}"] .std-picked`)));
        const assetId = c.assetId; const name = KK.trace.label(KK.repo.assets.get(pk));
        KK.toast(`同じ種類の標準器を使う ${filled.length} 行（${filled.map((x) => x.name).join('・')}）にも「${name}」を入れました`, { undo: () => {
          if (!c || c.assetId !== assetId) return;
          filled.forEach((x) => { const vv = c.entry.values[x.id]; if (vv) vv.stds = []; });
          touch(); render();
        } });
      }
      return;
    }
    if (t.matches('[data-skip]')) return;
    // 「今日」ボタンなど、日付をまとめて変えたとき
    if (t.closest('[data-field="runDate"], [data-field="entryDate"]')) {
      onInput(e);
      if (document.activeElement?.closest?.('[data-today]')) render();
      return;
    }
    if (t.matches('.cr-val')) {
      const it = itemOf(t); const v = c.entry.values[it.id];
      const digits = S().digitsFor(it, c.asset);
      const f = KK.num.format(t.value, digits);
      if (f.valid && t.value.trim()) { t.value = f.text; v.values[Number(t.dataset.val)] = f.text; }
      if (f.excess) KK.toast(KK.num.excessText(digits), { kind: 'warn' });
      if (!f.valid && t.value.trim()) t.classList.add('is-invalid'); else t.classList.remove('is-invalid');
      refreshLive(it.id); saveSoon();
    }
  }
  function onInput(e) {
    const t = e.target;
    if (t.matches('[data-pop-q]')) { c.pop.q = t.value; const pos = t.selectionStart; render('[data-pop-q]'); const q = win.querySelector('[data-pop-q]'); q.setSelectionRange(pos, pos); return; }
    if (t.matches('.cr-val')) {
      const it = itemOf(t); c.entry.values[it.id].values[Number(t.dataset.val)] = t.value.trim(); touch(false); refreshLive(it.id); return;
    }
    if (t.matches('[data-entry-note]')) { c.entry.note = t.value; touch(false); return; }
    if (t.matches('[data-hdr]')) { c.run.header = { ...(c.run.header || {}), [t.dataset.hdr]: t.value }; if (t.dataset.hdr === 'temp') { const x = win.querySelector('[data-entry-temp]'); if (x) x.placeholder = t.value; } saveSoon(); setFoot(); return; }
    if (t.matches('[data-entry-temp]')) { c.entry.temp = t.value.trim(); touch(false); setFoot(); return; }
    const dr = t.closest('[data-field="runDate"]');
    if (dr) { const d = KK.readDateInput(dr); if (KK.util.isValidDate(d)) { c.run.date = d; saveSoon(); setFoot(); } return; }
    const de = t.closest('[data-field="entryDate"]');
    if (de) {
      const d = KK.readDateInput(de);
      if (KK.util.isValidDate(d)) { c.entry.date = d === c.run.date ? '' : d; touch(false); setFoot(); }
    }
  }
  /** 入力が変わった：完了済みなら「記録し直す」が必要になる。下書きは自動で保存 */
  function touch(redraw = true) {
    if (c.entry.status === 'done') c.dirty = true;
    saveSoon();
    if (!redraw) return;
  }
  /** 今フォーカスのある欄を、描き直したあとで探せる形にする */
  function focusSelOf(el) {
    if (!el || !win?.contains(el)) return null;
    const tr = el.closest('tr[data-item]');
    if (tr && el.dataset.val != null) return `tr[data-item="${tr.dataset.item}"] [data-val="${el.dataset.val}"]`;
    if (tr && el.dataset.mark) return `tr[data-item="${tr.dataset.item}"] [data-mark="${el.dataset.mark}"]`;
    if (el.matches('[data-entry-temp]')) return '[data-entry-temp]';
    if (el.dataset.hdr) return `[data-hdr="${el.dataset.hdr}"]`;
    if (el.matches('[data-entry-note]')) return '[data-entry-note]';
    const dr = el.closest('[data-date]'); if (dr && el.dataset.dt) return `[data-field="${dr.dataset.field}"] [data-dt="${el.dataset.dt}"]`;
    return null;
  }
  /** 日付の欄を出たら、既定との違い（備考に出る）を描き直す */
  function onFocusOut(e) {
    const row = e.target.closest?.('[data-field="runDate"], [data-field="entryDate"]'); if (!row) return;
    setTimeout(() => {
      if (!win || !c) return;
      const ae = document.activeElement;
      if (ae && row.contains(ae)) return; // 同じ日付の中で移っただけ
      render(focusSelOf(ae));
    }, 0);
  }
  /**
   * まだ判定が出ていない項目へ移る。afterId の次から探し、無ければ先頭に戻る。
   * 移った行は光らせ、空いている欄（無ければ〇×）にフォーカスする。移れたら true
   */
  let lastItem = ''; // 最後にさわった行（「次の未入力へ」の起点）
  function gotoOpen(afterId, wrapped) {
    const err = CR().check(c.run, c.asset, c.entry);
    const rows = [...win.querySelectorAll('tr.cr-row')];
    const open = rows.filter((tr) => err['item:' + tr.dataset.item]);
    if (!open.length) return false;
    const idx = rows.findIndex((tr) => tr.dataset.item === afterId);
    const tr = open.find((x) => rows.indexOf(x) > idx) || open[0];
    open.forEach((x) => x.classList.add('is-missing'));
    const vals = [...tr.querySelectorAll('.cr-val')];
    const el = vals.find((v) => !v.value.trim()) || vals[0] || tr.querySelector('.cr-mark');
    el?.focus(); el?.select?.();
    tr.scrollIntoView({ block: 'nearest' }); KK.flash(tr);
    if (wrapped && rows.indexOf(tr) <= idx) {
      const msg = `最後まで来たので、まだの項目（${tr.querySelector('.cr-name')?.textContent.trim() || ''}）に戻りました。残り ${open.length} 件`;
      if (![...document.querySelectorAll('.toast__msg')].some((m) => m.textContent === msg)) KK.toast(msg, { kind: 'info' }); // 同じ知らせを重ねない
    }
    return true;
  }

  function onKey(e) {
    if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); win.querySelector('[data-done]:not([disabled])')?.click(); return; }
    if (e.key === 'Escape' && c.pop) { e.stopPropagation(); e.preventDefault(); const id = c.pop.itemId; c.pop = null; render(`tr[data-item="${id}"] [data-std-open]`); return; }
    // 〇×のボタン：1＝〇・2＝×・3＝該当なし
    const mk = e.target.closest?.('.cr-marks');
    if (mk && ['1', '2', '3'].includes(e.key)) {
      const want = { 1: 'ok', 2: 'ng', 3: 'na' }[e.key];
      const b = mk.querySelector(`[data-mark="${want}"]`); if (b) { e.preventDefault(); b.click(); }
      return;
    }
    // Enter：測定値・〇×を上から順にたどる（〇×の行も飛ばさない）。最後まで来たら完了ボタンへ（もう一度 Enter で完了）
    if (e.key === 'Enter' && !e.ctrlKey && !e.shiftKey && !e.isComposing && (mk || e.target.matches?.('.cr-val'))) {
      e.preventDefault(); e.stopPropagation();
      const stops = [];
      win.querySelectorAll('tr.cr-row').forEach((tr) => {
        const vals = tr.querySelectorAll('.cr-val');
        if (vals.length) vals.forEach((v) => stops.push(v));
        else { const m = tr.querySelector('.cr-mark[aria-pressed="true"]') || tr.querySelector('.cr-mark'); if (m) stops.push(m); }
      });
      const cur = mk ? stops.find((x) => mk.contains(x)) : e.target;
      const nx = stops[stops.indexOf(cur) + 1];
      // 描き直しで要素が入れ替わっても辿れるよう、要素ではなく探し方で覚える
      const nextSel = nx ? `tr[data-item="${nx.closest('tr').dataset.item}"] ${nx.matches('.cr-val') ? `.cr-val[data-val="${nx.dataset.val}"]` : `.cr-mark[data-mark="${nx.dataset.mark}"]`}` : '';
      const curItem = cur?.closest('tr')?.dataset.item;
      if (e.target.matches('.cr-val')) e.target.dispatchEvent(new Event('change', { bubbles: true })); // 桁をそろえて判定を出してから移る
      setTimeout(() => {
        const next = nextSel && win.querySelector(nextSel);
        if (next) { next.focus(); next.select?.(); return; }
        const done = win.querySelector('[data-done]:not([disabled])');
        if (done) { done.focus(); KK.flash(done); } else if (!gotoOpen(curItem, true)) win.querySelector('[data-entry-note]')?.focus();
      }, 0);
    }
  }

  async function addHeaderField() {
    const box = KK.util.el(`<div class="cr-hdrpop"><input class="input" placeholder="項目名（例：天候）" data-hn><input class="input" placeholder="単位" data-hu style="width:64px"><button type="button" class="btn btn--primary btn--small" data-hok>足す</button></div>`);
    const anchor = win.querySelector('[data-hdr-add]'); anchor.replaceWith(box); box.querySelector('[data-hn]').focus();
    const done = async () => {
      try {
        const undo = await CR().addHeaderField(box.querySelector('[data-hn]').value, box.querySelector('[data-hu]').value);
        render(); KK.flash(win.querySelector('.cr-hdr'));
        KK.toast('見出しの項目を足しました（帳票では {項目名} で使えます）', { undo: async () => { await undo(); if (win) render(); } });
      } catch (err) { KK.toast(err.message, { kind: 'warn' }); }
    };
    box.addEventListener('click', (e) => { if (e.target.closest('[data-hok]')) done(); });
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); e.stopPropagation(); done(); } if (e.key === 'Escape') { e.stopPropagation(); render(); } });
  }

  function runMenu(btn) {
    const r = KK.repo.calruns.get(c.runId); const anyDone = Object.values(r?.entries || {}).some((e) => e.status === 'done');
    KK.menu(btn, [
      { icon: 'fa-file-pdf', label: '帳票を出す（PDF）', disabled: !anyDone, reason: anyDone ? '' : '完了した機器がありません', run: report },
      { icon: 'fa-tag', label: '校正ラベルを印刷（合格した機器）', disabled: !anyDone, reason: anyDone ? '' : '完了した機器がありません', run: () => KK.calLabelUi.openForRun(KK.repo.calruns.get(c.runId)) },
      { icon: 'fa-list-check', label: '校正内容を直す（この機器の型式）', disabled: !c.asset, reason: c.asset ? '' : '機器を選んでください', run: openSpec },
      { icon: 'fa-user-gear', label: 'この機器だけの例外（基準・使わない項目）', disabled: !c.asset, reason: c.asset ? '' : '機器を選んでください', run: openOwn },
      { sep: true },
      { icon: 'fa-trash-can', label: 'この回を取りやめる', danger: true, disabled: anyDone, reason: anyDone ? '完了した機器があるため取りやめられません（各機器の記録は詳細から確かめられます）' : '', run: async () => {
        try { const undo = await CR().discard(c.runId); const name = KK.repo.locations.get(r.locationId)?.name; win.close(); KK.toast(`${name} の校正（下書き）を取りやめました`, { kind: 'warn', undo }); } catch (e) { KK.toast(e.message, { kind: 'warn' }); }
      } }
    ]);
  }

  /** 開く：進行中の回があれば続きから。無ければ始める。runId を渡せば、その回（終わった回の確認・直し）を開く */
  async function open(locId, opt = {}) {
    let r;
    try {
      // 終わった回もそのまま開ける（直して「記録し直す」と、校正完了日も決め直す）
      r = opt.runId ? KK.repo.calruns.get(opt.runId) : await CR().start(locId);
    } catch (e) { KK.toast(e.message, { kind: 'warn' }); return; }
    if (!r) return;
    if (win) { await flush(); win.close(); }
    c = { runId: r.id, run: JSON.parse(JSON.stringify(r)), assetId: null, asset: null, entry: null, tried: false, pop: null, dirty: false, skippedOpen: false };
    win = KK.floating({ id: 'calRunWin', title: '', icon: 'fa-clipboard-check', width: 1220, body: '', foot: ' ',
      onClose: () => { flush(); win = null; setTimeout(() => { c = null; }, 0); } });
    win.classList.add('floating--tall');
    win.querySelector('.floating__head .spacer').insertAdjacentHTML('afterend', '<span class="sub cr-autosave"><i class="fa-solid fa-floppy-disk"></i>入力は自動で下書きに保存</span><button type="button" class="btn btn--ghost btn--icon" data-run-more title="その他（帳票・取りやめる）"><i class="fa-solid fa-ellipsis-vertical"></i></button>');
    KK.wireFormAssist(win);
    win.addEventListener('click', onClick);
    win.addEventListener('change', onChange);
    win.addEventListener('input', onInput);
    win.addEventListener('focusout', onFocusOut);
    win.addEventListener('keydown', onKey, true);
    // 「前回…」を押したとき、値の欄から離れて行が描き直されるとクリックが消える。欄にフォーカスを残して防ぐ
    win.addEventListener('mousedown', (e) => { if (e.target.closest('[data-trend]')) e.preventDefault(); });
    win.addEventListener('focusin', (e) => { const tr = e.target.closest?.('tr.cr-row'); if (tr) lastItem = tr.dataset.item; });
    win.addEventListener('toggle', (e) => { if (e.target.matches?.('[data-skip]')) c.skippedOpen = e.target.open; }, true);
    const first = opt.assetId ? KK.repo.assets.get(opt.assetId) : (CR().targets(r.locationId).list.find((a) => r.entries?.[a.id]?.status !== 'done') || null);
    if (first) select(first.id); else render();
  }

  /** ラインの期限の札（最も早い次回期限。月末にそろう）。info は KK.calRun.lineDue の結果 */
  function lineDueHtml(info) {
    if (!info) return '';
    const [y, m] = info.due.split('-').map(Number);
    const ym = y === Number(KK.util.today().slice(0, 4)) ? `${m}月末` : `${y}年${m}月末`;
    const tip = `このラインで最も早い次回期限 ${info.due}（${info.n} 台）`;
    if (info.days < 0) return `<span class="badge badge--danger cr-due" title="${esc(tip)}"><i class="fa-solid fa-circle-exclamation"></i>${ym} 期限切れ</span>`;
    if (KK.rules.isSoon(info.due)) return `<span class="badge badge--warn cr-due" title="${esc(tip)}"><i class="fa-solid fa-clock"></i>${ym}まで</span>`;
    return `<span class="sub cr-due" title="${esc(tip)}">${ym}まで</span>`;
  }
  KK.calRunUi = { open, isOpen: () => !!win, currentRunId: () => c?.runId || null, lineDueHtml };
})();
