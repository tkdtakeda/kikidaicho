/* ── 校正を記録する（非モーダルの窓） ──
   目的（定期校正／精度確認）・校正区分・校正日・校正会社・結果・成績書番号・所見・成績書の添付。
   精度確認は既定で次回期限を動かさない。「この校正日から周期を数え直す」で動かせる。 */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc } = KK.util;
  const R = KK.rules;
  const C = () => KK.calRecord;

  let win = null;
  let ctx = null; // { assetId, v, pending: [File], std, tried }

  const seg = (name, cur, entries) => `<div class="seg" role="radiogroup" data-seg="${name}">${entries.map(([k, t]) =>
    `<button type="button" class="seg__btn" role="radio" data-val="${k}" aria-pressed="${cur === k}" aria-checked="${cur === k}"><i class="fa-solid ${t.icon}"></i>${esc(t.label)}</button>`).join('')}</div>`;

  function dueHtml(a, v) {
    const p = C().duePreview(a, v.date, v.purpose === 'periodic' || v.updatesDue);
    const fmt = (d) => esc(d || '—');
    const st = C().stateAfter(a, v);
    if (v.result === 'fail') {
      return `<span class="field-warn"><i class="fa-solid fa-circle-pause"></i>不合格のため、次回期限は延ばしません（${fmt(p.before)} のまま）。${st === 'stopped'
        ? '記録すると<b>使用停止</b>にし、標準器としても選べなくします' : st ? '' : a.state === 'stopped' ? '使用停止のままです' : '状態は変えません'}</span>`;
    }
    const back = st ? `<span class="hint"><i class="fa-solid fa-circle-play"></i> 合格を記録すると、使用停止を解いて<b>${esc(KK.assetStates[st].label)}</b>に戻します</span>` : '';
    return dueOkHtml(a, v, p, fmt) + back;
  }
  function dueOkHtml(a, v, p, fmt) {
    if (v.purpose === 'periodic') {
      return `<span class="hint"><i class="fa-solid fa-calendar-check"></i> ${p.moves ? `次回期限：${fmt(p.before)} → <b>${fmt(p.after)}</b>` : esc(p.reason || `次回期限：${p.before || '—'}（変わりません）`)}</span>`;
    }
    const after = C().duePreview(a, v.date, true);
    return `<label class="chk"><input type="checkbox" data-recount ${v.updatesDue ? 'checked' : ''}>この校正日から周期を数え直す</label>
      <span class="hint">${v.updatesDue
        ? (after.moves ? `次回期限：${fmt(after.before)} → <b>${fmt(after.after)}</b>（成績書付きの正式な校正として扱う）` : esc(after.reason || '次回期限は変わりません'))
        : `次回期限は変えません（${fmt(p.before)} のまま。社内校正の周期で管理）`}</span>`;
  }

  function bodyHtml() {
    const a = KK.repo.assets.get(ctx.assetId); const v = ctx.v;
    const ext = v.calType === 'external';
    const items = KK.measure.itemsFor(a);
    return `<form class="form-grid" novalidate autocomplete="off">
      <div class="field span-6"><label>目的<span class="req">*</span></label>${seg('purpose', v.purpose, Object.entries(C().PURPOSES))}
        <span class="hint">${v.purpose === 'verify' ? esc(C().PURPOSES.verify.hint) + '。機器の校正区分（定期校正の区分）は変えません' : '周期どおりの校正。次回期限をこの校正日から数え直します'}</span></div>
      <div class="field span-2"><label>校正区分<span class="req">*</span></label>${seg('calType', v.calType, Object.entries(KK.calTypes))}</div>
      <div class="field span-2"><label>校正日<span class="req">*</span></label>${KK.dateInputHtml('date', v.date)}</div>
      ${ext ? '' : `<div class="field span-2"><label>温度<span class="req">*</span></label><div class="temp-row"><div class="unit-input"><input class="input" data-field="temp" inputmode="decimal" value="${esc(v.temp)}"><span class="unit">℃</span></div><span data-temp-hint></span></div></div>`}
      ${items.length && !ext ? '' : `<div class="field span-6"><label>校正会社${ext ? '<span class="req">*</span>' : ' <span class="sub">（社内校正のため不要）</span>'}</label>
        ${KK.combo.html({ name: 'calibrator', field: 'calibratorId', id: ext ? v.calibratorId : '', label: ext ? KK.inherit.companyName(v.calibratorId) : '', disabled: !ext, placeholder: ext ? '会社名で探す' : '社内校正' })}</div>`}
      ${ext ? '' : '<div class="field span-6"><label>校正に使った標準器</label><div data-std-host></div></div>'}
      ${measureHtml(a, items, ext)}
      <div class="field span-2"><label>結果<span class="req">*</span></label>${seg('result', v.result, Object.entries(C().RESULTS))}</div>
      <div class="field span-4"><label>成績書番号</label><input class="input" data-field="certNo" value="${esc(v.certNo)}" data-next></div>
      <div class="field span-6"><label>次回期限</label><div data-due>${dueHtml(a, v)}</div></div>
      <div class="field span-6"><label>所見</label><textarea class="input input--area" data-field="note" rows="2" placeholder="${v.result === 'fail' ? '例：外径 25 mm で +6 µm（許容 ±2 µm）。社内校正の値と比べて調査' : ''}">${esc(v.note)}</textarea></div>
      <div class="field span-6"><label>成績書</label>
        <label class="drop" data-form-drop><i class="fa-solid fa-file-arrow-up"></i> Ctrl+V で貼り付け／ドラッグ＆ドロップ／<u>ファイルを選ぶ</u><input type="file" multiple hidden accept="image/*,application/pdf"></label>
        <div class="pending">${ctx.pending.map((f, i) => `<span class="pending__item"><i class="fa-solid fa-paperclip"></i>${esc(f.name)}<button type="button" class="btn btn--ghost btn--icon" data-unpend="${i}" title="外す"><i class="fa-solid fa-xmark"></i></button></span>`).join('')}</div></div>
    </form>`;
  }

  /** 測定値の欄。項目がなければ、決める場所へ案内する */
  function measureHtml(a, items, ext) {
    const o = KK.measure.ownerOf(a);
    if (!items.length) {
      return ext ? '' : `<div class="field span-6"><label>測定値</label><div class="mhead"><span class="sub">${o.items.length ? 'この機器では、すべての項目を外しています' : 'この機器の校正の項目と合格基準は、まだ決めていません（決めなくても記録できます）'}</span>
        <button type="button" class="btn btn--small" data-calspec="${o.items.length ? `asset:${esc(a.id)}` : `${o.type}:${esc(o.id)}`}"><i class="fa-solid fa-list-check"></i>項目と合格基準を決める</button></div></div>`;
    }
    return `<div class="field span-6"><div class="mhead"><label>測定値${ext ? '（成績書の値を残すとき。空欄でもよい）' : '<span class="req">*</span>'}</label><span data-m-sum></span><span class="spacer"></span>
      <button type="button" class="btn btn--ghost btn--small" data-calspec="asset:${esc(a.id)}" title="この機器だけの合格範囲・使わない項目"><i class="fa-solid fa-list-check"></i>基準</button></div>
      <div class="mbox" data-m-host></div></div>`;
  }
  /** 測定値から全体の合否を決める。不合格があれば「不合格」に固定し、なければ作業者が不合格にもできる */
  function applyJudge() {
    const box = win.querySelector('[data-m-sum]'); if (!box) return;
    const v = ctx.v; const t = KK.measure.tally(KK.measure.itemsFor(KK.repo.assets.get(ctx.assetId)), v.values);
    const auto = t.ng ? 'fail' : !t.missing && !t.bad ? (ctx.failByHand ? 'fail' : 'pass') : '';
    const next = auto || (ctx.autoResult ? '' : v.result);
    ctx.autoResult = !!auto;
    box.innerHTML = t.ng ? `<span class="mjudge mjudge--ng"><i class="fa-solid fa-xmark"></i>不合格 ${t.ng} 項目</span>` : t.missing || t.bad ? `<span class="sub">残り ${t.missing + t.bad} / ${t.total} 項目</span>` : `<span class="mjudge mjudge--ok"><i class="fa-regular fa-circle"></i>${t.total} 項目すべて合格</span>`;
    win.querySelectorAll('[data-seg="result"] [data-val]').forEach((b) => {
      b.setAttribute('aria-pressed', b.dataset.val === next); b.setAttribute('aria-checked', b.dataset.val === next);
      const lock = b.dataset.val === 'pass' && t.ng > 0; b.disabled = lock; b.title = lock ? '不合格の項目があるため、合格にはできません' : '';
    });
    if (next !== v.result) { v.result = next; redrawDue(); }
  }

  /** 同じ日・同じラインで入れた温度を候補に出す（測った値なので、勝手には入れない） */
  function tempHint() {
    const box = win.querySelector('[data-temp-hint]'); if (!box) return;
    const s = ctx.v.temp ? null : C().sameDayTemp(KK.repo.assets.get(ctx.assetId), ctx.v.date);
    box.innerHTML = s ? `<button type="button" class="btn btn--small" data-use-temp="${esc(s.temp)}" title="${esc(R.identity(s.asset))} を同じ日に校正したときの温度">${esc(s.temp)} ℃ を使う</button>` : '';
  }
  /** 続けて校正する機器があれば「記録して次へ」を出す */
  function nextHtml() {
    const q = ctx.v.purpose === 'periodic' && ctx.v.calType === 'internal' && KK.util.isValidDate(ctx.v.date) ? C().queue(KK.repo.assets.get(ctx.assetId), ctx.v.date) : [];
    const b = win.querySelector('[data-submit-next]'); b.hidden = !q.length;
    if (q.length) { b.innerHTML = `記録して次へ：${esc(R.identity(q[0]))}<i class="fa-solid fa-arrow-right"></i>`; b.title = `このラインの残り ${q.length} 台。校正日と温度を引き継ぎます（Ctrl+Shift+Enter）`; }
  }

  /** 画面の値を ctx.v に読む */
  function read() {
    const f = win.querySelector('form'); if (!f) return ctx.v;
    const v = ctx.v;
    v.date = KK.readDateInput(f.querySelector('[data-field="date"]'));
    const tp = f.querySelector('[data-field="temp"]'); if (tp) v.temp = tp.value.trim();
    v.certNo = f.querySelector('[data-field="certNo"]').value;
    v.note = f.querySelector('[data-field="note"]').value;
    const cal = f.querySelector('[data-field="calibratorId"]'); if (cal && v.calType === 'external') v.calibratorId = cal.value;
    const rc = f.querySelector('[data-recount]'); if (rc) v.updatesDue = rc.checked;
    v.standards = ctx.std.selected.slice();
    return v;
  }

  let stdCtl = null; let measCtl = null;
  function render(focusSel) {
    win.querySelector('.floating__body').innerHTML = bodyHtml();
    const host = win.querySelector('[data-std-host]');
    stdCtl = host ? KK.stdPicker.mount(host, ctx.std, { getDate: () => ctx.v.date, selfId: ctx.assetId }) : null;
    const mh = win.querySelector('[data-m-host]'); const a = KK.repo.assets.get(ctx.assetId);
    measCtl = mh ? KK.calMeasure.mount(mh, { items: KK.measure.itemsFor(a), asset: a, values: ctx.v.values, onChange: () => { mh.closest('.field').querySelector('.field-error')?.remove(); applyJudge(); } }) : null;
    applyJudge(); tempHint(); nextHtml();
    if (ctx.tried) showErrors(C().validate(a, ctx.v));
    if (focusSel) win.querySelector(focusSel)?.focus();
  }
  function redrawDue() {
    const box = win.querySelector('[data-due]'); if (!box) return;
    box.innerHTML = dueHtml(KK.repo.assets.get(ctx.assetId), ctx.v);
    stdCtl && stdCtl.redraw();
    nextHtml();
  }

  function showErrors(err) {
    win.querySelectorAll('.field-error').forEach((x) => { if (!x.closest('[data-std-host]')) x.remove(); });
    win.querySelectorAll('.is-invalid').forEach((x) => x.classList.remove('is-invalid'));
    ctx.std.error = err.standards || ''; stdCtl && stdCtl.redraw();
    const where = { purpose: '[data-seg="purpose"]', calType: '[data-seg="calType"]', date: '[data-field="date"]', temp: '[data-field="temp"]', result: '[data-seg="result"]', calibratorId: '[data-combo="calibrator"]', measures: '[data-m-host]' };
    let first = null;
    // 画面の上から順に直せるように並べる
    Object.keys(where).filter((k) => err[k]).map((k) => [k, err[k]]).forEach(([k, msg]) => {
      const el = where[k] && win.querySelector(where[k]); if (!el) return;
      el.classList.add(k === 'measures' ? 'is-tried' : 'is-invalid'); first = first || el;
      el.closest('.field').insertAdjacentHTML('beforeend', `<span class="field-error"><i class="fa-solid fa-circle-exclamation"></i>${esc(msg)}</span>`);
    });
    return first;
  }

  async function submit(goNext) {
    if (KK.combo.unmatched(win)) { KK.combo.unmatched(win).focus(); KK.toast('会社の台帳にない名前です。候補から選ぶか、欄の下の「会社の台帳で追加」で足してください', { kind: 'warn' }); return; }
    const v = read(); ctx.tried = true;
    const a = KK.repo.assets.get(ctx.assetId);
    const err = C().validate(a, v);
    const first = showErrors(err);
    if (err.measures && first?.matches('[data-m-host]')) { measCtl.focusBad(); return; /* 理由は表の下に出ている */ }
    if (Object.keys(err).length) { (first?.matches('input') ? first : first?.querySelector?.('input, button') || first)?.focus(); KK.toast('入力を確認してください', { kind: 'warn' }); return; }
    try {
      const res = await C().save(ctx.assetId, v, ctx.pending);
      // 精度確認で選んだ校正会社を次の既定にする
      if (v.purpose === 'verify' && v.calType === 'external') KK.repo.settings.set('lastVerifyCalibrator', v.calibratorId).catch(() => {});
      const label = `${R.category(a).name} ${R.identity(a)}`;
      KK.toast(`${label} の${C().titleOf(res.event)}：${C().RESULTS[v.result].label}を記録しました${res.moved ? `。次回期限 ${R.dueDate(KK.repo.assets.get(a.id))}` : ''}${res.state ? `。状態を「${KK.assetStates[res.state].label}」にしました` : ''}`,
        { kind: v.result === 'fail' ? 'warn' : 'ok', undo: () => C().remove(res.event.id) });
      const next = goNext ? C().queue(KK.repo.assets.get(a.id), v.date)[0] : null;
      win.close();
      KK.state.set({ selectedId: (next || a).id });
      if (next) open(next.id, { purpose: 'periodic', date: v.date, temp: v.temp, standards: v.standards });
    } catch (e) {
      KK.toast(`記録できませんでした：${e.message}`, { kind: 'danger' });
    }
  }

  function addPending(files) {
    const ok = [...files].filter((f) => f.type.startsWith('image/') || f.type === 'application/pdf');
    if (!ok.length) { KK.toast('画像または PDF を選んでください', { kind: 'warn' }); return; }
    const big = ok.find((f) => f.size > 10 * 1024 * 1024);
    if (big) { KK.toast(`「${big.name}」は 10 MB を超えるため追加できません`, { kind: 'warn' }); return; }
    read(); ctx.pending.push(...ok); render(); KK.flash(win.querySelector('.pending'));
  }

  function open(assetId, preset = {}) {
    const a = KK.repo.assets.get(assetId); if (!a) return;
    // 校正の項目を決めた社内校正の機器は、定期校正から始める（いちばん多い作業）
    const items = KK.measure.itemsFor(a);
    const purpose = preset.purpose || (items.length && KK.inherit.calType(a).value === 'internal' ? 'periodic' : 'verify');
    const calType = purpose === 'verify' ? 'external' : KK.inherit.calType(a).value;
    const lastCo = KK.repo.settings.get('lastVerifyCalibrator', '');
    const calibratorId = purpose === 'verify' ? (KK.repo.companies.get(lastCo) ? lastCo : '') : (KK.inherit.calibrator(a).value || '');
    const std = KK.trace.lastStandards(a);
    // 続けて校正するとき：前にこの機器で使った標準器が分からなければ、直前の機器と同じものを選んでおく
    const carried = (preset.standards || []).filter((id) => id !== assetId);
    ctx = { assetId, pending: [], tried: false, std: { selected: std.length ? std : carried, open: false, query: '', error: '', strict: true },
      v: { purpose, calType, date: preset.date || KK.util.today(), temp: preset.temp || '', calibratorId, result: '', certNo: '', note: '', updatesDue: false, standards: [], values: {} } };
    const my = ctx; let kept = null;
    win = KK.floating({ id: 'calForm', title: `校正を記録する：${R.category(a).name} ${R.identity(a)}`, icon: 'fa-file-circle-check', width: items.length ? 820 : 600, body: '',
      foot: `<span class="sub foot__hint">Ctrl+Enter で記録</span><button type="button" class="btn" data-close-cal>閉じる</button>
        <button type="button" class="btn" data-submit-next hidden></button><button type="button" class="btn btn--primary" data-submit><i class="fa-solid fa-check"></i>記録する</button>`,
      onClose: () => { if (ctx === my) { kept = { stdCtl, measCtl }; win = null; ctx = null; } },
      guard: { onReopen: (w) => { win = w; ctx = my; ({ stdCtl, measCtl } = kept); } } });
    ctx.spec = JSON.stringify(items);
    render();
    KK.wireFormAssist(win);
    KK.combo.wire(win, { calibrator: KK.directoryUi.companySource('calibrator') });
    win.addEventListener('click', (e) => {
      const b = e.target.closest('[data-seg] [data-val]');
      if (b) {
        read();
        const name = b.closest('[data-seg]').dataset.seg; const val = b.dataset.val;
        ctx.v[name] = val;
        if (name === 'result') ctx.failByHand = val === 'fail';
        if (name === 'purpose') {
          // 目的に合わせて区分・会社の既定を入れ直す（あとで変えられる）
          ctx.v.calType = val === 'verify' ? 'external' : KK.inherit.calType(a).value;
          if (val === 'periodic' && !ctx.v.calibratorId) ctx.v.calibratorId = KK.inherit.calibrator(a).value || '';
          ctx.v.updatesDue = false;
        }
        render(`[data-seg="${name}"] [data-val="${val}"]`);
        return;
      }
      const ut = e.target.closest('[data-use-temp]');
      if (ut) { const t = win.querySelector('[data-field="temp"]'); t.value = ut.dataset.useTemp; win.dirty = true; read(); tempHint(); KK.flash(t); measCtl ? measCtl.focusFirst() : t.focus(); return; }
      if (e.target.closest('[data-submit-next]')) submit(true);
      else if (e.target.closest('[data-submit]')) submit();
      else if (e.target.closest('[data-close-cal]')) win.dismiss();
      else if (e.target.closest('[data-unpend]')) { read(); ctx.pending.splice(Number(e.target.closest('[data-unpend]').dataset.unpend), 1); render(); }
    });
    win.addEventListener('change', (e) => {
      if (e.target.type === 'file') { addPending(e.target.files); e.target.value = ''; return; }
      if (e.target.matches('[data-recount]') || e.target.closest('[data-field="date"]')) { read(); redrawDue(); }
      if (e.target.matches('[data-field="calibratorId"]')) read();
      if (ctx.tried) showErrors(C().validate(KK.repo.assets.get(ctx.assetId), read()));
    });
    win.addEventListener('input', (e) => { if (e.target.closest('[data-field="date"]')) { read(); redrawDue(); tempHint(); } else if (e.target.matches('[data-field="temp"]')) { read(); tempHint(); } });
    win.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); submit(e.shiftKey && !win.querySelector('[data-submit-next]').hidden); } });
    win.addEventListener('paste', (e) => { const files = [...(e.clipboardData?.files || [])]; if (files.length) { e.preventDefault(); addPending(files); } });
    win.addEventListener('dragover', (e) => { if (e.target.closest('[data-form-drop]')) e.preventDefault(); });
    win.addEventListener('drop', (e) => { if (e.target.closest('[data-form-drop]')) { e.preventDefault(); addPending(e.dataTransfer.files); } });
    setTimeout(() => (win?.querySelector('[data-field="temp"]')?.value === '' && ctx.v.purpose === 'periodic' ? win.querySelector('[data-field="temp"]').focus() : measCtl ? measCtl.focusFirst() : win?.querySelector('[data-seg="result"] [data-val]')?.focus()), 0);
  }

  // 開いたまま基準を変えたら、測定値の表を描き直す（入れた値は残る）
  KK.bus.on('data:changed', ({ what }) => {
    if (!win || !ctx || !['models', 'categories', 'assets', 'replace'].includes(what) || !KK.repo.assets.get(ctx.assetId)) return;
    const now = JSON.stringify(KK.measure.itemsFor(KK.repo.assets.get(ctx.assetId)));
    if (now === ctx.spec) return;
    ctx.spec = now; read(); win.style.width = now === '[]' ? '600px' : '820px'; render();
  });

  KK.calForm = { open };
})();
