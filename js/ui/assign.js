/* ── ラインに割り当てる（保管庫からまとめて） ──
   割り当て先を 1 つ選び、機器ごとにラインで見分ける番号（管理番号など）を入れる。番号が重なる機器だけを止め、理由を行に出す。
   校正の期限は「使い始めたらどうなるか」で示し、期限切れはその場で分かるようにする。 */
(function () {
  'use strict';
  const KK = window.KK;
  const { esc } = KK.util;
  const R = KK.rules;

  let win = null;
  let ctx = null; // { ids, nos: { id: ラインで見分ける項目の値 }, loc }

  function targetOptions(sel) {
    const out = [];
    const walk = (pid, depth) => KK.repo.locations.children(pid).forEach((l) => {
      if (l.storage) return;
      const leaf = !KK.repo.locations.children(l.id).length;
      out.push(`<option value="${l.id}"${l.id === sel ? ' selected' : ''}>${'\u3000'.repeat(depth)}${esc(l.name)}${leaf ? '' : ' …'}</option>`);
      walk(l.id, depth + 1);
    });
    walk(null, 0);
    return '<option value="">割り当て先を選んでください</option>' + out.join('');
  }

  const lineField = (a) => KK.storage.lineField(a);
  const curValue = (a) => (lineField(a) ? KK.fieldValue(a, lineField(a).id) : '');
  /** 表の見出し：選んだ機器のラインで見分ける項目の名前（混ざっていれば「番号・名称」） */
  function noHead(assets) {
    const labels = [...new Set(assets.map((a) => lineField(a)?.label).filter(Boolean))];
    return labels.length === 1 ? labels[0] : '番号・名称';
  }

  function rowHtml(a) {
    const due = R.dueStatus(a);
    const kids = KK.repo.assets.descendants(a.id).length;
    return `<tr data-aid="${a.id}">
      <td>${KK.kindTag(a)} ${esc(R.category(a).name)}</td>
      <td><b>${esc(R.identity(a))}</b>${kids ? ` <span class="sub">（構成 ${kids}）</span>` : ''}<div class="sub">${esc(KK.inherit.modelText(a))}</div></td>
      <td>${KK.badge(due)}<div class="sub">${R.dueDate(a) ? `次回期限 ${esc(R.dueDate(a))}` : ''}</div></td>
      <td>${lineField(a) ? `<input class="input" data-no="${a.id}" value="${esc(ctx.nos[a.id] ?? curValue(a))}" placeholder="${lineField(a).format === 'alnum' ? '例：M-010' : ''}" aria-label="${esc(lineField(a).label)}">`
        : `<span class="sub" title="この大分類は全社で見分けるため、割り当てで入れる番号はありません">—（${esc(KK.fieldLabel(R.category(a), KK.kindFields.identity(R.category(a).kind).id))}で見分ける）</span>`}
        <div class="field-error" data-msg hidden></div></td></tr>`;
  }

  function items() {
    return ctx.ids.map((id) => ({ id, value: ctx.nos[id] ?? curValue(KK.repo.assets.get(id) || {}) }));
  }

  /** 行の検査。番号が空の行は、入れるまで理由を出さない（打つ前から赤くしない） */
  function evaluate() {
    const err = ctx.loc ? KK.storage.check(items(), ctx.loc) : {};
    const shown = {};
    ctx.ids.forEach((id) => {
      const a = KK.repo.assets.get(id);
      const blank = !!lineField(a) && !String(ctx.nos[id] ?? curValue(a)).trim();
      if (err[id] && !(blank && !ctx.tried)) shown[id] = err[id];
    });
    return { err, shown };
  }

  function render(focusId) {
    const assets = ctx.ids.map((id) => KK.repo.assets.get(id)).filter(Boolean);
    ctx.ids = assets.map((a) => a.id);
    const overdue = assets.filter((a) => ['overdue', 'nocal'].includes(R.dueStatus(a).key)).length;
    win.querySelector('.floating__body').innerHTML = `
      <div class="form-grid">
        <div class="field span-6"><label>割り当て先<span class="req">*</span></label>
          <select class="input" data-target>${targetOptions(ctx.loc)}</select>
          <span class="hint">選んだ全台をここに移し、使用中にします。構成の子も一緒に移ります。</span></div>
      </div>
      ${overdue ? `<div class="notice notice--warn"><i class="fa-solid fa-triangle-exclamation"></i><span>期限切れ・校正日なしの機器が ${overdue} 台あります。使い始める前に校正してください（割り当てはできます）。</span></div>` : ''}
      <table class="mini-grid assign-grid"><thead><tr><th>分類</th><th>製造番号・型式</th><th>校正（使い始めた場合）</th><th>${esc(noHead(assets))}</th></tr></thead>
        <tbody>${assets.map((a) => rowHtml(a)).join('')}</tbody></table>
      <div class="assign-fill" data-fill-host></div>`;
    update();
    if (focusId) { const el = win.querySelector(`[data-no="${focusId}"]`); if (el) { el.focus(); el.select(); } }
  }

  /**
   * 空欄に続きの番号を入れる案内。番号を入れた行があり、空欄の行が残っているときだけ出す
   * （番号なしの物をまとめて割り当てるとき、1 台目を打てば残りを続きの番号で埋められる）
   */
  function fillPlan() {
    const rows = ctx.ids.map((id) => KK.repo.assets.get(id)).filter((a) => a && lineField(a));
    const val = (a) => String(ctx.nos[a.id] ?? curValue(a)).trim();
    const empty = rows.filter((a) => !val(a));
    const last = [...rows].reverse().find((a) => val(a));
    if (!ctx.loc || !last || !empty.length) return null;
    const lf = lineField(last);
    const kind = R.category(last).kind;
    const taken = KK.repo.assets.list().filter((a) => a.locationId === ctx.loc && a.state !== 'retired' && R.category(a).kind === kind)
      .map((a) => String(KK.fieldValue(a, lf.id) || '')).filter(Boolean);
    const used = [...taken, ...rows.map(val).filter(Boolean)];
    const plan = [];
    empty.forEach((a) => {
      if (lineField(a).id !== lf.id) return;
      const s = KK.nextNumber(used, val(last), '', 'digits');
      if (!s) return;
      used.push(s.value); plan.push({ id: a.id, value: s.value });
    });
    return plan.length ? plan : null;
  }
  function renderFill() {
    const host = win.querySelector('[data-fill-host]'); if (!host) return;
    const plan = fillPlan();
    host.innerHTML = plan ? `<button type="button" class="btn btn--small" data-fill><i class="fa-solid fa-wand-magic-sparkles"></i>空欄の ${plan.length} 台に続きの番号を入れる</button>
      <span class="sub">${esc(plan[0].value)}${plan.length > 1 ? ` 〜 ${esc(plan[plan.length - 1].value)}` : ''}（割り当て先の番号と重ならない番号）</span>` : '';
  }

  /** 行の理由・ボタン・件数だけを書き換える（入力中の欄は描き直さない） */
  function update() {
    renderFill();
    const { err, shown } = evaluate();
    const ok = ctx.loc ? ctx.ids.filter((id) => !err[id]).length : 0;
    win.querySelectorAll('tr[data-aid]').forEach((tr) => {
      const msg = shown[tr.dataset.aid] || '';
      const box = tr.querySelector('[data-msg]');
      box.hidden = !msg;
      box.innerHTML = msg ? `<i class="fa-solid fa-circle-exclamation"></i>${esc(msg)}` : '';
      tr.classList.toggle('is-blocked', !!msg);
      tr.querySelector('[data-no]')?.classList.toggle('is-invalid', !!msg);
    });
    const btn = win.querySelector('[data-do-assign]');
    btn.disabled = !ok;
    btn.innerHTML = `<i class="fa-solid fa-truck-arrow-right"></i>${ok ? `${ok} 台を割り当てる` : '割り当てる'}`;
    btn.title = !ctx.loc ? '割り当て先を選んでください' : ok ? '' : '番号を入れてください';
    win.querySelector('[data-assign-sum]').textContent = !ctx.loc ? '' : `割り当てられる ${ok} 台${ctx.ids.length - ok ? `／止まる ${ctx.ids.length - ok} 台` : ''}`;
  }

  async function submit() {
    ctx.tried = true;
    const loc = ctx.loc;
    if (!loc) { render(); win.querySelector('[data-target]').focus(); KK.toast('割り当て先を選んでください', { kind: 'warn' }); return; }
    const res = await KK.storage.assign(items(), loc);
    const path = KK.repo.locations.path(loc);
    KK.repo.settings.set('lastAssignLoc', loc).catch(() => {});
    if (res.done.length) {
      const picked = new Set(KK.state.get().picked); res.done.forEach((id) => picked.delete(id));
      KK.state.set({ picked: [...picked] });
      KK.toast(`${res.done.length} 台を ${path} に割り当てました${res.skipped.length ? `（${res.skipped.length} 台は止めました）` : ''}`, { undo: res.undo });
    }
    if (res.skipped.length) {
      ctx.ids = res.skipped.map((x) => x.id);
      render(ctx.ids.find((id) => win.querySelector(`[data-no="${id}"]`)));
      if (!res.done.length) KK.toast('割り当てられる機器がありません。各行の理由を確認してください', { kind: 'warn' });
    } else win.close();
  }

  function open(ids) {
    if (!ids.length) { KK.toast('割り当てる機器を選んでください', { kind: 'warn' }); return; }
    const last = KK.repo.settings.get('lastAssignLoc', '');
    ctx = { ids: ids.slice(), nos: {}, loc: KK.repo.locations.get(last) && !KK.storage.isLoc(last) ? last : '', tried: false };
    win = KK.floating({ id: 'assignWin', title: `ラインに割り当てる（${ids.length} 台）`, icon: 'fa-truck-arrow-right', width: 760, body: '',
      foot: `<span class="sub foot__hint" data-assign-sum></span><button type="button" class="btn" data-close-assign>閉じる</button>
        <button type="button" class="btn btn--primary" data-do-assign></button>`,
      onClose: () => { win = null; ctx = null; } });
    render();
    KK.wireFormAssist(win);
    win.addEventListener('change', (e) => { if (e.target.matches('[data-target]')) { ctx.loc = e.target.value; render(); win.querySelector('[data-no]')?.focus(); } });
    const live = KK.util.debounce(() => { if (win) update(); }, 200);
    win.addEventListener('input', (e) => { const n = e.target.closest('[data-no]'); if (n) { ctx.nos[n.dataset.no] = n.value; live(); } });
    win.addEventListener('click', (e) => {
      if (e.target.closest('[data-fill]')) {
        (fillPlan() || []).forEach((p) => { ctx.nos[p.id] = p.value; const el = win.querySelector(`[data-no="${p.id}"]`); if (el) { el.value = p.value; KK.flash(el); } });
        update(); return;
      }
      if (e.target.closest('[data-do-assign]')) submit();
      else if (e.target.closest('[data-close-assign]')) win.close();
    });
    win.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); submit(); } });
    setTimeout(() => (ctx?.loc ? win?.querySelector('[data-no]') : win?.querySelector('[data-target]'))?.focus(), 0);
  }

  KK.assignUi = { open };
})();
